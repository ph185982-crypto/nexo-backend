// Horários para a ligação de diagnóstico — sempre no fuso de Brasília.
//
// O Brasil não tem horário de verão desde 2019: Brasília = UTC-3 fixo. Fazer a
// conta explícita evita o bug de usar getHours() do servidor (a Vercel roda em
// UTC, então "9h às 18h" virava 6h às 15h em Brasília).

const OFFSET_BRT_MS = -3 * 60 * 60 * 1000;

/** Horários (hora cheia, Brasília) em que a ligação pode começar. Configurável por env. */
export function horariosAgenda(env: Record<string, string | undefined> = process.env): number[] {
  const bruto = env.AGENDA_HORARIOS ?? "9,10,11,14,15,16,17";
  const horas = bruto.split(",").map((h) => Number(h.trim())).filter((h) => Number.isInteger(h) && h >= 6 && h <= 21);
  return horas.length ? Array.from(new Set(horas)).sort((a, b) => a - b) : [9, 10, 11, 14, 15, 16, 17];
}

export const DURACAO_REUNIAO_MIN = Number(process.env.AGENDA_DURACAO_MIN) || 30;
const ANTECEDENCIA_MIN = 90; // nunca oferece horário daqui a menos de 1h30
const DIAS_SEMANA_UTEIS = [1, 2, 3, 4, 5];

export interface PartesBRT { ano: number; mes: number; dia: number; hora: number; minuto: number; diaSemana: number }

export function partesBRT(d: Date): PartesBRT {
  const b = new Date(d.getTime() + OFFSET_BRT_MS);
  return {
    ano: b.getUTCFullYear(), mes: b.getUTCMonth() + 1, dia: b.getUTCDate(),
    hora: b.getUTCHours(), minuto: b.getUTCMinutes(), diaSemana: b.getUTCDay(),
  };
}

/** Constrói o instante (UTC) correspondente a uma data/hora de Brasília. */
export function deBRT(ano: number, mes: number, dia: number, hora: number, minuto = 0): Date {
  return new Date(Date.UTC(ano, mes - 1, dia, hora, minuto) - OFFSET_BRT_MS);
}

const DIAS = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];

/** "hoje às 15h", "amanhã (terça, 27/10) às 10h", "quarta (28/10) às 14h" — como o lead lê no WhatsApp. */
export function rotuloSlot(d: Date, agora: Date = new Date()): string {
  const p = partesBRT(d);
  const h = partesBRT(agora);
  const am = partesBRT(new Date(agora.getTime() + 86_400_000));
  const igual = (x: PartesBRT) => x.ano === p.ano && x.mes === p.mes && x.dia === p.dia;
  const data = `${String(p.dia).padStart(2, "0")}/${String(p.mes).padStart(2, "0")}`;
  const hora = p.minuto ? `${p.hora}h${String(p.minuto).padStart(2, "0")}` : `${p.hora}h`;
  if (igual(h)) return `hoje às ${hora}`;
  if (igual(am)) return `amanhã (${DIAS[p.diaSemana]}, ${data}) às ${hora}`;
  return `${DIAS[p.diaSemana]} (${data}) às ${hora}`;
}

export interface Slot { inicio: Date; fim: Date; label: string; iso: string }
export interface Intervalo { start: number; end: number }

/**
 * Próximos horários livres em dias úteis, espalhados por pelo menos 2 dias
 * (2 por dia) — dá escolha ao lead sem virar cardápio.
 */
