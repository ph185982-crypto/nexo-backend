// ─── Funil v2 (pedido do dono, 10/12/2026): regras puras da tela nova ──────────────────────────────────────
//
// A tela do funil passou a responder três perguntas: "o que eu faço agora com este lead?" (próxima ação no cartão),
// "onde está travando?" (barra do funil com conversão por etapa e custo por consultoria) e "o que precisa de mim
// hoje?" (visão Hoje). Tudo aqui é puro (sem banco, sem rede): o servidor (funil-v2-servidor.ts), a tela e os testes
// usam as mesmas funções.
//
// Colunas do quadro: as três tentativas viram uma coluna só ("Em follow-up"), com a tentativa marcada no cartão.
// A etapa de verdade continua sendo a do funil único (funil-unico.ts) — nada muda no banco.
import { etapaDaColuna, type EtapaFunil } from "@/lib/crm/funil-unico";

const MIN = 60_000;
const HORA = 60 * MIN;
const DIA = 24 * HORA;
const BRT = -3 * HORA; // Brasília sem horário de verão

// ─── Colunas do quadro ────────────────────────────────────────────────────────────────────────────

export type ColunaV2 = "leads" | "followup" | "qualificacao" | "reuniao" | "proposta" | "contrato" | "ganho" | "perdido";

export interface DefColunaV2 {
  chave: ColunaV2;
  nome: string;
  /** Etapas do funil único que caem nesta coluna. */
  etapas: EtapaFunil[];
  /** Etapa que recebe o card solto nesta coluna. */
  destino: EtapaFunil;
  quem: "IA" | "VOCE" | "FIM";
  /** O que acontece aqui (coluna vazia e dica). */
  descricao: string;
}

export const COLUNAS_V2: readonly DefColunaV2[] = [
  { chave: "leads", nome: "Novos", etapas: ["leads"], destino: "leads", quem: "IA", descricao: "Chegou pelo anúncio. A IA responde em minutos." },
  { chave: "followup", nome: "Em follow-up", etapas: ["tentativa1", "tentativa2", "tentativa3"], destino: "tentativa1", quem: "IA", descricao: "A IA respondeu e está esperando. Ela manda até 2 follow-ups; sem resposta, vai para Perdido." },
  { chave: "qualificacao", nome: "Qualificação", etapas: ["qualificacao"], destino: "qualificacao", quem: "IA", descricao: "Respondeu. A IA confere loja e CNPJ e oferece a consultoria." },
  { chave: "reuniao", nome: "Consultoria", etapas: ["reuniao"], destino: "reuniao", quem: "VOCE", descricao: "Consultoria gratuita marcada. Depois dela, registre o resultado." },
  { chave: "proposta", nome: "Proposta", etapas: ["proposta"], destino: "proposta", quem: "VOCE", descricao: "A consultoria aconteceu: proposta enviada, negociando." },
  { chave: "contrato", nome: "Contrato", etapas: ["contrato"], destino: "contrato", quem: "VOCE", descricao: "Aceitou: contrato em assinatura." },
  { chave: "ganho", nome: "Ganho", etapas: ["ganho"], destino: "ganho", quem: "FIM", descricao: "Assinou. Aqui ficam os ganhos do período." },
  { chave: "perdido", nome: "Perdido", etapas: ["perdido"], destino: "perdido", quem: "FIM", descricao: "Sem resposta, fora do perfil ou sem interesse agora." },
] as const;

export const CHAVES_COLUNA_V2: readonly ColunaV2[] = COLUNAS_V2.map((c) => c.chave);

export function colunaDaEtapaV2(e: EtapaFunil): ColunaV2 {
  return COLUNAS_V2.find((c) => c.etapas.includes(e))!.chave;
}
export const defColunaV2 = (c: ColunaV2): DefColunaV2 => COLUNAS_V2.find((x) => x.chave === c)!;

/** 1, 2 ou 3 nas tentativas; null fora delas. */
export function tentativaDe(e: EtapaFunil): 1 | 2 | 3 | null {
  return e === "tentativa1" ? 1 : e === "tentativa2" ? 2 : e === "tentativa3" ? 3 : null;
}

// ─── Os dois funis da tela (pedido do dono, 27/12/2026) ──────────────────────────────────────────
// Qualificação = leads com a IA; Vendas = já qualificados, com você. Perdido não é coluna: é filtro.

