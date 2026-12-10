// ─── Funil único do Comercial (pedido do dono, 09/12/2026) ───────────────────────────────────────────
//
// Um quadro só, no lugar de "Leads (SDR)" e "Oportunidades":
//   Leads → 1ª tentativa → 2ª tentativa → 3ª tentativa → Qualificação → Reunião → Proposta e negociação →
//   Contrato → Ganho → Perdido
//
// O quadro mostra o LEAD (a etapa de verdade é a coluna do kanban do lead) e só os leads que chegaram pelo tráfego
// (anúncio Click-to-WhatsApp: adSourceId ou ctwaClid). Os outros (prospecção, entrada antiga sem marca de anúncio)
// continuam no banco e nas telas antigas — só não aparecem aqui.
//
// As colunas do banco não mudam de nome nem de tipo: cada etapa do funil agrupa as colunas que significam a mesma
// coisa (ex.: "Em qualificação" e "Qualificados" → Qualificação; "Mornos" e "Fora do ICP" → Perdido). Assim o quadro
// fica certo antes e depois do script de arrumação (scripts/funil-unico.mjs) e a coluna "Qualificados", que dispara o
// evento LeadSubmitted da Meta, continua funcionando.
//
// Regra pura (sem banco): usada pelo servidor, pela tela, pelos testes e espelhada no script.

import { normalizarNome } from "@/lib/crm/funil-config";

export type EtapaFunil =
  | "leads" | "tentativa1" | "tentativa2" | "tentativa3" | "qualificacao"
  | "reuniao" | "proposta" | "contrato" | "ganho" | "perdido";

export interface DefEtapa {
  chave: EtapaFunil;
  nome: string;
  /** O que acontece nesta etapa (aparece na coluna vazia). */
  descricao: string;
  /** Quem move o lead para a PRÓXIMA etapa. */
  quem: "IA" | "VOCE" | "FIM";
  /** Tipos de coluna (KanbanColumn.type) que são esta etapa, em ordem de preferência para mover. */
  tipos: string[];
  /** Nomes de coluna (sem acento/caixa) que são esta etapa — colunas CUSTOM do layout antigo. */
  nomes: string[];
}

export const ETAPAS_FUNIL: readonly DefEtapa[] = [
  { chave: "leads", nome: "Leads", quem: "IA", descricao: "Chegou pelo anúncio e a IA ainda não respondeu.", tipos: ["TRIAGE"], nomes: ["novos", "leads"] },
  { chave: "tentativa1", nome: "1ª tentativa", quem: "IA", descricao: "A IA respondeu e o lead ainda não voltou.", tipos: ["CONTATO_1"], nomes: ["1o contato", "1º contato", "1a tentativa", "1ª tentativa"] },
  { chave: "tentativa2", nome: "2ª tentativa", quem: "IA", descricao: "1º follow-up enviado (no dia seguinte), sem resposta.", tipos: ["CONTATO_2"], nomes: ["2o contato", "2º contato", "2a tentativa", "2ª tentativa"] },
  { chave: "tentativa3", nome: "3ª tentativa", quem: "IA", descricao: "2º follow-up enviado. Sem resposta em 24 h, vai para Perdido.", tipos: ["CONTATO_3"], nomes: ["3o contato", "3º contato", "3a tentativa", "3ª tentativa"] },
  { chave: "qualificacao", nome: "Qualificação", quem: "IA", descricao: "O lead respondeu e a IA está qualificando.", tipos: ["EM_QUALIFICACAO", "QUALIFICADO"], nomes: ["em qualificacao", "qualificacao", "qualificados", "qualificado"] },
  { chave: "reuniao", nome: "Consultoria", quem: "VOCE", descricao: "Qualificou e marcou a consultoria gratuita. Daqui em diante você move.", tipos: ["ESCALATED", "REUNIAO_AGENDADA"], nomes: ["ligacao marcada", "handoff enviado", "reuniao", "reuniao agendada"] },
  { chave: "proposta", nome: "Proposta e negociação", quem: "VOCE", descricao: "A consultoria aconteceu: proposta enviada, negociando.", tipos: ["PROPOSTA", "PROPOSTA_NEGOCIACAO"], nomes: ["proposta", "proposta e negociacao"] },
  { chave: "contrato", nome: "Contrato", quem: "VOCE", descricao: "Aceitou a proposta: contrato em assinatura.", tipos: ["CONTRATO"], nomes: ["contrato", "em contrato"] },
  { chave: "ganho", nome: "Ganho", quem: "FIM", descricao: "Assinou. Aqui ficam os ganhos do mês.", tipos: ["GANHO"], nomes: ["ganho", "ganhos"] },
  { chave: "perdido", nome: "Perdido", quem: "FIM", descricao: "Sem resposta, fora do perfil ou sem interesse agora.", tipos: ["LOST", "JUNK", "DESCARTADO", "MORNO"], nomes: ["perdido", "perdidos", "fora do icp", "mornos", "morno", "descartado"] },
] as const;

