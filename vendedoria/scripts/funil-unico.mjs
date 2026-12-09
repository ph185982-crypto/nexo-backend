// Funil único (09/12/2026): arruma os dados para o quadro novo. Regras em src/lib/crm/funil-unico.ts (este script
// espelha as etapas e os motivos; tests/funil-unico.test.ts confere que os dois batem).
//
// Modos (um por execução):
//   --simular            (padrão) só lê e mostra o que mudaria, com contagem. Nada é gravado.
//   --aplicar --sim      grava numa transação só. Idempotente: rodar de novo não muda nada.
//   --desfazer --sim     volta o que o --aplicar fez (leads, oportunidades e motivos).
// Opções: --org <id> (só uma organização), --json (saída em JSON), --agora <ISO> (testes),
//         --api-supabase <ref> (só --simular: lê pela API de gestão do Supabase com SUPABASE_ACCESS_TOKEN, read_only).
// Conexão: DIRECT_URL ou DATABASE_URL. Nunca imprime segredo.
//
// O que muda (só leads do tráfego: adSourceId ou ctwaClid):
//  1. Motivos de perda por etapa: cria os que faltam (id "fu_…"), preenche MotivoEncerramento.etapas e desativa
//     "Sem interesse", "Sem orçamento", "Sem retorno do cliente" (ativo=false; quem já usa mantém).
//  2. Leads em "Mornos" → "Perdido" (motivo "Sem interesse agora"); em "Fora do ICP" → "Perdido" ("Fora do perfil (ICP)").
//  3. Leads em "Novos" que a IA já respondeu: respondeu depois da IA → "Em qualificação"; não respondeu → 1ª/2ª/3ª
//     tentativa pelo passo do follow-up; sequência encerrada (ou 3ª tentativa há mais de 24 h) → "Perdido" ("Sem resposta").
//  4. Oportunidade em andamento de quem foi para Perdido → etapa "Perdida" do mesmo funil, com o mesmo motivo.
// Cada movimento grava LeadStageHistory / com_historico_etapa (origem SINCRONIZACAO, ator "funil-unico") com o estado
// anterior em JSON no campo motivo — é dali que o --desfazer restaura.
import { pathToFileURL } from "node:url";

export const ATOR = "funil-unico";
const DIA = 86_400_000;

// ─── Espelho de src/lib/crm/funil-unico.ts ─────────────────────────────────────────────────────────────
export const ETAPAS = [
  ["leads", ["TRIAGE"], ["novos", "leads"]],
  ["tentativa1", ["CONTATO_1"], ["1o contato", "1º contato", "1a tentativa", "1ª tentativa"]],
  ["tentativa2", ["CONTATO_2"], ["2o contato", "2º contato", "2a tentativa", "2ª tentativa"]],
  ["tentativa3", ["CONTATO_3"], ["3o contato", "3º contato", "3a tentativa", "3ª tentativa"]],
  ["qualificacao", ["EM_QUALIFICACAO", "QUALIFICADO"], ["em qualificacao", "qualificacao", "qualificados", "qualificado"]],
  ["reuniao", ["ESCALATED", "REUNIAO_AGENDADA"], ["ligacao marcada", "handoff enviado", "reuniao", "reuniao agendada"]],
  ["proposta", ["PROPOSTA", "PROPOSTA_NEGOCIACAO"], ["proposta", "proposta e negociacao"]],
  ["contrato", ["CONTRATO"], ["contrato", "em contrato"]],
  ["ganho", ["GANHO"], ["ganho", "ganhos"]],
  ["perdido", ["LOST", "JUNK", "DESCARTADO", "MORNO"], ["perdido", "perdidos", "fora do icp", "mornos", "morno", "descartado"]],
];
const norm = (s) => String(s).normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toLowerCase();
export function etapaDaColuna(c) {
  if (c.type !== "CUSTOM") { const e = ETAPAS.find(([, tipos]) => tipos.includes(c.type)); if (e) return e[0]; }
  const n = norm(c.name);
  return ETAPAS.find(([, , nomes]) => nomes.some((x) => norm(x) === n))?.[0] ?? "qualificacao";
}
export function colunaDaEtapa(colunas, chave) {
  const [, tipos, nomes] = ETAPAS.find(([k]) => k === chave);
  for (const t of tipos) { const c = colunas.find((x) => x.type === t); if (c) return c; }
  for (const n of nomes) { const c = colunas.find((x) => norm(x.name) === norm(n)); if (c) return c; }
  return colunas.find((x) => etapaDaColuna(x) === chave) ?? null;
}
const T = ["leads", "tentativa1", "tentativa2", "tentativa3"];
export const MOTIVOS = [
  ["Sem resposta", T], ["Resposta automática", T], ["Contato inválido ou spam", T], ["Pediu para não receber mensagens", T],
  ["Fora do perfil (ICP)", ["qualificacao"]], ["Sem interesse agora", ["qualificacao"]], ["Sem capital para investir", ["qualificacao"]], ["Parou de responder", ["qualificacao"]],
  ["Não compareceu", ["reuniao"]], ["Desmarcou e sumiu", ["reuniao"]], ["Não é o decisor", ["reuniao"]],
  ["Preço", ["proposta", "contrato"]], ["Escolheu concorrente", ["proposta", "contrato"]], ["Adiou a decisão", ["proposta", "contrato"]], ["Desistiu antes de assinar", ["proposta", "contrato"]],
];
export const DESATIVAR = ["Sem interesse", "Sem orçamento", "Sem retorno do cliente"];
const TIPOS_PERDA = new Set(["LOST", "DESCARTADO", "JUNK"]);
const encerra = (tipo) => (tipo === "GANHO" ? "GANHO" : TIPOS_PERDA.has(tipo) ? "PERDA" : null);

