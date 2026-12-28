import { NextResponse } from "next/server";
import { confirmarSemCnpj, pedirNomesPendentes } from "@/lib/ai/sdr/julia/efeitos";
import { transcritorAtivo } from "@/lib/ai/transcritor/cliente";
import { recuperarAudios } from "@/lib/whatsapp/audio";
import { enviarLembretesLigacao, pedirConfirmacoes } from "@/lib/ai/sdr/julia/lembretes";

// Lembretes 1 h antes das consultorias, pedido de confirmação no dia e confirmação de quem não mandou o CNPJ (cron da Vercel, de 10 em 10 min).
export const maxDuration = 60;

export async function GET(req: Request) {
  const auth = req.headers.get("authorization");
  if (!process.env.CRON_SECRET || auth !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const semCnpj = await confirmarSemCnpj().catch((e) => { console.error("[Cron] confirmarSemCnpj falhou:", e); return 0; });
  const nomes = await pedirNomesPendentes().catch((e) => { console.error("[Cron] pedirNomesPendentes falhou:", e); return 0; });
  const r = await enviarLembretesLigacao();
  const confirmacoes = await pedirConfirmacoes().catch((e) => { console.error("[Cron] pedirConfirmacoes falhou:", e); return 0; });
  const audios = !transcritorAtivo() ? 0 : await recuperarAudios().catch((e) => { console.error("[Cron] recuperarAudios falhou:", e); return 0; });
  return NextResponse.json({ ok: true, audios, semCnpj, nomes, confirmacoes, ...r });
}
