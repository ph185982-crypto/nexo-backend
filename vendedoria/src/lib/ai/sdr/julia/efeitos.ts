// Efeitos do roteiro da Júlia no banco/WhatsApp: passagem para o Pedro (consultoria gratuita marcada, com Meet), aviso ao
// Pedro no formato novo, pós-passagem (foto uma vez, e-mail → convite, troca de horário), tag "Prioridade" e follow-up.
import { prisma } from "@/lib/prisma/client";
import { sendWhatsAppMessage, sendWhatsAppVideo, mostrarDigitando, sendWhatsAppReaction } from "@/lib/whatsapp/send";
import { moverLeadPorTipo } from "@/lib/crm/pipeline-mover";
import { cancelFollowUpJobs } from "@/lib/queue/followup-queue";
import { emitirEventoCrm } from "@/lib/crm-externo/eventos";
import { buscarSlotsConsultoria, convidarParaConsultoria, marcarReuniao, remarcarConsultoria, slotLivre, TITULO_CONSULTORIA } from "@/lib/agenda/reuniao";
import { rotuloSlot } from "@/lib/agenda/slots";
import { dataDoToque } from "@/lib/followup/cadencia";
import { dentroDaJanela, proximoEnvio } from "@/lib/followup/janela";
import { pareceNomeDePessoa } from "../handoff-gate";
import type { SDRSession } from "../types";
import { acquireAiLock, releaseAiLock } from "@/lib/ai/conversation-lock";
import { loadSdrSession, saveSdrSession } from "../session";
import { dadosParaEventoCrm, sincronizarQualificacaoNoLead } from "../sincronizar-crm";
import { avisoCnpjDepois, avisoConfirmacao, avisoNomeDepois, avisoDaConsultoria, avisoRemarcada, avisoSemEstoque, descricaoDaAgenda, nomeDoNegocio } from "./aviso";
import { buscarReceita, negocioDaReceita } from "./cnpj-lead";
import { ehPrioridade } from "./icp";
import { nomeDaPessoa, primeiroNome, turnoPosPassagem } from "./motor";
import { juntarPreferencia, lerPreferencia, serve } from "./preferencia";
import { lerConfirmacao } from "./sinais";
import { lerQuando } from "./tom";
import { comReacao, escolherReacao, ritmo, tempoDeEscrita } from "./reacao";
import { LEGENDA_VIDEO, textoNomeDepois, linhaConsultoria, textoConviteEmail, textosConfirmacao, textosHorarioOcupado, textosSemHorario } from "./roteiro";

export interface Provedor { businessPhoneNumberId: string; accessToken: string | null; organizationId: string }
export interface LeadRef { id: string; phoneNumber: string; profileName: string | null }

/** Vídeo de depoimentos (enviado pelo dono em 25/11; arquivo em public/midia). VIDEO_DEPOIMENTOS_URL na Vercel troca;
 * VIDEO_DEPOIMENTOS_URL=desligado deixa a confirmação sem vídeo. */
export const VIDEO_DEPOIMENTOS_PADRAO = "https://nexo-vendedoria.vercel.app/midia/depoimentos-avanteza.mp4";
export const videoDepoimentos = (): string | null => {
  const v = process.env.VIDEO_DEPOIMENTOS_URL?.trim();
  if (v?.toLowerCase() === "desligado") return null;
  return v || VIDEO_DEPOIMENTOS_PADRAO;
};

/** Manda os balões e grava cada um na conversa. Falha num balão não derruba os outros. */
const esperar = (ms: number) => (ms > 0 ? new Promise<void>((r) => setTimeout(r, ms)) : Promise.resolve());

/** Reage à mensagem do lead (se `escolherReacao` achou um emoji). Nunca atrapalha a resposta. */
export async function reagir(p: Provedor, para: string, messageId: string | undefined, emoji: string | null, sandbox = false): Promise<void> {
  if (!emoji || !messageId || sandbox) return;
  if (await sendWhatsAppReaction(p.businessPhoneNumberId, para, messageId, emoji, p.accessToken ?? undefined)) console.log(`[Júlia] Reagiu com ${emoji}`);
}

