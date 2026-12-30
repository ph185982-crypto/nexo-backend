// Ajustes do dono (28/12/2026, conversa com emoji em toda mensagem e sem puxar para o agendamento): poucos emojis e toda
// resposta termina com uma pergunta que leva à consultoria. Funções puras.
import { partesBRT, deBRT } from "@/lib/agenda/slots";
import { filtrarRepetidas } from "../anti-repeticao";
import { REFORMULADAS, sem } from "./roteiro";

const EMOJI = "(?:\\p{Emoji_Presentation}|[\\u2600-\\u27BF]\\uFE0F?)\\p{Emoji_Modifier}?(?:\\u200D(?:\\p{Emoji_Presentation}|[\\u2600-\\u27BF])\\uFE0F?)*";
const TEM_EMOJI = new RegExp(EMOJI, "u");

/** Tira os emojis; no meio do texto, o emoji que separava duas frases vira ponto. */
export function semEmoji(t: string): string {
  return t
    .replace(new RegExp(`([\\p{L}\\d)])[ \\t]*(?:${EMOJI}[ \\t]*)+(?=\\p{Lu})`, "gu"), "$1. ")
    .replace(new RegExp(`[ \\t]*${EMOJI}`, "gu"), "").trim();
}

/** No máximo 1 emoji a cada 5 mensagens nossas (`anteriores`: as últimas que já saíram). */
export function dosarEmojis(mensagens: string[], anteriores: string[]): string[] {
  let livre = !anteriores.slice(-4).some((t) => TEM_EMOJI.test(t));
  return mensagens.map((t) => {
    if (!TEM_EMOJI.test(t)) return t;
    if (!livre) return semEmoji(t);
    livre = false;
    return t;
  });
}

/** Ficou sem pergunta (a do roteiro já tinha saído há pouco): faz a mesma de outro jeito, para a conversa não morrer. */
export function garantirPergunta(mensagens: string[], pergunta: string | undefined, jaEnviadas: string[]): string[] {
  if (mensagens.some((t) => t.includes("?"))) return mensagens;
  const outra = filtrarRepetidas((REFORMULADAS[pergunta ?? ""] ?? []).map((text) => ({ text })), jaEnviadas)[0]?.text;
  return outra ? [...mensagens.slice(-2), outra] : mensagens;
}