export const CHAVES_FUNIL: readonly EtapaFunil[] = ETAPAS_FUNIL.map((e) => e.chave);

export const defEtapa = (chave: EtapaFunil): DefEtapa => ETAPAS_FUNIL.find((e) => e.chave === chave)!;

/** Etapas em que só a IA trabalha (antes da passagem para o dono). */
export const ETAPAS_DE_TENTATIVA: readonly EtapaFunil[] = ["leads", "tentativa1", "tentativa2", "tentativa3"];

export interface ColunaLike { id: string; name: string; type: string }

/**
 * Etapa do funil de uma coluna do kanban. O TIPO decide primeiro (CUSTOM não decide nada); depois o nome.
 * Coluna que não casa com nada (CUSTOM com nome desconhecido) fica em Qualificação: é um lead em andamento.
 */
export function etapaDaColuna(c: { name: string; type: string }): EtapaFunil {
  if (c.type !== "CUSTOM") {
    const porTipo = ETAPAS_FUNIL.find((e) => e.tipos.includes(c.type));
    if (porTipo) return porTipo.chave;
  }
  const nome = normalizarNome(c.name);
  const porNome = ETAPAS_FUNIL.find((e) => e.nomes.some((n) => normalizarNome(n) === nome));
  return porNome?.chave ?? "qualificacao";
}

/**
 * Coluna que recebe o lead quando ele é movido para a etapa: a do tipo preferido da etapa; senão a primeira coluna
 * (pela ordem do quadro) que pertence à etapa. Qualificação prefere "Em qualificação" a "Qualificados" (quem move à
 * mão para Qualificação não está dizendo que o lead bateu o ICP — isso é a IA que diz, e dispara o evento da Meta).
 */
export function colunaDaEtapa<C extends ColunaLike>(colunas: C[], chave: EtapaFunil): C | null {
  const def = defEtapa(chave);
  for (const t of def.tipos) {
    const c = colunas.find((x) => x.type === t);
    if (c) return c;
  }
  const preferidos = def.nomes.map(normalizarNome);
  for (const n of preferidos) {
    const c = colunas.find((x) => normalizarNome(x.name) === n);
    if (c) return c;
  }
  return colunas.find((x) => etapaDaColuna(x) === chave) ?? null;
}

/** Lead que chegou pelo tráfego (anúncio Click-to-WhatsApp). */
export const FILTRO_TRAFEGO: { OR: Array<{ adSourceId: { not: null } } | { ctwaClid: { not: null } }> } = {
  OR: [{ adSourceId: { not: null } }, { ctwaClid: { not: null } }],
};

export function ehDoTrafego(l: { adSourceId?: string | null; ctwaClid?: string | null }): boolean {
  return Boolean(l.adSourceId || l.ctwaClid);
}

/** Primeiro instante do mês (horário de Brasília) de `agora`, ou do mês "AAAA-MM" pedido. */
export function inicioDoMes(agora: Date = new Date(), mes?: string | null): Date {
  if (mes && /^\d{4}-(0[1-9]|1[0-2])$/.test(mes)) {
    const [a, m] = mes.split("-").map(Number);
    return new Date(Date.UTC(a, m - 1, 1, 3)); // 00:00 em Brasília = 03:00 UTC
  }
  const brt = new Date(agora.getTime() - 3 * 3_600_000);
  return new Date(Date.UTC(brt.getUTCFullYear(), brt.getUTCMonth(), 1, 3));
}

/** Fim (exclusivo) do mês que começa em `inicio`. */
export function fimDoMes(inicio: Date): Date {
  return new Date(Date.UTC(inicio.getUTCFullYear(), inicio.getUTCMonth() + 1, 1, 3));
}

/** "AAAA-MM" do mês (Brasília) de `d`. */
export function mesDe(d: Date): string {
  const brt = new Date(d.getTime() - 3 * 3_600_000);
  return `${brt.getUTCFullYear()}-${String(brt.getUTCMonth() + 1).padStart(2, "0")}`;
}

