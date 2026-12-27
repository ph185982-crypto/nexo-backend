// Funil v2: quadro com próxima ação, barra do funil (coorte + custo), visão Hoje, lista, ficha do lead e ações em lote.
// Regras puras em funil-v2.ts; etapas e mover em funil-unico(-servidor).ts — mover continua passando por moverNoFunil,
// o caminho único (Comercial pelo mover.ts, Lead pelo aplicarMudancaDeEtapa).
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma/client";
import { FILTRO_TRAFEGO, etapaDaColuna, type EtapaFunil } from "@/lib/crm/funil-unico";
import { moverNoFunil } from "@/lib/crm/funil-unico-servidor";
import {
  COLUNAS_V2, digitosDaBusca, variantesTelefone, FIM_CONSULTORIA_MIN, IA_ATRASADA_MIN, LIMITE_DIAS, barraDoFunil, colunaDaEtapaV2, custosDoFunil, diasDeCalendario,
  ordenarCartoes, proximaAcao, resolverPeriodo, semResposta, tentativaDe, type BarraFunil, type ColunaV2, type Custos,
  type PeriodoId, type ProximaAcao,
} from "@/lib/crm/funil-v2";
import { valorDaOportunidade } from "@/lib/comercial/valor";
import { gastoNaCentral } from "@/lib/integracoes/avanteza-central";

const MIN = 60_000;
const DIA = 86_400_000;
export const TAG_GRUPO = "Grupo de diagnóstico";
const TITULOS_CONSULTORIA = ["Consultoria Avanteza", "Ligação Avanteza"];

export interface CartaoV2 {
  id: string;
  nome: string;
  telefone: string;
  empresa: string | null;
  faturamentoMensal: number | null;
  icpQualificado: boolean;
  etapa: EtapaFunil;
  coluna: ColunaV2;
  tentativa: 1 | 2 | 3 | null;
  etapaDesdeEm: string;
  criadoEm: string;
  reuniaoEm: string | null;
  meet: string | null;
  anuncio: string | null;
  anuncioId: string | null;
  motivo: string | null;
  conversaId: string | null;
  humano: boolean;
  ultimaDoLead: string | null;
  ultimaNossa: string | null;
  noGrupo: boolean;
  oportunidade: { id: string; funilId: string; valor: number } | null;
  /** Valor mostrado: o confirmado no Ganho, o da oportunidade ou o plano inicial (`valorPadrao`). */
  valor: number;
  valorPadrao: boolean;
  acao: ProximaAcao;
}

const SELECT = {
  id: true, phoneNumber: true, profileName: true, empresa: true, faturamentoMensal: true, icpStatus: true, reuniaoEm: true,
  adHeadline: true, adSourceId: true, etapaDesdeEm: true, createdAt: true, valorContrato: true,
  motivoEncerramento: { select: { nome: true } }, kanbanColumn: { select: { name: true, type: true } },
  tags: { select: { tag: { select: { name: true } } } },
  conversations: { select: { id: true, humanTakeover: true, followUp: { select: { status: true, nextSendAt: true } } }, orderBy: { lastMessageAt: "desc" as const }, take: 1 },
  comOportunidades: { select: { id: true, funilId: true, status: true, valorUnico: true, valorMensal: true }, orderBy: [{ status: "asc" as const }, { criadoEm: "desc" as const }], take: 1 },
  calendarEvents: { select: { startTime: true, googleMeetLink: true, title: true, status: true }, where: { status: { not: "CANCELLED" }, OR: TITULOS_CONSULTORIA.map((t) => ({ title: { startsWith: t } })) }, orderBy: { startTime: "desc" as const }, take: 1 },
} satisfies Prisma.LeadSelect;
type LinhaLead = Prisma.LeadGetPayload<{ select: typeof SELECT }>;

/** A oportunidade que vale no cartão: a em andamento (vem primeiro na ordem); num lead encerrado, a mais recente. */
function oportunidadeDoLead(ops: Array<{ status: string; valorUnico: Prisma.Decimal; valorMensal: Prisma.Decimal }>, fechado: boolean) {
  const op = ops[0];
  if (!op || (!fechado && op.status !== "EM_ANDAMENTO")) return null;
  return Number(op.valorUnico) + Number(op.valorMensal);
}