/**
 * Para onde vai um lead do tráfego, ou null. `conv`: { primeiraIa, ultimaIa, ultimaLead, passo, ativo } (datas em ms).
 * Puro: o teste chama direto.
 */
export function destinoDoLead(coluna, conv, agora) {
  const n = norm(coluna.name);
  if (coluna.type === "MORNO" || n === "mornos" || n === "morno") return { etapa: "perdido", motivo: "Sem interesse agora", por: "Mornos → Perdido" };
  if (coluna.type === "JUNK" || n === "fora do icp") return { etapa: "perdido", motivo: "Fora do perfil (ICP)", por: "Fora do ICP → Perdido" };
  if (etapaDaColuna(coluna) !== "leads" || !conv?.primeiraIa) return null;
  if (conv.ultimaLead && conv.ultimaLead > conv.primeiraIa) return { etapa: "qualificacao", motivo: null, por: "respondeu à IA" };
  // Tentativas: passo do follow-up = próximo toque (1 = nenhum enviado ainda; 2 = 1º enviado; 3 = 2º enviado).
  const enviados = conv.passo ? Math.max(0, Math.min(2, conv.passo - 1)) : 0;
  const tentativa = 1 + enviados;
  const desdeIa = agora - (conv.ultimaIa ?? conv.primeiraIa);
  if (!conv.ativo && (tentativa === 3 ? desdeIa > DIA : desdeIa > 4 * DIA)) return { etapa: "perdido", motivo: "Sem resposta", por: "sem resposta, sequência encerrada" };
  return { etapa: `tentativa${tentativa}`, motivo: null, por: `${tentativa}ª tentativa` };
}

