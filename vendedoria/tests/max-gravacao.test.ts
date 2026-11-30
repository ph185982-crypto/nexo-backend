// Max: "confirmação sem gravação" (26–28/11/2026). A DeepSeek respondia "✓ R$ 19,78 — Mercado (25/11)" sem
// chamar registrar_transacao: nada ia para o banco e a data vinha copiada de mensagens antigas.
import test from "node:test";
import assert from "node:assert/strict";
import { pareceLancamento, respostaAfirmaRegistro, usuarioDisseData, limparDataCopiada } from "@/lib/max/lancamento";

const temBanco = Boolean(process.env.DATABASE_URL);

test("lançamento: reconhece gastos, aportes e recebimentos; não confunde conversa", () => {
  for (const t of ["19,78 mercado", "44,50 supermercado \n400 Lorena despesa show man", "R$ 20 janta", "Guardei 63", "63 guardei", "recebi 1200 do cliente", "550,00 assinatura claude code"])
    assert.equal(pareceLancamento(t), true, t);
  for (const t of ["quanto gastei hoje?", "me mostra o extrato", "oi", "como está a meta da reserva?", ""])
    assert.equal(pareceLancamento(t), false, t);
});

test("resposta que afirma registro e data dita pelo dono", () => {
  assert.equal(respostaAfirmaRegistro("✓ R$ 19,78 — Mercado [Alimentação] (25/11)"), true);
  assert.equal(respostaAfirmaRegistro("Registrei a despesa de R$ 30,00"), true);
  assert.equal(respostaAfirmaRegistro("Seu saldo hoje é R$ 10"), false);
  for (const t of ["30 gasolina ontem", "dia 20 100 mercado", "100 mercado 20/11", "200 almoço segunda"]) assert.equal(usuarioDisseData(t), true, t);
  for (const t of ["19,78 mercado", "Guardei 63", "100 gasolina"]) assert.equal(usuarioDisseData(t), false, t);
  assert.deepEqual(limparDataCopiada("registrar_transacao", { valor: 1, data: "2026-11-25" }, "19,78 mercado"), { valor: 1 }, "data copiada some");
  assert.deepEqual(limparDataCopiada("registrar_transacao", { valor: 1, data: "2026-11-25" }, "19,78 mercado ontem"), { valor: 1, data: "2026-11-25" }, "data dita fica");
  assert.deepEqual(limparDataCopiada("consultar_financas", { data: "x" }, "oi"), { data: "x" }, "outras ferramentas não mudam");
});

test("Max: '✓ registrado' sem ferramenta é barrado — força a ferramenta, grava com a data de hoje; se não grava, avisa", { skip: !temBanco, timeout: 90_000 }, async () => {
  process.env.DEEPSEEK_API_KEY = "chave-falsa-de-teste";
  process.env.OWNER_WHATSAPP_NUMBER = "5562900000001";
  const { prisma } = await import("@/lib/prisma/client");
  const { marcarDeepseekSemSaldo } = await import("@/lib/ai/deepseek");
  const { runMaxAgent } = await import("@/lib/max/loop");
  const { getBrasiliaDateOnly } = await import("@/lib/max/config");
  marcarDeepseekSemSaldo(0, 0);

  type Chamada = { tool_choice?: string; msgs: number };
  const chamadas: Chamada[] = [];
  let modo: "mente_e_corrige" | "mente_sempre" = "mente_e_corrige";
  const tag = `gravacao-${Date.now()}`;
  const fetchOriginal = globalThis.fetch;
  globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
    if (!String(url).includes("api.deepseek.com")) return fetchOriginal(url, init);
    const corpo = JSON.parse(String(init?.body)) as { messages: Array<{ role: string; content: string }>; tool_choice?: string };
    chamadas.push({ tool_choice: corpo.tool_choice, msgs: corpo.messages.length });
    const ultimo = corpo.messages[corpo.messages.length - 1];
    const resp = (message: unknown) => new Response(JSON.stringify({ choices: [{ message }] }), { status: 200 });
    if (ultimo.role === "tool") return resp({ role: "assistant", content: `✓ R$ 19,78 — ${tag} registrado` });
    if (corpo.tool_choice === "required") {
      if (modo === "mente_sempre") return resp({ role: "assistant", content: "✓ registrado!" });
      return resp({
        role: "assistant", content: null,
        tool_calls: [{ id: "t1", function: { name: "registrar_transacao", arguments: JSON.stringify({
          tipo: "despesa", valor: 19.78, descricao: tag, categoria: "Alimentação", tipo_negocio: "pessoal", data: "2026-11-25",
        }) } }],
      });
    }
    // 1ª chamada: a "mentira" — confirma sem chamar a ferramenta, com a data copiada do histórico.
    return resp({ role: "assistant", content: "✓ R$ 19,78 — Mercado [Alimentação] (25/11)" });
  }) as typeof fetch;

  try {
    const resposta = await runMaxAgent("19,78 mercado");
    const tx = await prisma.transacao.findFirst({ where: { descricao: tag } });
    assert.ok(tx, "a transação foi gravada de verdade");
    assert.equal(tx?.valor, 19.78);
    assert.equal(tx?.data_transacao.toISOString().slice(0, 10), getBrasiliaDateOnly().toISOString().slice(0, 10), "a data copiada (25/11) foi descartada: vale hoje");
    assert.match(resposta, /registrado/);
    assert.ok(chamadas.some((c) => c.tool_choice === "required"), "forçou a ferramenta");

    // Se mesmo forçado o modelo não chama a ferramenta: o dono é avisado, sem falsa confirmação.
    modo = "mente_sempre";
    const antes = await prisma.transacao.count();
    const semGravar = await runMaxAgent("12 lanche");
    assert.equal(await prisma.transacao.count(), antes, "nada gravado");
    assert.match(semGravar, /nada foi registrado/);
    assert.doesNotMatch(semGravar, /✓/);
  } finally {
    globalThis.fetch = fetchOriginal;
    await prisma.transacao.deleteMany({ where: { descricao: tag } });
    await prisma.conversaMax.deleteMany({ where: { content: { in: ["19,78 mercado", "12 lanche"] } } });
    await prisma.$disconnect();
  }
});
