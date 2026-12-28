// Mensagens que chegam juntas (28/12/2026: cinco imagens de uma vez, uma com a legenda "Confecciono". A IA leu só a última,
// perguntou o que o lead tinha acabado de dizer e, na sequência, mandou um "Recebi!" solto). Agora cada turno lê tudo o
// que o lead mandou e ainda não foi lido, uma vez só. Funções puras.
import { audioNaoLido, textoDoLead } from "@/lib/whatsapp/audio-regras";
import { TEXTO_REACAO } from "../cortesia";
import { sem } from "./roteiro";

export interface MsgConversa { id: string; role: string; content: string; sentAt: Date }

const RECENTE_MS = 5 * 60_000;
const MAX_LIDAS = 40;

/** Tudo o que o lead mandou e nenhum turno leu ainda, na ordem. `lidas`: ids que os turnos anteriores já leram. */
export function pendentesDoLead(msgs: MsgConversa[], atualId: string, lidas: string[] = []): MsgConversa[] {
  const vistas = new Set(lidas);
  const ultimaIa = msgs.reduce((n, m, i) => (m.role === "ASSISTANT" ? i : n), -1);
  const atual = msgs.find((m) => m.id === atualId);
  return msgs.filter((m, i) => {
    if (m.role !== "USER" || (vistas.has(m.id) && m.id !== atualId)) return false;
    if (m.id === atualId || i > ultimaIa) return true;
    // chegou enquanto a IA escrevia: só dá para saber que não foi lida quando a sessão já guarda as lidas
    return lidas.length > 0 && !!atual && Math.abs(atual.sentAt.getTime() - m.sentAt.getTime()) <= RECENTE_MS;
  });
}

export const marcarLidas = (lidas: string[] | undefined, novas: MsgConversa[]): string[] =>
  Array.from(new Set([...(lidas ?? []), ...novas.map((m) => m.id)])).slice(-MAX_LIDAS);

/** Rótulo sem informação: reação, tipo que o WhatsApp não entrega ("[unsupported]") ou mídia sem legenda. */
const soRotulo = (t: string) => /^\s*\[[^\]]+\]\s*$/.test(t);

/** O texto do turno: junta as mensagens; rótulo vazio e áudio não ouvido só entram quando não há mais nada. */
export function textoDaRajada(pendentes: MsgConversa[]): string {
  const textos = pendentes.map((m) => textoDoLead(m.content).trim()).filter((t) => t && t !== TEXTO_REACAO);
  if (textos.length <= 1) return textos[0] ?? TEXTO_REACAO;
  const comConteudo = textos.filter((t) => !soRotulo(t) && !audioNaoLido(t));
  if (comConteudo.length) return comConteudo.join("\n");
  return textos.find((t) => audioNaoLido(t)) ?? textos.find((t) => t !== "[unsupported]") ?? textos[0];
}

const SAUDACAO = /^(oi+e?|ola|opa|e ?ai|hey|alo|bom dia|boa (tarde|noite)|tudo (bem|bom)|como vai|pedro|[\s,.!?])+$/;

/** Mandou só foto sem legenda, figurinha, emoji ou "oi" antes de a nossa última mensagem sair: ela já serve de resposta. */
export function jaRespondida(texto: string, pendentes: MsgConversa[], msgs: MsgConversa[]): boolean {
  const vazio = !audioNaoLido(texto) && (soRotulo(texto) || !/[\p{L}\d]/u.test(texto) || SAUDACAO.test(sem(texto).trim()));
  if (!vazio) return false;
  const ultimaIa = msgs.filter((m) => m.role === "ASSISTANT").at(-1);
  return !!ultimaIa && pendentes.every((m) => m.sentAt <= ultimaIa.sentAt);
}