export function gerarSlots(opts: {
  agora?: Date;
  ocupados?: Intervalo[];
  quantidade?: number;
  porDia?: number;
  horas?: number[];
  duracaoMin?: number;
  diasAFrente?: number;
} = {}): Slot[] {
  const agora = opts.agora ?? new Date();
  const ocupados = opts.ocupados ?? [];
  const quantidade = opts.quantidade ?? 4;
  const porDia = opts.porDia ?? 2;
  const horas = opts.horas ?? horariosAgenda();
  const duracao = (opts.duracaoMin ?? DURACAO_REUNIAO_MIN) * 60_000;
  const limiteInicio = agora.getTime() + ANTECEDENCIA_MIN * 60_000;
  const slots: Slot[] = [];

  for (let d = 0; d <= (opts.diasAFrente ?? 10) && slots.length < quantidade; d++) {
    const ref = partesBRT(new Date(agora.getTime() + d * 86_400_000));
    if (!DIAS_SEMANA_UTEIS.includes(ref.diaSemana)) continue;
    let noDia = 0;
    for (const hora of horas) {
      if (noDia >= porDia || slots.length >= quantidade) break;
      const inicio = deBRT(ref.ano, ref.mes, ref.dia, hora);
      if (inicio.getTime() < limiteInicio) continue;
      const fim = new Date(inicio.getTime() + duracao);
      if (ocupados.some((o) => inicio.getTime() < o.end && fim.getTime() > o.start)) continue;
      // Espalha no dia: manhã e tarde em vez de 9h e 10h
      if (noDia > 0 && slots.length && Math.abs(inicio.getTime() - slots[slots.length - 1].inicio.getTime()) < 3 * 3_600_000) continue;
      slots.push({ inicio, fim, label: rotuloSlot(inicio, agora), iso: inicio.toISOString() });
      noDia++;
    }
  }
  return slots;
}

/**
 * Um horário que o LLM devolveu é aceitável? Futuro (≥ 30 min, a mesma antecedência dos horários oferecidos), em dia útil,
 * dentro do expediente configurado e até 14 dias à frente.
 */
export function horarioAceitavel(iso: string | null | undefined, agora: Date = new Date()): Date | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (isNaN(d.getTime())) return null;
  if (d.getTime() < agora.getTime() + ANTECEDENCIA_CONSULTORIA_MIN * 60_000) return null;
  if (d.getTime() > agora.getTime() + 14 * 86_400_000) return null;
  const p = partesBRT(d);
  if (p.diaSemana === 6 && horariosConsultoria().sabado.includes(p.hora)) return d; // consultoria de sábado
  if (!DIAS_SEMANA_UTEIS.includes(p.diaSemana)) return null;
  const horas = horariosAgenda();
  const ultima = Math.max(...horas);
  if (p.hora < Math.min(...horas) || p.hora > ultima) return null;
  return d;
}

// ── Ligação da Júlia com o Pedro (roteiro novo, 24/11/2026) ─────────────────────────────────────────
// Horários FIXOS (Brasília), seg a sex, 20 min. Para trocar: HORARIOS_LIGACAO="12:15,18:30" na Vercel.
export const DURACAO_LIGACAO_MIN = 20;
const ANTECEDENCIA_LIGACAO_MIN = 45; // não oferece horário que começa em menos de 45 min

export function horariosLigacao(env: Record<string, string | undefined> = process.env): Array<[number, number]> {
  const bruto = env.HORARIOS_LIGACAO ?? "12:15,18:30";
  const lista = bruto.split(",").map((h) => h.trim().match(/^(\d{1,2})[:h](\d{2})$/)).filter(Boolean)
    .map((m) => [Number(m![1]), Number(m![2])] as [number, number])
    .filter(([h, m]) => h >= 6 && h <= 22 && m >= 0 && m < 60);
  return lista.length ? lista.sort((a, b) => a[0] * 60 + a[1] - (b[0] * 60 + b[1])) : [[12, 15], [18, 30]];
}

