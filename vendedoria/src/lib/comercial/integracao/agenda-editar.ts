// Editar e excluir, pela Agenda da Central, a consultoria (ou ligação) que a IA marcou (28/12/2026). O compromisso daqui é a
// fonte: a Central muda aqui e leva o resultado ao Google. O mesmo compromisso (e o mesmo Meet, que o lead já recebeu) é
// mantido. NADA é enviado ao lead por WhatsApp; a confirmação e o lembrete automáticos passam a usar o horário novo e, na
// exclusão, param. O lead continua na etapa em que está: excluída a consultoria, o funil pede "Marcar a consultoria".
import { prisma } from "@/lib/prisma/client";
import { ErroEntrada } from "@/lib/comercial/validar";
import { registrarFeedback } from "@/lib/comercial/atividades/feedback";
import { acquireAiLock, releaseAiLock } from "@/lib/ai/conversation-lock";
import { loadSdrSession, saveSdrSession } from "@/lib/ai/sdr/session";
import type { SDRSession } from "@/lib/ai/sdr/types";
import { rotuloSlot } from "@/lib/agenda/slots";
import { ligacaoParaCentral, ONDE_DA_IA, type LigacaoParaCentral } from "./agenda";

export class ErroAgenda extends Error {
  constructor(msg: string, readonly status: 404 | 409) { super(msg); }
}

export interface MudancaDaLigacao { inicio?: Date; duracao?: number; nome?: string }

export function lerMudanca(c: Record<string, unknown>): MudancaDaLigacao {
  const m: MudancaDaLigacao = {};
  if (c.inicio !== undefined) {
    const d = typeof c.inicio === "string" ? new Date(c.inicio) : new Date(NaN);
    if (Number.isNaN(d.getTime())) throw new ErroEntrada("Data ou horário inválido");
    m.inicio = d;
  }
  if (c.duracao !== undefined) {
    if (!Number.isInteger(c.duracao) || (c.duracao as number) < 5 || (c.duracao as number) > 480) throw new ErroEntrada("Duração inválida");
    m.duracao = c.duracao as number;
  }
  if (c.nome !== undefined) {
    const n = typeof c.nome === "string" ? c.nome.replace(/\s+/g, " ").trim() : "";
    if (!n || n.length > 120) throw new ErroEntrada("Escreva o nome do cliente (até 120 letras)");
    m.nome = n;
  }
  if (!Object.keys(m).length) throw new ErroEntrada("Nada para mudar");
  return m;
}

async function abrir(id: string) {
  const e = await prisma.calendarEvent.findFirst({
    where: { ...ONDE_DA_IA, id },
    select: { id: true, title: true, startTime: true, endTime: true, status: true, provider: true, externalEventId: true, oportunidadeId: true, leadId: true, lead: { select: { profileName: true, reuniaoEm: true } } },
  });
  if (!e?.leadId || !e.lead) throw new ErroAgenda("Essa consultoria não existe mais.", 404);
  if (e.status === "CANCELLED") throw new ErroAgenda("Essa consultoria já foi excluída.", 404);
  if (e.provider === "GOOGLE" && e.externalEventId) throw new ErroAgenda("Esse compromisso foi criado direto no Google. Mude por lá.", 409);
  return { ...e, leadId: e.leadId, lead: e.lead };
}

/** Muda a sessão da IA com a trava da conversa, para não atropelar uma resposta em andamento. */
export async function comSessao<T>(leadId: string, fazer: (s: { atual: SDRSession; salvar: (nova: SDRSession) => Promise<void> } | null) => Promise<T>): Promise<T> {
  const conv = await prisma.whatsappConversation.findFirst({ where: { leadId }, orderBy: { lastMessageAt: "desc" }, select: { id: true } });
  if (!conv) return fazer(null);
  if (!(await acquireAiLock(conv.id))) throw new ErroAgenda("A IA está respondendo esse cliente agora. Tente de novo em um minuto.", 409);
  try {
    return await fazer({ atual: await loadSdrSession(conv.id), salvar: (nova) => saveSdrSession(conv.id, nova) });
  } finally {
    await releaseAiLock(conv.id);
  }
}

