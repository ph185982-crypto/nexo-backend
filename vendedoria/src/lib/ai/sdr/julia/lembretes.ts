// Lembretes 1 h antes do compromisso marcado pela Júlia: para o lead e para o Pedro (nome, empresa, faixa, link da conversa).
// • Consultoria gratuita (desde 09/12): "daqui a 1 h, às 13h, é a sua consultoria… Link pra entrar: <Meet>". Sem link
//   guardado, pede à Central de novo. Janela de 24 h fechada: template LEMBRETE_CONSULTORIA_TEMPLATE_NAME (parâmetros:
//   nome, hora, link). Marcada há menos de 70 min (a confirmação já levou o link): o lead não recebe lembrete.
// • Ligação (as marcadas antes de 09/12): "o Pedro te liga hoje às …"; template LEMBRETE_TEMPLATE_NAME (nome, hora).
// Sem template e com a janela fechada, não manda — o aviso do Pedro diz isso. Roda no cron de 10 em 10 min
// (/api/cron/lembretes) e na rotina horária. Cada lembrete sai uma vez (marca em max_alertas_enviados).
import { prisma } from "@/lib/prisma/client";
import { sendWhatsAppMessage, sendWhatsAppTemplate } from "@/lib/whatsapp/send";
import { dentroDaJanela, fimDaJanela, MARGEM_MS } from "@/lib/followup/janela";
import { deBRT, horaBRT, partesBRT, rotuloSlot } from "@/lib/agenda/slots";
import { acquireAiLock, releaseAiLock } from "@/lib/ai/conversation-lock";
import { loadSdrSession, saveSdrSession } from "../session";
import { linkDaConversa } from "./aviso";
import { pessoaNaConversa } from "./efeitos";
import { ROTULO_FAIXA } from "./icp";
import { primeiroNome } from "./motor";
import { textoConfirmarPresenca, textoLembreteConsultoria, textoLembreteLead } from "./roteiro";
import { garantirLinkConsultoria, TITULO_CONSULTORIA } from "@/lib/agenda/reuniao";

async function marcar(chave: string): Promise<boolean> {
  try { await prisma.alertaEnviadoMax.create({ data: { chave } }); return true; } catch { return false; }
}