export type FunilV2 = "qualificacao" | "vendas";
export type VistaV2 = FunilV2 | "ganhos" | "perdidos";
export const FUNIS_V2: Record<FunilV2, { nome: string; colunas: readonly ColunaV2[] }> = {
  qualificacao: { nome: "Qualificação", colunas: ["leads", "followup", "qualificacao"] },
  vendas: { nome: "Vendas", colunas: ["reuniao", "proposta", "contrato", "ganho"] },
};
export const VISTAS_V2: Record<VistaV2, { nome: string; colunas: readonly ColunaV2[] }> = {
  ...FUNIS_V2,
  ganhos: { nome: "Ganhos", colunas: ["ganho"] },
  perdidos: { nome: "Perdidos", colunas: ["perdido"] },
};
export const ehVistaV2 = (v: unknown): v is VistaV2 => typeof v === "string" && Object.prototype.hasOwnProperty.call(VISTAS_V2, v);

/** Outras vistas onde a busca também achou alguém, quando a vista aberta não achou ninguém ou achou só parte. */
export function achadosFora(vista: VistaV2, totais: Partial<Record<ColunaV2, number>>): Array<{ vista: VistaV2; total: number }> {
  const aqui = new Set(VISTAS_V2[vista].colunas);
  const de = (cols: readonly ColunaV2[]) => cols.filter((c) => !aqui.has(c)).reduce((n, c) => n + (totais[c] ?? 0), 0);
  return (["qualificacao", "vendas", "perdidos"] as const)
    .filter((v) => v !== vista)
    .map((v) => ({ vista: v, total: de(VISTAS_V2[v].colunas) }))
    .filter((x) => x.total > 0);
}

/** Pedaços de telefone/CNPJ digitados viram só dígitos; com letra no meio é nome, não número. */
export function digitosDaBusca(termo: string): string | null {
  if (/[a-zà-ú]/i.test(termo)) return null;
  const d = termo.replace(/\D/g, "");
  return d.length >= 4 ? d : null;
}
/** Formas do mesmo celular no banco: com/sem o 55 e com/sem o 9 depois do DDD. */
export function variantesTelefone(digitos: string): string[] {
  const d = digitos.length >= 12 && digitos.startsWith("55") ? digitos.slice(2) : digitos;
  const r = new Set([digitos, d]);
  if (d.length === 11 && d[2] === "9") r.add(d.slice(0, 2) + d.slice(3));
  if (d.length === 10) r.add(`${d.slice(0, 2)}9${d.slice(2)}`);
  if (d.length === 9 && d[0] === "9") r.add(d.slice(1));
  return [...r];
}

// ─── Datas em linguagem de gente (horário de Brasília) ───────────────────────────────────────────

const SEMANA = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
function partesBrt(d: Date) {
  const b = new Date(d.getTime() + BRT);
  return { ano: b.getUTCFullYear(), mes: b.getUTCMonth(), dia: b.getUTCDate(), sem: b.getUTCDay(), h: b.getUTCHours(), m: b.getUTCMinutes() };
}
/** Dias de calendário (Brasília) entre `agora` e `d`: 0 = hoje, 1 = amanhã, -1 = ontem. */
export function diasDeCalendario(d: Date, agora: Date): number {
  const a = partesBrt(agora), b = partesBrt(d);
  return Math.round((Date.UTC(b.ano, b.mes, b.dia) - Date.UTC(a.ano, a.mes, a.dia)) / DIA);
}
export function horaCurta(d: Date): string {
  const p = partesBrt(d);
  return p.m ? `${p.h}h${String(p.m).padStart(2, "0")}` : `${p.h}h`;
}
/** "hoje às 13h", "amanhã às 17h", "ontem às 12h", "sáb 13/12 às 9h". */
export function quandoMarcado(d: Date, agora: Date): string {
  const dd = diasDeCalendario(d, agora);
  const h = horaCurta(d);
  if (dd === 0) return `hoje às ${h}`;
  if (dd === 1) return `amanhã às ${h}`;
  if (dd === -1) return `ontem às ${h}`;
  const p = partesBrt(d);
  return `${SEMANA[p.sem]} ${String(p.dia).padStart(2, "0")}/${String(p.mes + 1).padStart(2, "0")} às ${h}`;
}
/** "agora", "há 25 min", "há 3 h", "há 2 dias". */
export function haQuanto(d: Date, agora: Date): string {
  const ms = Math.max(0, agora.getTime() - d.getTime());
  if (ms < 2 * MIN) return "agora";
  if (ms < HORA) return `há ${Math.floor(ms / MIN)} min`;
  if (ms < DIA) return `há ${Math.floor(ms / HORA)} h`;
  const dias = Math.floor(ms / DIA);
  return dias === 1 ? "há 1 dia" : `há ${dias} dias`;
}

