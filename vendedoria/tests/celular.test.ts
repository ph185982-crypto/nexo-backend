// O Comercial no celular (29/12/2026): telas que ficavam espremidas em 390px e a tela Disparos, que quebrava ao abrir.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { avisarTelaInteira } from "../src/lib/embutido";

const ler = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
const telas = (dir: string): string[] => readdirSync(dir).flatMap((n) => { const p = join(dir, n); return statSync(p).isDirectory() ? telas(p) : p.endsWith(".tsx") ? [p] : []; });

test("nenhuma opção de lista com valor vazio: o componente lança erro e derruba a tela (foi o caso de Disparos)", () => {
  for (const p of telas(join(process.cwd(), "src"))) assert.doesNotMatch(readFileSync(p, "utf8"), /<SelectItem[^>]*value=(""|\{""\})/, p);
});

test("campos com letra de 16px no celular, senão o iPhone dá zoom ao tocar", () => {
  assert.match(ler("src/app/globals.css"), /@media \(max-width: 767px\) \{\s*input[^{]+textarea, select \{ font-size: 16px !important; \}/);
});

test("agenda empilha os dias e contatos vira lista em telas estreitas", () => {
  assert.match(ler("src/app/comercial/(app)/agenda/page.tsx"), /flex flex-1 flex-col[^"]*sm:grid sm:grid-cols-7/);
  const contatos = ler("src/app/comercial/(app)/contatos/page.tsx");
  assert.match(contatos, /<ul className="[^"]*sm:hidden"/);
  assert.match(contatos, /hidden flex-1 overflow-auto[^"]*sm:block/);
});

test("relatórios: o gráfico usa o que a API manda (dia pronto, conversas e pedidos)", () => {
  const api = ler("src/app/api/dashboard/route.ts"), tela = ler("src/app/crm/reports/page.tsx");
  assert.match(api, /leads: total, convertidos: ok/);
  assert.doesNotMatch(tela, /new Date\(d\.date\)/); // "29/12" não é data para o navegador: aparecia "Invalid Date"
});

test("conversa aberta dentro da Central pede a tela inteira, só na mesma origem; fora da Central não faz nada", () => {
  const g = globalThis as { window?: unknown }, antes = g.window, avisos: unknown[][] = [];
  const postMessage = (...a: unknown[]) => { avisos.push(a); };
  try {
    g.window = { parent: { postMessage }, location: { origin: "https://app.exemplo.com" } };
    avisarTelaInteira(true);
    assert.deepEqual(avisos, [[{ tipo: "comercial:tela-inteira", ligada: true }, "https://app.exemplo.com"]]);
    const sozinha: Record<string, unknown> = { postMessage, location: { origin: "https://app.exemplo.com" } };
    sozinha.parent = sozinha; g.window = sozinha;
    avisarTelaInteira(true);
    assert.equal(avisos.length, 1);
  } finally { g.window = antes; }
});
