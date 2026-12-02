// Max: "recebi/paguei …" que casa com mais de uma pendência vira pergunta (24/11/2026: "Assessoria Shopee —
// parcela 2/12" baixou a Maria LADIES, R$ 1.997, em vez da Vulk, R$ 1.200).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { avaliarBaixa, parcelaCitada, type Pendencia } from "@/lib/max/casar-pendencia";
import { MAX_TOOLS } from "@/lib/max/tools/definitions";

// Estado de 02/12/2026 (receitas previstas pendentes), lido pelo conector.
const MARIA: Pendencia = { id: "maria-p2", descricao: "Assessoria Shopee e Mercado Livre — parcela 2/12", cliente: "Maria LADIES", valor: 1997, data: "2026-12-07", parcela_numero: 2, parcelas_total: 12 };
const VULK: Pendencia = { id: "vulk-p2", descricao: "Assessoria Shopee — parcela 2/12", cliente: "Rodrigo | Vulk", valor: 1200, data: "2026-12-25", parcela_numero: 2, parcelas_total: 12 };
const UFFIR: Pendencia = { id: "uffir-p1", descricao: "UFFIR — parcela 1/12", cliente: "UFFIR", valor: 1200, data: "2026-12-07", parcela_numero: 1, parcelas_total: 12 };
const ARQ: Pendencia = { id: "arq-p1", descricao: "Arquiplan — parcela 1", cliente: "Arquiplan", valor: 1500, data: "2026-12-07", parcela_numero: 1, parcelas_total: null };
const NICO: Pendencia = { id: "nico-p1", descricao: "Assessoria Nicoletti — parcela 1", cliente: "Nicoletti", valor: 2000, data: "2026-12-19", parcela_numero: 1, parcelas_total: null };
const REI: Pendencia = { id: "rei-p2", descricao: "Rei Doces — parcela 2", cliente: "Rei Doces", valor: 800, data: "2026-12-13", parcela_numero: 2, parcelas_total: null };
const TODAS = [MARIA, VULK, UFFIR, ARQ, NICO, REI];
const base = { verbo: "confirme" };

test("parcelaCitada: '2/12', 'parcela 2', 'parcela 2 de 12'", () => {
  assert.equal(parcelaCitada("Assessoria Shopee — parcela 2/12"), 2);
  assert.equal(parcelaCitada("parcela 2"), 2);
  assert.equal(parcelaCitada("parcela 2 de 12"), 2);
  assert.equal(parcelaCitada("Vulk 3/12"), 3);
  assert.equal(parcelaCitada("o Rodrigo pagou"), null);
});

test("caso real: 'Assessoria Shopee — parcela 2/12' casa com Maria e Vulk → pergunta, mesmo com o id da Maria", () => {
  const ref = "Assessoria Shopee — parcela 2/12";
  for (const id of [MARIA.id, VULK.id]) {
    const d = avaliarBaixa({ ...base, referencia: ref, idEscolhido: id }, TODAS);
    assert.equal(d.ok, false);
    if (d.ok) return;
    assert.equal(d.motivo, "ambigua");
    // lista as duas opções com cliente, valor e vencimento; não lista quem não combina
    assert.match(d.mensagem, /Maria LADIES/);
    assert.match(d.mensagem, /R\$\s?1\.997,00/);
    assert.match(d.mensagem, /07\/12\/2026/);
    assert.match(d.mensagem, /Rodrigo \| Vulk/);
    assert.match(d.mensagem, /R\$\s?1\.200,00/);
    assert.match(d.mensagem, /25\/12\/2026/);
    assert.match(d.mensagem, /NAO confirme nada ainda/);
    assert.doesNotMatch(d.mensagem, /UFFIR|Arquiplan|Nicoletti|Rei Doces/);
  }
});

test("o valor citado desfaz a dúvida: R$ 1.200 é a Vulk", () => {
  const ref = "Assessoria Shopee — parcela 2/12";
  assert.deepEqual(avaliarBaixa({ ...base, referencia: ref, valor: 1200, idEscolhido: VULK.id }, TODAS), { ok: true });
  const errada = avaliarBaixa({ ...base, referencia: ref, valor: 1200, idEscolhido: MARIA.id }, TODAS);
  assert.equal(errada.ok, false);
  if (!errada.ok) {
    assert.equal(errada.motivo, "outra-escolha");
    assert.match(errada.mensagem, /Vulk/);
  }
});

