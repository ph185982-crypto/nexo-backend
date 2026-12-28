// Follow-up do roteiro da Júlia: 1º toque no dia seguinte e 2º no 3º dia. Nada para quem já foi passado ao Pedro.
// A retomada única da resposta automática também sai por aqui.
// Funil único (09/12/2026): o 1º toque leva o lead para "2ª tentativa" e o 2º para "3ª tentativa" (só quem ainda está
// numa etapa de tentativa — quem já respondeu fica em Qualificação). 24 h depois do 2º toque sem resposta, o passo 3
// (sem mensagem) leva para "Perdido": motivo "Sem resposta" (nunca respondeu) ou "Parou de responder" (sumiu no meio
// da qualificação).
import { prisma } from "@/lib/prisma/client";
import { sendWhatsAppMessage, sendWhatsAppTemplate } from "@/lib/whatsapp/send";
import { planejarEnvio } from "@/lib/followup/janela";
import { dataDoToque } from "@/lib/followup/cadencia";
import { buscarSlotsConsultoria } from "@/lib/agenda/reuniao";
import { moverLeadPorTipo } from "@/lib/crm/pipeline-mover";
import { MOTIVO } from "@/lib/crm/motivos";
import { emTentativa, etapaDaColuna, tentativaDoFollowup } from "@/lib/crm/funil-unico";
import type { SDRSession } from "../types";
import { saveSdrSession } from "../session";
import { proximaPergunta } from "./icp";
import { planoFollowup, primeiroNome } from "./motor";
import { disponivelAposNaConversa } from "./tom";

export interface ItemFollowup {
  id: string; conversationId: string; step: number; leadName: string | null; phoneNumber: string; phoneNumberId: string; accessToken: string | null; aiMessageAt: Date;
}

