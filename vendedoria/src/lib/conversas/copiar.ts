// O que dá para copiar de uma mensagem (menu de segurar o dedo, 30/12/2026). Sem React: tests/conversas-copiar.test.ts.
import { telefoneBr, type Mensagem } from "./tela";

/** Texto da mensagem como a pessoa lê. `null`: não há o que copiar (foto, vídeo, áudio sem transcrição). */
export function textoParaCopiar(m: Pick<Mensagem, "content" | "type">): string | null {
  if (m.type === "AUDIO") return m.content.match(/^\[Áudio transcrito\]:\s*([\s\S]+)$/)?.[1].trim() || null;
  if (m.type === "LOCATION") {
    const c = m.content.match(/lat:([-\d.]+)\s+lng:([-\d.]+)/);
    return c ? `https://www.google.com/maps?q=${c[1]},${c[2]}` : null;
  }
  if (m.type !== "TEXT") return null;
  if (m.content.startsWith("[CONTATO_CARD]")) return m.content.match(/phones="([^"]+)"/)?.[1] ?? null;
  return m.content.trim() || null;
}

export interface Trecho { rotulo: string; valor: string }
/** Link, e-mail, CNPJ e telefone soltos no meio do texto: copiar só isso evita ficar escolhendo letra por letra. */
export function trechosUteis(texto: string): Trecho[] {
  const achados: Trecho[] = [];
  let resto = texto;
  const pegar = (rotulo: string, re: RegExp, limpar: (v: string) => string = (v) => v) => {
    resto = resto.replace(re, (v) => { const valor = limpar(v); if (!achados.some((a) => a.valor === valor)) achados.push({ rotulo, valor }); return " "; });
  };
  pegar("link", /https?:\/\/\S+/g, (v) => v.replace(/[.,;:!?)\]]+$/, ""));
  pegar("e-mail", /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g);
  pegar("CNPJ", /(?<!\d)\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}(?!\d)/g);
  pegar("telefone", /(?<![\d/])(?:\+?55 ?)?\(?[1-9]\d\)? ?9 ?\d{4}[- ]?\d{4}(?!\d)/g, telefoneBr);
  return achados.filter((a) => a.valor !== texto.trim()).slice(0, 3);
}

/** Copia; no iPhone antigo, ou sem permissão no quadro, usa o jeito clássico. */
export async function copiar(texto: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(texto); return true; } catch { /* tenta abaixo */ }
  const c = document.createElement("textarea");
  c.value = texto; c.readOnly = true; c.style.cssText = "position:fixed;top:0;left:0;opacity:0;font-size:16px";
  document.body.appendChild(c); c.select(); c.setSelectionRange(0, texto.length);
  let ok = false;
  try { ok = document.execCommand("copy"); } catch { /* o navegador não deixou */ }
  c.remove();
  return ok;
}
