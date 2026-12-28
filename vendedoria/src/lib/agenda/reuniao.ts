// Ligação de diagnóstico marcada pelo SDR: horários livres (Google Agenda quando
// conectado + eventos já marcados no CRM) e criação da reunião.

import { serve, type PreferenciaAgenda } from "@/lib/ai/sdr/julia/preferencia";
import { prisma } from "@/lib/prisma/client";
import { buscarOcupados, criarEventoReuniao } from "@/lib/integrations/google-calendar";
import { consultoriaNaCentral, ocupadosDaCentral } from "@/lib/integracoes/avanteza-central";
import {
  gerarSlots, gerarSlotsConsultoria, gerarSlotsLigacao, DURACAO_CONSULTORIA_MIN, DURACAO_REUNIAO_MIN, DURACAO_LIGACAO_MIN, rotuloSlot,
  type Intervalo, type Slot,
} from "./slots";

// Ocupados = Google do próprio Vendedor IA (se conectado) + Google do dono na Central (agenda integrada; null/[] se a
// Central não responder em 4 s ou não estiver configurada) + o que já está marcado aqui.
export async function ocupadosDaOrg(organizationId: string, agora: Date, apos?: Date | null): Promise<Intervalo[]> {
  const fim = new Date(Math.max(agora.getTime(), apos?.getTime() ?? 0) + 15 * 86_400_000);
  const [google, central, locais] = await Promise.all([
    buscarOcupados(agora, fim).catch(() => null),
    ocupadosDaCentral(agora, fim).catch(() => null),
    prisma.calendarEvent.findMany({
      where: { organizationId, status: "SCHEDULED", startTime: { gte: new Date(agora.getTime() - 3_600_000), lte: fim } },
      select: { startTime: true, endTime: true },
    }).catch(() => []),
  ]);
  return [...(google ?? []), ...(central ?? []), ...locais.map((e) => ({ start: e.startTime.getTime(), end: e.endTime.getTime() }))];
}

/** Os 2 próximos horários livres da agenda de ligação da Júlia (12:15 e 18:30, seg a sex). */
export async function buscarSlotsLigacao(organizationId: string, quantidade = 2, agora: Date = new Date()): Promise<Slot[]> {
  return gerarSlotsLigacao({ agora, ocupados: await ocupadosDaOrg(organizationId, agora), quantidade });
}

/** Os 2 horários de consultoria que a Júlia oferece (o mais próximo + um no próximo dia com horário livre). */
export async function buscarSlotsConsultoria(organizationId: string, agora: Date = new Date(), excluir: string[] = [], apos: Date | null = null, preferencia?: PreferenciaAgenda): Promise<Slot[]> {
  const base = { agora, ocupados: await ocupadosDaOrg(organizationId, agora, apos), excluir, apos };
  if (!preferencia) return gerarSlotsConsultoria(base);
  const { dia, data, evitar, periodo } = preferencia;
  const tentativas: PreferenciaAgenda[] = [preferencia, { dia, data, evitar, periodo }, { dia, data, evitar }, { evitar }]; // sem vaga: solta a hora, o período e por fim o dia; o dia que ele não pode, nunca
  for (const p of tentativas) {
    const slots = gerarSlotsConsultoria({ ...base, serve: (iso) => serve(iso, p), mesmoDia: p.dia !== undefined || p.data !== undefined });
    if (slots.length) return slots;
  }
  return gerarSlotsConsultoria(base);
}

/** O horário ainda está livre? (outro lead pode ter pegado entre a oferta e a escolha) */
export async function slotLivre(organizationId: string, inicio: Date, ignorarEventoId?: string | null): Promise<boolean> {
  const fim = inicio.getTime() + DURACAO_CONSULTORIA_MIN * 60_000;
  const choque = await prisma.calendarEvent.findFirst({
    where: { organizationId, status: "SCHEDULED", startTime: { lt: new Date(fim) }, endTime: { gt: inicio }, ...(ignorarEventoId ? { id: { not: ignorarEventoId } } : {}) },
    select: { id: true },
  }).catch(() => null);
  return !choque;
}

/** Próximos horários livres, descontando a agenda do Google e as ligações já marcadas no CRM. */
export async function buscarSlotsReuniao(organizationId: string, quantidade = 4): Promise<Slot[]> {
  const agora = new Date();
  const fim = new Date(agora.getTime() + 14 * 86_400_000);
  const [google, central, locais] = await Promise.all([
    buscarOcupados(agora, fim).catch(() => null),
    ocupadosDaCentral(agora, fim).catch(() => null),
    prisma.calendarEvent.findMany({
      where: { organizationId, status: "SCHEDULED", startTime: { gte: agora, lte: fim } },
      select: { startTime: true, endTime: true },
    }).catch(() => []),
  ]);
  const ocupados: Intervalo[] = [
    ...(google ?? []),
    ...(central ?? []),
    ...locais.map((e) => ({ start: e.startTime.getTime(), end: e.endTime.getTime() })),
  ];
  return gerarSlots({ agora, ocupados, quantidade });
}

