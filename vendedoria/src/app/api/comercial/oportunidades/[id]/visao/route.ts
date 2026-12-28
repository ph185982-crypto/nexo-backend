// Tela da oportunidade: contato, anúncio, etapas, feedbacks e conversa numa leitura só. O id pode ser o do lead.
import { naoAutenticado, usuarioDaRequisicao } from "@/lib/comercial/auth/requisicao";
import { visaoDaOportunidade } from "@/lib/comercial/oportunidades/visao";

export const dynamic = "force-dynamic";

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!(await usuarioDaRequisicao(req))) return naoAutenticado();
  const v = await visaoDaOportunidade((await ctx.params).id);
  return v ? Response.json(v, { headers: { "cache-control": "no-store" } }) : Response.json({ erro: "Oportunidade não encontrada" }, { status: 404 });
}
