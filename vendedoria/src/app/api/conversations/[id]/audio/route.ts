// POST /api/conversations/[id]/audio — corpo: o áudio gravado na conversa (ogg/opus). Envia como mensagem de voz.
import { NextRequest, NextResponse, after } from "next/server";
import { auth } from "@/lib/auth";
import { enviarVoz, transcreverVoz } from "@/lib/whatsapp/enviar-voz";

export const maxDuration = 120;

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const sessao = await auth();
  if (!sessao?.user) return NextResponse.json({ error: "Entre de novo para enviar" }, { status: 401 });
  const audio = Buffer.from(await req.arrayBuffer());
  const r = await enviarVoz((await params).id, audio);
  if ("erro" in r) return NextResponse.json({ error: r.erro }, { status: r.status });
  after(() => transcreverVoz(r.id, audio));
  return NextResponse.json({ ok: true, id: r.id });
}