export async function enviarBaloes(conversationId: string, p: Provedor, para: string, textos: string[], citar?: string, sandbox = false, digitandoDesde?: number, desistir?: () => Promise<boolean>): Promise<boolean> {
  if (sandbox) return true;
  for (let i = 0; i < textos.length; i++) {
    if (citar) {
      // respondendo ao lead: "digitando…" antes de cada balão. No 1º, desconta o que ele já viu enquanto o modelo pensava.
      await mostrarDigitando(p.businessPhoneNumberId, citar, p.accessToken ?? undefined);
      const jaDigitou = i === 0 && digitandoDesde ? Date.now() - digitandoDesde : 0;
      await esperar(Math.max(i === 0 ? 0 : 1200, tempoDeEscrita(textos[i]) - jaDigitou) * ritmo());
    } else if (i > 0) await esperar(1200 * ritmo());
    if (i === 0 && desistir && (await desistir())) return false; // o lead escreveu mais durante o "digitando…"
    try {
      const wamid = await sendWhatsAppMessage(p.businessPhoneNumberId, para, textos[i], p.accessToken ?? undefined, i === 0 ? citar : undefined);
      await prisma.whatsappMessage.create({ data: { wamid, content: textos[i], type: "TEXT", role: "ASSISTANT", sentAt: new Date(), status: "SENT", conversationId } }).catch(() => {});
    } catch (e) {
      console.error("[Júlia] Falha ao enviar balão:", e instanceof Error ? e.message : e);
    }
  }
  return true;
}

/** Guarda os dados da Receita e completa o nome da empresa, se o lead não disse. */
function comReceita(s: SDRSession, d: SDRSession["receita"] | null): SDRSession {
  if (!d) return s;
  return { ...s, receita: d, empresa: s.empresa?.trim() || negocioDaReceita(d) || s.empresa };
}

async function notificar(texto: string, p: Provedor, leadId: string, conversationId: string): Promise<void> {
  const { notificarHandoff } = await import("../agent");
  await notificarHandoff(texto, p.businessPhoneNumberId, p.accessToken ?? undefined, p.organizationId, leadId, conversationId);
}

/** Tag "Prioridade" no lead (faturamento ≥ 50 mil). */
export async function marcarPrioridade(leadId: string, organizationId: string): Promise<void> {
  let tag = await prisma.tag.findFirst({ where: { name: "Prioridade", OR: [{ organizationId }, { organizationId: null }] } });
  tag ??= await prisma.tag.create({ data: { name: "Prioridade", color: "#FF6A1F", kind: "HOT", organizationId } });
  await prisma.leadTag.upsert({ where: { leadId_tagId: { leadId, tagId: tag.id } }, create: { leadId, tagId: tag.id }, update: {} });
}

/** Follow-up do roteiro: 1º toque no dia seguinte (dentro da janela de 24 h). `ate` força o horário (resposta automática). */
export async function agendarFollowup(conversationId: string, p: Provedor, lead: LeadRef, agora: Date, ate?: Date): Promise<void> {
  const nextSendAt = ate ?? proximoEnvio(dataDoToque(1, agora, agora), agora, agora) ?? dataDoToque(1, agora, agora);
  await prisma.conversationFollowUp.upsert({
    where: { conversationId },
    update: { step: 1, status: "ACTIVE", aiMessageAt: agora, nextSendAt, leadName: lead.profileName ?? null },
    create: { conversationId, step: 1, status: "ACTIVE", aiMessageAt: agora, nextSendAt, leadName: lead.profileName ?? null, phoneNumber: lead.phoneNumber, phoneNumberId: p.businessPhoneNumberId, accessToken: p.accessToken ?? undefined },
  });
}

export async function encerrarFollowups(conversationId: string): Promise<void> {
  await prisma.conversationFollowUp.updateMany({ where: { conversationId, status: "ACTIVE" }, data: { status: "DONE" } }).catch(() => {});
  await cancelFollowUpJobs(conversationId).catch(() => {});
}

/**
 * Passagem para o Pedro: marca a consultoria gratuita (CalendarEvent "Consultoria Avanteza – [nome]", Meet pelo Google da
 * Central), confirma ao lead com o link, quem atende, o convite por e-mail e o vídeo, liga humanTakeover SEMPRE,
 * move para Reunião e avisa o Pedro. Devolve a sessão final, ou null se o
 * horário acabou de ser ocupado (aí já reofereceu outros horários ao lead).
 */
