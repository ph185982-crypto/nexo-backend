// Funil único: montar o quadro e mover um card. Regras de etapa em funil-unico.ts (puro).
//
// Mover à mão respeita os caminhos únicos do projeto:
//  - lead com oportunidade (ou que precisa de uma: Proposta, Contrato, Ganho) → moverOportunidade (mover.ts), que
//    leva o Lead junto pela etapa do Comercial; Ganho abre a entrega, como sempre;
//  - lead sem oportunidade, ou etapa sem equivalente no Comercial (tentativas, Reunião) → aplicarMudancaDeEtapa
//    (historico-etapa.ts), o único lugar que troca a coluna do lead.
// Se a etapa do Comercial levar o lead para uma coluna de outra etapa do funil (layout antigo), corrige pela coluna.
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma/client";
import { aplicarMudancaDeEtapa } from "@/lib/crm/historico-etapa";
import { aoLeadMudarDeColunaAgendado } from "@/lib/meta-capi-hook";
import { listarMotivos } from "@/lib/crm/motivos";
import { moverOportunidade } from "@/lib/comercial/funil/mover";
import {
  CHAVES_FUNIL, ETAPAS_FUNIL, FILTRO_TRAFEGO, colunaDaEtapa, defEtapa, etapaDaColuna, fimDoMes, inicioDoMes, mesDe,
  MOTIVOS_PERDA_POR_ETAPA, motivosDaEtapa, type EtapaFunil,
} from "@/lib/crm/funil-unico";

export interface CartaoFunil {
  id: string;
  nome: string;
  telefone: string;
  empresa: string | null;
  faturamentoMensal: number | null;
  icpStatus: string | null;
  scoreSdr: number | null;
  reuniaoEm: string | null;
  anuncio: string | null;
  etapaDesdeEm: string;
  ultimaAtividadeEm: string | null;
  criadoEm: string;
  motivo: string | null;
  coluna: string;
  conversaId: string | null;
  oportunidade: { id: string; funilId: string; status: string; valor: number } | null;
}

export interface EtapaQuadro {
  chave: EtapaFunil;
  nome: string;
  descricao: string;
  quem: "IA" | "VOCE" | "FIM";
  total: number;
  cartoes: CartaoFunil[];
  temMais: boolean;
}

export interface QuadroFunil {
  etapas: EtapaQuadro[];
  /** Mês dos ganhos mostrados (AAAA-MM). */
  mesGanho: string;
  /** Leads que existem mas não aparecem (não vieram do tráfego). */
  escondidos: number;
}

const LIMITE_PADRAO = 30;
const LIMITE_MAX = 300;

/** "leads:60,perdido:90" → limites por etapa (os outros ficam no padrão). */
export function lerLimites(txt: string | null | undefined): Partial<Record<EtapaFunil, number>> {
  const r: Partial<Record<EtapaFunil, number>> = {};
  for (const par of (txt ?? "").split(",")) {
    const [k, v] = par.split(":");
    const n = Number(v);
    if ((CHAVES_FUNIL as string[]).includes(k) && Number.isInteger(n) && n > 0) r[k as EtapaFunil] = Math.min(n, LIMITE_MAX);
  }
  return r;
}

function filtroBusca(q: string | null | undefined): Prisma.LeadWhereInput {
  const termo = (q ?? "").trim().slice(0, 80);
  if (termo.length < 2) return {};
  const digitos = termo.replace(/\D/g, "");
  return {
    OR: [
      { profileName: { contains: termo, mode: "insensitive" as const } },
      { empresa: { contains: termo, mode: "insensitive" as const } },
      ...(digitos.length >= 4 ? [{ phoneNumber: { contains: digitos } }] : []),
    ],
  };
}