/** A IA só mexe em quem está numa etapa de tentativa; depois da passagem, quem move é o dono. */
export function emTentativa(c: { name: string; type: string } | null | undefined): boolean {
  return !!c && ETAPAS_DE_TENTATIVA.includes(etapaDaColuna(c));
}

/** Próxima tentativa depois de um follow-up enviado (`step` = número do follow-up: 1 → 2ª, 2 → 3ª). */
export function tentativaDoFollowup(step: number): "CONTATO_2" | "CONTATO_3" {
  return step <= 1 ? "CONTATO_2" : "CONTATO_3";
}

/**
 * Para onde vai o lead depois de um turno comum da IA (abertura ou pergunta do roteiro), ou null para não mexer.
 * - abertura (1ª mensagem da IA) com o lead em "Leads" → 1ª tentativa;
 * - o lead respondeu a uma mensagem da IA → Qualificação, se ainda não foi qualificado e não está numa etapa do dono
 *   (Reunião, Proposta, Contrato, Ganho). Quem estava em Perdido e voltou a responder também volta para Qualificação.
 */
export function destinoDoTurno(a: { primeira: boolean; qualificado: boolean; coluna: { name: string; type: string } | null }): "CONTATO_1" | "EM_QUALIFICACAO" | null {
  const etapa = a.coluna ? etapaDaColuna(a.coluna) : "leads";
  if (["reuniao", "proposta", "contrato", "ganho"].includes(etapa)) return null;
  if (a.primeira) return etapa === "leads" ? "CONTATO_1" : null;
  if (a.qualificado || etapa === "qualificacao") return null;
  return "EM_QUALIFICACAO";
}

// ─── Motivos de perda por etapa (escolha do dono, 09/12/2026) ────────────────────────────────────────
// Ao marcar Perdido, o seletor mostra só os motivos da etapa de onde o card sai. Motivo sem etapa (etapas vazio) vale
// para todas. Criados/ajustados em produção pelo scripts/funil-unico.mjs (espelha esta lista — o teste confere).

const TENTATIVAS: EtapaFunil[] = ["leads", "tentativa1", "tentativa2", "tentativa3"];

export const MOTIVOS_PERDA_POR_ETAPA: ReadonlyArray<{ nome: string; etapas: EtapaFunil[]; quem: "IA" | "VOCE" }> = [
  { nome: "Sem resposta", etapas: TENTATIVAS, quem: "IA" },
  { nome: "Resposta automática", etapas: TENTATIVAS, quem: "IA" },
  { nome: "Contato inválido ou spam", etapas: TENTATIVAS, quem: "IA" },
  { nome: "Pediu para não receber mensagens", etapas: TENTATIVAS, quem: "IA" },
  { nome: "Fora do perfil (ICP)", etapas: ["qualificacao"], quem: "IA" },
  { nome: "Sem interesse agora", etapas: ["qualificacao"], quem: "IA" },
  { nome: "Sem capital para investir", etapas: ["qualificacao"], quem: "IA" },
  { nome: "Parou de responder", etapas: ["qualificacao"], quem: "IA" },
  { nome: "Não compareceu", etapas: ["reuniao"], quem: "VOCE" },
  { nome: "Desmarcou e sumiu", etapas: ["reuniao"], quem: "VOCE" },
  { nome: "Não é o decisor", etapas: ["reuniao"], quem: "VOCE" },
  { nome: "Preço", etapas: ["proposta", "contrato"], quem: "VOCE" },
  { nome: "Escolheu concorrente", etapas: ["proposta", "contrato"], quem: "VOCE" },
  { nome: "Adiou a decisão", etapas: ["proposta", "contrato"], quem: "VOCE" },
  { nome: "Desistiu antes de assinar", etapas: ["proposta", "contrato"], quem: "VOCE" },
];

/** Saem das listas (ativo=false; quem já usa mantém o motivo e o histórico). */
export const MOTIVOS_PERDA_DESATIVADOS = ["Sem interesse", "Sem orçamento", "Sem retorno do cliente"] as const;

/**
 * Motivos que o seletor mostra ao sair da etapa `de`: os da etapa e os sem etapa. Se nenhum casar (ex.: saindo de
 * Ganho), mostra todos — nunca um seletor vazio.
 */
export function motivosDaEtapa<M extends { etapas?: string[] | null; ativo?: boolean }>(motivos: M[], de: EtapaFunil | null | undefined): M[] {
  const ativos = motivos.filter((m) => m.ativo !== false);
  if (!de) return ativos;
  const daEtapa = ativos.filter((m) => !m.etapas?.length || m.etapas.includes(de));
  return daEtapa.length ? daEtapa : ativos;
}
