import { json, preflight, rotaExt, corpoJson } from "@/lib/extensao/http";
import { resumirConversa } from "@/lib/extensao/acoes";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
export const OPTIONS = preflight;
export const POST = rotaExt(async (req, u) => {
  const c = await corpoJson(req);
  return json(req, { nota: await resumirConversa({ leadId: c.leadId }, u) }, 201);
});
