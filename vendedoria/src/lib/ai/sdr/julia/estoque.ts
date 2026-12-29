// Quem quer vender SEM estoque (afiliado, dropshipping, estoque de terceiros) está fora do perfil: não recebe horário de
// consultoria (dono, 29/12/2026, caso de uma afiliada que marcou reunião). É a única resposta que encerra o roteiro.
// Sem loja física não basta para sair: quem vende só online, revende ou está começando ouve antes a pergunta do estoque.
import type { SDRSession } from "../types";
import { simOuNao } from "./icp";
import { sem } from "./roteiro";

const AFILIADO = /\b(sou|somos|como|apenas|so|somente|trabalho (como|de)|programa de|links? de) (um |uma |apenas |so |somente )*afiliad[oa]s?\b|\bmarketing de afiliad|^afiliad[oa]s?[\s.!]*$/;
const DROP = /\bdrop ?ship\w*|\bdropping\b|\b(faco|fazer|com|de|no|quero) (o )?drop\b/;
const SEM_ESTOQUE = /\b(vend\w+|revend\w+|trabalh\w+|comec\w+|loja|operar)\b[^.!?\n]{0,25}\bsem (ter |precisar (de |ter )?|usar |nenhum )?(o )?(meu )?estoque|\bestoque (de|dos|do|da) (terceiros?|fornecedor\w*|outr\w+|parceir\w+)|\bnao (quero|pretendo|vou|gostaria de) (mais )?(ter|comprar|mexer com|trabalhar com|fazer|investir em|manter) (o )?estoque/;
/** "Não trabalho com dropshipping", "não sou afiliado". */
const NEGOU = /\bnao (sou|faco|fazemos|trabalho|trabalhamos|quero|e|vendo|seria|gosto)\b[^.!?\n]{0,20}\b(afiliad|drop|sem (ter )?estoque|estoque de)/;

/** Tem, terá ou compra os produtos: há estoque. */
const TEM_OU_VAI_TER = /\b(tenho|temos|possuo|consigo|pretendo|pretendemos|quero (ter|comprar|montar|investir|fazer)|penso em|vou (ter|comprar|montar|fazer|investir|adquirir)|posso (ter|comprar|montar)|comprei|estou (comprando|montando))\b[^.!?\n]{0,30}\b(estoques?|produtos?|mercadorias?|pecas)\b|\b(compro|comprar|comprando) (pra|para|e) (re)?vend|\b(eu )?compro e vendo\b/;
const VAI_TER_CURTO = /^((sim|ja|eu|a gente)[ ,]+)*(pretendo|tenho|temos|quero|consigo|vou ter|vou comprar|em breve|futuramente|mais pra frente|logo)\b/;

/** O que a mensagem diz sobre estoque: "nao" = quer vender sem; "sim" = tem ou vai ter; "duvida" = perguntou se dá pra vender sem. */
export function lerEstoque(mensagem: string, perguntaAnterior?: string | null, vezes = 0): "sim" | "nao" | "duvida" | null {
  const t = sem(mensagem).replace(/\s+/g, " ").trim();
  if (!NEGOU.test(t) && (AFILIADO.test(t) || DROP.test(t) || SEM_ESTOQUE.test(t))) return mensagem.includes("?") ? "duvida" : "nao";
  const negou = /\bnao (tenho|temos|possuo|pretendo|consigo|quero|vou|posso)\b/.test(t);
  if (!negou && !mensagem.includes("?") && TEM_OU_VAI_TER.test(t)) return "sim";
  if (perguntaAnterior !== "estoque") return null;
  if (!negou && VAI_TER_CURTO.test(t)) return "sim";
  // "Ainda não" é de quem não tem hoje, não de quem não quer ter: pergunta de outro jeito antes de decidir
  if (/\b(ainda|por enquanto|no momento)\b/.test(t) && vezes < 2) return null;
  const r = simOuNao(mensagem);
  return r === null ? null : r ? "sim" : "nao";
}

/** Falta saber do estoque? Só de quem não tem loja, ou de quem perguntou se dá pra vender sem. Quem já ouviu os horários não volta. */
export function faltaEstoque(s: Pick<SDRSession, "estoque_proprio" | "loja_fisica" | "slots_oferecidos">): boolean {
  return s.estoque_proprio === "duvida" || (!s.estoque_proprio && s.loja_fisica === "nao" && !s.slots_oferecidos?.length);
}

export const vendeSemEstoque = (s: Pick<SDRSession, "estoque_proprio">): boolean => s.estoque_proprio === "nao";
