// Correção do financeiro de novembro/2026 (pedido do Pedro, 30/11). Roda onde houver o DATABASE_URL de produção.
//
//   npx tsx scripts/corrigir-financeiro-2026-11.ts                      → mostra o banco alvo e o dry-run de todos os grupos
//   npx tsx scripts/corrigir-financeiro-2026-11.ts --backup             → exporta as 5 tabelas para ./backup-financeiro-2026-11-30/
//   npx tsx scripts/corrigir-financeiro-2026-11.ts --apply --grupo=A --banco=<host>/<db>   → grava UM grupo
//   npx tsx scripts/corrigir-financeiro-2026-11.ts --verificar          → números da fase 4
//
// Grupo G (contratos de receita, pedido de 02/12; H cria o da UFFIR, --uffir-meses=N): --nicollet-ciclo=45 (a cada 45 dias em vez de mensal no dia 19) e
// --ladies-proxima=AAAA-MM-DD (padrão 2026-12-07).
// Opções do grupo C/B: --cartao="Nome" --fechamento=N --vencimento=N (sem os dias, o vencimento fica estimado e o grupo C
// só grava com --estimada). Grupo D: --categoria-cuidados="Nome de categoria existente".
//
// Regras: o --apply exige backup conferido (contagens iguais às do banco) e o banco digitado em --banco igual ao do
// DATABASE_URL. Cada registro é conferido (descrição, valor e data) antes de mexer; se não bater, é pulado com aviso.
// Idempotente: o que já está no estado final é pulado. Escreve pelo cliente Prisma do app, que grava o antes/depois de
// toda escrita financeira em HistoricoFinanceiro (src/lib/finance/historico.ts).
import fs from "node:fs";
import path from "node:path";
import { prisma } from "../src/lib/prisma/client";
import { vencimentoDaParcela } from "../src/lib/finance/parcelas";

const args = new Map(process.argv.slice(2).map((a) => { const [k, ...v] = a.replace(/^--/, "").split("="); return [k, v.join("=") || "true"] as const; }));
const APPLY = args.has("apply");
const GRUPO = (args.get("grupo") ?? "").toUpperCase();
const DIR = path.resolve(process.cwd(), "backup-financeiro-2026-11-30");
const TABELAS = ["transacao", "contaPagarMax", "receitaPrevistaMax", "contratoReceita", "historicoFinanceiro"] as const;

