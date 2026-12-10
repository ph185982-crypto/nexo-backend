// Funil v2: lista (tabela) paginada. GET ?q=&anuncio=&periodo=&coluna=&ordem=urgencia|recentes|antigos|consultoria&pagina=
import { naoAutenticado, usuarioDaRequisicao } from "@/lib/comercial/auth/requisicao";
import { listarV2 } from "@/lib/crm/funil-v2-servidor";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  if (!(await usuarioDaRequisicao(req))) return naoAutenticado();
  const p = new URL(req.url).searchParams;
  return Response.json(await listarV2({ busca: p.get("q"), anuncio: p.get("anuncio"), periodo: p.get("periodo"), coluna: p.get("coluna"), ordem: p.get("ordem"), pagina: Number(p.get("pagina")) || 1 }));
}