/** Última mensagem do lead e nossa, por conversa (uma consulta só, agrupada). */
async function ultimasMensagens(conversas: string[]): Promise<Map<string, { lead: Date | null; nossa: Date | null }>> {
  const m = new Map<string, { lead: Date | null; nossa: Date | null }>();
  if (!conversas.length) return m;
  const g = await prisma.whatsappMessage.groupBy({ by: ["conversationId", "role"], where: { conversationId: { in: conversas } }, _max: { sentAt: true } });
  for (const r of g) {
    const x = m.get(r.conversationId) ?? { lead: null, nossa: null };
    if (r.role === "USER") x.lead = r._max.sentAt;
    else x.nossa = r._max.sentAt;
    m.set(r.conversationId, x);
  }
  return m;
}

async function paraCartoes(leads: LinhaLead[], agora: Date): Promise<CartaoV2[]> {
  const msgs = await ultimasMensagens(leads.map((l) => l.conversations[0]?.id).filter((x): x is string => !!x));
  return leads.map((l) => {
    const conv = l.conversations[0];
    const um = conv ? msgs.get(conv.id) : undefined;
    const etapa = etapaDaColuna(l.kanbanColumn);
    const ev = l.calendarEvents[0];
    const reuniao = l.reuniaoEm ?? ev?.startTime ?? null;
    const fu = conv?.followUp?.status === "ACTIVE" ? conv.followUp.nextSendAt : null;
    const fechado = etapa === "ganho" || etapa === "perdido";
    const valorOp = oportunidadeDoLead(l.comOportunidades, fechado);
    const op = valorOp === null ? null : l.comOportunidades[0];
    const v = valorDaOportunidade({ fechado: l.valorContrato, oportunidade: valorOp });
    const acao = proximaAcao({
      etapa, etapaDesdeEm: l.etapaDesdeEm, reuniaoEm: reuniao, ultimaDoLead: um?.lead ?? null, ultimaNossa: um?.nossa ?? null,
      followupEm: fu, humano: !!conv?.humanTakeover, icpQualificado: l.icpStatus === "QUALIFICADO", motivo: l.motivoEncerramento?.nome ?? null,
    }, agora);
    return {
      id: l.id, nome: l.profileName?.trim() || "Sem nome", telefone: l.phoneNumber, empresa: l.empresa, faturamentoMensal: l.faturamentoMensal,
      icpQualificado: l.icpStatus === "QUALIFICADO", etapa, coluna: colunaDaEtapaV2(etapa), tentativa: tentativaDe(etapa),
      etapaDesdeEm: l.etapaDesdeEm.toISOString(), criadoEm: l.createdAt.toISOString(), reuniaoEm: reuniao?.toISOString() ?? null,
      meet: ev?.googleMeetLink ?? null, anuncio: l.adHeadline ?? (l.adSourceId ? `Anúncio ${l.adSourceId}` : null), anuncioId: l.adSourceId,
      motivo: l.motivoEncerramento?.nome ?? null, conversaId: conv?.id ?? null, humano: !!conv?.humanTakeover,
      ultimaDoLead: um?.lead?.toISOString() ?? null, ultimaNossa: um?.nossa?.toISOString() ?? null,
      noGrupo: l.tags.some((t) => t.tag.name === TAG_GRUPO),
      oportunidade: op ? { id: op.id, funilId: op.funilId, valor: valorOp! } : null,
      valor: v.valor, valorPadrao: v.padrao,
      acao,
    };
  });
}

// ─── Filtros ───────────────────────────────────────────────────────────────────────────────────────

export interface FiltrosV2 { busca?: string | null; anuncio?: string | null; periodo?: string | null; agora?: Date }

