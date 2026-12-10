import { json, preflight, rotaExt, corpoJson } from "@/lib/extensao/http";
import { moverEtapa } from "@/lib/extensao/acoes";

export const dynamic = "force-dynamic";
export const OPTIONS = preflight;
export const PATCH = rotaExt<{ leadId: string }>(async (req, u, { leadId }) => {
  const c = await corpoJson(req);
  const r = await moverEtapa(leadId, { para: c.para, motivoId: c.motivoId, motivoDetalhe: c.motivoDetalhe }, u);
  return json(req, r);
});
