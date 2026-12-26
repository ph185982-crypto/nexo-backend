// Funil único: move um card. POST { leadId, para, motivoId?, motivoDetalhe?, valor? }. Perdido exige motivo; valor = venda fechada (Ganho).
import { naoAutenticado, usuarioDaRequisicao } from "@/lib/comercial/auth/requisicao";
import { moverNoFunil } from "@/lib/crm/funil-unico-servidor";
import type { EtapaFunil } from "@/lib/crm/funil-unico";

export async function POST(req: Request) {
  const uid = await usuarioDaRequisicao(req);
  if (!uid) return naoAutenticado();
  const c = (await req.json().catch(() => null)) as { leadId?: string; para?: string; motivoId?: string | null; motivoDetalhe?: string | null; valor?: unknown } | null;
  if (!c?.leadId || !c.para) return Response.json({ erro: "Informe o lead e a etapa" }, { status: 400 });
  try {
    const r = await moverNoFunil({ leadId: c.leadId, para: c.para as EtapaFunil, ator: uid, motivoId: c.motivoId ?? null, motivoDetalhe: c.motivoDetalhe?.slice(0, 500) ?? null, valor: typeof c.valor === "number" ? c.valor : null });
    return r.ok ? Response.json(r) : Response.json({ erro: r.erro }, { status: 400 });
  } catch (e) {
    console.error("[funil] mover:", e);
    return Response.json({ erro: e instanceof Error ? e.message : "Erro ao mover" }, { status: 500 });
  }
}