/** Leads achados pelo CNPJ (número que o lead mandou, contratos e cadastro) ou pelo nome da empresa na Receita. */
async function idsPelaEmpresa(termo: string, digitos: string | null): Promise<string[]> {
  if (digitos) {
    const como = `%${digitos}%`;
    const r = await prisma.$queryRaw<Array<{ id: string }>>(Prisma.sql`
      select "leadId" as id from "WhatsappConversation" where "leadId" is not null and "sessaoProspeccao" #>> '{sdr,cnpj_numero}' like ${como}
      union select "leadId" from contrato_emitido where "leadId" is not null and regexp_replace(coalesce(cnpj, ''), '\\D', '', 'g') like ${como}
      union select "leadId" from com_contato where "leadId" is not null and regexp_replace(coalesce(documento, ''), '\\D', '', 'g') like ${como}
      union select o."leadId" from com_oportunidade o join com_contato c on c.id = o."contatoId" where o."leadId" is not null and regexp_replace(coalesce(c.documento, ''), '\\D', '', 'g') like ${como}
      limit 500`);
    return r.map((x) => x.id);
  }
  const como = `%${termo.replace(/[\\%_]/g, "\\$&")}%`;
  const r = await prisma.$queryRaw<Array<{ id: string }>>(Prisma.sql`
    select "leadId" as id from "WhatsappConversation" where "leadId" is not null
      and ("sessaoProspeccao" #>> '{sdr,receita,nome_fantasia}' ilike ${como} or "sessaoProspeccao" #>> '{sdr,receita,razao_social}' ilike ${como})
    limit 500`);
  return r.map((x) => x.id);
}

/** Uma busca só: nome, empresa, telefone (com ou sem máscara, 55 e nono dígito) e CNPJ (com ou sem pontuação). */
async function filtroBusca(q: string | null | undefined): Promise<Prisma.LeadWhereInput> {
  const termo = (q ?? "").trim().slice(0, 80);
  if (termo.length < 2) return {};
  const digitos = digitosDaBusca(termo);
  const ids = await idsPelaEmpresa(termo, digitos);
  return { OR: [
    { profileName: { contains: termo, mode: "insensitive" } },
    { empresa: { contains: termo, mode: "insensitive" } },
    ...(digitos ? variantesTelefone(digitos).map((d) => ({ phoneNumber: { contains: d } })) : []),
    ...(ids.length ? [{ id: { in: ids } }] : []),
  ] };
}
const filtroAnuncio = (a: string | null | undefined): Prisma.LeadWhereInput => (a && /^[\w-]{1,64}$/.test(a) ? { adSourceId: a } : {});

async function idsDasColunas(): Promise<Map<ColunaV2, string[]>> {
  const colunas = await prisma.kanbanColumn.findMany({ select: { id: true, name: true, type: true } });
  const m = new Map<ColunaV2, string[]>(COLUNAS_V2.map((c) => [c.chave, []]));
  for (const c of colunas) m.get(colunaDaEtapaV2(etapaDaColuna(c)))!.push(c.id);
  return m;
}

// ─── Quadro ────────────────────────────────────────────────────────────────────────────────────────

export interface ColunaQuadroV2 {
  chave: ColunaV2; nome: string; descricao: string; quem: "IA" | "VOCE" | "FIM";
  total: number; urgentes: number;
  /** Soma dos valores de todos os cards da coluna (não só os carregados). */
  soma: number;
  cartoes: CartaoV2[]; temMais: boolean;
}
export interface QuadroV2 {
  colunas: ColunaQuadroV2[];
  periodo: PeriodoId;
  /** Leads que existem mas não vieram do tráfego. */
  escondidos: number;
  anuncios: Array<{ id: string; nome: string; total: number }>;
}

const LIMITE_PADRAO = 40;
const LIMITE_MAX = 400;
/** Colunas em aberto: busca até este tanto para ordenar por urgência antes de cortar. */
const TETO_ABERTAS = 400;

export function lerLimitesV2(txt: string | null | undefined): Partial<Record<ColunaV2, number>> {
  const r: Partial<Record<ColunaV2, number>> = {};
  for (const par of (txt ?? "").split(",")) {
    const [k, v] = par.split(":");
    const n = Number(v);
    if (COLUNAS_V2.some((c) => c.chave === k) && Number.isInteger(n) && n > 0) r[k as ColunaV2] = Math.min(n, LIMITE_MAX);
  }
  return r;
}

