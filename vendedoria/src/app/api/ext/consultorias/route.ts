import { json, preflight, rotaExt, corpoJson } from "@/lib/extensao/http";
import { marcarConsultoria } from "@/lib/extensao/acoes";

export const dynamic = "force-dynamic";
export const maxDuration = 30;
export const OPTIONS = preflight;
export const POST = rotaExt(async (req, u) => {
  const c = await corpoJson(req);
  return json(req, { consultoria: await marcarConsultoria({ leadId: c.leadId, inicio: c.inicio, email: c.email }, u) }, 201);
});
