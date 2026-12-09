// Agenda integrada da Central: ligações que a IA marcou (só leitura).
// GET /api/integracoes/avanteza/agenda?de=<ISO|AAAA-MM-DD>&ate=<ISO|AAAA-MM-DD>
// Authorization: Bearer <AVANTEZA_CRM_KEY> (sem a variável: 503; chave errada: 401). Regras em src/lib/comercial/integracao/agenda.ts.
import { comChaveAvanteza } from "@/lib/comercial/integracao/avanteza";
import { ligacoesParaCentral, lerPeriodo } from "@/lib/comercial/integracao/agenda";

export const dynamic = "force-dynamic";

export const GET = (req: Request) => comChaveAvanteza(req, async () => {
  const { de, ate } = lerPeriodo(new URL(req.url));
  return Response.json({ ligacoes: await ligacoesParaCentral(de, ate) }, { headers: { "Cache-Control": "no-store" } });
});