export async function montarQuadroV2(o: FiltrosV2 & { limites?: Partial<Record<ColunaV2, number>> } = {}): Promise<QuadroV2> {
  const agora = o.agora ?? new Date();
  const per = resolverPeriodo(o.periodo, agora);
  const ids = await idsDasColunas();
  const comum: Prisma.LeadWhereInput[] = [FILTRO_TRAFEGO, await filtroBusca(o.busca), filtroAnuncio(o.anuncio)];

  const colunas = await Promise.all(COLUNAS_V2.map(async (def): Promise<ColunaQuadroV2> => {
    const fechada = def.chave === "ganho" || def.chave === "perdido";
    const where: Prisma.LeadWhereInput = {
      kanbanColumnId: { in: ids.get(def.chave)! },
      AND: [...comum, ...(fechada && per.de ? [{ OR: [{ encerradoEm: { gte: per.de } }, { encerradoEm: null, etapaDesdeEm: { gte: per.de } }] }] : [])],
    };
    const limite = o.limites?.[def.chave] ?? LIMITE_PADRAO;
    const [valores, leads] = await Promise.all([
      prisma.lead.findMany({ where, select: { valorContrato: true, comOportunidades: { select: { status: true, valorUnico: true, valorMensal: true }, orderBy: SELECT.comOportunidades.orderBy, take: 1 } } }),
      prisma.lead.findMany({ where, select: SELECT, orderBy: [{ etapaDesdeEm: "desc" }, { id: "asc" }], take: fechada ? limite : Math.max(limite, TETO_ABERTAS) }),
    ]);
    const total = valores.length;
    const soma = valores.reduce((n, l) => n + valorDaOportunidade({ fechado: l.valorContrato, oportunidade: oportunidadeDoLead(l.comOportunidades, fechada) }).valor, 0);
    const todos = ordenarCartoes(await paraCartoes(leads, agora));
    const cartoes = todos.slice(0, limite);
    return { chave: def.chave, nome: def.nome, descricao: def.descricao, quem: def.quem, total, soma: Math.round(soma * 100) / 100, urgentes: todos.filter((c) => c.acao.urgente).length, cartoes, temMais: total > cartoes.length };
  }));

  const [todos, doTrafego, porAnuncio] = await Promise.all([
    prisma.lead.count(),
    prisma.lead.count({ where: FILTRO_TRAFEGO }),
    prisma.lead.groupBy({ by: ["adSourceId"], where: { adSourceId: { not: null } }, _count: { _all: true }, _max: { createdAt: true } }),
  ]);
  const nomes = await prisma.lead.findMany({
    where: { adSourceId: { in: porAnuncio.map((a) => a.adSourceId!) }, adHeadline: { not: null } },
    select: { adSourceId: true, adHeadline: true }, distinct: ["adSourceId"], orderBy: { createdAt: "desc" },
  });
  const nomeDe = new Map(nomes.map((n) => [n.adSourceId!, n.adHeadline!]));
  const anuncios = porAnuncio
    .sort((a, b) => (b._max.createdAt?.getTime() ?? 0) - (a._max.createdAt?.getTime() ?? 0))
    .map((a) => ({ id: a.adSourceId!, nome: nomeDe.get(a.adSourceId!) ?? `Anúncio ${a.adSourceId}`, total: a._count._all }));
  return { colunas, periodo: per.id, escondidos: todos - doTrafego, anuncios };
}

// ─── Barra do funil (coorte do período) e custo ───────────────────────────────────────────────────

export interface LinhaAnuncio { id: string; nome: string; leads: number; qualificados: number; marcadas: number; ganhos: number; gasto: number | null; custoPorConsultoria: number | null }
export interface MetricasV2 {
  periodo: PeriodoId;
  de: string | null;
  ate: string;
  barra: BarraFunil;
  gasto: number | null;
  custos: Custos;
  porAnuncio: LinhaAnuncio[];
  /** De onde veio o gasto ("Central" ou null quando não deu para buscar). */
  fonteGasto: "Central" | null;
}

