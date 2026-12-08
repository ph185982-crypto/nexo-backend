// Max: lançamento repetido (08/12/2026) — os casos reais de dezembro (descrições e horários) e a migração que apagou as cópias.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { descricaoParecida, ehPossivelRepetido, type LancamentoComparavel } from "@/lib/max/repetido";

const dia = (s: string) => new Date(`${s}T00:00:00.000Z`);
const L = (descricao: string, valor: number, data: string, criado?: string, extra: Partial<LancamentoComparavel> = {}): LancamentoComparavel =>
  ({ tipo: "despesa", tipo_negocio: "pessoal", descricao, valor, data_transacao: dia(data), criado_em: criado ? new Date(criado) : undefined, ...extra });

test("descrição parecida: mesma coisa escrita diferente; coisas diferentes não", () => {
  assert.ok(descricaoParecida("Equatorial (energia)", "Equatorial - energia"));
  assert.ok(descricaoParecida("Fatura Bradesco", "Cartão Bradesco"));
  assert.ok(descricaoParecida("Árvore de Natal", "arvore de natal"));
  assert.ok(descricaoParecida("Lanche", "lanche"));
  assert.ok(!descricaoParecida("Etanol", "Uber"));
  assert.ok(!descricaoParecida("Conta: Água", "Conta: Internet"), "palavras genéricas não contam");
});

test("casos reais de dezembro viram pergunta; gastos novos de verdade passam direto", () => {
  // mesmo dia, horas depois (07/12: Mercado às 22:57 e de novo às 23:13; Etanol às 10:53 e às 23:13)
  assert.ok(ehPossivelRepetido(L("Mercado", 20.53, "2026-12-07"), L("Mercado", 20.53, "2026-12-07", "2026-12-08T01:57:24Z"), new Date("2026-12-08T02:13:00Z")));
  assert.ok(ehPossivelRepetido(L("Etanol", 100, "2026-12-07"), L("Etanol", 100, "2026-12-07", "2026-12-07T13:53:56Z"), new Date("2026-12-08T02:13:00Z")));
  assert.ok(ehPossivelRepetido(L("Equatorial (energia)", 327.31, "2026-12-06"), L("Equatorial - energia", 327.31, "2026-12-06", "2026-12-06T20:50:31Z")));
  // manhã seguinte com a data de hoje (Árvore de Natal: 02/12 23:56 → de novo 03/12 11:33)
  assert.ok(ehPossivelRepetido(L("Árvore de Natal", 104.98, "2026-12-03"), L("Árvore de Natal", 104.98, "2026-12-02", "2026-12-03T02:56:14Z"), new Date("2026-12-03T14:33:05Z")));
  // abastecimentos reais em dias diferentes (03/12 22:07 e 05/12 12:36): não pergunta
  assert.ok(!ehPossivelRepetido(L("Etanol", 100, "2026-12-05"), L("Etanol", 100, "2026-12-03", "2026-12-04T01:07:13Z"), new Date("2026-12-05T15:36:02Z")));
  // dia vizinho mas gravado há mais de 36 h: não pergunta
  assert.ok(!ehPossivelRepetido(L("Estacionamento shopping", 6, "2026-12-07"), L("Estacionamento shopping", 6, "2026-12-06", "2026-12-05T10:00:00Z"), new Date("2026-12-07T13:53:56Z")));
  // valor, tipo ou escopo diferentes: nunca
  assert.ok(!ehPossivelRepetido(L("Lanche", 34, "2026-12-03"), L("Lanche", 8.44, "2026-12-03", "2026-12-03T10:00:00Z")));
  assert.ok(!ehPossivelRepetido(L("Salário", 100, "2026-12-05", undefined, { tipo: "receita" }), L("Salário", 100, "2026-12-05", "2026-12-05T10:00:00Z")));
  assert.ok(!ehPossivelRepetido(L("Mercado", 20, "2026-12-05", undefined, { tipo_negocio: "nexo" }), L("Mercado", 20, "2026-12-05", "2026-12-05T10:00:00Z")));
});

