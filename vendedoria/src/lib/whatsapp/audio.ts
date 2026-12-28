// Áudio do lead: a mensagem entra no CRM na hora ("transcrevendo") e o texto é preenchido logo depois, sem segurar a
// resposta à Meta. A IA espera a transcrição antes de responder.
import { prisma } from "@/lib/prisma/client";
import { transcribeAudio } from "@/lib/ai/transcription";
import { transcritorAtivo } from "@/lib/ai/transcritor/cliente";
import { AUDIO_FALHOU, AUDIO_PENDENTE, PREFIXO_AUDIO, audioNaoLido, TEXTOS_ERRADOS } from "./audio-regras";
import { downloadMedia, getMediaUrl } from "./media";

/** Transcreve e grava o texto na mensagem. Devolve o conteúdo final. Nunca lança. */
export async function transcreverMensagem(id: string, mediaId: string, mime: string | undefined, token: string | undefined): Promise<string> {
  const atual = await prisma.whatsappMessage.findUnique({ where: { id }, select: { content: true } }).catch(() => null);
  if (atual && !audioNaoLido(atual.content) && !TEXTOS_ERRADOS.includes(atual.content)) return atual.content;
  let conteudo = AUDIO_FALHOU;
  if (token) {
    try {
      const audio = await downloadMedia(await getMediaUrl(mediaId, token), token);
      const texto = await transcribeAudio(audio, mime ?? "audio/ogg");
      if (texto) conteudo = `${PREFIXO_AUDIO}${texto}`;
    } catch (e) {
      console.error("[Áudio] Falha ao baixar ou transcrever:", e instanceof Error ? e.message : e);
    }
  }
  await prisma.whatsappMessage.update({ where: { id }, data: { content: conteudo } }).catch((e) => console.error("[Áudio] Falha ao gravar a transcrição:", e));
  return conteudo;
}

/** Espera os áudios da conversa que ainda estão sendo transcritos (o lead mandou áudio e texto juntos). */
export async function esperarAudios(conversationId: string, maxMs = 40_000, passoMs = 1_500): Promise<void> {
  const ate = Date.now() + maxMs;
  const desde = new Date(Date.now() - 2 * 60_000);
  while (Date.now() < ate) {
    const n = await prisma.whatsappMessage.count({ where: { conversationId, role: "USER", content: AUDIO_PENDENTE, sentAt: { gte: desde } } }).catch(() => 0);
    if (!n) return;
    await new Promise((r) => setTimeout(r, passoMs));
  }
}

/** Áudios dos últimos 7 dias que ficaram sem texto: tenta mais uma vez cada um. Só preenche o texto; não escreve ao lead. */
export async function recuperarAudios(agora: Date = new Date(), orcamentoMs = 30_000): Promise<number> {
  const fim = Date.now() + orcamentoMs;
  const msgs = await prisma.whatsappMessage.findMany({
    where: { role: "USER", type: "AUDIO", OR: [{ content: { startsWith: "[Áudio recebido" } }, { content: { in: TEXTOS_ERRADOS } }], mediaUrl: { not: null }, sentAt: { gte: new Date(agora.getTime() - 7 * 86_400_000), lt: new Date(agora.getTime() - 5 * 60_000) } },
    orderBy: { sentAt: "desc" }, take: 20,
    select: { id: true, mediaUrl: true, conversation: { select: { provider: { select: { accessToken: true } } } } },
  });
  // o transcritor próprio tem a vez dele, mesmo no áudio que a reserva (OpenAI sem crédito) já recusou
  const tentativa = transcritorAtivo() ? "audio-proprio-2" : "audio-releitura";
  const chaves = msgs.map((m) => `${tentativa}:${m.id}`);
  const feitas = new Set((await prisma.alertaEnviadoMax.findMany({ where: { chave: { in: chaves } }, select: { chave: true } })).map((x) => x.chave));
  let n = 0;
  for (const m of msgs) {
    if (Date.now() > fim) break;
    if (feitas.has(`${tentativa}:${m.id}`)) continue;
    try { await prisma.alertaEnviadoMax.create({ data: { chave: `${tentativa}:${m.id}` } }); } catch { continue; } // já tentou
    const texto = await transcreverMensagem(m.id, m.mediaUrl!, undefined, m.conversation.provider?.accessToken ?? process.env.META_WHATSAPP_ACCESS_TOKEN);
    if (!audioNaoLido(texto)) n++;
  }
  return n;
}