export async function montarMetricasV2(o: FiltrosV2 = {}): Promise<MetricasV2> {
  const agora = o.agora ?? new Date();
  const per = resolverPeriodo(o.periodo, agora);
  const leads = await prisma.lead.findMany({
    where: { AND: [FILTRO_TRAFEGO, filtroAnuncio(o.anuncio), ...(per.de ? [{ createdAt: { gte: per.de } }] : [])] },
    select: {
      id: true, createdAt: true, icpStatus: true, reuniaoEm: true, valorContrato: true, adSourceId: true, adHeadline: true,
      kanbanColumn: { select: { name: true, type: true } }, motivoEncerramento: { select: { nome: true } },
      stageHistory: { select: { toName: true, toType: true, enteredAt: true } },
      conversations: { select: { id: true } },
    },
    take: 20_000,
  });
  const convs = leads.flatMap((l) => l.conversations.map((c) => c.id));
  const responderam = new Set<string>();
  if (convs.length) {
    const g = await prisma.whatsappMessage.groupBy({ by: ["conversationId"], where: { conversationId: { in: convs }, role: "USER" }, _count: { _all: true } });
    for (const r of g) responderam.add(r.conversationId);
  }
  const coorte = leads.map((l) => ({
    anuncio: l.adSourceId, nomeAnuncio: l.adHeadline,
    dado: {
      etapa: etapaDaColuna(l.kanbanColumn), historico: l.stageHistory.map((h) => ({ name: h.toName, type: h.toType, em: h.enteredAt })),
      chegouEm: l.createdAt, respondeu: l.conversations.some((c) => responderam.has(c.id)), icpQualificado: l.icpStatus === "QUALIFICADO",
      reuniaoEm: l.reuniaoEm, motivo: l.motivoEncerramento?.nome ?? null, valorContrato: l.valorContrato,
    },
  }));
  const barra = barraDoFunil(coorte.map((c) => c.dado), agora);

  // Gasto: da Central (anúncios da própria Avanteza). "Tudo" = desde o lead mais antigo (até 366 dias).
  let deDia = per.deDia;
  if (!deDia) {
    const maisAntigo = leads.reduce<Date | null>((m, l) => (!m || l.createdAt < m ? l.createdAt : m), null);
    const limite = new Date(agora.getTime() - 365 * DIA);
    deDia = new Date(Math.max((maisAntigo ?? agora).getTime(), limite.getTime()) - 3 * 3_600_000).toISOString().slice(0, 10);
  }
  const g = await gastoNaCentral(deDia, per.ateDia);
  const gastoPorAnuncio = new Map((g?.anuncios ?? []).map((a) => [a.ad_id, a]));
  const gasto = g ? (o.anuncio ? (gastoPorAnuncio.get(o.anuncio)?.gasto ?? 0) : g.total) : null;

  const grupos = new Map<string, typeof coorte>();
  for (const c of coorte) if (c.anuncio) grupos.set(c.anuncio, [...(grupos.get(c.anuncio) ?? []), c]);
  const porAnuncio: LinhaAnuncio[] = [...grupos.entries()].map(([id, cs]) => {
    const b = barraDoFunil(cs.map((c) => c.dado), agora);
    const v = (k: string) => b.etapas.find((e) => e.chave === k)!.valor;
    const gA = g ? (gastoPorAnuncio.get(id)?.gasto ?? 0) : null;
    return {
      id, nome: cs.find((c) => c.nomeAnuncio)?.nomeAnuncio ?? gastoPorAnuncio.get(id)?.nome ?? `Anúncio ${id}`,
      leads: v("leads"), qualificados: v("qualificados"), marcadas: v("marcadas"), ganhos: v("ganhos"),
      gasto: gA, custoPorConsultoria: gA != null && v("marcadas") > 0 ? Math.round((gA / v("marcadas")) * 100) / 100 : null,
    };
  }).sort((a, b) => b.marcadas - a.marcadas || b.leads - a.leads);

  return { periodo: per.id, de: deDia, ate: per.ateDia, barra, gasto: gasto != null ? Math.round(gasto * 100) / 100 : null, custos: custosDoFunil(gasto, barra), porAnuncio, fonteGasto: g ? "Central" : null };
}

// ─── Hoje: o que precisa de você ──────────────────────────────────────────────────────────────────

export interface HojeV2 {
  consultoriasHoje: CartaoV2[];
  resultadoPendente: CartaoV2[];
  semResposta: CartaoV2[];
  qualificadosSemHorario: CartaoV2[];
  grupoDiagnostico: CartaoV2[];
  parados: CartaoV2[];
  totalParados: number;
}

const LIMITE_HOJE = 60;

