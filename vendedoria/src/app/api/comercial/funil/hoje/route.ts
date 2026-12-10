// Funil v2: visão Hoje — consultorias de hoje, resultado pendente, lead sem resposta, qualificado sem horário,
// grupo de diagnóstico e parados. GET
import { naoAutenticado, usuarioDaRequisicao } from "@/lib/comercial/auth/requisicao";
import { montarHojeV2 } from "@/lib/crm/funil-v2-servidor";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  if (!(await usuarioDaRequisicao(req))) return naoAutenticado();
  return Response.json(await montarHojeV2());
}
