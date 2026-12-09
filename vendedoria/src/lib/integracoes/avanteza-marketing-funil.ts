// Funil por anúncio para o Marketing da Central Avanteza (somente leitura).
//
//   GET /api/integracoes/avanteza/marketing-funil?from=YYYY-MM-DD&to=YYYY-MM-DD
//   Authorization: Bearer <AVANTEZA_METRICS_KEY>   (a mesma chave das métricas; sem a variável → 503)
//
// Para cada anúncio (Lead.adSourceId, o referral.source_id do Click-to-WhatsApp) e DIA em que o lead chegou (coorte, em
// horário de Brasília), devolve contagens do funil: leads, responderam, qualificados, reuniões, ganhos, receita (soma de
// valorContrato dos ganhos) e perdidos por motivo. A Central junta isso aos números da Meta pelo id do anúncio.
//
// PRIVACIDADE: só agregados. Nenhum nome, telefone, e-mail ou texto de conversa sai daqui; o título do anúncio
// (adHeadline) é texto do anúncio, não da pessoa. Nada aqui escreve no banco.
//
// Definições (a etapa mais avançada que o lead já alcançou conta, mesmo que hoje esteja em Perdido):
//   responderam  = chegou a Qualificação ou além, ou a IA já marcou o ICP (QUALIFICADO ou FORA: ele respondeu às perguntas)
//   qualificados = icpStatus QUALIFICADO, ou passou pela coluna "Qualificados", ou chegou a Reunião ou além
//   reunioes     = reuniaoEm preenchido, ou chegou a Reunião ou além
//   ganhos       = está hoje numa etapa de ganho; receita = soma de valorContrato desses
//   perdidos     = está hoje numa etapa de perda (motivo = MotivoEncerramento.nome; sem motivo = "Sem motivo")
import { prisma } from "@/lib/prisma/client";
import { tipoEncerramento } from "@/lib/crm/encerramento";
import { CHAVES_FUNIL, etapaDaColuna, type EtapaFunil } from "@/lib/crm/funil-unico";
import { diaBrasilia, limitesBrasilia } from "@/lib/integracoes/avanteza-metricas";

export const VERSAO_FUNIL_MARKETING = 1;

export interface LinhaFunilAnuncio {
  adId: string;
  dia: string;
  leads: number;
  responderam: number;
  qualificados: number;
  reunioes: number;
  ganhos: number;
  receita: number;
  perdidos: number;
  perdidosPorMotivo: Record<string, number>;
}
export interface FunilMarketing {
  versao: number;
  geradoEm: string;
  periodo: { from: string; to: string };
  definicoes: Record<"responderam" | "qualificados" | "reunioes" | "ganhos" | "perdidos", string>;
  linhas: LinhaFunilAnuncio[];
  /** Título do anúncio visto no referral (texto do anúncio, não da pessoa). */
  titulos: Record<string, string>;
}

/** Entrada mínima por lead (o que a regra precisa; sem dado pessoal). */
export interface LeadDoFunil {
  adSourceId: string;
  chegouEm: Date;
  colunaAtual: { name: string; type: string };
  historico: Array<{ toName: string; toType: string }>;
  icpStatus: string | null;
  reuniaoEm: Date | null;
  valorContrato: number | null;
  motivo: string | null;
  adHeadline: string | null;
}

const ORDEM = new Map<EtapaFunil, number>(CHAVES_FUNIL.map((c, i) => [c, i]));
const I_QUALIF = ORDEM.get("qualificacao")!;
const I_REUNIAO = ORDEM.get("reuniao")!;

/** Etapa mais avançada já alcançada (Perdido não conta como avanço). */
export function etapaMaxima(l: Pick<LeadDoFunil, "colunaAtual" | "historico">): number {
  let max = 0;
  for (const c of [l.colunaAtual, ...l.historico.map((h) => ({ name: h.toName, type: h.toType }))]) {
    const e = etapaDaColuna(c);
    if (e === "perdido") continue;
    max = Math.max(max, ORDEM.get(e) ?? 0);
  }
  return max;
}

const arred = (n: number) => Math.round(n * 100) / 100;

