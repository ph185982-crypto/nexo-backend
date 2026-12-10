import { json, preflight, rotaExt, corpoJson } from "@/lib/extensao/http";
import { mudarTarefa } from "@/lib/extensao/acoes";

export const dynamic = "force-dynamic";
export const OPTIONS = preflight;
export const PATCH = rotaExt<{ id: string }>(async (req, u, { id }) => {
  const c = await corpoJson(req);
  return json(req, { tarefa: await mudarTarefa(id, { status: c.status }, u) });
});