test("o Max só grava o repetido com confirmação do Pedro (confirmar_repetido)", () => {
  const src = readFileSync(new URL("../src/lib/max/tools/transacoes.ts", import.meta.url), "utf8");
  assert.match(src, /if \(args\.confirmar_repetido !== true\)/);
  assert.match(src, /NAO REGISTREI: possivel lancamento repetido/);
  const defs = readFileSync(new URL("../src/lib/max/tools/definitions.ts", import.meta.url), "utf8");
  assert.match(defs, /confirmar_repetido: \{\s*type: "boolean"/);
});

test("migração das duplicatas de dezembro: 12 cópias, confere cada uma, nunca apaga o original, guarda histórico", () => {
  const sql = readFileSync(new URL("../prisma/migrations/20261208000000_pessoal_duplicatas_dez/migration.sql", import.meta.url), "utf8");
  const pares = [...sql.matchAll(/\('([0-9a-f-]{36})', '([0-9a-f-]{36})', '[^']+', ([\d.]+), DATE '(\d{4}-\d{2}-\d{2})'\)/g)];
  assert.equal(pares.length, 12);
  assert.equal(new Set(pares.map((p) => p[1])).size, 12, "cada cópia uma vez");
  for (const p of pares) assert.notEqual(p[1], p[2], "a cópia nunca é o original");
  const dez = pares.filter((p) => p[4].startsWith("2026-12")).reduce((s, p) => s + Number(p[3]), 0);
  assert.equal(Math.round(dez * 100) / 100, 2960.37);
  assert.match(sql, /IF NOT EXISTS \(SELECT 1 FROM "max_transacoes" WHERE "id" = par\.manter/);
  assert.match(sql, /"tipo_negocio" <> 'pessoal'/);
  assert.match(sql, /'Transacao', t\."id", 'excluido', to_jsonb\(t\)/);
  assert.match(sql, /UPDATE "max_contas_pagar" AS k SET "transacao_id" = par\.manter/);
});

test("migração das respostas do Pedro: estacionamento, Arquiplam e empréstimo do Fernando, com as mesmas travas", () => {
  const sql = readFileSync(new URL("../prisma/migrations/20261208010000_pessoal_respostas_pedro/migration.sql", import.meta.url), "utf8");
  const linhas = sql.match(/\('[0-9a-f-]{36}', '(despesa|receita)', '[0-9a-f-]{36}'/g) ?? [];
  assert.equal(linhas.length, 3);
  assert.match(sql, /'Estacionamento shopping', 6, DATE '2026-12-07'/);
  assert.match(sql, /'Recebimento da Arquiplam', 1200, DATE '2026-09-13'/);
  assert.match(sql, /'empréstimo com Fernando', 450, DATE '2026-10-21'/);
  assert.match(sql, /registro que fica % não existe/);
  assert.match(sql, /'excluido', to_jsonb\(t\)/);
});

test("salário de novembro: R$ 2.365,69, pessoal, só se ainda não houver salário no mês", () => {
  const sql = readFileSync(new URL("../prisma/migrations/20261208020000_pessoal_salario_novembro/migration.sql", import.meta.url), "utf8");
  assert.match(sql, /'receita', 2365\.69, 'Salário IEL', 'Salário', 'pessoal'/);
  assert.match(sql, /DATE '2026-11-05', '2026-11'/);
  assert.match(sql, /salário de novembro já existe: nada feito/);
});

test("lotes reprocessados de 24/09 e 28-29/11: 10 cópias, fica o primeiro lote e a oferta como despesa", () => {
  const sql = readFileSync(new URL("../prisma/migrations/20261208030000_pessoal_duplicatas_set_nov/migration.sql", import.meta.url), "utf8");
  const linhas = sql.match(/\('[0-9a-f-]{36}', '(despesa|receita)', '[0-9a-f-]{36}'/g) ?? [];
  assert.equal(linhas.length, 10);
  assert.match(sql, /'receita', '21ab8b9f-b673-4556-80de-8613e4cc6791', 'despesa', 'Oferta Pastor Fábio', 500/);
  assert.match(sql, /registro que fica % não existe/);
  assert.match(sql, /'excluido', to_jsonb\(t\)/);
});

test("manutenção do carro: saem os 2 lançamentos de 16/11 só se as 2 parcelas estiverem nas contas a pagar", () => {
  const sql = readFileSync(new URL("../prisma/migrations/20261208040000_pessoal_manutencao_carro/migration.sql", import.meta.url), "utf8");
  assert.match(sql, /'Manutenção do carro 2x cartão', 438/);
  assert.match(sql, /'Manutenção do carro \(parcela 1\/2 no cartão\)', 219/);
  assert.match(sql, /<> 2 THEN\s+RAISE NOTICE 'parcelas da manutenção não estão nas contas a pagar: nada apagado'/);
  assert.match(sql, /'excluido', to_jsonb\(t\)/);
});

test("prévia da Vercel não aplica migração (mesmo banco da produção)", () => {
  const src = readFileSync(new URL("../scripts/db-deploy.mjs", import.meta.url), "utf8");
  const corte = src.indexOf('process.env.VERCEL_ENV === "preview"');
  assert.ok(corte > 0 && corte < src.indexOf('run(["migrate", "deploy"') || corte < src.indexOf("migrate"), "o corte vem antes de qualquer migração");
  assert.ok(corte < src.indexOf("const url ="), "sai antes até de ler a URL do banco");
});