export async function montarQuadroFunil(o: { busca?: string | null; mesGanho?: string | null; limites?: Partial<Record<EtapaFunil, number>>; agora?: Date } = {}): Promise<QuadroFunil> {
  const agora = o.agora ?? new Date();
  const inicio = inicioDoMes(agora, o.mesGanho);
  const colunas = await prisma.kanbanColumn.findMany({ select: { id: true, name: true, type: true }, orderBy: { order: "asc" } });
  const idsDa = new Map<EtapaFunil, string[]>(CHAVES_FUNIL.map((k) => [k, []]));
  for (const c of colunas) idsDa.get(etapaDaColuna(c))!.push(c.id);
  const busca = filtroBusca(o.busca);

  const etapas = await Promise.all(ETAPAS_FUNIL.map(async (def): Promise<EtapaQuadro> => {
    const where: Prisma.LeadWhereInput = {
      kanbanColumnId: { in: idsDa.get(def.chave)! },
      AND: [FILTRO_TRAFEGO, busca, ...(def.chave === "ganho" ? [{ encerradoEm: { gte: inicio, lt: fimDoMes(inicio) } }] : [])],
    };
    const limite = o.limites?.[def.chave] ?? LIMITE_PADRAO;
    const [total, leads] = await Promise.all([
      prisma.lead.count({ where }),
      prisma.lead.findMany({
        where,
        orderBy: [{ etapaDesdeEm: "desc" }, { id: "asc" }],
        take: limite,
        select: {
          id: true, phoneNumber: true, profileName: true, empresa: true, faturamentoMensal: true, icpStatus: true, scoreSdr: true,
          reuniaoEm: true, adHeadline: true, adSourceId: true, etapaDesdeEm: true, lastActivityAt: true, createdAt: true,
          motivoEncerramento: { select: { nome: true } }, kanbanColumn: { select: { name: true } },
          conversations: { select: { id: true }, orderBy: { lastMessageAt: "desc" }, take: 1 },
          comOportunidades: { select: { id: true, funilId: true, status: true, valorUnico: true, valorMensal: true }, orderBy: { criadoEm: "desc" }, take: 1 },
        },
      }),
    ]);
    return {
      chave: def.chave, nome: def.nome, descricao: def.descricao, quem: def.quem, total, temMais: total > leads.length,
      cartoes: leads.map((l) => {
        const op = l.comOportunidades[0];
        return {
          id: l.id, nome: l.profileName?.trim() || "Sem nome", telefone: l.phoneNumber, empresa: l.empresa, faturamentoMensal: l.faturamentoMensal,
          icpStatus: l.icpStatus, scoreSdr: l.scoreSdr, reuniaoEm: l.reuniaoEm?.toISOString() ?? null,
          anuncio: l.adHeadline ?? (l.adSourceId ? `Anúncio ${l.adSourceId}` : null),
          etapaDesdeEm: l.etapaDesdeEm.toISOString(), ultimaAtividadeEm: l.lastActivityAt?.toISOString() ?? null, criadoEm: l.createdAt.toISOString(),
          motivo: l.motivoEncerramento?.nome ?? null, coluna: l.kanbanColumn.name, conversaId: l.conversations[0]?.id ?? null,
          oportunidade: op ? { id: op.id, funilId: op.funilId, status: op.status, valor: Number(op.valorUnico) + Number(op.valorMensal) } : null,
        };
      }),
    };
  }));

  const [todos, doTrafego] = await Promise.all([prisma.lead.count(), prisma.lead.count({ where: FILTRO_TRAFEGO })]);
  return { etapas, mesGanho: mesDe(inicio), escondidos: todos - doTrafego };
}

/** Motivos de perda que o seletor mostra para um card que sai da etapa `de`. */
export async function motivosParaPerda(leadId: string) {
  const lead = await prisma.lead.findUnique({ where: { id: leadId }, select: { organizationId: true, kanbanColumn: { select: { name: true, type: true } } } });
  if (!lead) return null;
  const de = etapaDaColuna(lead.kanbanColumn);
  const todos = await listarMotivos(lead.organizationId, "PERDA");
  // Na ordem da lista do funil (o catálogo antigo tem a sua própria "ordem"); os demais depois, como estavam.
  const pos = (nome: string) => { const i = MOTIVOS_PERDA_POR_ETAPA.findIndex((x) => x.nome === nome); return i < 0 ? Infinity : i; };
  const lista = motivosDaEtapa(todos, de).map((m, i) => ({ m, i })).sort((a, b) => pos(a.m.nome) - pos(b.m.nome) || a.i - b.i);
  return { de, motivos: lista.map(({ m }) => ({ id: m.id, nome: m.nome })) };
}

/** Etapa do funil de uma etapa do Comercial (pelo tipo da coluna equivalente; Ganha/Perdida pela natureza). */
function etapaDaEtapaCom(e: { nome: string; tipo: string; kanbanColumnType: string | null }): EtapaFunil | null {
  if (e.tipo === "GANHA") return "ganho";
  if (e.tipo === "PERDIDA") return "perdido";
  if (e.kanbanColumnType) return etapaDaColuna({ name: e.nome, type: e.kanbanColumnType });
  return etapaDaColuna({ name: e.nome, type: "CUSTOM" });
}

const PRECISA_OPORTUNIDADE: EtapaFunil[] = ["proposta", "contrato", "ganho"];

