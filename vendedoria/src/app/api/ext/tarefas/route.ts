import { json, preflight, rotaExt, corpoJson, ErroExt } from "@/lib/extensao/http";
import { tarefasDoLead } from "@/lib/extensao/painel";
import { criarTarefaDoLead } from "@/lib/extensao/acoes";
import { prisma } from "@/lib/prisma/client";

export const dynamic = "force-dynamic";
export const OPTIONS = preflight;
export const GET = rotaExt(async (req) => {
  const leadId = new URL(req.url).searchParams.get("leadId");
  if (!leadId) throw new ErroExt(400, "Informe o leadId");
  if (!(await prisma.lead.findUnique({ where: { id: leadId }, select: { id: true } }))) throw new ErroExt(404, "Lead não encontrado");
  return json(req, await tarefasDoLead(leadId));
});
export const POST = rotaExt(async (req, u) => {
  const c = await corpoJson(req);
  return json(req, { tarefa: await criarTarefaDoLead({ leadId: c.leadId, titulo: c.titulo, prazoEm: c.prazoEm }, u) }, 201);
});