const MESES = ["janeiro", "fevereiro", "marco", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const SEMANA = ["domingo", "segunda", "terca", "quarta", "quinta", "sexta", "sabado"];
const NUMEROS: Record<string, number> = { um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5, dez: 10, quinze: 15, vinte: 20 };
const MAX_DIAS = 45;

/** Palavras que podem vir entre "volto/depois/a partir" e o dia ("chego na loja dia 8", "volto de viagem na segunda"). */
const NO_MEIO = "(?: (?:so|posso|consigo|vou|estar|estarei|la|pelo|depois|a|partir|do|da|de|no|na|o|em|eu|aqui|ai|mais|mesmo|pra|para|loja|casa|cidade|viagem|trabalho|ferias|volta))*";
const DIA_A_PARTIR = new RegExp(`\\b(depois|apos|a partir|so|volto|voltar|voltarei|chego|chegar|chegarei|retorno|retornar|retornarei|de volta|livre|disponivel)\\b${NO_MEIO} dia (\\d{1,2})\\b(?:\\s?\\/\\s?(\\d{1,2})| de (\\p{L}+))?`, "u");
const DIA_EM_DIANTE = /\b(?:semana do|la pelo|la pro|la para o|por volta do|perto do) dia (\d{1,2})\b(?:\s?\/\s?(\d{1,2})| de (\p{L}+))?|\bdia (\d{1,2})(?:\s?\/\s?(\d{1,2})| de (\p{L}+))? (?:em diante|pra frente|para frente|adiante)\b/u;
const SEMANA_A_PARTIR = new RegExp(`\\b(depois|apos|a partir|volto|voltar|voltarei|chego|chegarei|retorno|retornarei|de volta)\\b${NO_MEIO} (${SEMANA.join("|")})\\b`);
const PROXIMA_SEMANA = "(?:semana que vem|proxima semana|outra semana|semana seguinte)";
const SEM_A_PROXIMA = new RegExp(`\\bdepois d(?:a|essa) ${PROXIMA_SEMANA}|${PROXIMA_SEMANA}(?: eu)?(?: tambem)? (?:nao|viajo|vou viajar|estou viajando|estarei viajando)\\b|\\bnao (?:posso|consigo|da|vai dar|vou poder|vou conseguir)(?: na)? ${PROXIMA_SEMANA}`);
/** "réveillon" chega escrito de todo jeito (reveion, revellon, revelion). */
const REVEILLON = "rev[ei]+l{0,2}i?on";
const FESTA = new RegExp(`\\b(?:depois|apos|passa\\w*)(?: (?:d[aeo]s?|o|a|os|as|d?ess[ae]s?|d?est[ae]s?|dia))* (${REVEILLON}|ano novo|novo ano|virada|festa\\w*|feriad\\w*|recesso|fi(?:m|nal) d[eo] ano|primeiro)\\b`);
const EM_JANEIRO = /\b(?:ano que vem|proximo ano|(?:comeco|inicio|comecinho) d[eo] (?:ano|janeiro)|(?:em|la pra|so em|so|para|pra) janeiro)\b|^janeiro\b/;

/** A mensagem diz a partir de quando ("volto dia 8", "depois de quarta"), não escolhe o dia. */
export const dizAPartirDe = (t: string): boolean => {
  const d = t.match(DIA_A_PARTIR);
  return Boolean(d && !/^so( (no|o))? dia/.test(d[0])) || DIA_EM_DIANTE.test(t) || SEMANA_A_PARTIR.test(t);
};

const doisDigitos = (n: number) => String(n).padStart(2, "0");
/** Primeiro dia útil depois das festas: 02/01, ou a segunda seguinte quando cai no fim de semana. */
function depoisDasFestas(ano: number): Date {
  const d = deBRT(ano, 1, 2, 0), s = partesBRT(d).diaSemana;
  return deBRT(ano, 1, 2 + (s === 6 ? 2 : s === 0 ? 1 : 0), 0);
}

/** A partir de quando o lead pode, e como dizer isso de volta para ele ("depois do Réveillon"). `null` = não disse. */
export function lerQuando(mensagem: string, agora: Date): { apos: Date; frase: string } | null {
  const t = sem(mensagem).replace(/\s+/g, " ").trim();
  const h = partesBRT(agora);
  let d: Date | null = null, frase = "";
  const noDia = (n: number, mesNum?: string, mesNome?: string, mais = 0): Date | null => {
    const mesDito = mesNum ? Number(mesNum) : mesNome ? MESES.indexOf(mesNome) + 1 : 0;
    if (n < 1 || n > 31 || mesDito > 12) return null;
    let mes = mesDito || (n < h.dia ? h.mes + 1 : h.mes), ano = h.ano;
    if (mes > 12) { mes = 1; ano++; } else if (mes < h.mes) ano++;
    return deBRT(ano, mes, n + mais, 0);
  };
  const anoDasFestas = h.ano + (h.mes === 12 ? 1 : 0);
  const dia = t.match(DIA_A_PARTIR), diante = t.match(DIA_EM_DIANTE), daqui = t.match(/\bdaqui (?:a )?(?:uns |umas )?(\d{1,2}|\p{L}+) (dia|semana)s?\b/u);
  const semana = t.match(SEMANA_A_PARTIR), festa = t.match(FESTA);
  if (dia) {
    const depois = /depois|apos/.test(dia[0]);
    d = noDia(Number(dia[2]), dia[3], dia[4], depois ? 1 : 0);
    frase = `${depois ? "depois" : "a partir"} do dia ${doisDigitos(Number(dia[2]))}`;
  } else if (diante) {
    const n = Number(diante[1] ?? diante[4]);
    d = noDia(n, diante[2] ?? diante[5], diante[3] ?? diante[6]);
    frase = `a partir do dia ${doisDigitos(n)}`;
  } else if (SEM_A_PROXIMA.test(t)) {
    d = deBRT(h.ano, h.mes, h.dia + ((8 - h.diaSemana) % 7 || 7) + 7, 0);
    frase = "na outra semana";
  } else if (new RegExp(`\\b${PROXIMA_SEMANA}\\b`).test(t)) {
    d = deBRT(h.ano, h.mes, h.dia + ((8 - h.diaSemana) % 7 || 7), 0);
    frase = "semana que vem";
  } else if (festa && (h.mes >= 11 || (h.mes === 1 && h.dia === 1))) {
    const f = festa[1];
    d = depoisDasFestas(anoDasFestas);
    frase = new RegExp(REVEILLON).test(f) ? "depois do Réveillon" : /festa/.test(f) ? "depois das festas" : /feriad/.test(f) ? "depois do feriado" : /recesso/.test(f) ? "depois do recesso" : "depois do ano novo";
  } else if (EM_JANEIRO.test(t)) {
    d = depoisDasFestas(anoDasFestas);
    frase = "em janeiro";
  } else if (/\b(mes que vem|proximo mes)\b/.test(t)) {
    d = deBRT(h.ano, h.mes + 1, 1, 0);
    frase = "no mês que vem";
  } else if (daqui && (Number(daqui[1]) || NUMEROS[daqui[1]])) {
    const n = (Number(daqui[1]) || NUMEROS[daqui[1]]) * (daqui[2] === "semana" ? 7 : 1);
    d = deBRT(h.ano, h.mes, h.dia + n, 0);
    const p = partesBRT(d);
    frase = `a partir do dia ${doisDigitos(p.dia)}`;
  } else if (semana) {
    const alvo = SEMANA.indexOf(semana[2]), depois = /depois|apos/.test(semana[0]);
    d = deBRT(h.ano, h.mes, h.dia + ((alvo - h.diaSemana + 7) % 7 || 7) + (depois ? 1 : 0), 0);
    frase = `${depois ? "depois" : "a partir"} ${alvo === 0 || alvo === 6 ? "do" : "da"} ${["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"][alvo]}`;
  } else {
    // "em fevereiro", "até o final de janeiro" (28/12: a IA ofereceu amanhã quatro vezes a quem só podia em fevereiro)
    const m = t.match(new RegExp(`\\b(?:(em|la pra|la para|pra|para|no mes de|(?:comeco|inicio) de|a partir de)|(?:ate|depois)(?: do| de| o)?(?: final| fim)?(?: do mes)? de) (${MESES.join("|")})\\b`));
    if (m) {
      const mes = MESES.indexOf(m[2]) + 1 + (m[1] ? 0 : 1);
      if (!m[1] || mes !== h.mes) d = deBRT(h.ano + (mes < h.mes || (mes === h.mes && !m[1]) ? 1 : 0), mes, 1, 0);
      if (d) frase = `em ${["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"][partesBRT(d).mes - 1]}`;
    }
  }
  if (!d || d <= agora || d.getTime() > agora.getTime() + MAX_DIAS * 86_400_000) return null;
  return { apos: d, frase };
}

/** "só depois do dia 06", "a partir do dia 10", "semana que vem", "depois do réveillon": a partir de quando o lead pode (null = não disse). */
export const lerDisponivelApos = (mensagem: string, agora: Date): Date | null => lerQuando(mensagem, agora)?.apos ?? null;

/** Data que o MODELO leu na mensagem (AAAA-MM-DD), para o jeito de falar que o código não conhece. Só futura e até 45 dias. */
export function quandoDoModelo(valor: unknown, agora: Date): { apos: Date; frase: string } | null {
  const m = typeof valor === "string" ? valor.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/) : null;
  if (!m) return null;
  const d = deBRT(Number(m[1]), Number(m[2]), Number(m[3]), 0), p = partesBRT(d);
  if (p.dia !== Number(m[3]) || d <= agora || d.getTime() > agora.getTime() + MAX_DIAS * 86_400_000) return null;
  return { apos: d, frase: `a partir do dia ${doisDigitos(p.dia)}/${doisDigitos(p.mes)}` };
}