export async function enviarLembretesLigacao(agora: Date = new Date()): Promise<{ lead: number; pedro: number }> {
  const eventos = await prisma.calendarEvent.findMany({
    where: {
      status: "SCHEDULED", leadId: { not: null }, OR: [{ title: { startsWith: "Ligação Avanteza" } }, { title: { startsWith: TITULO_CONSULTORIA } }],
      startTime: { gt: agora, lte: new Date(agora.getTime() + 65 * 60_000) },
    },
    select: { id: true, title: true, startTime: true, createdAt: true, googleMeetLink: true, leadId: true, lead: { select: { id: true, phoneNumber: true, profileName: true, empresa: true } } },
    take: 20,
  });
  let nLead = 0, nPedro = 0;
  for (const e of eventos) {
    if (!e.lead) continue;
    const conv = await prisma.whatsappConversation.findFirst({
      where: { leadId: e.lead.id }, orderBy: { lastMessageAt: "desc" },
      select: { id: true, provider: { select: { businessPhoneNumberId: true, accessToken: true } } },
    });
    if (!conv?.provider) continue;
    const s = await loadSdrSession(conv.id).catch(() => null);
    const nome = s ? primeiroNome(s, e.lead.profileName) : null;
    const hora = horaBRT(e.startTime);
    const token = conv.provider.accessToken ?? undefined;
    const consultoria = e.title.startsWith(TITULO_CONSULTORIA);
    const meet = consultoria ? (e.googleMeetLink ?? (await garantirLinkConsultoria(e.id).catch(() => null))) : null;
    const recemMarcada = consultoria && e.startTime.getTime() - e.createdAt.getTime() < 70 * 60_000;
    let avisoLead: string | null = null;

    // Pedro na conversa (falou depois de marcar): a IA não manda o lembrete; o aviso de 1 h lembra que é com ele.
    const comPedro = await pessoaNaConversa(conv.id, agora, e.createdAt);
    if (comPedro) avisoLead = "✋ Você está nessa conversa, então a IA não mandou lembrete ao cliente. Se precisar, mande o link você.";
    else if (!recemMarcada && (await marcar(`lembrete-lead:${e.id}`))) {
      const ultima = await prisma.whatsappMessage.findFirst({ where: { conversationId: conv.id, role: "USER" }, orderBy: { sentAt: "desc" }, select: { sentAt: true } });
      const texto = consultoria ? textoLembreteConsultoria(nome, hora, meet) : textoLembreteLead(nome, hora);
      const template = (consultoria ? process.env.LEMBRETE_CONSULTORIA_TEMPLATE_NAME : process.env.LEMBRETE_TEMPLATE_NAME)?.trim();
      try {
        if (dentroDaJanela(ultima?.sentAt ?? null, agora)) {
          const wamid = await sendWhatsAppMessage(conv.provider.businessPhoneNumberId, e.lead.phoneNumber, texto, token);
          await prisma.whatsappMessage.create({ data: { wamid, content: texto, type: "TEXT", role: "ASSISTANT", sentAt: agora, status: "SENT", conversationId: conv.id } }).catch(() => {});
          nLead++;
        } else if (template && (!consultoria || meet)) {
          const params = [{ type: "text", text: nome ?? "tudo bem" }, { type: "text", text: hora }, ...(consultoria ? [{ type: "text", text: meet! }] : [])];
          const wamid = await sendWhatsAppTemplate(conv.provider.businessPhoneNumberId, e.lead.phoneNumber, template, process.env.LEMBRETE_TEMPLATE_LANG?.trim() || "pt_BR", [{ type: "body", parameters: params }], token);
          await prisma.whatsappMessage.create({ data: { wamid, content: `📤 Lembrete (template) — ${texto}`, type: "TEXT", role: "ASSISTANT", sentAt: agora, status: "SENT", conversationId: conv.id } }).catch(() => {});
          nLead++;
        } else {
          avisoLead = "⚠️ O lembrete NÃO saiu para o lead (janela de 24 h fechada e sem modelo de mensagem aprovado): mande o link você.";
          console.warn(`[Júlia] Lembrete do lead não saiu: janela de 24 h fechada e sem template | lead=${e.lead.id}`);
        }
      } catch (err) {
        avisoLead = "⚠️ O lembrete para o lead falhou no WhatsApp: mande o link você.";
        console.error("[Júlia] Lembrete do lead falhou:", err instanceof Error ? err.message : err);
      }
    }

    if (await marcar(`lembrete-pedro:${e.id}`)) {
      const faixa = s?.faixa_faturamento !== undefined ? ROTULO_FAIXA[s.faixa_faturamento] : "faixa não informada";
      const oque = consultoria ? "consultoria gratuita" : "ligação";
      const texto = [
        `⏰ Daqui a 1 h (${hora}): ${oque} com ${(s?.nome || e.lead.profileName || "lead").trim()} – ${e.lead.empresa || s?.empresa || "empresa não informada"} (${faixa})`,
        ...(consultoria ? [`Meet: ${meet ?? "sem link (crie no Google Agenda e mande ao lead)"}`] : []),
        `WhatsApp: +${e.lead.phoneNumber}`,
        ...(consultoria && s?.presenca_confirmada_em ? ["✅ Presença confirmada"] : consultoria && s?.confirmacao_pedida_em ? ["❔ Ainda não respondeu à confirmação"] : []),
        `Conversa: ${linkDaConversa(conv.id)}`,
        ...(avisoLead ? [avisoLead] : []),
      ].join("\n");
      const { entregarAvisoAoDono } = await import("@/lib/whatsapp/aviso-dono");
      await entregarAvisoAoDono(null, texto, conv.provider.businessPhoneNumberId, token).catch(() => null);
      const { sendPushToAll } = await import("@/lib/push/notificar");
      await sendPushToAll({ title: `⏰ ${consultoria ? "Consultoria" : "Ligação"} às ${hora}`, body: texto.split("\n")[0].slice(0, 180), url: `/crm/conversations?id=${conv.id}`, tag: `lembrete-${e.id}` }).catch(() => {});
      nPedro++;
    }
  }
  return { lead: nLead, pedro: nPedro };
}

// ── Confirmação de presença ("responde 1 pra confirmar ou 2 pra trocar"), na voz do Pedro ──────────────────────────
/** Só consultorias marcadas a partir de 28/12/2026: quem já estava marcado antes não recebe a pergunta. */
export const CONFIRMACAO_DESDE = deBRT(2026, 12, 28, 0);
const MIN = 60_000, HORA = 60 * MIN;

/**
 * Quando pedir a confirmação: às 8h do dia (consultoria antes das 10h: às 18h da véspera) ou antes, se a janela de 24 h
 * do WhatsApp fechar até lá (último momento entre 8h e 20h em que ainda dá). null = não pede (acabou de marcar).
 */
