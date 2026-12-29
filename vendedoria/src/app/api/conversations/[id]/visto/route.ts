// POST /api/conversations/[id]/visto — { ate: hora da última mensagem do cliente na tela | null (marcar como não lida) }.
import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth/require-admin";
import { marcarVisto } from "@/lib/conversas/nao-lidas";

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try { await requireAdmin(); } catch { return NextResponse.json({ error: "Forbidden" }, { status: 403 }); }
  const corpo = await req.json().catch(() => null) as { ate?: unknown } | null;
  const ate = typeof corpo?.ate === "string" ? new Date(corpo.ate) : null;
  if (!corpo || (corpo.ate !== null && (!ate || Number.isNaN(ate.getTime())))) return NextResponse.json({ error: "Hora inválida" }, { status: 400 });
  await marcarVisto((await params).id, ate);
  return NextResponse.json({ ok: true });
}
