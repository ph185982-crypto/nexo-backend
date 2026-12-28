// Dados do cliente (nome, e-mail, empresa, CNPJ → pessoa jurídica) pela tela de editar da oportunidade.
import { prisma } from "@/lib/prisma/client";
import { naoAutenticado, usuarioDaRequisicao } from "@/lib/comercial/auth/requisicao";
import { ErroDuplicado } from "@/lib/comercial/contatos/servico";
import { ErroAgenda } from "@/lib/comercial/integracao/agenda-editar";
import { lerCliente, salvarCliente } from "@/lib/comercial/oportunidades/cliente";
import { comEntrada } from "@/lib/comercial/validar";

export const dynamic = "force-dynamic";

export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const uid = await usuarioDaRequisicao(req);
  if (!uid) return naoAutenticado();
  const c = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!c) return Response.json({ erro: "Corpo inválido" }, { status: 400 });
  try {
    return await comEntrada(async () => {
      const u = await prisma.user.findUnique({ where: { id: uid }, select: { name: true } });
      const ok = await salvarCliente((await ctx.params).id, lerCliente(c), { id: uid, nome: u?.name ?? null });
      return ok ? Response.json({ ok: true }) : Response.json({ erro: "Oportunidade não encontrada" }, { status: 404 });
    });
  } catch (e) {
    if (e instanceof ErroDuplicado) return Response.json({ erro: e.message, existenteId: e.existenteId }, { status: 409 });
    if (e instanceof ErroAgenda) return Response.json({ erro: e.message }, { status: e.status });
    throw e;
  }
}