// ─── Próxima ação do cartão ───────────────────────────────────────────────────────────────────────

/** Cor do cartão: quente = acontece hoje; atencao = olhar logo; parado = travado, precisa de você. */
export type Tom = "quente" | "ok" | "neutro" | "atencao" | "parado";

export interface SinaisLead {
  etapa: EtapaFunil;
  etapaDesdeEm: Date;
  reuniaoEm: Date | null;
  /** Última mensagem do lead (role USER). */
  ultimaDoLead: Date | null;
  /** Última mensagem nossa (IA ou humano; role ASSISTANT). */
  ultimaNossa: Date | null;
  /** Próximo follow-up agendado (só ACTIVE). */
  followupEm: Date | null;
  /** Você assumiu a conversa (IA pausada). */
  humano: boolean;
  icpQualificado: boolean;
  motivo: string | null;
}

export interface ProximaAcao {
  texto: string;
  /** A mesma situação em poucas palavras: é a única linha de situação do cartão. */
  curto: string;
  tom: Tom;
  /** Quem tem que agir. */
  quem: "IA" | "VOCE" | "LEAD" | "FIM";
  /** Aparece na visão Hoje / conta como pendência sua. */
  urgente: boolean;
}

/** Limites (dias na etapa) para "olhar logo" e "parado", nas etapas em que só o tempo diz algo. */
export const LIMITE_DIAS: Partial<Record<EtapaFunil, { atencao: number; parado: number }>> = {
  qualificacao: { atencao: 3, parado: 7 },
  proposta: { atencao: 3, parado: 7 },
  contrato: { atencao: 2, parado: 5 },
};

/** A IA deveria ter respondido e não respondeu: o lead falou por último há mais deste tempo. */
export const IA_ATRASADA_MIN = 15;
/** Consultoria de 45 min: depois disso, pede o resultado. */
export const FIM_CONSULTORIA_MIN = 45;

const ETAPAS_DA_IA: EtapaFunil[] = ["leads", "tentativa1", "tentativa2", "tentativa3", "qualificacao"];

/** O lead falou por último e ninguém respondeu há mais de `min` minutos. */
export function semResposta(s: Pick<SinaisLead, "ultimaDoLead" | "ultimaNossa">, agora: Date, min = IA_ATRASADA_MIN): boolean {
  if (!s.ultimaDoLead) return false;
  if (s.ultimaNossa && s.ultimaNossa >= s.ultimaDoLead) return false;
  return agora.getTime() - s.ultimaDoLead.getTime() > min * MIN;
}

const maiuscula = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

