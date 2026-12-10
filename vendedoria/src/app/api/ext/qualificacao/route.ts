import { json, preflight, rotaExt, ErroExt } from "@/lib/extensao/http";
import { qualificacaoDoLead } from "@/lib/extensao/painel";
import { prisma } from "@/lib/prisma/client";

export const dynamic = "force-dynamic";
export const OPTIONS = preflight;
export const GET = rotaExt(async (req) => {
  const leadId = new URL(req.url).searchParams.get("leadId");
  if (!leadId) throw new ErroExt(400, "Informe o leadId");
  const l = await prisma.lead.findUnique({ where: { id: leadId }, select: { id: true, conversations: { select: { id: true }, orderBy: { lastMessageAt: "desc" }, take: 1 } } });
  if (!l) throw new ErroExt(404, "Lead não encontrado");
  return json(req, { qualificacao: (await qualificacaoDoLead(leadId, l.conversations[0]?.id ?? null)).qualificacao });
});
