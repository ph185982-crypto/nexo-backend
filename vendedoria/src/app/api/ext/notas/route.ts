import { json, preflight, rotaExt, corpoJson } from "@/lib/extensao/http";
import { criarNota } from "@/lib/extensao/acoes";

export const dynamic = "force-dynamic";
export const OPTIONS = preflight;
export const POST = rotaExt(async (req, u) => {
  const c = await corpoJson(req);
  return json(req, { nota: await criarNota({ leadId: c.leadId, texto: c.texto }, u) }, 201);
});