export interface ReuniaoMarcada {
  eventoId: string;
  inicio: Date;
  label: string;
  meetLink?: string;
  noGoogle: boolean;
}

/**
 * Cria a ligação: sempre um CalendarEvent no CRM (aparece em Calendário) e, se o
 * Google Agenda estiver conectado, o evento lá também (com Meet). Idempotente:
 * se o lead já tem ligação marcada nesse horário, devolve a existente.
 */
export async function marcarReuniao(p: {
  organizationId: string;
  leadId: string;
  providerConfigId?: string | null;
  inicio: Date;
  nome: string;
  empresa?: string | null;
  telefone: string;
  resumo: string;
  /** Ligação da Júlia: 20 min e título "Ligação Avanteza – [nome]". */
  ligacao?: boolean;
  /** Consultoria gratuita (09/12): 45 min, Meet no Google do dono pela Central, título "Consultoria Avanteza – [nome]". */
  consultoria?: boolean;
  /** E-mail do lead (consultoria): recebe o convite do Google Agenda. */
  email?: string | null;
}): Promise<ReuniaoMarcada> {
  if (p.consultoria) return marcarConsultoria(p);
  const duracaoMin = p.ligacao ? DURACAO_LIGACAO_MIN : DURACAO_REUNIAO_MIN;
  const fim = new Date(p.inicio.getTime() + duracaoMin * 60_000);
  const existente = await prisma.calendarEvent.findFirst({
    where: { leadId: p.leadId, status: "SCHEDULED", startTime: p.inicio },
  });
  if (existente) {
    return { eventoId: existente.id, inicio: p.inicio, label: rotuloSlot(p.inicio), meetLink: existente.googleMeetLink ?? undefined, noGoogle: existente.provider === "GOOGLE" };
  }

  const titulo = p.ligacao ? `Ligação Avanteza – ${p.nome}` : `Diagnóstico Avanteza — ${p.empresa?.trim() || p.nome}`;
  const google = await criarEventoReuniao({
    nomeNegocio: p.empresa?.trim() || p.nome,
    telefone: p.telefone,
    dataHoraInicio: p.inicio,
    duracaoMinutos: duracaoMin,
    descricao: `${p.resumo}\n\nWhatsApp: +${p.telefone}`,
    generateMeet: true,
  }).catch(() => null);

  const evento = await prisma.calendarEvent.create({
    data: {
      title: titulo,
      description: p.resumo,
      startTime: p.inicio,
      endTime: fim,
      provider: google ? "GOOGLE" : "LOCAL",
      externalEventId: google?.eventId ?? null,
      googleMeetLink: google?.meetLink ?? null,
      organizationId: p.organizationId,
      leadId: p.leadId,
      whatsappProviderConfigId: p.providerConfigId ?? null,
    },
  });
  return { eventoId: evento.id, inicio: p.inicio, label: rotuloSlot(p.inicio), meetLink: google?.meetLink, noGoogle: Boolean(google) };
}

export const TITULO_CONSULTORIA = "Consultoria Avanteza";
const so = (t: string | null | undefined) => (t ?? "").replace(/\D/g, "");

/** Corpo do pedido à Central a partir do compromisso daqui. */
async function pedidoDoEvento(eventoId: string, convidado?: string | null) {
  const e = await prisma.calendarEvent.findUnique({
    where: { id: eventoId },
    select: { id: true, startTime: true, endTime: true, leadId: true, lead: { select: { profileName: true, empresa: true, phoneNumber: true, faturamentoMensal: true } } },
  });
  if (!e?.leadId || !e.lead) return null;
  const tel = so(e.lead.phoneNumber);
  return {
    ligacao_id: e.id, lead_id: e.leadId, inicio: e.startTime.toISOString(), fim: e.endTime.toISOString(),
    nome: e.lead.profileName?.trim() || (tel ? `+${tel}` : "Lead"), empresa: e.lead.empresa?.trim() || null,
    telefone: tel ? `+${tel}` : null, faturamento: e.lead.faturamentoMensal ?? null,
    card: `/comercial/funil?${new URLSearchParams({ ...(tel && { q: tel }), lead: e.leadId })}`,
    ...(convidado ? { convidado } : {}),
  };
}

/**
 * Consultoria: o compromisso nasce aqui (aparece no Calendário e na agenda da Central) e a Central cria o evento no
 * Google do dono, com Meet (e convite, se o lead deu e-mail). Sem Central, tenta o Google do próprio Vendedor IA.
 * Sem nenhum dos dois, fica marcada sem link (o lembrete tenta de novo e avisa o Pedro).
 */