/** Os próximos `quantidade` horários livres da agenda de ligação (pula passados, fins de semana e ocupados). */
export function gerarSlotsLigacao(opts: { agora?: Date; ocupados?: Intervalo[]; quantidade?: number; horarios?: Array<[number, number]> } = {}): Slot[] {
  const agora = opts.agora ?? new Date();
  const ocupados = opts.ocupados ?? [];
  const quantidade = opts.quantidade ?? 2;
  const horarios = opts.horarios ?? horariosLigacao();
  const limite = agora.getTime() + ANTECEDENCIA_LIGACAO_MIN * 60_000;
  const duracao = DURACAO_LIGACAO_MIN * 60_000;
  const out: Slot[] = [];
  for (let d = 0; d <= 14 && out.length < quantidade; d++) {
    const ref = partesBRT(new Date(agora.getTime() + d * 86_400_000));
    if (!DIAS_SEMANA_UTEIS.includes(ref.diaSemana)) continue;
    for (const [h, m] of horarios) {
      if (out.length >= quantidade) break;
      const inicio = deBRT(ref.ano, ref.mes, ref.dia, h, m);
      if (inicio.getTime() < limite) continue;
      const fim = new Date(inicio.getTime() + duracao);
      if (ocupados.some((o) => inicio.getTime() < o.end && fim.getTime() > o.start)) continue;
      out.push({ inicio, fim, label: rotuloSlot(inicio, agora), iso: inicio.toISOString() });
    }
  }
  return out;
}

/** "12h15" de um horário (Brasília). */
export function horaBRT(d: Date): string {
  const p = partesBRT(d);
  return p.minuto ? `${p.hora}h${String(p.minuto).padStart(2, "0")}` : `${p.hora}h`;
}

// ── Consultoria gratuita com o Pedro (roteiro de 09/12/2026) ────────────────────────────────────────────────────
// Videochamada de 45 min (Google Meet). Seg a sex às 12h, 13h e 17h; sábado das 9h às 14h (início até 13h).
// A IA oferece SEMPRE 2 horários: o 1º é o livre mais próximo; o 2º é no PRÓXIMO DIA com horário livre (pedido do dono em
// 27/12/2026: data longe esfria o lead), de preferência em outro período desse mesmo dia. Ex.: quinta de manhã → "hoje às 13h ou amanhã às 17h". Trocar por env:
// CONSULTORIA_HORARIOS_SEMANA="12,13,17" e CONSULTORIA_HORARIOS_SABADO="9,10,11,12,13".
export const DURACAO_CONSULTORIA_MIN = 45;
const ANTECEDENCIA_CONSULTORIA_MIN = 30; // quinta 12h20 ainda pega as 13h (exemplo do dono)

function listaHoras(bruto: string | undefined, padrao: number[]): number[] {
  const h = (bruto ?? "").split(",").map((x) => Number(x.trim())).filter((x) => Number.isInteger(x) && x >= 6 && x <= 22);
  return h.length ? Array.from(new Set(h)).sort((a, b) => a - b) : padrao;
}

export function horariosConsultoria(env: Record<string, string | undefined> = process.env): { semana: number[]; sabado: number[] } {
  return {
    semana: listaHoras(env.CONSULTORIA_HORARIOS_SEMANA, [12, 13, 17]),
    sabado: listaHoras(env.CONSULTORIA_HORARIOS_SABADO, [9, 10, 11, 12, 13]),
  };
}

/**
 * Agenda aberta de fim de ano (pedido do dono em 26/12/2026): até 04/01/2027, das 9h às 12h e das 13h às 18h (de hora em
 * hora, a última começa às 17h). Sábado mantém o limite de 14h, sem o meio-dia. 01/01 (feriado) e domingos: sem horário.
 * Depois de 04/01 voltam sozinhos os horários normais.
 */
export const AGENDA_ESPECIAL = {
  de: 20261226, ate: 20270104, semana: [9, 10, 11, 13, 14, 15, 16, 17], sabado: [9, 10, 11, 13], fechados: [20270101],
};

function horasDoDia(p: PartesBRT, normais: { semana: number[]; sabado: number[] }, especial: typeof AGENDA_ESPECIAL | null): number[] {
  const data = p.ano * 10_000 + p.mes * 100 + p.dia;
  const e = especial && data >= especial.de && data <= especial.ate ? especial : null;
  if (e?.fechados.includes(data)) return [];
  const h = e ?? normais;
  return p.diaSemana === 6 ? h.sabado : DIAS_SEMANA_UTEIS.includes(p.diaSemana) ? h.semana : [];
}

