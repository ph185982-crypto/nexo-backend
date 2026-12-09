// Lembretes 1 h antes do compromisso marcado pela Júlia: para o lead e para o Pedro (nome, empresa, faixa, link da conversa).
// • Consultoria gratuita (desde 09/12): "daqui a 1 h, às 13h, é a sua consultoria… Link pra entrar: <Meet>". Sem link
//   guardado, pede à Central de novo. Janela de 24 h fechada: template LEMBRETE_CONSULTORIA_TEMPLATE_NAME (parâmetros:
//   nome, hora, link). Marcada há menos de 70 min (a confirmação já levou o link): o lead não recebe lembrete.
// • Ligação (as marcadas antes de 09/12): "o Pedro te liga hoje às …"; template LEMBRETE_TEMPLATE_NAME (nome, hora).
// Sem template e com a janela fechada, não manda — o aviso do Pedro diz isso. Roda no cron de 10 em 10 min
// (/api/cron/lembretes) e na rotina horária. Cada lembrete sai uma vez (marca em max_alertas_enviados).
import { aplicarPersona, carregarPersona } from "./persona";
import { prisma } from "@/lib/prisma/client";
import { sendWhatsAppMessage, sendWhatsAppTemplate } from "@/lib/whatsapp/send";
import { dentroDaJanela } from "@/lib/followup/janela";
import { horaBRT } from "@/lib/agenda/slots";
import { loadSdrSession } from "../session";
import { ROTULO_FAIXA } from "./icp";
import { primeiroNome } from "./motor";
import { textoLembreteConsultoria, textoLembreteLead } from "./roteiro";
import { garantirLinkConsultoria, TITULO_CONSULTORIA } from "@/lib/agenda/reuniao";

const BASE_CRM = () => (process.env.CRM_PUBLIC_URL || "https://nexo-vendedoria.vercel.app").replace(/\/$/, "");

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

    if (!recemMarcada && (await marcar(`lembrete-lead:${e.id}`))) {
      const ultima = await prisma.whatsappMessage.findFirst({ where: { conversationId: conv.id, role: "USER" }, orderBy: { sentAt: "desc" }, select: { sentAt: true } });
      const texto = aplicarPersona(consultoria ? textoLembreteConsultoria(nome, hora, meet) : textoLembreteLead(nome, hora), await carregarPersona());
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
        `Conversa: ${BASE_CRM()}/crm/conversations?id=${conv.id}`,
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
