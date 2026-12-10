import { json, preflight, rotaExt, ErroExt } from "@/lib/extensao/http";
import { modelosDoLead, qualificacaoDoLead } from "@/lib/extensao/painel";
import { fichaV2 } from "@/lib/crm/funil-v2-servidor";
import { prisma } from "@/lib/prisma/client";

export const dynamic = "force-dynamic";
export const OPTIONS = preflight;
export const GET = rotaExt(async (req) => {
  const leadId = new URL(req.url).searchParams.get("leadId");
  if (!leadId) throw new ErroExt(400, "Informe o leadId");
  const agora = new Date();
  const f = await fichaV2(leadId, agora);
  if (!f) throw new ErroExt(404, "Lead não encontrado");
  const l = await prisma.lead.findUnique({ where: { id: leadId }, select: { organizationId: true } });
  const q = await qualificacaoDoLead(leadId, f.cartao.conversaId);
  return json(req, { modelos: await modelosDoLead(f.cartao, q.empresa, l!.organizationId, agora) });
});