export type PeriodoConsultoria = "almoco" | "fim_de_tarde" | "sabado";
export function periodoConsultoria(d: Date): PeriodoConsultoria {
  const p = partesBRT(d);
  if (p.diaSemana === 6) return "sabado";
  return p.hora < 15 ? "almoco" : "fim_de_tarde";
}

/** Todos os horários livres de consultoria, em ordem, nos próximos `dias` dias. */
export function horariosLivresConsultoria(opts: { agora?: Date; ocupados?: Intervalo[]; dias?: number; horarios?: { semana: number[]; sabado: number[] } } = {}): Slot[] {
  const agora = opts.agora ?? new Date();
  const ocupados = opts.ocupados ?? [];
  const h = opts.horarios ?? horariosConsultoria();
  const limite = agora.getTime() + ANTECEDENCIA_CONSULTORIA_MIN * 60_000;
  const duracao = DURACAO_CONSULTORIA_MIN * 60_000;
  const out: Slot[] = [];
  for (let d = 0; d <= (opts.dias ?? 14); d++) {
    const ref = partesBRT(new Date(agora.getTime() + d * 86_400_000));
    for (const hora of horasDoDia(ref, h, opts.horarios ? null : AGENDA_ESPECIAL)) {
      const inicio = deBRT(ref.ano, ref.mes, ref.dia, hora);
      if (inicio.getTime() < limite) continue;
      const fim = new Date(inicio.getTime() + duracao);
      if (ocupados.some((o) => inicio.getTime() < o.end && fim.getTime() > o.start)) continue;
      out.push({ inicio, fim, label: rotuloSlot(inicio, agora), iso: inicio.toISOString() });
    }
  }
  return out;
}

const mesmoDia = (a: Date, b: Date) => { const x = partesBRT(a), y = partesBRT(b); return x.ano === y.ano && x.mes === y.mes && x.dia === y.dia; };

/**
 * Os 2 horários que a IA oferece: o mais próximo e um no próximo dia que tiver horário livre. O período diferente (tarde
 * se o 1º é de manhã, e vice-versa) só desempata DENTRO desse dia: nunca empurra a data para mais longe. `excluir` tira horários (ex.: o horário atual, numa remarcação); `apos`: o lead só pode a partir dessa data;
 * `serve`: filtro da preferência dele; `mesmoDia`: ele escolheu o dia, então os 2 horários são desse dia.
 */
export function gerarSlotsConsultoria(opts: { agora?: Date; ocupados?: Intervalo[]; excluir?: string[]; apos?: Date | null; serve?: (iso: string) => boolean; mesmoDia?: boolean; horarios?: { semana: number[]; sabado: number[] } } = {}): Slot[] {
  const espera = opts.apos ? Math.max(0, Math.ceil((opts.apos.getTime() - (opts.agora ?? new Date()).getTime()) / 86_400_000)) : 0;
  const livres = horariosLivresConsultoria({ ...opts, dias: 14 + espera }).filter((s) => !(opts.excluir ?? []).includes(s.iso) && (!opts.apos || s.inicio >= opts.apos) && (!opts.serve || opts.serve(s.iso)));
  const [primeiro] = livres;
  if (!primeiro) return [];
  const resto = livres.slice(1);
  const outroDia = opts.mesmoDia ? resto.find((s) => mesmoDia(s.inicio, primeiro.inicio)) : resto.find((s) => !mesmoDia(s.inicio, primeiro.inicio));
  const doDia = outroDia ? resto.filter((s) => mesmoDia(s.inicio, outroDia.inicio)) : [];
  const deManha = (s: Slot) => partesBRT(s.inicio).hora < 12;
  const segundo =
    doDia.find((s) => periodoConsultoria(s.inicio) !== periodoConsultoria(primeiro.inicio)) ??
    doDia.find((s) => deManha(s) !== deManha(primeiro)) ??
    outroDia ??
    resto[0];
  return segundo ? [primeiro, segundo] : [primeiro];
}
