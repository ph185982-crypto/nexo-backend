// Agenda integrada da Central: ligações e consultorias que a IA marcou.
// GET    /api/integracoes/avanteza/agenda?de=<ISO|AAAA-MM-DD>&ate=<ISO|AAAA-MM-DD> → { ligacoes }
// PATCH  /api/integracoes/avanteza/agenda { id, inicio?, duracao?, nome? } → { ligacao } (não avisa o lead)
// DELETE /api/integracoes/avanteza/agenda { id } → { ligacao } cancelada (não avisa o lead)
// Authorization: Bearer <AVANTEZA_CRM_KEY> (sem a variável: 503; chave errada: 401). Regras em src/lib/comercial/integracao/agenda*.ts.
import { comChaveAvanteza, corpoJson } from "@/lib/comercial/integracao/avanteza";
import { ligacoesParaCentral, lerPeriodo } from "@/lib/comercial/integracao/agenda";
import { editarLigacao, ErroAgenda, excluirLigacao, lerMudanca } from "@/lib/comercial/integracao/agenda-editar";
import { ErroEntrada } from "@/lib/comercial/validar";

export const dynamic = "force-dynamic";
export const maxDuration = 60; // espera a trava da conversa quando a IA está respondendo

export const GET = (req: Request) => comChaveAvanteza(req, async () => {
  const { de, ate } = lerPeriodo(new URL(req.url));
  return Response.json({ ligacoes: await ligacoesParaCentral(de, ate) }, { headers: { "Cache-Control": "no-store" } });
});

const mudar = (req: Request, fazer: (id: string, corpo: Record<string, unknown>) => Promise<unknown>) => comChaveAvanteza(req, async () => {
  const c = await corpoJson(req);
  if (typeof c.id !== "string" || !/^[\w-]{1,60}$/.test(c.id)) throw new ErroEntrada("Compromisso inválido");
  try {
    return Response.json({ ligacao: await fazer(c.id, c) }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    if (e instanceof ErroAgenda) return Response.json({ erro: e.message }, { status: e.status });
    throw e;
  }
});

export const PATCH = (req: Request) => mudar(req, (id, c) => editarLigacao(id, lerMudanca(c)));
export const DELETE = (req: Request) => mudar(req, (id) => excluirLigacao(id));