// ─── Execução ────────────────────────────────────────────────────────────────────────────────────────
const idSeguro = (s) => { if (!/^[A-Za-z0-9_-]{1,64}$/.test(s)) throw new Error(`id inválido: ${s}`); return s; };
const lista = (ids) => (ids.length ? ids.map((i) => `'${idSeguro(i)}'`).join(",") : "NULL");
const novoId = () => `fu_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;

async function executorPrisma() {
  const { PrismaClient } = await import("@prisma/client");
  const url = process.env.DIRECT_URL || process.env.DATABASE_URL;
  if (!url) throw new Error("DIRECT_URL/DATABASE_URL não definido");
  const prisma = new PrismaClient({ datasources: { db: { url } } });
  return { prisma, ler: (sql) => prisma.$queryRawUnsafe(sql), fim: () => prisma.$disconnect() };
}
function executorApi(ref) {
  const base = (process.env.SUPABASE_API_BASE || "https://api.supabase.com").replace(/\/$/, "");
  return {
    prisma: null, fim: async () => {},
    ler: async (sql) => {
      const token = process.env.SUPABASE_ACCESS_TOKEN;
      if (!token) throw new Error("SUPABASE_ACCESS_TOKEN não definido");
      const r = await fetch(`${base}/v1/projects/${encodeURIComponent(ref)}/database/query`, { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify({ query: sql, read_only: true }) });
      const corpo = await r.text();
      if (!r.ok) throw new Error(`API Supabase ${r.status}: ${corpo.replaceAll(token, "***").slice(0, 300)}`);
      return corpo ? JSON.parse(corpo) : [];
    },
  };
}
const ms = (d) => (d == null ? null : new Date(d).getTime());

/** Lê tudo e monta o plano (sem gravar). */
export async function planejar(ler, { org = null, agora = Date.now() } = {}) {
  const fOrg = (col) => (org ? ` AND ${col} = '${idSeguro(org)}'` : "");
  const colunas = await ler(`SELECT id, name, type, "organizationId" FROM "KanbanColumn" WHERE true${fOrg(`"organizationId"`)} ORDER BY "order"`);
  const orgs = [...new Set(colunas.map((c) => c.organizationId))];
  const colDe = new Map(colunas.map((c) => [c.id, c]));
  const [tot] = await ler(`SELECT count(*)::int AS todos, count(*) FILTER (WHERE "adSourceId" IS NOT NULL OR "ctwaClid" IS NOT NULL)::int AS trafego FROM "Lead" WHERE true${fOrg(`"organizationId"`)}`);
  const leads = await ler(`SELECT id, "organizationId", "kanbanColumnId", "etapaDesdeEm", "encerradoEm", "motivoEncerramentoId", "motivoDetalhe" FROM "Lead" WHERE ("adSourceId" IS NOT NULL OR "ctwaClid" IS NOT NULL)${fOrg(`"organizationId"`)}`);
  const naEntrada = leads.filter((l) => colDe.has(l.kanbanColumnId) && etapaDaColuna(colDe.get(l.kanbanColumnId)) === "leads").map((l) => l.id);
  const convs = naEntrada.length ? await ler(`
    SELECT c."leadId" AS lead,
           min(m."sentAt") FILTER (WHERE m.role = 'ASSISTANT') AS primeira_ia,
           max(m."sentAt") FILTER (WHERE m.role = 'ASSISTANT') AS ultima_ia,
           max(m."sentAt") FILTER (WHERE m.role = 'USER') AS ultima_lead,
           max(f.step) AS passo, bool_or(f.status = 'ACTIVE') AS ativo
      FROM "WhatsappConversation" c
      JOIN "WhatsappMessage" m ON m."conversationId" = c.id
      LEFT JOIN "ConversationFollowUp" f ON f."conversationId" = c.id
     WHERE c."leadId" IN (${lista(naEntrada)})
     GROUP BY c."leadId"`) : [];
  const convDe = new Map(convs.map((c) => [c.lead, { primeiraIa: ms(c.primeira_ia), ultimaIa: ms(c.ultima_ia), ultimaLead: ms(c.ultima_lead), passo: c.passo == null ? null : Number(c.passo), ativo: Boolean(c.ativo) }]));

  const [temEtapas] = await ler(`SELECT count(*)::int AS n FROM information_schema.columns WHERE table_name = 'MotivoEncerramento' AND column_name = 'etapas'`);
  const colEtapas = temEtapas.n > 0;
  const motivosDb = orgs.length ? await ler(`SELECT id, "organizationId", nome, ativo${colEtapas ? ", etapas" : ""} FROM "MotivoEncerramento" WHERE tipo = 'PERDA' AND "organizationId" IN (${lista(orgs)})`) : [];

  // 1. Motivos
  const motivos = { criar: [], etapas: [], reativar: [], desativar: [] };
  for (const o of orgs) {
    const doOrg = motivosDb.filter((m) => m.organizationId === o);
    MOTIVOS.forEach(([nome, etapas], ordem) => {
      const m = doOrg.find((x) => x.nome === nome);
      if (!m) motivos.criar.push({ org: o, nome, etapas, ordem });
      else {
        if (!m.ativo) motivos.reativar.push({ id: m.id, nome });
        const atuais = (m.etapas ?? []).slice().sort().join(",");
        if (atuais !== etapas.slice().sort().join(",")) motivos.etapas.push({ id: m.id, nome, etapas });
      }
    });
    for (const nome of DESATIVAR) { const m = doOrg.find((x) => x.nome === nome && x.ativo); if (m) motivos.desativar.push({ id: m.id, nome }); }
  }

  // 2/3. Leads
  const movimentos = [];
  for (const l of leads) {
    const col = colDe.get(l.kanbanColumnId);
    if (!col) continue;
    const d = destinoDoLead(col, convDe.get(l.id), agora);
    if (!d) continue;
    const doOrg = colunas.filter((c) => c.organizationId === l.organizationId);
    const para = d.etapa === "qualificacao" ? colunaDaEtapa(doOrg.filter((c) => norm(c.name) !== "qualificados"), "qualificacao") : colunaDaEtapa(doOrg.filter((c) => c.type !== "JUNK" && norm(c.name) !== "mornos"), d.etapa);
    if (!para || para.id === col.id) continue;
    movimentos.push({ lead: l, de: col, para, etapa: d.etapa, motivo: d.motivo, por: d.por });
  }

  // 4. Oportunidades em andamento de quem vai para Perdido
  const perdidos = movimentos.filter((m) => m.etapa === "perdido").map((m) => m.lead.id);
  const ops = perdidos.length ? await ler(`
    SELECT o.id, o."leadId" AS lead, o."funilId" AS funil, o."etapaId" AS etapa, o.status, o."etapaDesdeEm" AS desde, o."encerradaEm" AS encerrada,
           o."motivoId" AS motivo, o."motivoDetalhe" AS detalhe, e.nome AS etapa_nome, f.nome AS funil_nome,
           (SELECT p.id FROM com_etapa p WHERE p."funilId" = o."funilId" AND p.tipo = 'PERDIDA' ORDER BY p.ordem LIMIT 1) AS perdida,
           (SELECT p.nome FROM com_etapa p WHERE p."funilId" = o."funilId" AND p.tipo = 'PERDIDA' ORDER BY p.ordem LIMIT 1) AS perdida_nome
      FROM com_oportunidade o JOIN com_etapa e ON e.id = o."etapaId" JOIN com_funil f ON f.id = o."funilId"
     WHERE o.status = 'EM_ANDAMENTO' AND o."leadId" IN (${lista(perdidos)})`) : [];

  const contagem = {};
  for (const m of movimentos) { const k = `${m.de.name} → ${m.para.name}${m.motivo ? ` (${m.motivo})` : ""}`; contagem[k] = (contagem[k] ?? 0) + 1; }
  return {
    orgs, colEtapas, totais: { leads: tot.todos, trafego: tot.trafego, escondidos: tot.todos - tot.trafego },
    motivos, movimentos, oportunidades: ops.filter((o) => o.perdida), semEtapaPerdida: ops.filter((o) => !o.perdida).length, contagem,
  };
}

function resumo(p) {
  return {
    totais: p.totais,
    leadsMovidos: p.movimentos.length,
    porMovimento: p.contagem,
    oportunidadesParaPerdida: p.oportunidades.length,
    oportunidadesSemEtapaPerdida: p.semEtapaPerdida,
    motivos: {
      criar: p.motivos.criar.map((m) => m.nome).filter((n, i, a) => a.indexOf(n) === i),
      ajustarEtapas: p.motivos.etapas.length, reativar: p.motivos.reativar.map((m) => m.nome), desativar: p.motivos.desativar.map((m) => m.nome),
    },
    colunaEtapasExiste: p.colEtapas,
  };
}

/** Grava o plano numa transação. Devolve as contagens gravadas. */
export async function aplicar(prisma, p, agoraMs = Date.now()) {
  if (!p.colEtapas) throw new Error("A coluna MotivoEncerramento.etapas ainda não existe: publique a versão com a migração antes de aplicar.");
  const agora = new Date(agoraMs);
  return prisma.$transaction(async (tx) => {
    const r = { motivosCriados: 0, motivosEtapas: 0, motivosReativados: 0, motivosDesativados: 0, leads: 0, oportunidades: 0 };
    for (const m of p.motivos.criar) {
      r.motivosCriados += await tx.$executeRawUnsafe(`INSERT INTO "MotivoEncerramento"(id,"organizationId",tipo,nome,ordem,ativo,etapas) VALUES ($1,$2,'PERDA',$3,$4,true,$5::text[]) ON CONFLICT ("organizationId",tipo,nome) DO NOTHING`, novoId(), m.org, m.nome, m.ordem, m.etapas);
    }
    for (const m of p.motivos.etapas) r.motivosEtapas += await tx.$executeRawUnsafe(`UPDATE "MotivoEncerramento" SET etapas = $2::text[] WHERE id = $1`, m.id, m.etapas);
    for (const m of p.motivos.reativar) r.motivosReativados += await tx.$executeRawUnsafe(`UPDATE "MotivoEncerramento" SET ativo = true WHERE id = $1`, m.id);
    for (const m of p.motivos.desativar) r.motivosDesativados += await tx.$executeRawUnsafe(`UPDATE "MotivoEncerramento" SET ativo = false WHERE id = $1`, m.id);
    const motivoId = async (org, nome) => (await tx.$queryRawUnsafe(`SELECT id FROM "MotivoEncerramento" WHERE "organizationId" = $1 AND tipo = 'PERDA' AND nome = $2`, org, nome))[0]?.id ?? null;

    const motivoDoLead = new Map();
    for (const m of p.movimentos) {
      const l = m.lead;
      const atual = (await tx.$queryRawUnsafe(`SELECT "kanbanColumnId" FROM "Lead" WHERE id = $1`, l.id))[0];
      if (!atual || atual.kanbanColumnId !== m.de.id) continue; // mudou desde a leitura: não mexe
      const mid = m.motivo ? await motivoId(l.organizationId, m.motivo) : null;
      motivoDoLead.set(l.id, mid);
      const anterior = { kanbanColumnId: l.kanbanColumnId, etapaDesdeEm: l.etapaDesdeEm, encerradoEm: l.encerradoEm, motivoEncerramentoId: l.motivoEncerramentoId, motivoDetalhe: l.motivoDetalhe };
      const fechadas = await tx.$executeRawUnsafe(`UPDATE "LeadStageHistory" SET "exitedAt" = $2 WHERE "leadId" = $1 AND "exitedAt" IS NULL`, l.id, agora);
      if (fechadas === 0) {
        await tx.$executeRawUnsafe(`INSERT INTO "LeadStageHistory"(id,"leadId","toColumnId","toName","toType","enteredAt","exitedAt",origem) VALUES ($1,$2,$3,$4,$5,$6,$7,'BACKFILL')`, novoId(), l.id, m.de.id, m.de.name, m.de.type, new Date(l.etapaDesdeEm), agora);
      }
      await tx.$executeRawUnsafe(`INSERT INTO "LeadStageHistory"(id,"leadId","fromColumnId","fromName","toColumnId","toName","toType","enteredAt",origem,ator,motivo) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'SINCRONIZACAO',$9,$10)`,
        novoId(), l.id, m.de.id, m.de.name, m.para.id, m.para.name, m.para.type, agora, ATOR, `${ATOR} | ${m.por} | anterior: ${JSON.stringify(anterior)}`);
      const fim = encerra(m.para.type);
      const mudaNatureza = fim !== encerra(m.de.type);
      await tx.$executeRawUnsafe(`UPDATE "Lead" SET "kanbanColumnId" = $2, "etapaDesdeEm" = $3, "encerradoEm" = $4, "updatedAt" = $3${mid || mudaNatureza ? `, "motivoEncerramentoId" = $5, "motivoDetalhe" = NULL` : ""} WHERE id = $1`,
        l.id, m.para.id, agora, fim ? agora : null, ...(mid || mudaNatureza ? [mid] : []));
      r.leads++;
    }

    for (const o of p.oportunidades) {
      const atual = (await tx.$queryRawUnsafe(`SELECT status, "etapaId" FROM com_oportunidade WHERE id = $1`, o.id))[0];
      if (!atual || atual.status !== "EM_ANDAMENTO" || atual.etapaId !== o.etapa || !motivoDoLead.has(o.lead)) continue;
      const anterior = { etapaId: o.etapa, status: o.status, etapaDesdeEm: o.desde, encerradaEm: o.encerrada, motivoId: o.motivo, motivoDetalhe: o.detalhe };
      await tx.$executeRawUnsafe(`UPDATE com_historico_etapa SET "saiuEm" = $2 WHERE "oportunidadeId" = $1 AND "saiuEm" IS NULL`, o.id, agora);
      await tx.$executeRawUnsafe(`INSERT INTO com_historico_etapa(id,"oportunidadeId","deEtapaId","deFunilNome","deEtapaNome","paraEtapaId","paraFunilNome","paraEtapaNome","paraTipo","entrouEm",origem,ator,motivo) VALUES ($1,$2,$3,$4,$5,$6,$4,$7,'PERDIDA',$8,'SINCRONIZACAO',$9,$10)`,
        novoId(), o.id, o.etapa, o.funil_nome, o.etapa_nome, o.perdida, o.perdida_nome, agora, ATOR, `${ATOR} | lead foi para Perdido | anterior: ${JSON.stringify(anterior)}`);
      await tx.$executeRawUnsafe(`UPDATE com_oportunidade SET "etapaId" = $2, status = 'PERDIDA', "etapaDesdeEm" = $3, "encerradaEm" = $3, "ultimaAtividadeEm" = $3, "motivoId" = $4, "motivoDetalhe" = NULL, "atualizadoEm" = $3 WHERE id = $1`,
        o.id, o.perdida, agora, motivoDoLead.get(o.lead));
      r.oportunidades++;
    }
    return r;
  }, { timeout: 120_000 });
}

const anteriorDe = (motivo) => { const i = motivo?.indexOf("anterior: "); return i >= 0 ? JSON.parse(motivo.slice(i + 10)) : null; };

/** Volta o que o --aplicar gravou. Quem já mudou de etapa depois não é mexido (e entra na contagem). */
export async function desfazer(prisma, { org = null } = {}) {
  return prisma.$transaction(async (tx) => {
    const r = { leads: 0, leadsJaMudaram: 0, oportunidades: 0, oportunidadesJaMudaram: 0, motivosApagados: 0, motivosEtapasLimpos: 0, motivosReativados: 0 };
    const fOrg = org ? `AND l."organizationId" = '${idSeguro(org)}'` : "";
    const linhas = await tx.$queryRawUnsafe(`SELECT h.id, h."leadId", h."exitedAt", h."enteredAt", h.motivo FROM "LeadStageHistory" h JOIN "Lead" l ON l.id = h."leadId" WHERE h.ator = '${ATOR}' AND h.origem = 'SINCRONIZACAO' ${fOrg}`);
    for (const h of linhas) {
      if (h.exitedAt) { r.leadsJaMudaram++; continue; }
      const a = anteriorDe(h.motivo);
      if (!a) continue;
      await tx.$executeRawUnsafe(`DELETE FROM "LeadStageHistory" WHERE id = $1`, h.id);
      await tx.$executeRawUnsafe(`UPDATE "LeadStageHistory" SET "exitedAt" = NULL WHERE "leadId" = $1 AND "exitedAt" = $2`, h.leadId, h.enteredAt);
      await tx.$executeRawUnsafe(`UPDATE "Lead" SET "kanbanColumnId" = $2, "etapaDesdeEm" = $3, "encerradoEm" = $4, "motivoEncerramentoId" = $5, "motivoDetalhe" = $6 WHERE id = $1`,
        h.leadId, a.kanbanColumnId, new Date(a.etapaDesdeEm), a.encerradoEm ? new Date(a.encerradoEm) : null, a.motivoEncerramentoId, a.motivoDetalhe);
      r.leads++;
    }
    const fOrgOp = org ? `AND EXISTS (SELECT 1 FROM "Lead" l WHERE l.id = o."leadId" AND l."organizationId" = '${idSeguro(org)}')` : "";
    const hops = await tx.$queryRawUnsafe(`SELECT h.id, h."oportunidadeId", h."saiuEm", h."entrouEm", h.motivo FROM com_historico_etapa h JOIN com_oportunidade o ON o.id = h."oportunidadeId" WHERE h.ator = '${ATOR}' AND h.origem = 'SINCRONIZACAO' ${fOrgOp}`);
    for (const h of hops) {
      if (h.saiuEm) { r.oportunidadesJaMudaram++; continue; }
      const a = anteriorDe(h.motivo);
      if (!a) continue;
      await tx.$executeRawUnsafe(`DELETE FROM com_historico_etapa WHERE id = $1`, h.id);
      await tx.$executeRawUnsafe(`UPDATE com_historico_etapa SET "saiuEm" = NULL WHERE "oportunidadeId" = $1 AND "saiuEm" = $2`, h.oportunidadeId, h.entrouEm);
      await tx.$executeRawUnsafe(`UPDATE com_oportunidade SET "etapaId" = $2, status = $3, "etapaDesdeEm" = $4, "encerradaEm" = $5, "motivoId" = $6, "motivoDetalhe" = $7 WHERE id = $1`,
        h.oportunidadeId, a.etapaId, a.status, new Date(a.etapaDesdeEm), a.encerradaEm ? new Date(a.encerradaEm) : null, a.motivoId, a.motivoDetalhe);
      r.oportunidades++;
    }
    const fOrgM = org ? `AND "organizationId" = '${idSeguro(org)}'` : "";
    r.motivosApagados = await tx.$executeRawUnsafe(`DELETE FROM "MotivoEncerramento" m WHERE m.id LIKE 'fu\\_%' ${fOrgM}
      AND NOT EXISTS (SELECT 1 FROM "Lead" l WHERE l."motivoEncerramentoId" = m.id) AND NOT EXISTS (SELECT 1 FROM com_oportunidade o WHERE o."motivoId" = m.id)`);
    r.motivosEtapasLimpos = await tx.$executeRawUnsafe(`UPDATE "MotivoEncerramento" SET etapas = '{}' WHERE tipo = 'PERDA' AND etapas <> '{}' ${fOrgM}`);
    r.motivosReativados = await tx.$executeRawUnsafe(`UPDATE "MotivoEncerramento" SET ativo = true WHERE tipo = 'PERDA' AND ativo = false AND nome = ANY($1::text[]) ${fOrgM}`, DESATIVAR);
    return r;
  }, { timeout: 120_000 });
}

async function main() {
  const args = process.argv.slice(2);
  const flag = (n) => args.includes(n);
  const valor = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined; };
  const modo = flag("--aplicar") ? "aplicar" : flag("--desfazer") ? "desfazer" : "simular";
  if (modo !== "simular" && !flag("--sim")) { console.error(`--${modo} grava no banco: confirme com --sim`); process.exit(2); }
  const ref = valor("--api-supabase");
  if (ref && modo !== "simular") { console.error("--api-supabase só lê: use com --simular"); process.exit(2); }
  const org = valor("--org") ?? null;
  const agora = valor("--agora") ? new Date(valor("--agora")).getTime() : Date.now();
  const ex = ref ? executorApi(ref) : await executorPrisma();
  const saida = (o) => console.log(flag("--json") ? JSON.stringify(o) : JSON.stringify(o, null, 2));
  try {
    if (modo === "desfazer") return saida({ modo, desfeito: await desfazer(ex.prisma, { org }) });
    const p = await planejar(ex.ler, { org, agora });
    if (modo === "simular") return saida({ modo, ...resumo(p) });
    saida({ modo, ...resumo(p), gravado: await aplicar(ex.prisma, p, agora) });
  } finally {
    await ex.fim();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
}
