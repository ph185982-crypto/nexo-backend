// Chamadas da API pelo navegador passam por apiUrl() (src/lib/api-url.ts): sob /comercial elas vão para
// /comercial/api/… (endereço sob a Central). Proíbe fetch("/api…") escrito à mão no resto do código.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { apiUrl, prefixoDaPagina } from "@/lib/api-url";

const SRC = path.join(process.cwd(), "src");
const HELPER = path.join("src", "lib", "api-url.ts");
const arquivos = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
  const p = path.join(dir, e.name);
  return e.isDirectory() ? arquivos(p) : /\.(ts|tsx|js|jsx)$/.test(e.name) ? [p] : [];
});

test("nenhum fetch(\"/api…\") fora do helper apiUrl", () => {
  const achados: string[] = [];
  for (const arq of arquivos(SRC)) {
    const rel = path.relative(process.cwd(), arq);
    if (rel === HELPER) continue;
    const fonte = fs.readFileSync(arq, "utf8");
    for (const m of fonte.matchAll(/\bfetch\(\s*['"`]\/api/g)) {
      achados.push(`${rel}:${fonte.slice(0, m.index).split("\n").length}`);
    }
  }
  assert.deepEqual(achados, [], "use fetch(apiUrl(\"/api/…\"))");
  assert.match(fs.readFileSync(path.join(SRC, "lib", "graphql", "client.ts"), "utf8"), /uri: \(\) => apiUrl\("\/api\/graphql"\)/, "Apollo também passa pelo helper");
});

test("apiUrl: /api no domínio do Vendedor IA, /comercial/api nas páginas do Comercial", () => {
  assert.equal(apiUrl("/api/graphql", "/crm/conversations"), "/api/graphql");
  assert.equal(apiUrl("/api/comercial/quadro?funilId=1", "/comercial/oportunidades"), "/comercial/api/comercial/quadro?funilId=1");
  assert.equal(apiUrl("/api/x", "/comercial"), "/comercial/api/x");
  assert.equal(apiUrl("/api/x", "/comercialx"), "/api/x", "prefixo exato");
  assert.equal(apiUrl("comercial/quadro", "/"), "/api/comercial/quadro");
  assert.equal(prefixoDaPagina("/comercial/p/abc"), "/comercial");
  assert.equal(prefixoDaPagina(), "", "fora do navegador: sem prefixo");
});

// 04/12: a Prospecção, as abas da Configuração da IA e os diálogos do financeiro tinham helpers com fetch(url) cru. Sob
// app.avanteza.com.br/comercial a chamada caía na API da Central (404). Todo fetch de variável em código de navegador
// passa pelo apiUrl (que não mexe em URL já resolvida nem em endereço absoluto).
test("nenhum fetch(variável) sem apiUrl em código de navegador", () => {
  const achados: string[] = [];
  for (const arq of arquivos(SRC)) {
    const rel = path.relative(process.cwd(), arq);
    if (rel === HELPER || rel.includes(`${path.sep}api${path.sep}`) || rel.includes(`${path.sep}lib${path.sep}`)) continue;
    const fonte = fs.readFileSync(arq, "utf8");
    if (!/^\s*["']use client["']/.test(fonte)) continue;
    for (const m of fonte.matchAll(/\bfetch\(\s*(url|u|endpoint|caminho|rota|path)\b/g)) achados.push(`${rel}:${fonte.slice(0, m.index).split("\n").length}`);
  }
  assert.deepEqual(achados, [], "use fetch(apiUrl(url))");
});

test("apiUrl não mexe em URL já resolvida nem em endereço absoluto", () => {
  assert.equal(apiUrl("/comercial/api/x", "/comercial/prospeccao"), "/comercial/api/x");
  assert.equal(apiUrl("https://exemplo.com/api/x", "/comercial"), "https://exemplo.com/api/x");
  assert.equal(apiUrl("/api/prospeccao/orgs", "/comercial/prospeccao"), "/comercial/api/prospeccao/orgs");
});
