// Funil único: o quadro (só leads do tráfego). GET ?q=&mes=AAAA-MM&limites=leads:60,perdido:90
import { naoAutenticado, usuarioDaRequisicao } from "@/lib/comercial/auth/requisicao";
import { lerLimites, montarQuadroFunil } from "@/lib/crm/funil-unico-servidor";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  if (!(await usuarioDaRequisicao(req))) return naoAutenticado();
  const p = new URL(req.url).searchParams;
  const quadro = await montarQuadroFunil({ busca: p.get("q"), mesGanho: p.get("mes"), limites: lerLimites(p.get("limites")) });
  return Response.json(quadro);
}
