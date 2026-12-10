import { json, preflight, rotaExt, ErroExt } from "@/lib/extensao/http";
import { motivosDoLead } from "@/lib/extensao/painel";

export const dynamic = "force-dynamic";
export const OPTIONS = preflight;
export const GET = rotaExt(async (req) => {
  const leadId = new URL(req.url).searchParams.get("leadId");
  if (!leadId) throw new ErroExt(400, "Informe o leadId");
  const motivos = await motivosDoLead(leadId);
  if (!motivos) throw new ErroExt(404, "Lead não encontrado");
  return json(req, { motivos });
});
