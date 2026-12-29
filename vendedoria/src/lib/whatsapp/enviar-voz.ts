// Envia o áudio gravado na conversa como mensagem de voz. Fica guardado na Meta como os áudios do cliente (o player toca
// pelo mesmo /api/whatsapp/media) e é transcrito depois, para a IA saber o que foi dito se a conversa voltar para ela.
import { transcribeAudio } from "@/lib/ai/transcription";
import { prisma } from "@/lib/prisma/client";
import { PREFIXO_AUDIO } from "./audio-regras";
import { sendWhatsAppVoice, uploadWhatsAppMedia } from "./send";
import { MAX_BYTES_VOZ, VOZ_ENVIADA, ehVozOpus } from "./voz";

export async function enviarVoz(conversationId: string, audio: Buffer): Promise<{ status: 200; id: string } | { status: number; erro: string }> {
  if (audio.length > MAX_BYTES_VOZ) return { status: 413, erro: "O áudio ficou grande demais" };
  if (!ehVozOpus(audio)) return { status: 400, erro: "Não consegui ler o áudio gravado" };

  const conversa = await prisma.whatsappConversation.findUnique({
    where: { id: conversationId },
    select: { customerWhatsappBusinessId: true, humanTakeover: true, provider: { select: { businessPhoneNumberId: true, accessToken: true } } },
  });
  if (!conversa?.provider) return { status: 404, erro: "Conversa não encontrada" };
  if (!conversa.humanTakeover) return { status: 409, erro: "Toque em Assumir antes de enviar" };

  const { businessPhoneNumberId: numero, accessToken } = conversa.provider;
  const token = accessToken ?? undefined;
  let mediaId: string, wamid: string;
  try {
    const midia = await uploadWhatsAppMedia(numero, audio, "audio/ogg; codecs=opus", "audio.ogg", token);
    if (!midia?.id) throw new Error("a Meta não aceitou o arquivo");
    mediaId = midia.id;
    wamid = await sendWhatsAppVoice(numero, conversa.customerWhatsappBusinessId, mediaId, token);
  } catch (e) {
    console.error("[Voz] Falha ao enviar:", e instanceof Error ? e.message : e);
    return { status: 502, erro: "O WhatsApp não aceitou o áudio. Ele está guardado, tente de novo." };
  }

  const agora = new Date();
  // Já saiu para o cliente: daqui em diante nada pode devolver erro (a pessoa reenviaria o mesmo áudio).
  await prisma.whatsappMessage.create({
    data: { id: wamid, wamid, content: VOZ_ENVIADA, type: "AUDIO", role: "ASSISTANT", sentAt: agora, status: "SENT", mediaUrl: mediaId, conversationId },
  }).catch((e) => console.error("[Voz] Enviado, mas não gravado na conversa:", e));
  await prisma.whatsappConversation.update({ where: { id: conversationId }, data: { lastMessageAt: agora } }).catch(() => {});
  return { status: 200, id: wamid };
}

export async function transcreverVoz(id: string, audio: Buffer): Promise<void> {
  const texto = await transcribeAudio(audio, "audio/ogg").catch(() => null);
  if (texto) await prisma.whatsappMessage.update({ where: { id }, data: { content: PREFIXO_AUDIO + texto } }).catch(() => {});
}
