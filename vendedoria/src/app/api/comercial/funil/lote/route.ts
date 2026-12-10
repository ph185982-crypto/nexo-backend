// Funil v2: mover vários cards de uma vez (ex.: encerrar parados). POST { leadIds[], para, motivoId?, motivoDetalhe? }.
// Cada um passa por moverNoFunil (caminho único). Perdido exige motivo. Até 200 por vez.
import { naoAutenticado, usuarioDaRequisicao } from "@/lib/comercial/auth/requisicao";
import { CHAVES_FUNIL, type EtapaFunil } from "@/lib/crm/funil-unico";
import { LOTE_MAX, moverEmLote } from "@/lib/crm/funil-v2-servidor";

export async function POST(req: Request) {
  const uid = await usuarioDaRequisicao(req);
  if (!uid) return naoAutenticado();
  const c = (await req.json().catch(() => null)) as { leadIds?: unknown; para?: string; motivoId?: string | null; motivoDetalhe?: string | null } | null;
  const ids = Array.isArray(c?.leadIds) ? c.leadIds.filter((x): x is string => typeof x === "string" && x.length > 0 && x.length <= 64) : [];
  if (!ids.length || !c?.para || !(CHAVES_FUNIL as string[]).includes(c.para)) return Response.json({ erro: "Informe os leads e a etapa" }, { status: 400 });
  if (ids.length > LOTE_MAX) return Response.json({ erro: `No máximo ${LOTE_MAX} por vez` }, { status: 400 });
  if (c.para === "perdido" && !c.motivoId) return Response.json({ erro: "Escolha o motivo da perda" }, { status: 400 });
  return Response.json(await moverEmLote({ leadIds: ids, para: c.para as EtapaFunil, ator: uid, motivoId: c.motivoId ?? null, motivoDetalhe: c.motivoDetalhe?.slice(0, 500) ?? null }));
}