export function momentoDaConfirmacao(inicio: Date, criadaEm: Date, ultimaDoLead: Date | null): Date | null {
  const fim = fimDaJanela(ultimaDoLead);
  if (!fim) return null;
  const p = partesBRT(inicio);
  let quando = p.hora >= 10 ? deBRT(p.ano, p.mes, p.dia, 8) : deBRT(p.ano, p.mes, p.dia - 1, 18);
  const limite = new Date(fim.getTime() - MARGEM_MS - 15 * MIN); // folga do cron, que roda de 10 em 10 min
  if (quando > limite) {
    const l = partesBRT(limite);
    quando = l.hora >= 20 ? deBRT(l.ano, l.mes, l.dia, 19, 45) : l.hora < 8 ? deBRT(l.ano, l.mes, l.dia - 1, 19, 45) : limite;
  }
  return quando.getTime() < criadaEm.getTime() + 3 * HORA ? null : quando;
}

export async function pedirConfirmacoes(agora: Date = new Date()): Promise<number> {
  const hora = partesBRT(agora).hora;
  if (hora < 8 || hora >= 20) return 0;
  const eventos = await prisma.calendarEvent.findMany({
    where: { status: "SCHEDULED", leadId: { not: null }, title: { startsWith: TITULO_CONSULTORIA }, createdAt: { gte: CONFIRMACAO_DESDE }, startTime: { gt: new Date(agora.getTime() + 90 * MIN), lte: new Date(agora.getTime() + 20 * 24 * HORA) } },
    select: { id: true, startTime: true, createdAt: true, lead: { select: { id: true, phoneNumber: true, profileName: true, status: true } } },
    orderBy: { startTime: "asc" }, take: 60,
  });
  const jaFeitos = new Set((await prisma.alertaEnviadoMax.findMany({ where: { chave: { in: eventos.map((e) => `confirmar-lead:${e.id}`) } }, select: { chave: true } })).map((x) => x.chave));
  let n = 0;
  for (const e of eventos) {
    if (!e.lead || e.lead.status === "BLOCKED" || jaFeitos.has(`confirmar-lead:${e.id}`)) continue;
    const conv = await prisma.whatsappConversation.findFirst({ where: { leadId: e.lead.id }, orderBy: { lastMessageAt: "desc" }, select: { id: true, provider: { select: { businessPhoneNumberId: true, accessToken: true } } } });
    if (!conv?.provider) continue;
    const ultima = await prisma.whatsappMessage.findFirst({ where: { conversationId: conv.id, role: "USER" }, orderBy: { sentAt: "desc" }, select: { sentAt: true } });
    const quando = momentoDaConfirmacao(e.startTime, e.createdAt, ultima?.sentAt ?? null);
    if (!quando || agora < quando || !dentroDaJanela(ultima?.sentAt ?? null, agora)) continue;
    if (await pessoaNaConversa(conv.id, agora, e.createdAt)) continue; // o Pedro já fala com ele: nada automático
    if (!(await acquireAiLock(conv.id))) continue;
    try {
      const s = await loadSdrSession(conv.id);
      // só a consultoria que a IA marcou e que continua valendo (não está no meio de uma troca)
      if (s.reuniao_evento_id !== e.id || s.etapa !== "ligacao_marcada" || !(await marcar(`confirmar-lead:${e.id}`))) continue;
      const jaFalou = (await prisma.whatsappMessage.count({ where: { conversationId: conv.id, role: "ASSISTANT", content: { contains: "é o Pedro", mode: "insensitive" }, sentAt: { gte: e.createdAt } } })) > 0;
      const texto = textoConfirmarPresenca(primeiroNome(s, e.lead.profileName), rotuloSlot(e.startTime, agora), jaFalou);
      const wamid = await sendWhatsAppMessage(conv.provider.businessPhoneNumberId, e.lead.phoneNumber, texto, conv.provider.accessToken ?? undefined);
      await saveSdrSession(conv.id, { ...s, confirmacao_pedida_em: new Date().toISOString() });
      await prisma.whatsappMessage.create({ data: { wamid, content: texto, type: "TEXT", role: "ASSISTANT", sentAt: new Date(), status: "SENT", conversationId: conv.id } }).catch(() => {});
      n++;
    } catch (err) {
      console.error(`[SDR] Pedido de confirmação falhou | lead=${e.lead.id}:`, err instanceof Error ? err.message : err);
    } finally {
      await releaseAiLock(conv.id);
    }
  }
  return n;
}
