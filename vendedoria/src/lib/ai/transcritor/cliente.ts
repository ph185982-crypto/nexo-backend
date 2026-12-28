// Chama a rota interna de transcrição (função separada, porque o modelo é grande). A chamada é assinada com o
// NEXTAUTH_SECRET, que já existe no projeto: nenhuma variável nova.
import { createHash, createHmac, timingSafeEqual } from "node:crypto";

export const ROTA_TRANSCRITOR = "/api/interno/transcrever";
const MAX_BYTES = 4 * 1024 * 1024; // limite do corpo de uma função na Vercel (4,5 MB); dá mais de 20 min de áudio de voz
const VALIDADE_MS = 5 * 60_000;

/** Ligado pela mesma variável que faz o build incluir o modelo (scripts/baixar-transcritor.mjs). */
export const transcritorAtivo = () => Boolean(process.env.VERCEL && process.env.NEXTAUTH_SECRET) && process.env.VERCEL_SUPPORT_LARGE_FUNCTIONS === "1";

const hmac = (ts: string, corpo: Uint8Array, segredo: string) =>
  createHmac("sha256", segredo).update(`transcrever:${ts}:${createHash("sha256").update(corpo).digest("hex")}`).digest("hex");

export function assinar(corpo: Uint8Array, agora = Date.now(), segredo = process.env.NEXTAUTH_SECRET ?? ""): string {
  return `${agora}.${hmac(String(agora), corpo, segredo)}`;
}
export function assinaturaValida(cabecalho: string | null, corpo: Uint8Array, agora = Date.now(), segredo = process.env.NEXTAUTH_SECRET ?? ""): boolean {
  const [ts, mac] = (cabecalho ?? "").split(".");
  if (!segredo || !/^\d+$/.test(ts ?? "") || !/^[0-9a-f]{64}$/.test(mac ?? "") || Math.abs(agora - Number(ts)) > VALIDADE_MS) return false;
  return timingSafeEqual(Buffer.from(mac), Buffer.from(hmac(ts, corpo, segredo)));
}

function base(): string {
  if (process.env.VERCEL_ENV !== "production" && process.env.VERCEL_URL) return `https://${process.env.VERCEL_URL}`;
  return (process.env.NEXTAUTH_URL ?? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL ?? process.env.VERCEL_URL}`).replace(/\/+$/, "");
}

/** Texto do áudio; "" = ouviu e não entendeu fala; null = não conseguiu ouvir (formato, fora do ar). Nunca lança. */
export async function transcreverNoServidor(audio: Buffer): Promise<string | null> {
  if (!audio.length || audio.length > MAX_BYTES) return null;
  try {
    const corpo = new Uint8Array(audio);
    const r = await fetch(`${base()}${ROTA_TRANSCRITOR}`, {
      method: "POST", body: corpo, signal: AbortSignal.timeout(75_000), cache: "no-store",
      headers: { "Content-Type": "application/octet-stream", "x-avz-assinatura": assinar(corpo) },
    });
    const d = (await r.json().catch(() => ({}))) as { texto?: string; segundos?: number; ms?: number; erro?: string };
    if (!r.ok) { console.error(`[Transcritor] HTTP ${r.status}: ${d.erro ?? ""}`); return null; }
    console.log(`[Transcritor] ${d.segundos} s de áudio em ${d.ms} ms`);
    return d.texto?.trim() ?? "";
  } catch (e) {
    console.error("[Transcritor]", e instanceof Error ? e.message : e);
    return null;
  }
}
