// Valor da oportunidade na tela. Sem valor definido, vale o plano inicial: é calculado na leitura e NÃO é gravado
// (o evento de compra da Meta e a receita usam só o valor confirmado no Ganho, em Lead.valorContrato).

/** Plano inicial da Avanteza (R$): valor padrão de toda oportunidade nova. */
export const VALOR_PLANO_INICIAL = 1897;

export interface FontesDeValor {
  /** Valor confirmado no Ganho (ou do contrato assinado). */
  fechado?: number | null;
  /** Valor da oportunidade no Comercial (único + mensal). */
  oportunidade?: number | null;
}
export function valorDaOportunidade(f: FontesDeValor): { valor: number; padrao: boolean } {
  for (const v of [f.fechado, f.oportunidade]) if (v != null && Number.isFinite(v) && v > 0) return { valor: v, padrao: false };
  return { valor: VALOR_PLANO_INICIAL, padrao: true };
}

/** "R$ 1.897" (centavos só quando existem). */
export function reaisInteiros(v: number): string {
  const c = Math.round(v * 100) % 100 !== 0;
  return `R$ ${v.toLocaleString("pt-BR", { minimumFractionDigits: c ? 2 : 0, maximumFractionDigits: c ? 2 : 0 })}`;
}
