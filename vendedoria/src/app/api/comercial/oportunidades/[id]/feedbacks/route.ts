import { prisma } from "@/lib/prisma/client";
import { naoAutenticado, usuarioDaRequisicao } from "@/lib/comercial/auth/requisicao";
import { calcularSaude, registrarFeedback } from "@/lib/comercial/atividades/feedback";
import { INTENCOES, TIPOS_FEEDBACK, type Intencao } from "@/lib/comercial/atividades/intencoes";
import { diasDesde } from "@/lib/comercial/funil/encerramento";
import { comEntrada, escolha, texto } from "@/lib/comercial/validar";
import { localizar } from "@/lib/comercial/oportunidades/visao";

export const dynamic = "force-dynamic";

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!(await usuarioDaRequisicao(req))) return naoAutenticado();
  const { id } = await ctx.params;
  const op = await prisma.comOportunidade.findUnique({ where: { id }, select: { ultimaAtividadeEm: true } });
  if (!op) return Response.json({ erro: "Oportunidade não encontrada" }, { status: 404 });
  const feedbacks = await prisma.comFeedback.findMany({ where: { oportunidadeId: id }, orderBy: { criadoEm: "desc" }, take: 100 });
  const recentes = feedbacks.filter((f) => f.criadoEm.getTime() > Date.now() - 30 * 86_400_000).map((f) => f.intencao);
  return Response.json({ feedbacks, saude: calcularSaude(recentes, diasDesde(op.ultimaAtividadeEm)) });
}

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const uid = await usuarioDaRequisicao(req);
  if (!uid) return naoAutenticado();
  const { id } = await ctx.params;
  const c = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!c) return Response.json({ erro: "Corpo inválido" }, { status: 400 });
  return comEntrada(async () => {
    const a = await localizar(id);
    if (!a) return Response.json({ erro: "Oportunidade não encontrada" }, { status: 404 });
    if (!a.oportunidadeId) {
      // Lead ainda com a IA, sem oportunidade: o feedback fica como anotação do lead e aparece na mesma linha do tempo.
      const n = await prisma.leadNote.create({ data: { leadId: a.leadId!, content: texto(c.texto, "Texto", { min: 1, max: 5000 }), createdBy: uid } });
      return Response.json({ id: n.id }, { status: 201 });
    }
    const usuario = await prisma.user.findUnique({ where: { id: uid }, select: { name: true } });
    const f = await registrarFeedback({
      oportunidadeId: a.oportunidadeId, tipo: escolha(c.tipo, "tipo", TIPOS_FEEDBACK.filter((t) => t !== "SISTEMA"), "NOTA"),
      texto: texto(c.texto, "Texto", { min: 1, max: 5000 }),
      intencao: c.intencao ? (escolha(c.intencao, "intenção", INTENCOES) as Intencao) : null,
      importante: c.importante === true, autor: uid, autorNome: usuario?.name ?? null,
    });
    return Response.json({ id: f.id }, { status: 201 });
  });
}
