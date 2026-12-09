// Funil único: motivos de perda para o card que sai da etapa atual. GET ?leadId=
import { naoAutenticado, usuarioDaRequisicao } from "@/lib/comercial/auth/requisicao";
import { motivosParaPerda } from "@/lib/crm/funil-unico-servidor";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  if (!(await usuarioDaRequisicao(req))) return naoAutenticado();
  const leadId = new URL(req.url).searchParams.get("leadId");
  if (!leadId) return Response.json({ erro: "leadId obrigatório" }, { status: 400 });
  const r = await motivosParaPerda(leadId);
  return r ? Response.json(r) : Response.json({ erro: "Lead não encontrado" }, { status: 404 });
}