export function proximaAcao(s: SinaisLead, agora: Date): ProximaAcao {
  const dias = Math.floor((agora.getTime() - s.etapaDesdeEm.getTime()) / DIA);
  if (s.etapa === "ganho") return { texto: "Cliente ganho 🎉", curto: "Venda fechada", tom: "ok", quem: "FIM", urgente: false };
  if (s.etapa === "perdido") return { texto: s.motivo ? `Perdido: ${s.motivo}` : "Perdido (sem motivo)", curto: s.motivo ?? "Sem motivo", tom: "neutro", quem: "FIM", urgente: false };

  // Mensagem do lead sem resposta: é o que mais custa (lead quente esfriando).
  if (semResposta(s, agora)) {
    const ha = haQuanto(s.ultimaDoLead!, agora);
    const curto = `Responder · ${ha}`;
    if (s.humano) return { texto: `Você assumiu: o lead escreveu ${ha}. Responda`, curto, tom: "parado", quem: "VOCE", urgente: true };
    if (ETAPAS_DA_IA.includes(s.etapa)) return { texto: `O lead escreveu ${ha} e a IA não respondeu. Responda você`, curto, tom: "parado", quem: "VOCE", urgente: true };
    return { texto: `O lead escreveu ${ha}. Responda`, curto, tom: "parado", quem: "VOCE", urgente: true };
  }

  if (s.etapa === "leads") {
    if (!s.ultimaNossa) {
      const parado = agora.getTime() - s.etapaDesdeEm.getTime() > IA_ATRASADA_MIN * MIN;
      return parado
        ? { texto: `Chegou ${haQuanto(s.etapaDesdeEm, agora)} e ninguém respondeu. Responda você`, curto: `Responder · ${haQuanto(s.etapaDesdeEm, agora)}`, tom: "parado", quem: "VOCE", urgente: true }
        : { texto: "A IA está respondendo", curto: "IA respondendo", tom: "neutro", quem: "IA", urgente: false };
    }
    return { texto: "Aguardando o lead responder", curto: "Aguardando resposta", tom: "neutro", quem: "LEAD", urgente: false };
  }

  const t = tentativaDe(s.etapa);
  if (t) {
    if (s.followupEm && s.followupEm.getTime() < agora.getTime() - 2 * HORA) {
      return { texto: `Follow-up atrasado (era ${quandoMarcado(s.followupEm, agora)})`, curto: "Follow-up atrasado", tom: "atencao", quem: "IA", urgente: false };
    }
    if (s.followupEm) {
      const q = quandoMarcado(s.followupEm, agora);
      return t === 3
        ? { texto: `Sem resposta: vai para Perdido ${q}`, curto: `Vai para Perdido ${q}`, tom: "neutro", quem: "IA", urgente: false }
        : { texto: `IA manda o ${t}º follow-up ${q}`, curto: `${t}º follow-up ${q}`, tom: "neutro", quem: "IA", urgente: false };
    }
    return { texto: `${t}ª tentativa: aguardando o lead`, curto: `${t}ª tentativa`, tom: "neutro", quem: "LEAD", urgente: false };
  }

  if (s.etapa === "qualificacao") {
    const lim = LIMITE_DIAS.qualificacao!;
    if (dias >= lim.parado) return { texto: `Parado há ${dias} dias. Encerrar ou chamar de novo?`, curto: `Parado há ${dias} dias`, tom: "parado", quem: "VOCE", urgente: true };
    if (s.icpQualificado && !s.reuniaoEm) return { texto: "Qualificado: a IA está oferecendo horários", curto: "IA oferecendo horários", tom: dias >= lim.atencao ? "atencao" : "ok", quem: "IA", urgente: false };
    if (dias >= lim.atencao) return { texto: `Sem resposta há ${dias} dias`, curto: `Sem resposta há ${dias} dias`, tom: "atencao", quem: "LEAD", urgente: false };
    return { texto: "A IA está qualificando", curto: "IA qualificando", tom: "neutro", quem: "IA", urgente: false };
  }

  if (s.etapa === "reuniao") {
    if (!s.reuniaoEm) return { texto: "Marcar a consultoria", curto: "Marcar a consultoria", tom: "atencao", quem: "VOCE", urgente: true };
    const fim = s.reuniaoEm.getTime() + FIM_CONSULTORIA_MIN * MIN;
    if (agora.getTime() >= fim) return { texto: `Consultoria foi ${quandoMarcado(s.reuniaoEm, agora)}. Registre o resultado`, curto: "Registrar resultado", tom: "parado", quem: "VOCE", urgente: true };
    if (agora.getTime() >= s.reuniaoEm.getTime()) return { texto: "Consultoria acontecendo agora", curto: "Consultoria agora", tom: "quente", quem: "VOCE", urgente: true };
    const hoje = diasDeCalendario(s.reuniaoEm, agora) === 0;
    return { texto: `Consultoria ${quandoMarcado(s.reuniaoEm, agora)}`, curto: maiuscula(quandoMarcado(s.reuniaoEm, agora)), tom: hoje ? "quente" : "ok", quem: "VOCE", urgente: hoje };
  }

  const lim = LIMITE_DIAS[s.etapa];
  const nome = s.etapa === "proposta" ? "Proposta enviada" : "Contrato em assinatura";
  if (lim && dias >= lim.parado) return { texto: `${nome} há ${dias} dias. Cobrar o cliente`, curto: `Cobrar · há ${dias} dias`, tom: "parado", quem: "VOCE", urgente: true };
  if (lim && dias >= lim.atencao) return { texto: `${nome} há ${dias} dias. Acompanhar`, curto: `Acompanhar · há ${dias} dias`, tom: "atencao", quem: "VOCE", urgente: false };
  return { texto: dias === 0 ? `${nome} hoje` : `${nome} há ${dias} ${dias === 1 ? "dia" : "dias"}`, curto: dias === 0 ? `${nome} hoje` : `${nome} há ${dias} ${dias === 1 ? "dia" : "dias"}`, tom: "ok", quem: "LEAD", urgente: false };
}