test("a resposta do Pedro ('a da Vulk') identifica sozinha; o cliente também", () => {
  assert.deepEqual(avaliarBaixa({ ...base, referencia: "Vulk", idEscolhido: VULK.id }, TODAS), { ok: true });
  assert.deepEqual(avaliarBaixa({ ...base, referencia: "o Rodrigo pagou", idEscolhido: VULK.id }, TODAS), { ok: true });
  assert.deepEqual(avaliarBaixa({ ...base, referencia: "Recebi a Maria LADIES parcela 2", idEscolhido: MARIA.id }, TODAS), { ok: true });
  assert.deepEqual(avaliarBaixa({ ...base, referencia: "caiu o pagamento da UFFIR", idEscolhido: UFFIR.id }, TODAS), { ok: true });
});

test("escolha_confirmada (Pedro já respondeu) não pergunta de novo", () => {
  assert.deepEqual(avaliarBaixa({ ...base, referencia: "Assessoria Shopee — parcela 2/12", idEscolhido: VULK.id, escolhaConfirmada: true }, TODAS), { ok: true });
});

test("modelo escolheu outro item que não é o da frase → barra e mostra os dois", () => {
  const d = avaliarBaixa({ ...base, referencia: "Recebi a UFFIR", idEscolhido: ARQ.id }, TODAS);
  assert.equal(d.ok, false);
  if (!d.ok) {
    assert.equal(d.motivo, "outra-escolha");
    assert.match(d.mensagem, /UFFIR/);
    assert.match(d.mensagem, /Arquiplan/);
  }
});

test("sem referência não grava; nada na lista combina → lista as pendências", () => {
  const sem = avaliarBaixa({ ...base, idEscolhido: VULK.id }, TODAS);
  assert.equal(sem.ok, false);
  if (!sem.ok) assert.equal(sem.motivo, "sem-referencia");
  const nada = avaliarBaixa({ ...base, referencia: "Padaria do Zé", idEscolhido: VULK.id }, TODAS);
  assert.equal(nada.ok, false);
  if (!nada.ok) {
    assert.equal(nada.motivo, "sem-correspondencia");
    assert.match(nada.mensagem, /Vulk/);
  }
});

test("pagamento parcial (valor diferente) não bloqueia um item único; um só candidato passa", () => {
  assert.deepEqual(avaliarBaixa({ ...base, referencia: "Arquiplan", valor: 700, idEscolhido: ARQ.id }, TODAS), { ok: true });
  assert.deepEqual(avaliarBaixa({ ...base, referencia: "Rei Doces", idEscolhido: REI.id }, TODAS), { ok: true });
});

test("contas a pagar: duas 'Energia' abertas → pergunta; com o vencimento/valor certo passa", () => {
  const e1: Pendencia = { id: "e1", descricao: "Energia", valor: 366, data: "2026-11-30" };
  const e2: Pendencia = { id: "e2", descricao: "Energia casa da praia", valor: 180, data: "2026-12-10" };
  const agua: Pendencia = { id: "a1", descricao: "Água", valor: 200, data: "2026-11-30" };
  const v = { verbo: "pague" };
  const d = avaliarBaixa({ ...v, referencia: "paguei a energia", idEscolhido: e1.id }, [e1, e2, agua]);
  assert.equal(d.ok, false);
  if (!d.ok) assert.equal(d.motivo, "ambigua");
  assert.deepEqual(avaliarBaixa({ ...v, referencia: "paguei a energia", valor: 366, idEscolhido: e1.id }, [e1, e2, agua]), { ok: true });
  assert.deepEqual(avaliarBaixa({ ...v, referencia: "paguei a água", idEscolhido: agua.id }, [e1, e2, agua]), { ok: true });
});

