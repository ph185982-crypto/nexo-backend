// Tokens pessoais da extensão do WhatsApp do usuário logado. GET lista; POST { nome } cria e devolve o token uma vez.
import { naoAutenticado, usuarioDaRequisicao } from "@/lib/comercial/auth/requisicao";
import { criarTokenExtensao, listarTokensExtensao } from "@/lib/extensao/token";

export const dynamic = "force-dynamic";
const MAX_ATIVOS = 10;

export async function GET(req: Request) {
  const uid = await usuarioDaRequisicao(req);
  if (!uid) return naoAutenticado();
  return Response.json({ tokens: await listarTokensExtensao(uid) }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(req: Request) {
  const uid = await usuarioDaRequisicao(req);
  if (!uid) return naoAutenticado();
  const corpo = (await req.json().catch(() => ({}))) as { nome?: unknown };
  const ativos = (await listarTokensExtensao(uid)).filter((t) => !t.revogadoEm).length;
  if (ativos >= MAX_ATIVOS) return Response.json({ erro: `Você já tem ${MAX_ATIVOS} tokens ativos. Revogue um antes.` }, { status: 400 });
  const t = await criarTokenExtensao(uid, typeof corpo.nome === "string" ? corpo.nome : "");
  return Response.json({ token: t }, { status: 201, headers: { "Cache-Control": "no-store" } });
}
