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
const MAX_DIAS = 45;

/** "só depois do dia 06", "a partir do dia 10", "semana que vem", "ano que vem": a partir de quando o lead pode (null = não disse). */
export function lerDisponivelApos(mensagem: string, agora: Date): Date | null {
  const t = sem(mensagem).replace(/\s+/g, " ");
  const h = partesBRT(agora);
  let d: Date | null = null;
  const dia = t.match(/\b(depois|apos|a partir|so|volto|chego|retorno|voltarei)\b(?: (?:so|posso|consigo|vou|estar|la|pelo|depois|a partir))* ?(?:do |de |no |o )?dia (\d{1,2})\b(?:\s?\/\s?(\d{1,2})| de (\p{L}+))?/u);
  if (dia) {
    const n = Number(dia[2]);
    const mesDito = dia[3] ? Number(dia[3]) : dia[4] ? MESES.indexOf(dia[4]) + 1 : 0;
    if (n < 1 || n > 31 || mesDito > 12) return null;
    let mes = mesDito || (n < h.dia ? h.mes + 1 : h.mes), ano = h.ano;
    if (mes > 12) { mes = 1; ano++; } else if (mes < h.mes) ano++;
    d = deBRT(ano, mes, n + (/depois|apos/.test(dia[0]) ? 1 : 0), 0);
  } else if (/\b(semana que vem|proxima semana|outra semana)\b/.test(t)) {
    d = deBRT(h.ano, h.mes, h.dia + ((8 - h.diaSemana) % 7 || 7), 0);
  } else if (/\b(ano que vem|proximo ano|depois do ano novo|depois das festas|passar? (o ano novo|(as |essas? |estas? )?festas?)|(em|la pra|so em|para|pra) janeiro)\b/.test(t)) {
    d = deBRT(h.ano + (h.mes === 12 ? 1 : 0), 1, 2, 0);
  } else if (/\b(mes que vem|proximo mes)\b/.test(t)) d = deBRT(h.ano, h.mes + 1, 1, 0);
  else {
    // "em fevereiro", "até o final de janeiro" (28/12: a IA ofereceu amanhã quatro vezes a quem só podia em fevereiro)
    const m = t.match(new RegExp(`\\b(?:(em|la pra|la para|pra|para|no mes de|(?:comeco|inicio) de|a partir de)|(?:ate|depois)(?: do| de| o)?(?: final| fim)?(?: do mes)? de) (${MESES.join("|")})\\b`));
    if (m) {
      const mes = MESES.indexOf(m[2]) + 1 + (m[1] ? 0 : 1);
      if (!m[1] || mes !== h.mes) d = deBRT(h.ano + (mes < h.mes || (mes === h.mes && !m[1]) ? 1 : 0), mes, 1, 0);
    }
  }
  if (!d || d <= agora || d.getTime() > agora.getTime() + MAX_DIAS * 86_400_000) return null;
  return d;
}

const FALOU_DE_HORARIO = /\bas \d{1,2}h|horario|dia e (o )?periodo|reservado|confirmar e ja passar|fazer o agendamento|qual dia/;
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
