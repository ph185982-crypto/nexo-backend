// Funil v2: marcar que o cliente já entrou no grupo de diagnóstico (etiqueta no lead). POST { leadId, noGrupo }
import { naoAutenticado, usuarioDaRequisicao } from "@/lib/comercial/auth/requisicao";
import { marcarGrupo } from "@/lib/crm/funil-v2-servidor";

export async function POST(req: Request) {
  if (!(await usuarioDaRequisicao(req))) return naoAutenticado();
  const c = (await req.json().catch(() => null)) as { leadId?: string; noGrupo?: boolean } | null;
  if (!c?.leadId || typeof c.noGrupo !== "boolean") return Response.json({ erro: "Informe o lead" }, { status: 400 });
  return (await marcarGrupo(c.leadId, c.noGrupo)) ? Response.json({ ok: true }) : Response.json({ erro: "Lead não encontrado" }, { status: 404 });
}