/** Ordem dos cartões numa coluna: o que precisa de você primeiro; depois o mais recente. */
const PESO_TOM: Record<Tom, number> = { parado: 0, quente: 1, atencao: 2, ok: 3, neutro: 4 };
export function ordenarCartoes<T extends { acao: ProximaAcao; etapaDesdeEm: string; reuniaoEm?: string | null }>(cs: T[]): T[] {
  return [...cs].sort((a, b) => {
    const p = PESO_TOM[a.acao.tom] - PESO_TOM[b.acao.tom];
    if (p) return p;
    if (a.acao.tom === "quente" || a.acao.tom === "ok") {
      const ra = a.reuniaoEm ? Date.parse(a.reuniaoEm) : Infinity, rb = b.reuniaoEm ? Date.parse(b.reuniaoEm) : Infinity;
      if (ra !== rb) return ra - rb;
    }
    return Date.parse(b.etapaDesdeEm) - Date.parse(a.etapaDesdeEm);
  });
}

// ─── Barra do funil (coorte: leads que chegaram no período) ───────────────────────────────────────

/** Posição de cada etapa na esteira (Perdido fica de fora: conta pelo que alcançou antes de perder). */
const POSICAO: Partial<Record<EtapaFunil, number>> = {
  leads: 0, tentativa1: 1, tentativa2: 1, tentativa3: 1, qualificacao: 2, reuniao: 3, proposta: 4, contrato: 5, ganho: 6,
};
export const MOTIVOS_NAO_ACONTECEU = ["Não compareceu", "Desmarcou e sumiu"];

export interface LeadDaCoorte {
  etapa: EtapaFunil;
  /** Colunas por onde o lead passou (LeadStageHistory: toName/toType), na ordem que vier. */
  historico: Array<{ name: string; type: string; em?: Date }>;
  chegouEm: Date;
  respondeu: boolean;
  icpQualificado: boolean;
  reuniaoEm: Date | null;
  motivo: string | null;
  valorContrato: number | null;
}

export type ChaveBarra = "leads" | "responderam" | "qualificados" | "marcadas" | "feitas" | "propostas" | "ganhos";
export interface EtapaBarra {
  chave: ChaveBarra;
  rotulo: string;
  valor: number;
  /** % sobre a etapa anterior (null na primeira ou com anterior 0). */
  taxa: number | null;
  /** % sobre os leads. */
  doTotal: number | null;
}
export interface BarraFunil {
  etapas: EtapaBarra[];
  receita: number;
  perdidos: number;
  /** Horas médias entre chegar e a consultoria ser marcada (null sem nenhuma). */
  horasAteMarcar: number | null;
}

const pct = (a: number, b: number): number | null => (b > 0 ? Math.round((a / b) * 1000) / 10 : null);

/** Posição mais alta que o lead alcançou (etapa atual ou histórico). */
export function posicaoAlcancada(l: Pick<LeadDaCoorte, "etapa" | "historico">): number {
  let p = POSICAO[l.etapa] ?? 0;
  for (const h of l.historico) {
    const e = etapaDaColuna({ name: h.name, type: h.type });
    p = Math.max(p, POSICAO[e] ?? 0);
  }
  return p;
}