export async function montarHojeV2(o: { agora?: Date } = {}): Promise<HojeV2> {
  const agora = o.agora ?? new Date();
  const ids = await idsDasColunas();
  const emAberto = ["leads", "followup", "qualificacao", "reuniao", "proposta", "contrato"].flatMap((k) => ids.get(k as ColunaV2)!);
  const daIA = ["leads", "followup", "qualificacao"].flatMap((k) => ids.get(k as ColunaV2)!);
  const inicioHoje = new Date(agora.getTime() - 3 * 3_600_000);
  inicioHoje.setUTCHours(3, 0, 0, 0);
  if (inicioHoje > agora) inicioHoje.setTime(inicioHoje.getTime() - DIA);
  const fimHoje = new Date(inicioHoje.getTime() + DIA);
  const limiteParado = new Date(agora.getTime() - LIMITE_DIAS.qualificacao!.parado * DIA);

  const [hoje, passadas, conversando, qualificados, feitas, parados, totalParados] = await Promise.all([
    prisma.lead.findMany({ where: { AND: [FILTRO_TRAFEGO, { kanbanColumnId: { in: emAberto } }, { reuniaoEm: { gte: inicioHoje, lt: fimHoje } }] }, select: SELECT, take: LIMITE_HOJE }),
    prisma.lead.findMany({ where: { AND: [FILTRO_TRAFEGO, { kanbanColumnId: { in: ids.get("reuniao")! } }, { OR: [{ reuniaoEm: { lt: new Date(agora.getTime() - FIM_CONSULTORIA_MIN * MIN) } }, { reuniaoEm: null }] }] }, select: SELECT, orderBy: { reuniaoEm: "desc" }, take: LIMITE_HOJE }),
    // Quem conversou nos últimos 7 dias: a última palavra pode ter sido do lead.
    prisma.lead.findMany({ where: { AND: [FILTRO_TRAFEGO, { kanbanColumnId: { in: emAberto } }, { conversations: { some: { lastMessageAt: { gte: new Date(agora.getTime() - 7 * DIA) } } } }] }, select: SELECT, take: 300 }),
    prisma.lead.findMany({ where: { AND: [FILTRO_TRAFEGO, { kanbanColumnId: { in: ids.get("qualificacao")! } }, { icpStatus: "QUALIFICADO" }, { reuniaoEm: null }] }, select: SELECT, orderBy: { etapaDesdeEm: "desc" }, take: LIMITE_HOJE }),
    // Consultoria feita nos últimos 14 dias (não perdido): entra no grupo de diagnóstico.
    prisma.lead.findMany({ where: { AND: [FILTRO_TRAFEGO, { kanbanColumnId: { in: ["reuniao", "proposta", "contrato", "ganho"].flatMap((k) => ids.get(k as ColunaV2)!) } }, { reuniaoEm: { gte: new Date(agora.getTime() - 14 * DIA), lt: new Date(agora.getTime() - FIM_CONSULTORIA_MIN * MIN) } }, { tags: { none: { tag: { name: TAG_GRUPO } } } }] }, select: SELECT, orderBy: { reuniaoEm: "desc" }, take: LIMITE_HOJE }),
    prisma.lead.findMany({ where: { AND: [FILTRO_TRAFEGO, { kanbanColumnId: { in: daIA } }, { etapaDesdeEm: { lt: limiteParado } }] }, select: SELECT, orderBy: { etapaDesdeEm: "asc" }, take: 200 }),
    prisma.lead.count({ where: { AND: [FILTRO_TRAFEGO, { kanbanColumnId: { in: daIA } }, { etapaDesdeEm: { lt: limiteParado } }] } }),
  ]);

  const [cHoje, cPassadas, cConv, cQual, cFeitas, cParados] = await Promise.all([hoje, passadas, conversando, qualificados, feitas, parados].map((l) => paraCartoes(l, agora)));
  const porHora = (a: CartaoV2, b: CartaoV2) => Date.parse(a.reuniaoEm ?? "") - Date.parse(b.reuniaoEm ?? "");
  const sem = cConv.filter((c) => semResposta({ ultimaDoLead: c.ultimaDoLead ? new Date(c.ultimaDoLead) : null, ultimaNossa: c.ultimaNossa ? new Date(c.ultimaNossa) : null }, agora, IA_ATRASADA_MIN))
    .sort((a, b) => Date.parse(a.ultimaDoLead!) - Date.parse(b.ultimaDoLead!));
  // Parados: só quem não está esperando resposta nossa (esses já estão em "sem resposta") e está em Qualificação ou Novos.
  const semIds = new Set(sem.map((c) => c.id));
  const paradosLista = cParados.filter((c) => !semIds.has(c.id) && (c.etapa === "qualificacao" || c.etapa === "leads"));
  return {
    consultoriasHoje: cHoje.sort(porHora),
    resultadoPendente: cPassadas,
    semResposta: sem.slice(0, LIMITE_HOJE),
    qualificadosSemHorario: cQual,
    grupoDiagnostico: cFeitas,
    parados: paradosLista.slice(0, LIMITE_HOJE),
    totalParados: Math.max(totalParados - (cParados.length - paradosLista.length), paradosLista.length),
  };
}

