// Funil v2: o quadro com a próxima ação de cada card. GET ?q=&anuncio=&periodo=7|30|90|mes|tudo&limites=perdido:80
import { naoAutenticado, usuarioDaRequisicao } from "@/lib/comercial/auth/requisicao";
import { lerLimitesV2, montarQuadroV2 } from "@/lib/crm/funil-v2-servidor";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  if (!(await usuarioDaRequisicao(req))) return naoAutenticado();
  const p = new URL(req.url).searchParams;
  return Response.json(await montarQuadroV2({ busca: p.get("q"), anuncio: p.get("anuncio"), periodo: p.get("periodo"), limites: lerLimitesV2(p.get("limites")) }));
}
