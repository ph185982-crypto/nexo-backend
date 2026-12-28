// Ritmo humano no WhatsApp (pedido do dono, 28/12/2026): reagir com emoji a algumas mensagens do lead e "digitar" por um
// tempo que combina com o tamanho do texto. Funções puras; o envio fica em efeitos.ts.
import type { SDRSession } from "../types";
import { TEXTO_REACAO } from "../cortesia";
import { audioNaoLido } from "@/lib/whatsapp/audio-regras";
import { sem } from "./roteiro";

/** Só estes emojis saem como reação (o modelo sugere, o código confere). */
export const EMOJIS_REACAO = ["👍", "❤️", "👏", "🔥", "🙏", "🎉", "😍", "😊"] as const;
export type EmojiReacao = (typeof EMOJIS_REACAO)[number];

/** Notícia ruim, reclamação ou recusa: emoji aqui soa como deboche. */
const NAO_REAGE = /\b(golpe|engana\w*|preju\w*|problema\w*|reclam\w*|robo|bot|morr\w*|falec\w*|doen\w*|hospital|divid\w*|trist\w*|dificil|dificuldade\w*|infelizmente|perdi|quebr\w*|fechei|parado|parada|ruim|caro|nao quero|sem interesse|nao tenho interesse)\b/;
const AGRADECEU = /\b(obrigad[oa]|obg|brigad[oa]|valeu|vlw|gratidao|agradec\w*)\b/;
/** Mensagens do lead entre uma reação e outra (sem isso vira mania). */
const INTERVALO = 4;

const normalizar = (e: string): EmojiReacao | null => EMOJIS_REACAO.find((x) => x.replace(/\uFE0F/g, "") === e.trim().replace(/\uFE0F/g, "")) ?? null;

/**
 * Qual emoji pôr na mensagem do lead (null = nenhum). Marcos (agradeceu, escolheu horário, mandou o que foi pedido)
 * sempre valem; o resto é sugestão do modelo, no máximo 1 a cada 5 mensagens e sem repetir o último emoji.
 */
export function escolherReacao(e: { mensagem: string; sugestao?: unknown; marco?: "horario" | "recebido" | null; sessao: Pick<SDRSession, "ultima_reacao" | "msgs_desde_reacao"> }): EmojiReacao | null {
  const t = sem(e.mensagem);
  if (!t.trim() || e.mensagem.trim() === TEXTO_REACAO || audioNaoLido(e.mensagem) || NAO_REAGE.test(t)) return null;
  if (e.marco === "horario") return "🎉";
  if (e.marco === "recebido") return "👍";
  if (AGRADECEU.test(t)) return e.sessao.ultima_reacao === "❤️" ? null : "❤️";
  if (e.sessao.ultima_reacao && (e.sessao.msgs_desde_reacao ?? 0) < INTERVALO) return null;
  const s = typeof e.sugestao === "string" ? normalizar(e.sugestao) : null;
  return s && s !== e.sessao.ultima_reacao ? s : null;
}

/** Guarda na sessão a reação deste turno (ou conta mais uma mensagem sem reação). */
export function comReacao(s: SDRSession, emoji: EmojiReacao | null): SDRSession {
  if (emoji) return { ...s, ultima_reacao: emoji, msgs_desde_reacao: 0 };
  return s.ultima_reacao ? { ...s, msgs_desde_reacao: (s.msgs_desde_reacao ?? 0) + 1 } : s;
}

/** Tempo "digitando" antes de cada balão: cresce com o texto, de 1,5 s a 5 s. */
export const tempoDeEscrita = (texto: string): number => Math.min(5000, Math.max(1500, texto.length * 40));
/** 1 = normal; 0 = sem espera (testes). SDR_RITMO troca sem mexer no código. */
export const ritmo = (): number => {
  const n = Number(process.env.SDR_RITMO ?? (process.env.SDR_DEBOUNCE_MS === "0" ? 0 : 1));
  return Number.isFinite(n) && n >= 0 && n <= 2 ? n : 1;
};
