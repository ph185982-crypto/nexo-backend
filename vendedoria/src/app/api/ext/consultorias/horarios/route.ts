import { json, preflight, rotaExt, ErroExt } from "@/lib/extensao/http";
import { horariosDeConsultoria } from "@/lib/extensao/painel";
import { prisma } from "@/lib/prisma/client";

export const dynamic = "force-dynamic";
export const OPTIONS = preflight;
export const GET = rotaExt(async (req) => {
  const leadId = new URL(req.url).searchParams.get("leadId");
  if (!leadId) throw new ErroExt(400, "Informe o leadId");
  const l = await prisma.lead.findUnique({ where: { id: leadId }, select: { organizationId: true } });
  if (!l) throw new ErroExt(404, "Lead não encontrado");
  const s = await horariosDeConsultoria(l.organizationId, new Date());
  return json(req, { horarios: s.map((x) => ({ inicio: x.iso, rotulo: x.label })) });
});