export async function efetivarPassagem(a: {
  conversationId: string; sessao: SDRSession; slotIso: string | null; lead: LeadRef; provedor: Provedor; citar?: string; sandbox?: boolean; agora?: Date;
}): Promise<SDRSession | null> {
  const { conversationId, lead, provedor: p } = a;
  const agora = a.agora ?? new Date();
  let s = { ...a.sessao };
  const nome = primeiroNome(s, lead.profileName);
  const inicio = a.slotIso ? new Date(a.slotIso) : null;
  s.horario_escolhido = undefined;
  // Receita em paralelo com a marcação: a confirmação ao lead não espera por ela.
  const receita = s.cnpj_numero && !s.receita ? buscarReceita(s.cnpj_numero).catch(() => null) : null;

  // Outro lead pegou o horário entre a oferta e a escolha: reoferece.
  if (inicio && !(await slotLivre(p.organizationId, inicio))) {
    const novos = await buscarSlotsConsultoria(p.organizationId, agora).catch(() => []);
    if (novos.length) {
      await enviarBaloes(conversationId, p, lead.phoneNumber, textosHorarioOcupado(novos[0].label, novos[1]?.label ?? null), a.citar, a.sandbox);
      s = { ...s, slots_oferecidos: novos.map((x) => x.iso), ultima_pergunta: "horario", horario_reuniao: undefined };
      await saveSdrSession(conversationId, s).catch(() => {});
      return null;
    }
  }

  // Reivindica a passagem (só uma execução leva) e tira a IA da conversa ANTES de qualquer envio.
  const claim = await prisma.lead.updateMany({ where: { id: lead.id, status: { notIn: ["ESCALATED", "BLOCKED"] } }, data: { status: "ESCALATED", lastActivityAt: agora } }).catch(() => ({ count: 0 }));
  if (claim.count === 0) return s;
  await prisma.whatsappConversation.update({ where: { id: conversationId }, data: { humanTakeover: true, aiLockUntil: null } }).catch((e) => console.error("[Júlia] Falha ao ligar humanTakeover:", e));

  let rotulo: string | null = null;
  let meet: string | null = null;
  if (inicio) {
    try {
      const email = s.email_convite ?? (await prisma.lead.findUnique({ where: { id: lead.id }, select: { email: true } }).catch(() => null))?.email ?? null;
      const r = await marcarReuniao({
        organizationId: p.organizationId, leadId: lead.id, inicio, nome: nomeDaPessoa(s, lead.profileName) ?? nomeDoNegocio(s, lead.profileName) ?? `+${lead.phoneNumber}`,
        empresa: s.empresa, telefone: lead.phoneNumber, resumo: descricaoDaAgenda(lead, s), consultoria: true, email,
      });
      s.reuniao_evento_id = r.eventoId;
      meet = r.meetLink ?? null;
      rotulo = rotuloSlot(inicio, agora);
      await prisma.lead.update({ where: { id: lead.id }, data: { reuniaoEm: inicio } }).catch(() => {});
    } catch (e) {
      console.error("[Júlia] Falha ao marcar a ligação:", e);
    }
  }
  s = { ...s, status: "handoff_enviado", etapa: "ligacao_marcada", horario_reuniao: inicio?.toISOString(),
    // perguntou o nome e marcou sem resposta: se ele chegar depois, ainda entra no agendamento
    ultima_pergunta: s.nome_pedido_em && !nomeDaPessoa(s, lead.profileName) ? "nome" : undefined };
  await saveSdrSession(conversationId, s).catch(() => {});

  // Lead: confirmação com link + quem atende + convite por e-mail + vídeo (ou, sem horário, o Pedro combina direto).
  const video = videoDepoimentos();
  if (rotulo) {
    await enviarBaloes(conversationId, p, lead.phoneNumber, textosConfirmacao(rotulo, meet), a.citar, a.sandbox);
    if (video && !a.sandbox) {
      await sendWhatsAppVideo(p.businessPhoneNumberId, lead.phoneNumber, video, LEGENDA_VIDEO, p.accessToken ?? undefined).catch((e) => console.error("[Júlia] Vídeo de depoimentos não saiu:", e));
      await prisma.whatsappMessage.create({ data: { content: "[Vídeo de depoimentos]", type: "VIDEO", role: "ASSISTANT", sentAt: new Date(), status: "SENT", conversationId, mediaUrl: video } }).catch(() => {});
    }
  } else {
    await enviarBaloes(conversationId, p, lead.phoneNumber, textosSemHorario(nome), a.citar, a.sandbox);
  }

  if (receita) {
    s = comReceita(s, await receita);
    await saveSdrSession(conversationId, s).catch(() => {});
  }

  // CRM: "Ligação marcada", compromisso, atividade; follow-ups param.
  await moverLeadPorTipo(lead.id, p.organizationId, "ESCALATED", rotulo ? `Consultoria gratuita marcada pela Júlia: ${rotulo}` : "Respondeu tudo — Pedro combina o horário", "QUALIFICADO", { dadosCrm: dadosParaEventoCrm(s) });
  if (inicio && rotulo) await emitirEventoCrm({ tipo: "reuniao.agendada", leadId: lead.id, reuniaoEm: inicio.toISOString(), dados: dadosParaEventoCrm(s) });
  await prisma.leadActivity.create({ data: { leadId: lead.id, type: "STATUS_CHANGE", description: rotulo ? `Consultoria gratuita marcada com o Pedro: ${rotulo}${meet ? ` (${meet})` : ""}` : "Passado ao Pedro (sem horário livre na agenda)", createdBy: "AI_AGENT" } }).catch(() => {});
  await encerrarFollowups(conversationId);
  await sincronizarQualificacaoNoLead(lead.id, s).catch(() => {});
  if (ehPrioridade(s)) await marcarPrioridade(lead.id, p.organizationId).catch(() => {});

  // Pedro: resumo e mensagem pronta, cada um num balão (WhatsApp com a janela aberta; senão fica pendente + push + CRM).
  if (!a.sandbox) {
    const l = await prisma.lead.findUnique({ where: { id: lead.id }, select: { adHeadline: true, adSourceId: true } }).catch(() => null);
    await notificar(avisoDaConsultoria({ ...lead, ...(l ?? {}), conversationId }, s, rotulo ? inicio : null, meet), p, lead.id, conversationId);
  }
  console.log(`[Júlia] Passagem feita | lead=${lead.id} | consultoria=${rotulo ?? "a combinar"} | meet=${meet ? "sim" : "não"}`);
  return s;
}

