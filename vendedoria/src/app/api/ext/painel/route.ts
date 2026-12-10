import { json, preflight, rotaExt, ErroExt } from "@/lib/extensao/http";
import { normalizarTelefoneExt } from "@/lib/extensao/telefone";
import { leadDoTelefone, montarPainel } from "@/lib/extensao/painel";

export const dynamic = "force-dynamic";
export const maxDuration = 30;
export const OPTIONS = preflight;
export const GET = rotaExt(async (req) => {
  const telefone = normalizarTelefoneExt(new URL(req.url).searchParams.get("telefone"));
  if (!telefone) throw new ErroExt(400, "Telefone inválido");
  const lead = await leadDoTelefone(telefone);
  if (!lead) return json(req, { encontrado: false, telefone });
  const p = await montarPainel(lead.id);
  return json(req, p ?? { encontrado: false, telefone });
});
