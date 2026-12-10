// Funil v2: barra do funil (leads que chegaram no período), conversão por etapa, custo por consultoria e por anúncio.
// GET ?anuncio=&periodo=7|30|90|mes|tudo. O gasto vem da Central (sem ela, custo "—").
import { naoAutenticado, usuarioDaRequisicao } from "@/lib/comercial/auth/requisicao";
import { montarMetricasV2 } from "@/lib/crm/funil-v2-servidor";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  if (!(await usuarioDaRequisicao(req))) return naoAutenticado();
  const p = new URL(req.url).searchParams;
  return Response.json(await montarMetricasV2({ anuncio: p.get("anuncio"), periodo: p.get("periodo") }));
}
