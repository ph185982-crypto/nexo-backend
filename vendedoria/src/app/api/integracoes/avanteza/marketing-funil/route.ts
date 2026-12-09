// GET /api/integracoes/avanteza/marketing-funil?from=YYYY-MM-DD&to=YYYY-MM-DD
// Funil por anúncio (adSourceId) e dia, para o Marketing da Central. Somente leitura, só agregados.
// Autenticação: Authorization: Bearer <AVANTEZA_METRICS_KEY> (a mesma das métricas). Sem a variável → 503; chave errada → 401.
import { NextRequest, NextResponse } from "next/server";
import { conferirChave, validarIntervalo } from "@/lib/integracoes/avanteza-metricas";
import { calcularFunilMarketing } from "@/lib/integracoes/avanteza-marketing-funil";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 30;

const SEM_CACHE = { "Cache-Control": "no-store" };
const json = (corpo: unknown, status: number, extra: Record<string, string> = {}) =>
  NextResponse.json(corpo, { status, headers: { ...SEM_CACHE, ...extra } });

export async function GET(req: NextRequest) {
  const auth = conferirChave(req.headers.get("authorization"), process.env.AVANTEZA_METRICS_KEY);
  if (auth === "sem-chave-configurada") return json({ error: "integração não configurada" }, 503);
  if (auth !== "ok") return json({ error: "não autorizado" }, 401, { "WWW-Authenticate": 'Bearer realm="avanteza-marketing"' });

  const sp = req.nextUrl.searchParams;
  const v = validarIntervalo(sp.get("from"), sp.get("to"));
  if (!v.ok) return json({ error: v.erro }, 400);

  try {
    return json(await calcularFunilMarketing(v.de, v.ate), 200);
  } catch (e) {
    console.error("[marketing-funil] falha:", e instanceof Error ? e.message : "erro");
    return json({ error: "falha ao calcular o funil" }, 500);
  }
}
