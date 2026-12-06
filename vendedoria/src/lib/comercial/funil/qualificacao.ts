// Onde começa a "qualificação" no funil (etapa 4.6): antes dela, oportunidade sem próxima atividade é o normal (lead novo)
// e vira só um contador no topo da coluna; dali em diante, o selo "Sem próxima atividade" aparece em vermelho no cartão.
/** Índice da etapa de qualificação: a que tem "qualifica" no nome; senão a segunda etapa aberta (a primeira é a de entrada). */
export function indiceQualificacao(etapas: { nome: string }[]): number {
  const i = etapas.findIndex((e) => /qualifica/i.test(e.nome));
  return i >= 0 ? i : Math.min(1, Math.max(etapas.length - 1, 0));
}