const FALOU_DE_HORARIO = /\bas \d{1,2}h|horario|dia e (o )?periodo|reservado|confirmar e ja passar|fazer o agendamento|qual dia|qual semana/;
/** A restrição de data que ainda vale na conversa: só o que o lead disse em resposta a uma oferta de horário; "hoje/amanhã" depois disso cancela. */
export function disponivelAposNaConversa(msgs: Array<{ role: string; content: string; sentAt: Date }>): Date | null {
  let apos: Date | null = null, sobreHorario = false;
  for (const m of msgs) {
    if (m.role !== "USER") { sobreHorario = FALOU_DE_HORARIO.test(sem(m.content)); continue; }
    if (!sobreHorario) continue;
    const novo = lerDisponivelApos(m.content, m.sentAt);
    if (novo) apos = novo;
    else if (/\b(hoje|amanha|essa semana|esta semana)\b/.test(sem(m.content)) && !/\bnao\b/.test(sem(m.content))) apos = null;
  }
  return apos;
}

/** A restrição que vale agora: a guardada na sessão ("" = ele voltou atrás) ou, nas conversas antigas, a lida das mensagens. */
export const restricaoDeData = (sessao: { disponivel_apos?: string }, msgs: Array<{ role: string; content: string; sentAt: Date }>): Date | null =>
  sessao.disponivel_apos !== undefined ? (sessao.disponivel_apos ? new Date(sessao.disponivel_apos) : null) : disponivelAposNaConversa(msgs);