async function marcarConsultoria(p: Parameters<typeof marcarReuniao>[0]): Promise<ReuniaoMarcada> {
  const fim = new Date(p.inicio.getTime() + DURACAO_CONSULTORIA_MIN * 60_000);
  const existente = await prisma.calendarEvent.findFirst({ where: { leadId: p.leadId, status: "SCHEDULED", startTime: p.inicio } });
  if (existente) {
    const meet = existente.googleMeetLink ?? (await garantirLinkConsultoria(existente.id)) ?? undefined;
    return { eventoId: existente.id, inicio: p.inicio, label: rotuloSlot(p.inicio), meetLink: meet, noGoogle: Boolean(meet) };
  }
  const evento = await prisma.calendarEvent.create({
    data: {
      title: `${TITULO_CONSULTORIA} – ${p.nome}`, description: p.resumo, startTime: p.inicio, endTime: fim, provider: "LOCAL",
      organizationId: p.organizationId, leadId: p.leadId, whatsappProviderConfigId: p.providerConfigId ?? null,
    },
  });
  const pedido = await pedidoDoEvento(evento.id, p.email);
  const central = pedido ? await consultoriaNaCentral(pedido) : null;
  if (central?.meet) {
    await prisma.calendarEvent.update({ where: { id: evento.id }, data: { googleMeetLink: central.meet } }).catch(() => {});
    return { eventoId: evento.id, inicio: p.inicio, label: rotuloSlot(p.inicio), meetLink: central.meet, noGoogle: true };
  }
  if (!central) {
    const google = await criarEventoReuniao({
      nomeNegocio: p.empresa?.trim() || p.nome, telefone: p.telefone, dataHoraInicio: p.inicio, duracaoMinutos: DURACAO_CONSULTORIA_MIN,
      descricao: `${p.resumo}\n\nWhatsApp: +${p.telefone}`, generateMeet: true, attendeeEmail: p.email ?? undefined,
    }).catch(() => null);
    if (google) {
      await prisma.calendarEvent.update({ where: { id: evento.id }, data: { provider: "GOOGLE", externalEventId: google.eventId, googleMeetLink: google.meetLink ?? null } }).catch(() => {});
      return { eventoId: evento.id, inicio: p.inicio, label: rotuloSlot(p.inicio), meetLink: google.meetLink, noGoogle: true };
    }
  }
  return { eventoId: evento.id, inicio: p.inicio, label: rotuloSlot(p.inicio), noGoogle: Boolean(central) };
}

/** Link do Meet da consultoria: o guardado ou, se ainda não houver, pede à Central de novo (idempotente). */
export async function garantirLinkConsultoria(eventoId: string): Promise<string | null> {
  const e = await prisma.calendarEvent.findUnique({ where: { id: eventoId }, select: { googleMeetLink: true, status: true } }).catch(() => null);
  if (!e || e.status !== "SCHEDULED") return null;
  if (e.googleMeetLink) return e.googleMeetLink;
  const pedido = await pedidoDoEvento(eventoId);
  const central = pedido ? await consultoriaNaCentral(pedido) : null;
  if (!central?.meet) return null;
  await prisma.calendarEvent.update({ where: { id: eventoId }, data: { googleMeetLink: central.meet } }).catch(() => {});
  return central.meet;
}

/** Lead mandou o e-mail depois de marcar: a Central acrescenta o convidado e o Google manda o convite. */
export async function convidarParaConsultoria(eventoId: string, email: string): Promise<boolean> {
  const pedido = await pedidoDoEvento(eventoId, email);
  const central = pedido ? await consultoriaNaCentral(pedido) : null;
  if (central?.meet) await prisma.calendarEvent.update({ where: { id: eventoId }, data: { googleMeetLink: central.meet } }).catch(() => {});
  return Boolean(central);
}

/** Remarca a consultoria: cancela a anterior (a Central apaga a cópia no Google ao sincronizar) e marca a nova. */
export async function remarcarConsultoria(p: Parameters<typeof marcarReuniao>[0] & { eventoAnteriorId?: string | null }): Promise<ReuniaoMarcada> {
  if (p.eventoAnteriorId) {
    await prisma.calendarEvent.updateMany({ where: { id: p.eventoAnteriorId, leadId: p.leadId }, data: { status: "CANCELLED" } }).catch(() => {});
  }
  return marcarReuniao({ ...p, consultoria: true });
}

/** Remarca: cancela a ligação anterior do lead e cria a nova. */
export async function remarcarLigacao(p: Parameters<typeof marcarReuniao>[0] & { eventoAnteriorId?: string | null }): Promise<ReuniaoMarcada> {
  if (p.eventoAnteriorId) {
    await prisma.calendarEvent.updateMany({ where: { id: p.eventoAnteriorId, leadId: p.leadId }, data: { status: "CANCELLED" } }).catch(() => {});
  }
  return marcarReuniao({ ...p, ligacao: true });
}
