import { readFile } from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";
import { assinaturaValida } from "@/lib/ai/transcritor/cliente";
import { pastaDoModelo, transcrever } from "@/lib/ai/transcritor/motor";

// Transcrição de áudio no próprio servidor. Só o próprio app chama (assinatura com o NEXTAUTH_SECRET). O áudio não é
// gravado. A duração diferente das outras rotas mantém o modelo numa função só dele.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 90;

export async function POST(req: Request) {
  const corpo = new Uint8Array(await req.arrayBuffer());
  if (!assinaturaValida(req.headers.get("x-avz-assinatura"), corpo)) return NextResponse.json({ erro: "não autorizado" }, { status: 401 });
  const t = Date.now();
  try {
    return NextResponse.json({ ...(await transcrever(corpo)), ms: Date.now() - t });
  } catch (e) {
    return NextResponse.json({ erro: e instanceof Error ? e.message : "falha" }, { status: 503 });
  }
}

/** Autoteste com um áudio público de exemplo (tempo, texto e memória): só fora de produção. */
export async function GET() {
  if (process.env.VERCEL_ENV === "production") return NextResponse.json({ erro: "não encontrado" }, { status: 404 });
  const t = Date.now();
  try {
    const exemplo = await readFile(path.join(process.cwd(), "recursos/audio-exemplo.ogg"));
    const r = await transcrever(new Uint8Array(exemplo));
    return NextResponse.json({ ...r, ms: Date.now() - t, memoriaMb: Math.round(process.memoryUsage().rss / 1e6) });
  } catch (e) {
    return NextResponse.json({ erro: e instanceof Error ? e.message : "falha", cwd: process.cwd(), modelo: pastaDoModelo() }, { status: 503 });
  }
}