/**
 * Depois da passagem: só responde foto (uma vez), e-mail (convite do Google Agenda), a confirmação da consultoria (1/2) e
 * troca de horário. Fora isso, a conversa é do Pedro e a IA fica em silêncio.
 */
/**
 * O Pedro (ou o time) já está falando com o cliente: a conversa é dele e a IA não manda nada (dono, 30/12: ele combinava o
 * horário por áudio e a IA ofereceu outras datas no meio; depois ainda pediu confirmação). O que uma pessoa manda, pelo
 * painel ou pelo aplicativo, é gravado com o id da Meta ("wamid…"); o que a IA manda ganha id próprio. Vale enquanto a
 * última mensagem nossa for de uma pessoa, por 24 h depois de ela falar e, nos envios automáticos, `desde` a marcação.
 * Chave devolvida para "IA" na tela (mesma regra de `quemAtende`): a IA volta a atender.
 */
export async function pessoaNaConversa(conversationId: string, agora: Date = new Date(), desde?: Date): Promise<boolean> {
  const c = await prisma.whatsappConversation.findUnique({ where: { id: conversationId }, select: { humanTakeover: true, lead: { select: { status: true } } } }).catch(() => null);
  if (c && !c.humanTakeover && c.lead?.status !== "ESCALATED") return false;
  const limite = Math.min(agora.getTime() - 24 * 3_600_000, desde?.getTime() ?? Infinity);
  const [ultima, dePessoa] = await Promise.all([{}, { id: { startsWith: "wamid" } }].map((x) => prisma.whatsappMessage.findFirst({
    where: { conversationId, role: "ASSISTANT", ...x }, orderBy: { sentAt: "desc" }, select: { id: true, sentAt: true },
  })));
  return Boolean(dePessoa && (ultima?.id === dePessoa.id || dePessoa.sentAt.getTime() > limite));
}

