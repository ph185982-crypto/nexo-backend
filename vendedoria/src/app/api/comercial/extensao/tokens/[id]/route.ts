// Revoga um token da extensão do próprio usuário (a extensão volta para a tela de login na próxima chamada).
import { naoAutenticado, usuarioDaRequisicao } from "@/lib/comercial/auth/requisicao";
import { revogarTokenExtensao } from "@/lib/extensao/token";

export const dynamic = "force-dynamic";

export async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const uid = await usuarioDaRequisicao(req);
  if (!uid) return naoAutenticado();
  const { id } = await ctx.params;
  if (!(await revogarTokenExtensao(uid, id))) return Response.json({ erro: "Token não encontrado" }, { status: 404 });
  return Response.json({ ok: true });
}