export async function followupJulia(fu: ItemFollowup, sessao: SDRSession, ultimaDoCliente: Date | null, token: string | undefined, agora: Date = new Date()): Promise<"enviado" | "encerrado"> {
  const conv = await prisma.whatsappConversation.findUnique({
    where: { id: fu.conversationId },
    select: { leadId: true, lead: { select: { profileName: true } }, provider: { select: { organizationId: true } } },
  });
  if (!conv) {
    await prisma.conversationFollowUp.update({ where: { id: fu.id }, data: { status: "DONE" } }).catch(() => {});
    return "encerrado";
  }
  const comHorarios = proximaPergunta(sessao) === null && fu.step <= 1 && !sessao.auto_resposta;
  const ultimas = comHorarios ? await prisma.whatsappMessage.findMany({ where: { conversationId: fu.conversationId }, orderBy: { sentAt: "desc" }, take: 40, select: { role: true, content: true, sentAt: true } }).catch(() => []) : [];
  const slots = comHorarios ? await buscarSlotsConsultoria(conv.provider.organizationId, agora, [], disponivelAposNaConversa(ultimas.reverse()), sessao.preferencia_agenda).catch(() => []) : [];
  const plano = planoFollowup(sessao, fu.step, slots, conv.lead?.profileName ?? fu.leadName);
  if (plano.acao === "pular") {
    await prisma.conversationFollowUp.update({ where: { id: fu.id }, data: { status: "DONE" } }).catch(() => {});
    return "encerrado";
  }

  // Passo 3 (24 h depois da 3ª tentativa): se o lead respondeu depois da última mensagem da IA, não perde.
  let perder = plano.acao === "perder";
  if (perder) {
    const [doLead, daIa] = await Promise.all(["USER", "ASSISTANT"].map((role) => prisma.whatsappMessage.findFirst({
      where: { conversationId: fu.conversationId, role }, orderBy: { sentAt: "desc" }, select: { sentAt: true },
    })));
    if (doLead && (!daIa || doLead.sentAt > daIa.sentAt)) {
      await prisma.conversationFollowUp.update({ where: { id: fu.id }, data: { status: "DONE" } }).catch(() => {});
      return "encerrado";
    }
  }

  // Janela de 24 h: texto livre dentro dela; fora, template aprovado (se houver); sem canal, não manda.
  const envio = planejarEnvio(ultimaDoCliente, agora);
  let enviou = false;
  try {
    if (envio.modo === "texto" && plano.texto) {
      const wamid = await sendWhatsAppMessage(fu.phoneNumberId, fu.phoneNumber, plano.texto, token);
      await prisma.whatsappMessage.create({ data: { content: plano.texto, type: "TEXT", role: "ASSISTANT", sentAt: agora, status: "SENT", conversationId: fu.conversationId, ...(wamid ? { wamid } : {}) } });
      enviou = true;
    } else if (envio.modo === "template" && plano.acao === "enviar") {
      const nome = primeiroNome(sessao, conv.lead?.profileName ?? fu.leadName) ?? "tudo bem";
      const components = envio.template.comNome ? [{ type: "body", parameters: [{ type: "text", text: nome }] }] : [];
      const wamid = await sendWhatsAppTemplate(fu.phoneNumberId, fu.phoneNumber, envio.template.nome, envio.template.idioma, components, token);
      await prisma.whatsappMessage.create({ data: { content: `📤 Follow-up ${fu.step} (template "${envio.template.nome}")`, type: "TEXT", role: "ASSISTANT", sentAt: agora, status: "SENT", conversationId: fu.conversationId, ...(wamid ? { wamid } : {}) } });
      enviou = true;
    }
  } catch (e) {
    console.error(`[Júlia] Follow-up ${fu.step} não saiu | conv=${fu.conversationId}:`, e instanceof Error ? e.message : e);
  }

  await saveSdrSession(fu.conversationId, plano.sessao).catch(() => {});
  const coluna = conv.leadId
    ? (await prisma.lead.findUnique({ where: { id: conv.leadId }, select: { kanbanColumn: { select: { name: true, type: true } } } }).catch(() => null))?.kanbanColumn ?? null
    : null;
  const ehRetomadaAuto = Boolean(sessao.auto_resposta); // "caiu na resposta automática": não é uma tentativa nova
  // Tentativa feita: 1º toque → 2ª tentativa; 2º toque → 3ª tentativa.
  if (enviou && conv.leadId && !ehRetomadaAuto && fu.step <= 2 && emTentativa(coluna)) {
    await moverLeadPorTipo(conv.leadId, conv.provider.organizationId, tentativaDoFollowup(fu.step), `Follow-up ${fu.step} enviado — sem resposta`, undefined, { ator: "AI_AGENT", origem: "IA" });
  }
  // 2º toque sem canal (janela fechada e sem template): não há 3ª tentativa possível — Perdido agora, como antes.
  if (plano.acao === "enviar" && fu.step === 2 && !enviou) perder = true;
  if (perder && conv.leadId) {
    const motivo = coluna && etapaDaColuna(coluna) === "qualificacao" ? MOTIVO.PAROU_DE_RESPONDER : MOTIVO.SEM_RESPOSTA;
    await moverLeadPorTipo(conv.leadId, conv.provider.organizationId, "LOST", motivo === MOTIVO.SEM_RESPOSTA ? "Sem resposta depois das 3 tentativas" : "Parou de responder na qualificação", undefined,
      { motivoEncerramento: motivo, ator: "AI_AGENT", origem: "IA" });
  }
  if (plano.encerrar || perder) {
    await prisma.conversationFollowUp.update({ where: { id: fu.id }, data: { status: "DONE", step: fu.step + 1 } });
  } else if (fu.step === 2) {
    // 3ª tentativa feita: 24 h para o lead responder; depois, o passo 3 leva para Perdido.
    await prisma.conversationFollowUp.update({ where: { id: fu.id }, data: { step: 3, nextSendAt: new Date(agora.getTime() + 24 * 3_600_000) } });
  } else {
    // 2º toque no 3º dia (72 h da última mensagem da Júlia). Fora da janela: template ou só "Perdido".
    await prisma.conversationFollowUp.update({ where: { id: fu.id }, data: { step: fu.step + 1, nextSendAt: dataDoToque(fu.step + 1, fu.aiMessageAt, agora) } });
  }
  console.log(`[Júlia] Follow-up ${fu.step} ${perder ? "→ Perdido" : enviou ? "enviado" : "sem canal"} | conv=${fu.conversationId}`);
  return enviou ? "enviado" : "encerrado";
}