export async function tratarPosPassagem(a: {
  conversationId: string; sessao: SDRSession; mensagem: string; lead: LeadRef; provedor: Provedor; citar?: string; sandbox?: boolean;
}): Promise<void> {
  const { conversationId, lead, provedor: p } = a;
  const pedidoEm = a.sessao.confirmacao_pedida_em ? new Date(a.sessao.confirmacao_pedida_em) : null;
  // o Pedro já escreveu depois do pedido de confirmação: "sim" pode ser resposta a ele, só "1" e "2" valem
  const faleiDepois = pedidoEm ? (await prisma.whatsappMessage.count({ where: { conversationId, role: "ASSISTANT", sentAt: { gt: new Date(pedidoEm.getTime() + 5000) } } }).catch(() => 1)) > 0 : false;
  const querTrocar = pedidoEm !== null && lerConfirmacao(a.mensagem, faleiDepois) === "trocar";
  const precisaAgenda = querTrocar || a.sessao.etapa === "remarcando" || /hor|remarc|reagend|outro dia|n[aã]o (vou )?(consigo|posso|d[aá])|adiar|mudar|trocar/i.test(a.mensagem);
  // Os horários oferecidos seguem a data que ele pediu ("semana que vem" recebia "hoje às 16h", 29/12).
  const agora = new Date(), remarcando = a.sessao.etapa === "remarcando";
  const quando = lerQuando(a.mensagem, agora), dita = lerPreferencia(a.mensagem, agora);
  const preferencia = juntarPreferencia(remarcando && !quando ? a.sessao.preferencia_agenda : undefined, dita);
  const apos = quando?.apos ?? (remarcando && !dita?.data && a.sessao.disponivel_apos ? new Date(a.sessao.disponivel_apos) : null);
  const slots = precisaAgenda ? await buscarSlotsConsultoria(p.organizationId, agora, a.sessao.horario_reuniao ? [a.sessao.horario_reuniao] : [], apos, preferencia).catch(() => []) : [];
  const pedroNaConversa = await pessoaNaConversa(conversationId, agora);
  // Com o Pedro na conversa a IA guarda o que chegou e avisa o Pedro, mas não escreve nem reage.
  const falar = async (textos: string[]) => { if (!pedroNaConversa) await enviarBaloes(conversationId, p, lead.phoneNumber, textos, a.citar, a.sandbox); };
  const out = turnoPosPassagem({
    sessao: a.sessao, mensagem: a.mensagem, slotsLivres: slots, faleiDepois, quando: quando?.frase, pediuData: Boolean(quando || dita),
    pedroNaConversa,
    semVaga: dita !== null && slots.length > 0 && !serve(slots[0].iso, preferencia),
  });
  if (out.acao === "oferecer_novos_horarios") out.sessao = { ...out.sessao, disponivel_apos: apos?.toISOString() ?? "", preferencia_agenda: preferencia };
  const leadAviso = { ...lead, conversationId };

  // Reação: confirmou, mandou o que faltava ou uma foto → 👍; agradeceu e a IA não tem o que dizer → ❤️, uma vez.
  const marco = ["confirmou", "convite_email", "cnpj_depois", "nome_depois"].includes(out.acao) ? "recebido" as const : null;
  const emoji = pedroNaConversa ? null : marco || out.acao === "silencio" ? escolherReacao({ mensagem: a.mensagem, marco, sessao: a.sessao }) : null;
  if (out.acao === "silencio") {
    if (!emoji || a.sessao.ultima_reacao === emoji) return;
    await saveSdrSession(conversationId, comReacao(out.sessao, emoji)).catch(() => {});
    await reagir(p, lead.phoneNumber, a.citar, emoji, a.sandbox);
    return;
  }
  if (emoji) {
    out.sessao = comReacao(out.sessao, emoji);
    await reagir(p, lead.phoneNumber, a.citar, emoji, a.sandbox);
  }
  if (out.acao === "avisar_sem_estoque") {
    await saveSdrSession(conversationId, out.sessao).catch(() => {});
    if (!a.sandbox) await notificar(avisoSemEstoque(leadAviso, a.sessao, a.mensagem), p, lead.id, conversationId);
    return;
  }
  if (out.acao === "convite_email") {
    const email = out.email!;
    await prisma.lead.update({ where: { id: lead.id }, data: { email } }).catch(() => {});
    const enviado = a.sandbox ? true : await convidarParaConsultoria(a.sessao.reuniao_evento_id!, email).catch(() => false);
    await falar([textoConviteEmail(email, enviado)]);
    await saveSdrSession(conversationId, out.sessao).catch(() => {});
    return;
  }
  if (out.acao === "cnpj_depois") {
    await falar(out.mensagens);
    const s = comReceita(out.sessao, await buscarReceita(out.sessao.cnpj_numero!).catch(() => null));
    await saveSdrSession(conversationId, s).catch(() => {});
    await sincronizarQualificacaoNoLead(lead.id, s).catch(() => {});
    if (!a.sandbox) await notificar(avisoCnpjDepois(lead, s), p, lead.id, conversationId);
    return;
  }
  if (out.acao === "nome_depois") {
    const s = out.sessao;
    await saveSdrSession(conversationId, s).catch(() => {});
    await falar(out.mensagens);
    await sincronizarQualificacaoNoLead(lead.id, s).catch(() => {}); // grava o nome no lead
    const e = s.reuniao_evento_id ? await prisma.calendarEvent.findFirst({ where: { id: s.reuniao_evento_id, leadId: lead.id }, select: { id: true } }).catch(() => null) : null;
    if (e) await prisma.calendarEvent.update({ where: { id: e.id }, data: { title: `${TITULO_CONSULTORIA} – ${s.nome}` } }).catch((x) => console.error("[Júlia] Nome não entrou no compromisso:", x));
    if (!a.sandbox) await notificar(avisoNomeDepois(lead, s), p, lead.id, conversationId);
    return;
  }
  if (out.acao === "recebi_foto") {
    // várias fotos chegam juntas (um webhook por foto): só a primeira execução responde
    try { await prisma.alertaEnviadoMax.create({ data: { chave: `julia-recebi-foto:${conversationId}` } }); } catch { return; }
    await falar(out.mensagens);
    await saveSdrSession(conversationId, out.sessao).catch(() => {});
    return;
  }
  if (out.acao === "confirmou" || out.acao === "trocar_sem_horario" || out.acao === "oferecer_novos_horarios") {
    await saveSdrSession(conversationId, out.sessao).catch(() => {});
    await falar(out.mensagens);
    if (!a.sandbox && (out.acao !== "oferecer_novos_horarios" || querTrocar)) {
      await notificar(avisoConfirmacao(leadAviso, a.sessao, out.acao === "confirmou" ? "confirmou" : pedroNaConversa ? "com_voce" : out.acao === "trocar_sem_horario" ? "sem_horario" : "ofereci"), p, lead.id, conversationId);
    }
    return;
  }
  // remarcar
  const inicio = new Date(out.slotEscolhido!);
  if (!(await slotLivre(p.organizationId, inicio, a.sessao.reuniao_evento_id))) {
    const novos = await buscarSlotsConsultoria(p.organizationId, new Date(), a.sessao.horario_reuniao ? [a.sessao.horario_reuniao] : []).catch(() => []);
    if (novos.length) {
      await falar(textosHorarioOcupado(novos[0].label, novos[1]?.label ?? null));
      await saveSdrSession(conversationId, { ...a.sessao, slots_oferecidos: novos.map((x) => x.iso), etapa: "remarcando" }).catch(() => {});
    }
    return;
  }
  const nomeCompleto = (a.sessao.nome || lead.profileName || lead.phoneNumber).trim();
  const r = await remarcarConsultoria({
    organizationId: p.organizationId, leadId: lead.id, inicio, nome: nomeCompleto, empresa: a.sessao.empresa, telefone: lead.phoneNumber,
    resumo: descricaoDaAgenda(lead, out.sessao), eventoAnteriorId: a.sessao.reuniao_evento_id, email: a.sessao.email_convite ?? null,
  }).catch((e) => { console.error("[Júlia] Falha ao remarcar:", e); return null; });
  const rotulo = rotuloSlot(inicio);
  const s: SDRSession = { ...out.sessao, reuniao_evento_id: r?.eventoId ?? a.sessao.reuniao_evento_id, horario_reuniao: inicio.toISOString(), etapa: "ligacao_marcada", confirmacao_pedida_em: undefined, presenca_confirmada_em: undefined };
  await saveSdrSession(conversationId, s).catch(() => {});
  await prisma.lead.update({ where: { id: lead.id }, data: { reuniaoEm: inicio } }).catch(() => {});
  await falar([linhaConsultoria(rotulo, r?.meetLink ?? null)]);
  if (r) await emitirEventoCrm({ tipo: "reuniao.agendada", leadId: lead.id, reuniaoEm: inicio.toISOString(), dados: dadosParaEventoCrm(s) });
  if (!a.sandbox) await notificar(avisoRemarcada(leadAviso, s, inicio, r?.meetLink ?? null), p, lead.id, conversationId);
}