// ─── Lista (tabela) ───────────────────────────────────────────────────────────────────────────────

export type OrdemLista = "urgencia" | "recentes" | "antigos" | "consultoria";
export async function listarV2(o: FiltrosV2 & { coluna?: string | null; ordem?: string | null; pagina?: number }): Promise<{ total: number; pagina: number; porPagina: number; linhas: CartaoV2[] }> {
  const agora = o.agora ?? new Date();
  const per = resolverPeriodo(o.periodo, agora);
  const ids = await idsDasColunas();
  const coluna = COLUNAS_V2.find((c) => c.chave === o.coluna)?.chave ?? null;
  const porPagina = 50;
  const pagina = Math.max(1, Math.min(o.pagina ?? 1, 1000));
  const where: Prisma.LeadWhereInput = {
    AND: [FILTRO_TRAFEGO, await filtroBusca(o.busca), filtroAnuncio(o.anuncio),
      ...(coluna ? [{ kanbanColumnId: { in: ids.get(coluna)! } }] : []),
      ...(per.de ? [{ createdAt: { gte: per.de } }] : [])],
  };
  const ordem = (["urgencia", "recentes", "antigos", "consultoria"].includes(o.ordem ?? "") ? o.ordem : "urgencia") as OrdemLista;
  const total = await prisma.lead.count({ where });
  if (ordem === "urgencia") {
    // Ordena por urgência na memória (até 2.000 leads do filtro): é a ordem que importa no dia a dia.
    const todos = ordenarCartoes(await paraCartoes(await prisma.lead.findMany({ where, select: SELECT, orderBy: { createdAt: "desc" }, take: 2_000 }), agora));
    return { total, pagina, porPagina, linhas: todos.slice((pagina - 1) * porPagina, pagina * porPagina) };
  }
  const orderBy: Prisma.LeadOrderByWithRelationInput[] = ordem === "recentes" ? [{ createdAt: "desc" }] : ordem === "antigos" ? [{ etapaDesdeEm: "asc" }] : [{ reuniaoEm: { sort: "asc", nulls: "last" } }];
  const leads = await prisma.lead.findMany({ where, select: SELECT, orderBy: [...orderBy, { id: "asc" }], skip: (pagina - 1) * porPagina, take: porPagina });
  return { total, pagina, porPagina, linhas: await paraCartoes(leads, agora) };
}

// ─── Ficha do lead (painel lateral) ───────────────────────────────────────────────────────────────

export interface FichaV2 {
  cartao: CartaoV2;
  dados: { email: string | null; segmento: string | null; lojaFisica: string | null; cnpj: string | null; dor: string | null; origem: string | null };
  historico: Array<{ etapa: string; entrou: string; saiu: string | null; origem: string; motivo: string | null }>;
  mensagens: Array<{ id: string; deles: boolean; texto: string; em: string }>;
  consultorias: Array<{ inicio: string; meet: string | null; status: string; titulo: string }>;
}