export interface MoverNoFunil {
  leadId: string;
  para: EtapaFunil;
  ator: string;
  motivoId?: string | null;
  motivoDetalhe?: string | null;
  /** Valor fechado (R$), pedido ao mover para Ganho. Vai no evento de compra da Meta e na receita do funil. */
  valor?: number | null;
}

export type ResultadoMoverFunil = { ok: true; mudou: boolean; de: EtapaFunil; para: EtapaFunil; oportunidadeId: string | null } | { ok: false; erro: string };

export async function moverNoFunil(m: MoverNoFunil): Promise<ResultadoMoverFunil> {
  if (!(CHAVES_FUNIL as string[]).includes(m.para)) return { ok: false, erro: "Etapa inválida" };
  const lead = await prisma.lead.findUnique({
    where: { id: m.leadId },
    select: { id: true, organizationId: true, kanbanColumn: { select: { id: true, name: true, type: true } } },
  });
  if (!lead) return { ok: false, erro: "Lead não encontrado" };
  const de = etapaDaColuna(lead.kanbanColumn);
  if (de === m.para) return { ok: true, mudou: false, de, para: m.para, oportunidadeId: null };
  const colunas = await prisma.kanbanColumn.findMany({ where: { organizationId: lead.organizationId }, orderBy: { order: "asc" }, select: { id: true, name: true, type: true } });
  const destino = colunaDaEtapa(colunas, m.para);
  if (!destino) return { ok: false, erro: `Não existe coluna para "${defEtapa(m.para).nome}" nesta organização` };
  if (m.para === "perdido" && !m.motivoId) return { ok: false, erro: "Escolha o motivo da perda" };

  // Antes de mover: o evento de compra lê o valor do lead assim que ele entra em Ganho.
  if (m.para === "ganho" && m.valor != null) {
    if (!Number.isFinite(m.valor) || m.valor <= 0) return { ok: false, erro: "Informe um valor maior que zero" };
    await prisma.lead.update({ where: { id: lead.id }, data: { valorContrato: m.valor } });
  }

  // Oportunidade do lead: a em andamento; saindo de Ganho/Perdido, a mais recente (reabre).
  let op = await prisma.comOportunidade.findFirst({ where: { leadId: lead.id, status: "EM_ANDAMENTO" }, orderBy: { criadoEm: "desc" }, select: { id: true, funilId: true, etapaId: true } });
  if (!op && (de === "ganho" || de === "perdido")) {
    op = await prisma.comOportunidade.findFirst({ where: { leadId: lead.id }, orderBy: { criadoEm: "desc" }, select: { id: true, funilId: true, etapaId: true } });
  }
  if (!op && PRECISA_OPORTUNIDADE.includes(m.para)) {
    const { garantirOportunidadeDoLead } = await import("@/lib/comercial/integracao/vendedor-ia");
    const id = await garantirOportunidadeDoLead(lead.id);
    op = await prisma.comOportunidade.findUnique({ where: { id }, select: { id: true, funilId: true, etapaId: true } });
  }

  const motivo = `Funil: movido para ${defEtapa(m.para).nome}`;
  if (op) {
    const etapasCom = await prisma.comEtapa.findMany({ where: { funilId: op.funilId }, orderBy: { ordem: "asc" }, select: { id: true, nome: true, tipo: true, kanbanColumnType: true } });
    const alvo = etapasCom.find((e) => etapaDaEtapaCom(e) === m.para);
    if (alvo && alvo.id !== op.etapaId) {
      await moverOportunidade({ oportunidadeId: op.id, etapaId: alvo.id, origem: "MANUAL", ator: m.ator, motivo, motivoId: m.motivoId ?? null, motivoDetalhe: m.motivoDetalhe ?? null });
    }
  }

  // O lead tem que terminar numa coluna da etapa pedida (sem etapa equivalente no Comercial, ou layout antigo).
  const agora = await prisma.lead.findUnique({ where: { id: lead.id }, select: { kanbanColumn: { select: { name: true, type: true } } } });
  if (!agora || etapaDaColuna(agora.kanbanColumn) !== m.para) {
    const r = await aplicarMudancaDeEtapa({
      leadId: lead.id, coluna: destino, origem: "MANUAL", ator: m.ator, motivo,
      motivoEncerramentoId: m.motivoId ?? null, motivoDetalhe: m.motivoDetalhe ?? null, dadosLead: { lastActivityAt: new Date() },
    });
    if (r.mudou) {
      try { await aoLeadMudarDeColunaAgendado(lead.id, { type: destino.type, name: destino.name }); } catch (e) { console.error("[funil] gancho da Meta falhou:", e); }
    }
  }
  return { ok: true, mudou: true, de, para: m.para, oportunidadeId: op?.id ?? null };
}
