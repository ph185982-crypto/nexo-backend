import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma/client";
import { requireAdmin } from "@/lib/auth/require-admin";
import { DIAS_PARADA, ordenarNotificacoes } from "@/lib/notificacoes-idade";
import { acionarFollowupsSePreciso } from "@/lib/followup/gatilho";
import { acionarAvisoContasSePreciso } from "@/lib/max/crons/contas-vespera";

export async function GET(req: NextRequest) {
  // Tela do CRM aberta = follow-ups vencidos saem (ver lib/followup/gatilho.ts).
  acionarFollowupsSePreciso("crm").catch(() => {});
  acionarAvisoContasSePreciso("crm");
  try {
    await requireAdmin();
  } catch {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { searchParams } = new URL(req.url);
  const organizationId = searchParams.get("organizationId");
  const unreadOnly = searchParams.get("unread") === "true";

  if (!organizationId) return NextResponse.json({ error: "organizationId required" }, { status: 400 });

  const where = { organizationId, ...(unreadOnly ? { read: false } : {}) };
  // As paradas há 7 dias ou mais (não lidas) vêm sempre, mesmo com muitas recentes; depois as 50 mais novas.
  const limite = new Date(Date.now() - DIAS_PARADA * 86_400_000);
  const [paradas, recentes] = await Promise.all([
    prisma.ownerNotification.findMany({ where: { organizationId, read: false, createdAt: { lte: limite } }, orderBy: { createdAt: "asc" }, take: 20 }),
    prisma.ownerNotification.findMany({ where, orderBy: { createdAt: "desc" }, take: 50 }),
  ]);
  const vistos = new Set(paradas.map((n) => n.id));
  return NextResponse.json(ordenarNotificacoes([...paradas, ...recentes.filter((n) => !vistos.has(n.id))]));
}
