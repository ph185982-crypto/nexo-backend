// Funil v2: ficha do lead para o painel lateral (dados, próxima ação, linha do tempo, conversa, consultorias). GET
import { naoAutenticado, usuarioDaRequisicao } from "@/lib/comercial/auth/requisicao";
import { fichaV2 } from "@/lib/crm/funil-v2-servidor";

export const dynamic = "force-dynamic";

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!(await usuarioDaRequisicao(req))) return naoAutenticado();
  const { id } = await ctx.params;
  const f = await fichaV2(id);
  return f ? Response.json(f) : Response.json({ erro: "Lead não encontrado" }, { status: 404 });
}