/** Regra pura: agrega os leads por anúncio e dia de chegada. */
export function agregarFunil(leads: LeadDoFunil[]): { linhas: LinhaFunilAnuncio[]; titulos: Record<string, string> } {
  const mapa = new Map<string, LinhaFunilAnuncio>();
  const titulos: Record<string, string> = {};
  for (const l of leads) {
    const adId = l.adSourceId.trim();
    if (!adId) continue;
    const dia = diaBrasilia(l.chegouEm);
    const k = `${adId}|${dia}`;
    const r = mapa.get(k) ?? { adId, dia, leads: 0, responderam: 0, qualificados: 0, reunioes: 0, ganhos: 0, receita: 0, perdidos: 0, perdidosPorMotivo: {} };
    const max = etapaMaxima(l);
    const passouQualificados = [l.colunaAtual, ...l.historico.map((h) => ({ type: h.toType }))].some((c) => c.type === "QUALIFICADO");
    const icp = (l.icpStatus ?? "").toUpperCase();
    r.leads++;
    if (max >= I_QUALIF || icp === "QUALIFICADO" || icp === "FORA") r.responderam++;
    if (icp === "QUALIFICADO" || passouQualificados || max >= I_REUNIAO) r.qualificados++;
    if (l.reuniaoEm || max >= I_REUNIAO) r.reunioes++;
    const fim = tipoEncerramento(l.colunaAtual.type) ?? (etapaDaColuna(l.colunaAtual) === "perdido" ? "PERDA" : null);
    if (fim === "GANHO") {
      r.ganhos++;
      if (l.valorContrato != null && Number.isFinite(l.valorContrato) && l.valorContrato > 0) r.receita = arred(r.receita + l.valorContrato);
    } else if (fim === "PERDA") {
      r.perdidos++;
      const m = (l.motivo ?? "").trim() || "Sem motivo";
      r.perdidosPorMotivo[m] = (r.perdidosPorMotivo[m] ?? 0) + 1;
    }
    mapa.set(k, r);
    if (l.adHeadline?.trim() && !titulos[adId]) titulos[adId] = l.adHeadline.trim().slice(0, 200);
  }
  const linhas = [...mapa.values()].sort((a, b) => (a.dia === b.dia ? a.adId.localeCompare(b.adId) : a.dia.localeCompare(b.dia)));
  return { linhas, titulos };
}

export const DEFINICOES: FunilMarketing["definicoes"] = {
  responderam: "Chegou a Qualificação ou além, ou a IA já marcou o ICP (qualificado ou fora do perfil).",
  qualificados: "ICP qualificado, passou pela coluna Qualificados, ou chegou a Reunião ou além.",
  reunioes: "Reunião marcada (reuniaoEm) ou chegou a Reunião ou além.",
  ganhos: "Está hoje em Ganho; receita = soma do valor do contrato desses leads.",
  perdidos: "Está hoje em Perdido, agrupado pelo motivo da perda.",
};

/** Lê os leads de anúncio que chegaram no período (Brasília) e agrega. Org: AVANTEZA_METRICS_ORG_ID (vazio = todas). */
export async function calcularFunilMarketing(de: Date, ate: Date, env: NodeJS.ProcessEnv = process.env): Promise<FunilMarketing> {
  const { gte, lt } = limitesBrasilia(de, ate);
  const org = env.AVANTEZA_METRICS_ORG_ID?.trim();
  const brutos = await prisma.lead.findMany({
    where: {
      ...(org ? { organizationId: org } : {}),
      adSourceId: { not: null },
      // A chegada pelo anúncio: adReferralAt quando existe; senão a criação do lead.
      OR: [{ adReferralAt: { gte, lt } }, { adReferralAt: null, createdAt: { gte, lt } }],
    },
    select: {
      adSourceId: true, adHeadline: true, adReferralAt: true, createdAt: true, icpStatus: true, reuniaoEm: true, valorContrato: true,
      kanbanColumn: { select: { name: true, type: true } },
      motivoEncerramento: { select: { nome: true } },
      stageHistory: { select: { toName: true, toType: true } },
    },
  });
  const leads: LeadDoFunil[] = brutos.map((b) => ({
    adSourceId: b.adSourceId ?? "",
    chegouEm: b.adReferralAt ?? b.createdAt,
    colunaAtual: b.kanbanColumn,
    historico: b.stageHistory,
    icpStatus: b.icpStatus,
    reuniaoEm: b.reuniaoEm,
    valorContrato: b.valorContrato,
    motivo: b.motivoEncerramento?.nome ?? null,
    adHeadline: b.adHeadline,
  }));
  const { linhas, titulos } = agregarFunil(leads);
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  return { versao: VERSAO_FUNIL_MARKETING, geradoEm: new Date().toISOString(), periodo: { from: iso(de), to: iso(ate) }, definicoes: DEFINICOES, linhas, titulos };
}