export async function fichaV2(leadId: string, agora: Date = new Date()): Promise<FichaV2 | null> {
  const l = await prisma.lead.findUnique({ where: { id: leadId }, select: { ...SELECT, email: true, segmento: true, lojaFisica: true, cnpjStatus: true, dorPrincipal: true, adSourceUrl: true } });
  if (!l) return null;
  const [cartao] = await paraCartoes([l], agora);
  const [hist, msgs, eventos] = await Promise.all([
    prisma.leadStageHistory.findMany({ where: { leadId }, orderBy: { enteredAt: "desc" }, take: 40, select: { toName: true, toType: true, enteredAt: true, exitedAt: true, origem: true, motivo: true } }),
    cartao.conversaId ? prisma.whatsappMessage.findMany({ where: { conversationId: cartao.conversaId }, orderBy: { sentAt: "desc" }, take: 60, select: { id: true, role: true, content: true, caption: true, type: true, sentAt: true } }) : Promise.resolve([]),
    prisma.calendarEvent.findMany({ where: { leadId, OR: TITULOS_CONSULTORIA.map((t) => ({ title: { startsWith: t } })) }, orderBy: { startTime: "desc" }, take: 10, select: { startTime: true, googleMeetLink: true, status: true, title: true } }),
  ]);
  return {
    cartao,
    dados: { email: l.email, segmento: l.segmento, lojaFisica: l.lojaFisica, cnpj: l.cnpjStatus, dor: l.dorPrincipal, origem: l.adSourceUrl },
    historico: hist.map((h) => ({
      etapa: COLUNAS_V2.find((c) => c.etapas.includes(etapaDaColuna({ name: h.toName, type: h.toType })))!.nome + (tentativaDe(etapaDaColuna({ name: h.toName, type: h.toType })) ? ` (${tentativaDe(etapaDaColuna({ name: h.toName, type: h.toType }))}ª tentativa)` : ""),
      entrou: h.enteredAt.toISOString(), saiu: h.exitedAt?.toISOString() ?? null, origem: h.origem,
      // O motivo das linhas de sincronização guarda estado em JSON (para desfazer): não é texto para gente.
      motivo: h.motivo && !h.motivo.trim().startsWith("{") ? h.motivo.slice(0, 200) : null,
    })),
    mensagens: msgs.reverse().map((m) => ({ id: m.id, deles: m.role === "USER", texto: (m.content || m.caption || (m.type !== "TEXT" ? `[${m.type.toLowerCase()}]` : "")).slice(0, 2000), em: m.sentAt.toISOString() })),
    consultorias: eventos.map((e) => ({ inicio: e.startTime.toISOString(), meet: e.googleMeetLink, status: e.status, titulo: e.title })),
  };
}

// ─── Ações ────────────────────────────────────────────────────────────────────────────────────────

export const LOTE_MAX = 200;

/** Move vários de uma vez (cada um pelo caminho único). Perdido exige motivo. */
export async function moverEmLote(o: { leadIds: string[]; para: EtapaFunil; ator: string; motivoId?: string | null; motivoDetalhe?: string | null }) {
  const ids = [...new Set(o.leadIds)].slice(0, LOTE_MAX);
  let movidos = 0;
  const falhas: Array<{ leadId: string; erro: string }> = [];
  for (const leadId of ids) {
    try {
      const r = await moverNoFunil({ leadId, para: o.para, ator: o.ator, motivoId: o.motivoId ?? null, motivoDetalhe: o.motivoDetalhe ?? null });
      if (r.ok) { if (r.mudou) movidos++; } else falhas.push({ leadId, erro: r.erro });
    } catch (e) {
      falhas.push({ leadId, erro: e instanceof Error ? e.message : "Erro ao mover" });
    }
  }
  return { pedidos: ids.length, movidos, falhas };
}

/** Marca (ou desmarca) que o lead já entrou no grupo de diagnóstico (etiqueta no lead). */
export async function marcarGrupo(leadId: string, noGrupo: boolean): Promise<boolean> {
  const lead = await prisma.lead.findUnique({ where: { id: leadId }, select: { organizationId: true } });
  if (!lead) return false;
  let tag = await prisma.tag.findFirst({ where: { name: TAG_GRUPO, OR: [{ organizationId: lead.organizationId }, { organizationId: null }] }, select: { id: true } });
  if (!tag) {
    if (!noGrupo) return true;
    tag = await prisma.tag.create({ data: { name: TAG_GRUPO, color: "#0B1B33", kind: "CUSTOM", organizationId: lead.organizationId }, select: { id: true } });
  }
  if (noGrupo) await prisma.leadTag.upsert({ where: { leadId_tagId: { leadId, tagId: tag.id } }, create: { leadId, tagId: tag.id }, update: {} });
  else await prisma.leadTag.deleteMany({ where: { leadId, tagId: tag.id } });
  return true;
}

/** Hoje em Brasília? (para a tela; exportado para teste) */
export const ehHoje = (iso: string | null, agora: Date) => !!iso && diasDeCalendario(new Date(iso), agora) === 0;