test("ferramentas e prompt: referencia/escolha_confirmada existem e as regras estão no prompt; gestao usa a trava", () => {
  for (const nome of ["gerenciar_receita_prevista", "gerenciar_conta_pagar"]) {
    const t = MAX_TOOLS.find((x) => x.function.name === nome);
    const props = (t?.function.parameters as { properties: Record<string, unknown> }).properties;
    for (const k of ["referencia", "valor_citado", "escolha_confirmada"]) assert.ok(k in props, `${nome}.${k}`);
  }
  const gestao = readFileSync("src/lib/max/tools/gestao.ts", "utf8");
  assert.equal((gestao.match(/avaliarBaixa\(/g) ?? []).length, 3, "confirmar, pagar e cancelar");
  const prompt = readFileSync("src/lib/max/prompt.ts", "utf8");
  assert.match(prompt, /Nunca escolha sozinho entre itens parecidos/);
  assert.match(prompt, /escolha_confirmada:true/);
});

const temBanco = Boolean(process.env.DATABASE_URL);

test("banco: 'Assessoria … parcela 2/12' com duas parcelas parecidas não baixa nada até o Pedro escolher; conta a pagar idem", { skip: !temBanco, timeout: 60_000 }, async () => {
  const { prisma } = await import("@/lib/prisma/client");
  const { gerenciarReceitaPrevista, gerenciarContaPagar } = await import("@/lib/max/tools/gestao");
  const tag = `amb${Date.now()}`;
  const D = (s: string) => new Date(`${s}T00:00:00Z`);
  const mk = (cliente: string, desc: string, valor: number, dia: string) =>
    prisma.receitaPrevistaMax.create({ data: { descricao: `${desc} ${tag} — parcela 2/12`, valor, data_prevista: D(dia), cliente, tipo_negocio: "nexo", parcela_numero: 2, parcelas_total: 12 } });
  const maria = await mk("Maria", "Assessoria", 1997, "2032-07-07");
  const vulk = await mk("Vulk", "Assessoria", 1200, "2032-07-25");
  const c1 = await prisma.contaPagarMax.create({ data: { descricao: `Energia ${tag}`, valor: 366, data_vencimento: D("2032-07-10"), tipo_negocio: "pessoal" } });
  const c2 = await prisma.contaPagarMax.create({ data: { descricao: `Energia ${tag} praia`, valor: 180, data_vencimento: D("2032-07-12"), tipo_negocio: "pessoal" } });
  const txs = () => prisma.transacao.count({ where: { descricao: { contains: tag } } });
  try {
    // o modelo escolheu a Maria sozinho: barrado, nada gravado, lista as duas
    const r1 = await gerenciarReceitaPrevista({ acao: "confirmar", id: maria.id, referencia: `Assessoria ${tag} — parcela 2/12` });
    assert.match(r1, /MAIS DE UM ITEM/);
    assert.match(r1, /R\$\s?1\.997,00/);
    assert.match(r1, /R\$\s?1\.200,00/);
    assert.equal(await txs(), 0);
    assert.equal((await prisma.receitaPrevistaMax.findUnique({ where: { id: maria.id } }))?.status, "pendente");
    // o Pedro respondeu "a da Vulk": a referência identifica sozinha; só a Vulk é baixada
    const r2 = await gerenciarReceitaPrevista({ acao: "confirmar", id: vulk.id, referencia: `Assessoria ${tag} Vulk`, valor_citado: 1200 });
    assert.match(r2, /confirmada/);
    assert.equal((await prisma.receitaPrevistaMax.findUnique({ where: { id: vulk.id } }))?.status, "recebida");
    assert.equal((await prisma.receitaPrevistaMax.findUnique({ where: { id: maria.id } }))?.status, "pendente");
    assert.equal(await txs(), 1);
    // contas: duas "Energia" → pergunta; com escolha confirmada paga só a escolhida
    assert.match(await gerenciarContaPagar({ acao: "pagar", id: c1.id, referencia: `paguei a Energia ${tag}` }), /MAIS DE UM ITEM/);
    assert.equal((await prisma.contaPagarMax.findUnique({ where: { id: c1.id } }))?.status, "pendente");
    assert.match(await gerenciarContaPagar({ acao: "pagar", id: c1.id, referencia: `Energia ${tag}`, escolha_confirmada: true }), /paga/);
    assert.equal((await prisma.contaPagarMax.findUnique({ where: { id: c1.id } }))?.status, "paga");
    assert.equal((await prisma.contaPagarMax.findUnique({ where: { id: c2.id } }))?.status, "pendente");
  } finally {
    await prisma.transacao.deleteMany({ where: { descricao: { contains: tag } } });
    await prisma.receitaPrevistaMax.deleteMany({ where: { id: { in: [maria.id, vulk.id] } } });
    await prisma.contaPagarMax.deleteMany({ where: { id: { in: [c1.id, c2.id] } } });
  }
});
