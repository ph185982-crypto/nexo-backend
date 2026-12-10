import { json, preflight, rotaExt, corpoJson, ErroExt } from "@/lib/extensao/http";
import { cartaoEAcoes } from "@/lib/extensao/painel";
import { criarLead } from "@/lib/extensao/acoes";

export const dynamic = "force-dynamic";
export const OPTIONS = preflight;
export const GET = rotaExt(async (req) => {
  const leadId = new URL(req.url).searchParams.get("leadId");
  if (!leadId) throw new ErroExt(400, "Informe o leadId");
  const r = await cartaoEAcoes(leadId);
  if (!r) throw new ErroExt(404, "Lead não encontrado");
  return json(req, r);
});
export const POST = rotaExt(async (req, u) => {
  const c = await corpoJson(req);
  const r = await criarLead({ telefone: c.telefone, nome: c.nome, empresa: c.empresa }, u);
  return r.existente ? json(req, { leadId: r.leadId, existente: true }) : json(req, { leadId: r.leadId }, 201);
});
