// Barreiras do Max contra "confirmação sem gravação" (26–28/11/2026): o histórico guarda só o
// texto das respostas ("✓ R$ 19,78 — Mercado (25/11)"), sem as chamadas de ferramenta, e a DeepSeek
// passou a IMITAR esse formato sem chamar registrar_transacao — o dono via "✓" e nada ia para o banco,
// com a data (25/11) copiada de mensagens antigas.

/** Ferramentas que gravam, alteram ou apagam dados financeiros. */
export const FERRAMENTAS_QUE_GRAVAM = new Set([
  "registrar_transacao", "editar_transacao", "excluir_transacao", "desfazer_ultima",
  "gerenciar_meta_poupanca", "gerenciar_conta_pagar", "gerenciar_receita_prevista", "gerenciar_divida", "gerenciar_orcamento",
]);

/** A mensagem do dono parece um lançamento ("44,50 mercado", "R$ 20 janta", "guardei 63", "recebi 1200")? */
export function pareceLancamento(texto: string): boolean {
  const t = texto.trim();
  if (!t) return false;
  if (/\b(guardei|separei|depositei)\b/i.test(t) || /\brecebi\b/i.test(t)) return true;
  return t.split(/\n+/).some((l) => /^\s*(r\$\s*)?\d[\d.,]*\s*(reais\s+)?[a-zà-ú]/i.test(l));
}

/** A resposta afirma que registrou/guardou algo? */
export function respostaAfirmaRegistro(resposta: string): boolean {
  return /✓|\bregistrei\b|\bregistrad[oa]s?\b|\bguardad[oa]s?\b|\banotei\b|\blancei\b/i.test(resposta);
}

/** O dono citou uma data na mensagem ("ontem", "dia 20", "20/11", "segunda")? Sem isso vale hoje. */
export function usuarioDisseData(texto: string): boolean {
  return /\b(ontem|anteontem|hoje|semana passada|m[eê]s passado|dia\s+\d{1,2}|segunda|ter[cç]a|quarta|quinta|sexta|s[aá]bado|domingo)\b|\b\d{1,2}\s*\/\s*\d{1,2}\b|\b\d{4}-\d{2}-\d{2}\b/i.test(texto);
}

/** Tira o campo `data` que o modelo copiou de mensagens antigas quando o dono não falou de data. */
export function limparDataCopiada(nomeFerramenta: string, args: Record<string, unknown>, textoDoDono: string): Record<string, unknown> {
  if (!("data" in args) || usuarioDisseData(textoDoDono)) return args;
  if (nomeFerramenta !== "registrar_transacao" && nomeFerramenta !== "gerenciar_meta_poupanca") return args;
  const { data: _descartada, ...resto } = args;
  void _descartada;
  return resto;
}

export const AVISO_NAO_GRAVOU =
  "⚠️ Não consegui gravar isso agora — nada foi registrado. Pode reenviar em instantes?";

export const NUDGE_SEM_FERRAMENTA =
  "SISTEMA: você respondeu que registrou, mas NÃO chamou nenhuma ferramenta — então NADA foi gravado no banco. " +
  "Chame agora as ferramentas certas: registrar_transacao para cada gasto ou receita (um por item) e gerenciar_meta_poupanca " +
  "(acao=aportar) para 'guardei'. Só confirme depois que as ferramentas responderem. Não preencha 'data' se o dono não citou uma data.";