/** Consultoria marcada sem o nome da pessoa (`pedir_nome_depois`): pergunta uma vez, só com a janela de 24 h aberta. */
export async function pedirNomesPendentes(agora: Date = new Date()): Promise<number> {
  const convs = await prisma.whatsappConversation.findMany({
    where: { sessaoProspeccao: { path: ["sdr", "pedir_nome_depois"], equals: true } },
    select: { id: true, lead: { select: { phoneNumber: true, status: true } }, provider: { select: { businessPhoneNumberId: true, accessToken: true, organizationId: true } } },
    take: 10,
  });
  let n = 0;
  for (const c of convs) {
    if (!c.lead || !c.provider || !(await acquireAiLock(c.id))) continue;
    try {
      const s = await loadSdrSession(c.id);
      if (!s.pedir_nome_depois) continue;
      const inicio = s.horario_reuniao ? new Date(s.horario_reuniao) : null;
      const ultima = await prisma.whatsappMessage.findFirst({ where: { conversationId: c.id, role: "USER" }, orderBy: { sentAt: "desc" }, select: { sentAt: true } });
      const cabe = c.lead.status !== "BLOCKED" && s.etapa === "ligacao_marcada" && !pareceNomeDePessoa(s.nome) && inicio !== null && inicio > agora && dentroDaJanela(ultima?.sentAt ?? null, agora) && !(await pessoaNaConversa(c.id, agora));
      // baixa o pedido ANTES de enviar: nunca pergunta duas vezes
      await saveSdrSession(c.id, { ...s, pedir_nome_depois: undefined, ...(cabe ? { ultima_pergunta: "nome" as const, nome_pedido_em: agora.toISOString() } : {}) });
      if (!cabe) continue;
      await enviarBaloes(c.id, c.provider, c.lead.phoneNumber, [textoNomeDepois(rotuloSlot(inicio, agora))]);
      n++;
    } catch (e) {
      console.error(`[Júlia] Falha ao perguntar o nome | conv=${c.id}:`, e instanceof Error ? e.message : e);
    } finally {
      await releaseAiLock(c.id);
    }
  }
  return n;
}