export function barraDoFunil(leads: LeadDaCoorte[], agora: Date): BarraFunil {
  let responderam = 0, qualificados = 0, marcadas = 0, feitas = 0, propostas = 0, ganhos = 0, receita = 0, perdidos = 0;
  const horas: number[] = [];
  for (const l of leads) {
    const p = posicaoAlcancada(l);
    if (l.respondeu || p >= 2) responderam++;
    if (l.icpQualificado || p >= 3) qualificados++;
    const marcou = p >= 3 || !!l.reuniaoEm;
    if (marcou) {
      marcadas++;
      const entrouConsultoria = l.historico.filter((h) => h.em && etapaDaColuna({ name: h.name, type: h.type }) === "reuniao").map((h) => h.em!.getTime()).sort((a, b) => a - b)[0];
      if (entrouConsultoria) horas.push((entrouConsultoria - l.chegouEm.getTime()) / HORA);
    }
    const naoAconteceu = l.motivo != null && MOTIVOS_NAO_ACONTECEU.includes(l.motivo);
    if (p >= 4 || (marcou && l.reuniaoEm && l.reuniaoEm.getTime() + FIM_CONSULTORIA_MIN * MIN <= agora.getTime() && !naoAconteceu && l.etapa !== "perdido")) feitas++;
    if (p >= 4) propostas++;
    if (l.etapa === "ganho") { ganhos++; receita += l.valorContrato ?? 0; }
    if (l.etapa === "perdido") perdidos++;
  }
  const valores: Array<[ChaveBarra, string, number]> = [
    ["leads", "Leads do anúncio", leads.length],
    ["responderam", "Responderam", responderam],
    ["qualificados", "Qualificados", qualificados],
    ["marcadas", "Consultorias marcadas", marcadas],
    ["feitas", "Consultorias feitas", feitas],
    ["propostas", "Propostas", propostas],
    ["ganhos", "Ganhos", ganhos],
  ];
  return {
    etapas: valores.map(([chave, rotulo, valor], i) => ({ chave, rotulo, valor, taxa: i === 0 ? null : pct(valor, valores[i - 1][2]), doTotal: i === 0 ? null : pct(valor, leads.length) })),
    receita: Math.round(receita * 100) / 100,
    perdidos,
    horasAteMarcar: horas.length ? Math.round((horas.reduce((a, b) => a + b, 0) / horas.length) * 10) / 10 : null,
  };
}

export interface Custos { porLead: number | null; porQualificado: number | null; porConsultoria: number | null; porGanho: number | null }
const div = (a: number | null, b: number): number | null => (a != null && b > 0 ? Math.round((a / b) * 100) / 100 : null);
export function custosDoFunil(gasto: number | null, b: BarraFunil): Custos {
  const v = (k: ChaveBarra) => b.etapas.find((e) => e.chave === k)!.valor;
  return { porLead: div(gasto, v("leads")), porQualificado: div(gasto, v("qualificados")), porConsultoria: div(gasto, v("marcadas")), porGanho: div(gasto, v("ganhos")) };
}

// ─── Período ──────────────────────────────────────────────────────────────────────────────────────

export type PeriodoId = "7" | "30" | "90" | "mes" | "tudo";
export const PERIODOS: ReadonlyArray<{ id: PeriodoId; rotulo: string }> = [
  { id: "7", rotulo: "7 dias" }, { id: "30", rotulo: "30 dias" }, { id: "90", rotulo: "90 dias" }, { id: "mes", rotulo: "Este mês" }, { id: "tudo", rotulo: "Tudo" },
];
/** Início (inclusivo) e fim (exclusivo) do período, em instantes; e as datas AAAA-MM-DD (Brasília) para o gasto. */
export function resolverPeriodo(id: string | null | undefined, agora: Date): { id: PeriodoId; de: Date | null; ate: Date; deDia: string | null; ateDia: string } {
  const pid: PeriodoId = (PERIODOS.some((p) => p.id === id) ? id : "30") as PeriodoId;
  const p = partesBrt(agora);
  const meiaNoiteHoje = Date.UTC(p.ano, p.mes, p.dia) - BRT; // 00:00 de hoje em Brasília, em UTC
  const dia = (ms: number) => new Date(ms + BRT).toISOString().slice(0, 10);
  let de: Date | null;
  if (pid === "tudo") de = null;
  else if (pid === "mes") de = new Date(Date.UTC(p.ano, p.mes, 1) - BRT);
  else de = new Date(meiaNoiteHoje - (Number(pid) - 1) * DIA);
  return { id: pid, de, ate: agora, deDia: de ? dia(de.getTime()) : null, ateDia: dia(agora.getTime()) };
}