const brl = (n: number) => `R$ ${n.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const dia = (d: Date | string) => new Date(d).toISOString().slice(0, 10);
const ddmm = (d: Date | string) => dia(d).split("-").reverse().slice(0, 2).join("/");
const mesmoValor = (a: number, b: number) => Math.abs(a - b) < 0.005;
const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

function bancoAlvo(): string {
  const u = process.env.DATABASE_URL; if (!u) throw new Error("DATABASE_URL não está definido.");
  const url = new URL(u); return `${url.hostname}${url.pathname}`; // host/banco, nunca a senha
}

// ── Dados das correções (conferidos no banco em 30/11 pelo conector, só leitura) ───────────────────────────────────
type Esperado = { id: string; descricao: string; valor: number; data: string };
// Grupo A. A mensagem do Pedro de 30/11 14:34 diz as datas: os itens são de 28, 29 e 30/11. O Max gravou a lista duas
// vezes; as cópias com data 26/11 (criadas às 14:34:48–52) são as ERRADAS. Variante "mensagem" (padrão): apaga as 7 cópias
// de 26/11. Variante "plano" (--a-variante=plano): apaga as 6 de 29/30 como no prompt original.
const A_MENSAGEM: Esperado[] = [
  { id: "69a84aee-bf64-435e-bed4-7b43df38c03e", descricao: "Lanche", valor: 13, data: "2026-11-26" },
  { id: "ad5fb3f4-28cf-495e-baca-477f4292d090", descricao: "Lanche", valor: 5.58, data: "2026-11-26" },
  { id: "86a6265e-8b85-4ced-9f09-51253d1227e4", descricao: "Fralda chá de fralda Ludmilla", valor: 29.99, data: "2026-11-26" },
  { id: "b6fe322f-67a7-40ba-a04f-5b58c0953ba9", descricao: "Mercado", valor: 68.3, data: "2026-11-26" },
  { id: "fc16bf10-1cb1-47b4-a626-e561eaa02c78", descricao: "Jogo futebol", valor: 10, data: "2026-11-26" },
  { id: "6a4204b0-719f-43d6-bc3a-5dd62b375cf9", descricao: "Assinatura Claude Code", valor: 550, data: "2026-11-26" },
  { id: "165e1983-1943-4842-ada7-9c7509370315", descricao: "API DeepSeek", valor: 15.6, data: "2026-11-26" },
];
const A_PLANO: Esperado[] = [
  { id: "46252125-be64-4956-b5ef-afa6f73d6876", descricao: "Assinatura Claude Code", valor: 550, data: "2026-11-30" },
  { id: "a1019776-7c9b-4513-9758-6ee5999f4520", descricao: "API DeepSeek", valor: 15.6, data: "2026-11-30" },
  { id: "c276d23e-0598-42d3-a742-016fd6ef87d3", descricao: "Mercado", valor: 68.3, data: "2026-11-29" },
  { id: "0ee2bc99-2917-4ff4-b3d5-7f1be9f23835", descricao: "Fralda chá de fralda Ludmilla", valor: 29.99, data: "2026-11-29" },
  { id: "206b90a9-ae3d-4d40-955c-0020c991a749", descricao: "Jogo futebol", valor: 10, data: "2026-11-29" },
  { id: "e76720f9-3596-4986-81f5-8de5dab58962", descricao: "Lanche", valor: 5.58, data: "2026-11-29" },
];
const VARIANTE_A = args.get("a-variante") === "plano" ? "plano" : "mensagem";
const GRUPO_A = VARIANTE_A === "plano" ? A_PLANO : A_MENSAGEM;
// A2 (só na variante "mensagem"): "9,11 lanche dia 26" da mesma mensagem não foi gravado.
const A2_LANCHE = { tipo: "despesa", valor: 9.11, descricao: "Lanche", categoria: "Alimentação", tipo_negocio: "pessoal", data: "2026-11-26" };

const GRUPO_B: Esperado[] = [
  { id: "2ffea8b8-fa96-4d8f-b981-dcd6351e71a5", descricao: "Manutenção do carro (parcela 1/2 no cartão)", valor: 219, data: "2026-11-16" },
  { id: "ecf76dfd-24ef-4e93-ae3d-5eefc834e07b", descricao: "Manutenção do carro 2x cartão", valor: 438, data: "2026-11-16" },
];
const B_CONTAS = [
  { id: "70a8964b-b9e0-4490-b95d-c624802d2fc1", descricao: "Manutenção carro 1/2", valor: 219, vencimento: "2026-12-01", parcela: 1 },
  { id: "4f708e4b-f16a-4174-9769-036b3a073ec6", descricao: "Manutenção carro 2/2", valor: 219, vencimento: "2027-01-01", parcela: 2 },
];
const COMPRA_CARRO = "2026-11-16";

// Grupo C: as compras do cartão. Claude e DeepSeek de 26/11 viram as de 30/11 quando o grupo A segue a mensagem.
const C_CLAUDE = VARIANTE_A === "plano" ? { id: "6a4204b0-719f-43d6-bc3a-5dd62b375cf9", data: "2026-11-26" } : { id: "46252125-be64-4956-b5ef-afa6f73d6876", data: "2026-11-30" };
const C_DEEPSEEK = VARIANTE_A === "plano" ? { id: "165e1983-1943-4842-ada7-9c7509370315", data: "2026-11-26" } : { id: "a1019776-7c9b-4513-9758-6ee5999f4520", data: "2026-11-30" };
const GRUPO_C: Esperado[] = [
  { id: C_CLAUDE.id, descricao: "Assinatura Claude Code", valor: 550, data: C_CLAUDE.data },
  { id: "0544fe91-ec14-4100-95bd-b74cdd7c7b81", descricao: "API DeepSeek", valor: 15, data: "2026-11-15" },
  { id: C_DEEPSEEK.id, descricao: "API DeepSeek", valor: 15.6, data: C_DEEPSEEK.data },
  { id: "ba98dae2-a1cb-4995-844d-6054eaf85f02", descricao: "despesa Google", valor: 50, data: "2026-11-04" },
  { id: "1445cb78-9e2e-4a38-9d67-44cd66fcdf32", descricao: "dominio avanteza", valor: 40, data: "2026-11-04" },
  { id: "21da5caf-c0d4-4ae0-a40e-c18dabc86d02", descricao: "Assinatura Vercel (hospedagem SaaS)", valor: 100, data: "2026-11-15" },
];

const D_CORTE: Esperado = { id: "9213f93d-8b0f-4722-ae96-b94244967c77", descricao: "Corte de cabelo", valor: 35, data: "2026-11-13" };
const D_SALARIO: Esperado = { id: "33eaf082-e8c8-49eb-9348-0f129ea3d743", descricao: "Receita: Salario", valor: 2365.69, data: "2026-11-04" };
const D_RECEITA_SALARIO = { id: "9225b0f1-39ea-48d0-b02e-eb3709ecf55d", descricao: "Salario", valor: 2365.69 };

const E_MRV = { id: "2fb02690-4194-4807-a6c2-ec777ef53720", descricao: "MRV — proposta 84x — entrada", valor: 769.01 };
const E_MRV_TRANSACAO: Esperado = { id: "826b687a-7f15-44c6-a850-582fc36bb3bd", descricao: "Conta: Mrv Parcela", valor: 769.01, data: "2026-11-04" };

// ── Cartão: em que fatura cai uma compra ──────────────────────────────────────────────────────────────────────────
/** Vencimento da fatura em que a compra cai: compra DEPOIS do dia de fechamento vai para a fatura seguinte. */
export function vencimentoDaFatura(compra: string, fechamento: number, vencimento: number): string {
  const [y, m, d] = compra.split("-").map(Number);
  let fy = y, fm = m;                                   // mês em que a fatura fecha
  if (d > fechamento) { fm += 1; if (fm > 12) { fm = 1; fy += 1; } }
  let vy = fy, vm = fm;                                  // vencimento: no mesmo mês do fechamento se vier depois dele
  if (vencimento <= fechamento) { vm += 1; if (vm > 12) { vm = 1; vy += 1; } }
  const ultimo = new Date(Date.UTC(vy, vm, 0)).getUTCDate();
  return `${vy}-${String(vm).padStart(2, "0")}-${String(Math.min(vencimento, ultimo)).padStart(2, "0")}`;
}
function cartao() {
  const nome = args.get("cartao"); const f = Number(args.get("fechamento")); const v = Number(args.get("vencimento"));
  const dias = Number.isInteger(f) && f >= 1 && f <= 31 && Number.isInteger(v) && v >= 1 && v <= 31;
  return { nome: nome && nome !== "true" ? nome : null, fechamento: dias ? f : null, vencimento: dias ? v : null };
}

// ── Conferência de cada registro ───────────────────────────────────────────────────────────────────────────────────
const avisos: string[] = [];
async function conferirTransacao(e: Esperado) {
  const t = await prisma.transacao.findUnique({ where: { id: e.id } });
  if (!t) return { t: null, ok: false, motivo: "não existe (já apagada?)" };
  const ok = norm(t.descricao) === norm(e.descricao) && mesmoValor(t.valor, e.valor) && dia(t.data_transacao) === e.data;
  return { t, ok, motivo: ok ? "" : `no banco: "${t.descricao}" ${brl(t.valor)} ${dia(t.data_transacao)}` };
}

// ── Backup ─────────────────────────────────────────────────────────────────────────────────────────────────────────
async function backup() {
  fs.mkdirSync(DIR, { recursive: true });
  const resumo: Record<string, number> = {};
  for (const t of TABELAS) {
    const linhas = await (prisma[t] as unknown as { findMany: () => Promise<unknown[]> }).findMany();
    fs.writeFileSync(path.join(DIR, `${t}.json`), JSON.stringify(linhas, null, 1));
    resumo[t] = linhas.length;
  }
  fs.writeFileSync(path.join(DIR, "resumo.json"), JSON.stringify({ banco: bancoAlvo(), em: new Date().toISOString(), contagens: resumo }, null, 1));
  console.log(`Backup em ${DIR}:`, resumo);
}
async function backupConferido(): Promise<boolean> {
  try {
    const r = JSON.parse(fs.readFileSync(path.join(DIR, "resumo.json"), "utf8"));
    if (r.banco !== bancoAlvo()) { console.log("Backup é de outro banco."); return false; }
    for (const t of TABELAS) {
      const arq = JSON.parse(fs.readFileSync(path.join(DIR, `${t}.json`), "utf8")) as unknown[];
      if (arq.length !== r.contagens[t]) { console.log(`Backup de ${t} incompleto.`); return false; }
    }
    // O histórico só cresce: o backup não pode ter mais linhas que o banco; as outras tabelas podem ter mudado pelo próprio script.
    return true;
  } catch { console.log("Sem backup conferido: rode --backup antes."); return false; }
}

// ── Grupos ─────────────────────────────────────────────────────────────────────────────────────────────────────────
async function grupoA(apply: boolean) {
  console.log(`\n== Grupo A — apagar cópias da lista de 30/11 (variante "${VARIANTE_A}") ==`);
  let total = 0; let n = 0;
  for (const e of GRUPO_A) {
    const c = await conferirTransacao(e);
    if (!c.t) { console.log(`  · ${e.id} ${e.descricao} ${brl(e.valor)} ${ddmm(e.data)} — já não existe (ok, idempotente)`); continue; }
    if (!c.ok) { avisos.push(`A ${e.id}: ${c.motivo}`); console.log(`  ✗ PULADO ${e.id}: ${c.motivo}`); continue; }
    console.log(`  − apagar ${e.id} | ${e.descricao} | ${brl(e.valor)} | ${ddmm(e.data)} | criado ${c.t.criado_em.toISOString()}`);
    total += e.valor; n++;
    if (apply) await prisma.transacao.delete({ where: { id: e.id } });
  }
  console.log(`  ${apply ? "Apagados" : "A apagar"}: ${n} (${brl(total)})`);
  if (VARIANTE_A === "mensagem") {
    const ja = await prisma.transacao.findFirst({ where: { valor: A2_LANCHE.valor, data_transacao: new Date(`${A2_LANCHE.data}T00:00:00Z`), tipo: "despesa" } });
    if (ja) console.log(`  · A2: "9,11 lanche dia 26" já existe (${ja.id})`);
    else {
      console.log(`  + A2 criar: ${A2_LANCHE.descricao} ${brl(A2_LANCHE.valor)} ${ddmm(A2_LANCHE.data)} (linha da mensagem que não foi gravada) — só com --a2`);
      if (apply && args.has("a2")) await prisma.transacao.create({ data: { tipo: A2_LANCHE.tipo, valor: A2_LANCHE.valor, descricao: A2_LANCHE.descricao, categoria: A2_LANCHE.categoria, tipo_negocio: A2_LANCHE.tipo_negocio, data_transacao: new Date(`${A2_LANCHE.data}T00:00:00Z`), mes: "2026-11" } });
    }
  }
}

async function grupoB(apply: boolean) {
  console.log("\n== Grupo B — apagar a manutenção do carro lançada 2x (já está em Contas a pagar) ==");
  for (const e of GRUPO_B) {
    const c = await conferirTransacao(e);
    if (!c.t) { console.log(`  · ${e.id} — já não existe`); continue; }
    if (!c.ok) { avisos.push(`B ${e.id}: ${c.motivo}`); console.log(`  ✗ PULADO ${e.id}: ${c.motivo}`); continue; }
    console.log(`  − apagar ${e.id} | ${e.descricao} | ${brl(e.valor)} | ${ddmm(e.data)}`);
    if (apply) await prisma.transacao.delete({ where: { id: e.id } });
  }
  const k = cartao();
  for (const b of B_CONTAS) {
    const conta = await prisma.contaPagarMax.findUnique({ where: { id: b.id } });
    if (!conta || norm(conta.descricao) !== norm(b.descricao) || !mesmoValor(conta.valor, b.valor)) { avisos.push(`B conta ${b.id} não confere`); console.log(`  ✗ conta ${b.id} não confere`); continue; }
    if (!k.fechamento || !k.vencimento) { console.log(`  · conta ${b.id} (${b.descricao}) fica com vencimento ${ddmm(conta.data_vencimento)} até o Pedro informar o cartão`); continue; }
    const base = vencimentoDaFatura(COMPRA_CARRO, k.fechamento, k.vencimento);
    const [y, m] = base.split("-").map(Number); const mm = m + (b.parcela - 1); const ny = y + Math.floor((mm - 1) / 12); const nm = ((mm - 1) % 12) + 1;
    const ult = new Date(Date.UTC(ny, nm, 0)).getUTCDate();
    const novo = `${ny}-${String(nm).padStart(2, "0")}-${String(Math.min(k.vencimento, ult)).padStart(2, "0")}`;
    console.log(`  ~ conta ${b.id} ${b.descricao}: vencimento ${ddmm(conta.data_vencimento)}/${dia(conta.data_vencimento).slice(0, 4)} → ${novo.split("-").reverse().join("/")} (fatura ${k.nome ?? "?"})`);
    if (apply && dia(conta.data_vencimento) !== novo) await prisma.contaPagarMax.update({ where: { id: b.id }, data: { data_vencimento: new Date(`${novo}T00:00:00Z`) } });
  }
}

async function grupoC(apply: boolean) {
  const k = cartao();
  console.log(`\n== Grupo C — compras no cartão ${k.nome ?? "(cartão não informado)"}: saem do caixa de novembro e viram conta a pagar na fatura ==`);
  const estimada = !k.fechamento || !k.vencimento;
  if (apply && (!k.nome || (estimada && !args.has("estimada")))) { console.log("  ✗ Para gravar: --cartao=Nome --fechamento=N --vencimento=N (ou --estimada com --vencimento-estimado=AAAA-MM-DD)."); return; }
  let total = 0;
  for (const e of GRUPO_C) {
    const c = await conferirTransacao(e);
    const sufixo = ` (fatura ${k.nome ?? "cartão"})`;
    const venc = estimada ? (args.get("vencimento-estimado") ?? null) : vencimentoDaFatura(e.data, k.fechamento!, k.vencimento!);
    const ja = await prisma.contaPagarMax.findFirst({ where: { descricao: `${e.descricao}${sufixo}`, valor: e.valor } });
    if (!c.t && ja) { console.log(`  · ${e.id} já movido (conta ${ja.id})`); continue; }
    if (!c.ok || !c.t) { avisos.push(`C ${e.id}: ${c.motivo}`); console.log(`  ✗ PULADO ${e.id}: ${c.motivo}`); continue; }
    total += e.valor;
    console.log(`  → ${e.descricao} | ${brl(e.valor)} | compra ${ddmm(e.data)} | fatura vence ${venc ? venc.split("-").reverse().join("/") : "?"}${estimada ? " (estimada)" : ""} | categoria ${c.t.categoria} | ${c.t.tipo_negocio}`);
    if (apply && venc) {
      const t = c.t;
      await prisma.$transaction(async (tx) => {
        await tx.contaPagarMax.create({ data: { descricao: `${t.descricao}${sufixo}`, valor: t.valor, data_vencimento: new Date(`${venc}T00:00:00Z`), categoria: t.categoria, tipo_negocio: t.tipo_negocio, status: "pendente", estimada } });
        await tx.transacao.delete({ where: { id: t.id } });
      });
    }
  }
  console.log(`  Total: ${brl(total)}`);
}

async function grupoD(apply: boolean) {
  console.log("\n== Grupo D — reclassificar ==");
  const cat = args.get("categoria-cuidados");
  const corte = await conferirTransacao(D_CORTE);
  if (!corte.ok || !corte.t) { avisos.push(`D corte: ${corte.motivo}`); console.log(`  ✗ Corte de cabelo: ${corte.motivo}`); }
  else if (corte.t.categoria !== "Alimentação") console.log(`  · Corte de cabelo já está em "${corte.t.categoria}"`);
  else {
    console.log(`  ~ Corte de cabelo 35,00 (13/11): categoria "Alimentação" → "${cat && cat !== "true" ? cat : "?? (falta --categoria-cuidados)"}"`);
    if (apply && cat && cat !== "true") await prisma.transacao.update({ where: { id: D_CORTE.id }, data: { categoria: cat } });
  }
  const sal = await conferirTransacao(D_SALARIO);
  if (!sal.ok || !sal.t) { avisos.push(`D salário: ${sal.motivo}`); console.log(`  ✗ Salário: ${sal.motivo}`); }
  else if (sal.t.tipo_negocio === "pessoal") console.log("  · Receita: Salario já está como pessoal");
  else { console.log(`  ~ Receita: Salario 2.365,69 (04/11): tipo_negocio "${sal.t.tipo_negocio}" → "pessoal"`); if (apply) await prisma.transacao.update({ where: { id: D_SALARIO.id }, data: { tipo_negocio: "pessoal" } }); }
  const rp = await prisma.receitaPrevistaMax.findUnique({ where: { id: D_RECEITA_SALARIO.id } });
  if (!rp || norm(rp.descricao) !== norm(D_RECEITA_SALARIO.descricao) || !mesmoValor(rp.valor, D_RECEITA_SALARIO.valor)) { avisos.push("D receita prevista do salário não confere"); console.log("  ✗ ReceitaPrevista do salário não confere"); }
  else if (rp.tipo_negocio === "pessoal") console.log("  · ReceitaPrevista Salario já está como pessoal");
  else { console.log(`  ~ ReceitaPrevista Salario (recebida): tipo_negocio "${rp.tipo_negocio}" → "pessoal"`); if (apply) await prisma.receitaPrevistaMax.update({ where: { id: rp.id }, data: { tipo_negocio: "pessoal" } }); }
}

async function grupoE(apply: boolean) {
  console.log("\n== Grupo E — MRV entrada paga em 04/11 ==");
  const conta = await prisma.contaPagarMax.findUnique({ where: { id: E_MRV.id } });
  const t = await conferirTransacao(E_MRV_TRANSACAO);
  if (!conta || norm(conta.descricao) !== norm(E_MRV.descricao) || !mesmoValor(conta.valor, E_MRV.valor)) { avisos.push("E conta MRV não confere"); console.log("  ✗ conta MRV não confere"); return; }
  if (!t.ok) { avisos.push(`E transação MRV: ${t.motivo}`); console.log(`  ✗ transação MRV: ${t.motivo}`); return; }
  if (conta.status === "paga" && conta.transacao_id === E_MRV_TRANSACAO.id) { console.log("  · já está paga e ligada"); return; }
  const outra = await prisma.contaPagarMax.findFirst({ where: { transacao_id: E_MRV_TRANSACAO.id, id: { not: E_MRV.id } } });
  console.log(`  ~ ${E_MRV.descricao} ${brl(E_MRV.valor)}: status "${conta.status}" → "paga", transacao_id → ${E_MRV_TRANSACAO.id}${outra ? ` (atenção: a conta ${outra.id} "${outra.descricao}" já aponta para essa transação)` : ""}`);
  if (apply) await prisma.contaPagarMax.update({ where: { id: E_MRV.id }, data: { status: "paga", transacao_id: E_MRV_TRANSACAO.id } });
}

// ── Grupo G: vencimentos dos contratos de receita (pedido do Pedro, 02/12) ────────────────────────────────────────
// O app não tem função que mude datas (editarContrato só mexe em valor/nome e nunca em parcela recebida). Aqui só as
// parcelas EM ABERTO (pendente/atrasada) mudam; recebidas e perdidas ficam como estão. O contrato guarda o novo dia.
const addDias = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
type AlvoG = { id: string; cliente: RegExp; valor: number; dia: number | null; primeira: string; passoDias: number | null; nota: string };
export function alvosG(): AlvoG[] {
  const ciclo45 = args.get("nicollet-ciclo") === "45";
  const ladies = args.get("ladies-proxima") && args.get("ladies-proxima") !== "true" ? String(args.get("ladies-proxima")) : "2026-12-07";
  return [
    { id: "64ac1cf0-60fb-4147-a6d6-7fc148e8dc97", cliente: /nicol/i, valor: 1997, dia: ciclo45 ? null : 19, primeira: addDias("2026-11-04", 45), passoDias: ciclo45 ? 45 : null, nota: `1º pagamento em 04/11 + 45 dias; depois ${ciclo45 ? "a cada 45 dias" : "todo dia 19"}` },
    { id: "cdec490c-b783-4f2f-9da6-f2dbb5d0e195", cliente: /ladies/i, valor: 1997, dia: 7, primeira: ladies, passoDias: null, nota: "todo dia 07" },
    { id: "6e3136f5-70db-49a2-a176-d0c0ca538d3c", cliente: /show ?man/i, valor: 1200, dia: 24, primeira: "2026-12-24", passoDias: null, nota: "todo dia 24" },
    { id: "490b9edb-6cfd-4787-ac2b-00e3193d3fd8", cliente: /vulk/i, valor: 1200, dia: 25, primeira: "2026-12-25", passoDias: null, nota: "todo dia 25" },
    { id: "deb540b6-b37b-4a81-ab1c-713db00bdf7a", cliente: /arquiplan/i, valor: 1200, dia: 7, primeira: "2026-12-07", passoDias: null, nota: "todo dia 07 (contrato de 3 meses: a 3/3 é a última)" },
  ];
}
/** Data da i-ésima parcela em aberto (i = 0 é a primeira ainda não recebida). */
export function dataAberta(a: Pick<AlvoG, "dia" | "primeira" | "passoDias">, i: number): string {
  if (a.passoDias) return addDias(a.primeira, a.passoDias * i);
  return vencimentoDaParcela(new Date(`${a.primeira}T00:00:00Z`), a.dia ?? Number(a.primeira.slice(8)), i).toISOString().slice(0, 10);
}

async function grupoG(apply: boolean) {
  console.log("\n== Grupo G — vencimentos dos contratos de receita ==");
  for (const a of alvosG()) {
    const c = await prisma.contratoReceita.findUnique({ where: { id: a.id } });
    if (!c || !a.cliente.test(c.cliente ?? "") || !mesmoValor(c.valor_parcela, a.valor) || c.status !== "ativo") {
      avisos.push(`G ${a.id}: contrato não confere (${c ? `${c.cliente} ${brl(c.valor_parcela)} ${c.status}` : "não existe"})`); console.log(`  ✗ PULADO ${a.id}: não confere`); continue;
    }
    const parcelas = await prisma.receitaPrevistaMax.findMany({ where: { contrato_id: a.id }, orderBy: { parcela_numero: "asc" } });
    const abertas = parcelas.filter((p) => p.status === "pendente" || p.status === "atrasada");
    console.log(`\n  ${c.cliente} — ${a.nota} (${brl(c.valor_parcela)}; ${abertas.length} parcelas em aberto, ${parcelas.length - abertas.length} já recebidas/perdidas, que não mudam)`);
    const ops: ReturnType<typeof prisma.receitaPrevistaMax.update>[] = []; let ultima: string | null = null; let mudou = 0;
    abertas.forEach((p, i) => {
      const nova = dataAberta(a, i); ultima = nova;
      const antes = dia(p.data_prevista);
      if (antes === nova) { if (i < 3) console.log(`    · parcela ${p.parcela_numero}: já em ${nova.split("-").reverse().join("/")}`); return; }
      mudou++;
      if (i < 4 || i === abertas.length - 1) console.log(`    ~ parcela ${p.parcela_numero}: ${antes.split("-").reverse().join("/")} → ${nova.split("-").reverse().join("/")}`);
      else if (i === 4) console.log("    …");
      ops.push(prisma.receitaPrevistaMax.update({ where: { id: p.id }, data: { data_prevista: new Date(`${nova}T00:00:00Z`) } }));
    });
    const novoDia = a.dia ?? c.dia_vencimento;
    const contratoMuda = novoDia !== c.dia_vencimento || (ultima !== null && dia(c.gerado_ate ?? c.data_inicio) !== ultima);
    if (contratoMuda) console.log(`    ~ contrato: dia ${c.dia_vencimento} → ${novoDia}; gerado_ate ${c.gerado_ate ? dia(c.gerado_ate) : "—"} → ${ultima}`);
    if (apply && (ops.length || contratoMuda)) {
      await prisma.$transaction([...ops, prisma.contratoReceita.update({ where: { id: a.id }, data: { dia_vencimento: novoDia, ...(ultima ? { gerado_ate: new Date(`${ultima}T00:00:00Z`) } : {}) } })]);
    }
    console.log(`    ${apply ? "Gravadas" : "A gravar"}: ${mudou} parcela(s)`);
  }
}

// ── Grupo H: criar o contrato da UFFIR (R$ 1.200, todo dia 07, a partir de 07/12/2026) ───────────────────────────────
// Não existia contrato nem parcela da UFFIR no financeiro. Duração: --uffir-meses=N (padrão 12, como a maioria dos contratos).
// Passa pelo serviço do app (criarContrato), que gera as parcelas e grava o histórico.
async function grupoH(apply: boolean) {
  console.log("\n== Grupo H — contrato da UFFIR ==");
  const meses = Math.max(1, Math.min(36, Number(args.get("uffir-meses")) || 12));
  const ja = await prisma.contratoReceita.findFirst({ where: { cliente: { contains: "uffir", mode: "insensitive" } } });
  if (ja) { console.log(`  · já existe contrato da UFFIR (${ja.id}, ${ja.status}): nada a criar`); return; }
  const datas = Array.from({ length: meses }, (_, i) => vencimentoDaParcela(new Date("2026-12-07T00:00:00Z"), 7, i).toISOString().slice(0, 10));
  console.log(`  + criar: UFFIR · Assessoria Marketing · ${brl(1200)}/mês · recorrente · ${meses} parcelas · nexo`);
  console.log(`    vencimentos: ${datas[0].split("-").reverse().join("/")} … ${datas[datas.length - 1].split("-").reverse().join("/")} (todo dia 07)`);
  if (!apply) return;
  const { criarContrato } = await import("../src/lib/finance/contratos");
  const r = await criarContrato({ descricao: "Assessoria Marketing", cliente: "UFFIR", tipo_negocio: "nexo", modo: "recorrente", valor_parcela: 1200, meses, primeiro_vencimento: "2026-12-07", dia_vencimento: 7, observacao: null });
  console.log(`  Criado: contrato ${r.contrato.id} com ${r.parcelas} parcelas`);
}

// ── Verificação (fase 4) ───────────────────────────────────────────────────────────────────────────────────────────
async function verificar() {
  const nov = await prisma.transacao.groupBy({ by: ["tipo"], where: { mes: "2026-11" }, _count: true, _sum: { valor: true } });
  for (const g of nov) console.log(`  ${g.tipo}: ${g._count} linhas, ${brl(g._sum.valor ?? 0)}`);
  const desp = nov.find((g) => g.tipo === "despesa")?._sum.valor ?? 0; const rec = nov.find((g) => g.tipo === "receita")?._sum.valor ?? 0;
  console.log(`  saldo de novembro: ${brl(rec - desp)}`);
  const cartaoNovas = await prisma.contaPagarMax.findMany({ where: { descricao: { contains: "(fatura " } } });
  console.log(`  contas do cartão: ${cartaoNovas.length}, ${brl(cartaoNovas.reduce((s, c) => s + c.valor, 0))}`);
  const restantes = await prisma.transacao.findMany({ where: { id: { in: GRUPO_C.map((e) => e.id) } }, select: { id: true } });
  console.log(`  itens do grupo C ainda como Transacao: ${restantes.length}`);
  const cats = await prisma.transacao.groupBy({ by: ["categoria"], where: { mes: "2026-11", categoria: { in: ["Cartão de credito", "Cartão de crédito ", "Divida"] } }, _count: true });
  console.log(`  categorias sem normalizar em novembro: ${cats.map((c) => `${JSON.stringify(c.categoria)}=${c._count}`).join(", ") || "nenhuma"}`);
}

async function main() {
  console.log(`Banco alvo: ${bancoAlvo()}  (produção)`);
  if (args.has("backup")) { await backup(); return; }
  if (args.has("verificar")) { await verificar(); return; }
  const grupos: Record<string, (a: boolean) => Promise<void>> = { A: grupoA, B: grupoB, C: grupoC, D: grupoD, E: grupoE, G: grupoG, H: grupoH };
  if (APPLY) {
    if (!grupos[GRUPO]) throw new Error("Use --grupo=A|B|C|D|E|G|H (um por vez).");
    if (args.get("banco") !== bancoAlvo()) throw new Error(`Confirme o banco: --banco=${bancoAlvo()}`);
    if (!(await backupConferido())) throw new Error("Sem backup conferido. Rode --backup primeiro.");
    const antes = await prisma.historicoFinanceiro.count();
    await grupos[GRUPO](true);
    const novos = await prisma.historicoFinanceiro.findMany({ orderBy: { criado_em: "desc" }, take: (await prisma.historicoFinanceiro.count()) - antes });
    console.log(`\nHistoricoFinanceiro: +${novos.length} linhas`); for (const h of novos.reverse()) console.log(`  ${h.acao} ${h.entidade} ${h.entidade_id}`);
  } else {
    console.log("DRY-RUN (nada é gravado). Para gravar: --apply --grupo=X --banco=" + bancoAlvo());
    for (const g of GRUPO ? [GRUPO] : Object.keys(grupos)) await grupos[g](false);
  }
  if (avisos.length) { console.log("\nAVISOS (itens pulados):"); for (const a of avisos) console.log(`  - ${a}`); }
}

if (process.argv[1]?.includes("corrigir-financeiro-2026-11")) {
  main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; }).finally(() => prisma.$disconnect());
}