/** Sempre com a data ("quarta-feira (30/12) às 14h"), nunca "hoje": a anotação fica no histórico. */
const quando = (d: Date) => rotuloSlot(d, new Date(0));

const anotar = (oportunidadeId: string | null, texto: string) =>
  oportunidadeId ? registrarFeedback({ oportunidadeId, tipo: "SISTEMA", texto, autor: "central", autorNome: "Agenda da Central" }).catch(() => {}) : undefined;

export async function editarLigacao(id: string, m: MudancaDaLigacao, agora: Date = new Date()): Promise<LigacaoParaCentral> {
  const { leadId } = await abrir(id);
  await comSessao(leadId, async (sessao) => {
    const e = await abrir(id); // de novo, já com a trava: a IA pode ter remarcado enquanto esperava
    const inicio = m.inicio ?? e.startTime;
    const fim = new Date(inicio.getTime() + (m.duracao ? m.duracao * 60_000 : e.endTime.getTime() - e.startTime.getTime()));
    const mudouHora = inicio.getTime() !== e.startTime.getTime();
    if (mudouHora && inicio <= agora) throw new ErroEntrada("Escolha um horário que ainda não passou");
    const nomeAntigo = e.lead.profileName?.trim() || null;
    const nome = m.nome && m.nome !== nomeAntigo ? m.nome : null;
    const daSessao = sessao?.atual.reuniao_evento_id === e.id;

    await prisma.$transaction([
      prisma.calendarEvent.update({
        where: { id: e.id },
        data: { startTime: inicio, endTime: fim, ...(mudouHora && { status: "SCHEDULED" }), ...(nome && { title: `${e.title.split(" – ")[0]} – ${nome}` }) },
      }),
      prisma.lead.update({ where: { id: leadId }, data: { ...(mudouHora && { reuniaoEm: inicio }), ...(nome && { profileName: nome }) } }),
      ...(nome && nomeAntigo ? [prisma.comContato.updateMany({ where: { leadId, nome: nomeAntigo }, data: { nome } })] : []),
      // Horário novo: a confirmação e os lembretes que já saíram para o antigo voltam a valer.
      ...(mudouHora ? [prisma.alertaEnviadoMax.deleteMany({ where: { chave: { in: [`confirmar-lead:${e.id}`, `lembrete-lead:${e.id}`, `lembrete-pedro:${e.id}`] } } })] : []),
    ]);
    if (sessao && (nome || (mudouHora && daSessao))) {
      await sessao.salvar({
        ...sessao.atual, ...(nome && { nome, pedir_nome_depois: undefined }),
        ...(mudouHora && daSessao && { horario_reuniao: inicio.toISOString(), etapa: "ligacao_marcada" as const, slots_oferecidos: [], confirmacao_pedida_em: undefined, presenca_confirmada_em: undefined }),
      });
    }
    if (mudouHora) await anotar(e.oportunidadeId, `Consultoria mudou de ${quando(e.startTime)} para ${quando(inicio)}.`);
  });
  return (await ligacaoParaCentral(id))!;
}

export async function excluirLigacao(id: string): Promise<LigacaoParaCentral> {
  const { leadId } = await abrir(id);
  await comSessao(leadId, async (sessao) => {
    const e = await abrir(id);
    await prisma.$transaction([
      prisma.calendarEvent.update({ where: { id: e.id }, data: { status: "CANCELLED" } }),
      ...(e.lead.reuniaoEm?.getTime() === e.startTime.getTime() ? [prisma.lead.update({ where: { id: leadId }, data: { reuniaoEm: null } })] : []),
    ]);
    // A etapa continua "ligacao_marcada": a conversa é do Pedro e a IA só volta a falar se o cliente pedir outro horário.
    if (sessao?.atual.reuniao_evento_id === e.id) {
      await sessao.salvar({ ...sessao.atual, etapa: "ligacao_marcada", reuniao_evento_id: undefined, horario_reuniao: undefined, slots_oferecidos: [], confirmacao_pedida_em: undefined, presenca_confirmada_em: undefined });
    }
    await anotar(e.oportunidadeId, `Consultoria de ${quando(e.startTime)} excluída da agenda.`);
  });
  return (await ligacaoParaCentral(id))!;
}