export const ESPERA_CNPJ_MIN = 15;

/**
 * Escolheu o horário e não respondeu ao pedido do nome ou do CNPJ: confirma a consultoria sem ele (nenhum lead fica sem reunião por
 * causa do número). Roda no cron de 10 em 10 min; perto do horário escolhido, espera só 5 min.
 */
export async function confirmarSemCnpj(agora: Date = new Date()): Promise<number> {
  const convs = await prisma.whatsappConversation.findMany({
    where: { humanTakeover: false, OR: ["cnpj_numero", "nome"].map((equals) => ({ sessaoProspeccao: { path: ["sdr", "ultima_pergunta"], equals } })) },
    select: { id: true, lead: { select: { id: true, phoneNumber: true, profileName: true, status: true } }, provider: { select: { businessPhoneNumberId: true, accessToken: true, organizationId: true } } },
    take: 20,
  });
  let n = 0;
  for (const c of convs) {
    if (!c.lead || !c.provider || ["ESCALATED", "BLOCKED"].includes(c.lead.status)) continue;
    if (!(await acquireAiLock(c.id))) continue;
    try {
      const s = await loadSdrSession(c.id); // de novo, já com a trava: o lead pode ter acabado de responder
      const pedidoEm = s.ultima_pergunta === "cnpj_numero" ? s.cnpj_pedido_em : s.ultima_pergunta === "nome" ? s.nome_pedido_em : undefined;
      if (!s.horario_escolhido || !pedidoEm) continue;
      const espera = (agora.getTime() - new Date(pedidoEm).getTime()) / 60_000;
      const falta = (new Date(s.horario_escolhido).getTime() - agora.getTime()) / 60_000;
      if (espera < (falta < 60 ? 5 : ESPERA_CNPJ_MIN)) continue;
      const slotIso = falta > 0 ? s.horario_escolhido : null;
      const { id, phoneNumber, profileName } = c.lead;
      await efetivarPassagem({ conversationId: c.id, sessao: { ...s, ultima_pergunta: undefined }, slotIso, lead: { id, phoneNumber, profileName }, provedor: c.provider, agora });
      n++;
    } catch (e) {
      console.error(`[Júlia] Falha ao confirmar sem CNPJ | conv=${c.id}:`, e instanceof Error ? e.message : e);
    } finally {
      await releaseAiLock(c.id);
    }
  }
  return n;
}
