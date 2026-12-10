// Telefone da conversa do WhatsApp Web → como está no Lead (só dígitos, com 55). Celular brasileiro aparece com e sem
// o 9º dígito (contas antigas do WhatsApp): casa as duas formas.

export function normalizarTelefoneExt(t: string | null | undefined): string | null {
  const d = (t ?? "").replace(/\D/g, "").replace(/^0+/, "");
  if (d.length < 10 || d.length > 15) return null;
  return d.length <= 11 ? `55${d}` : d;
}

/** As formas em que o mesmo número pode estar gravado. */
export function variantesTelefone(t: string): string[] {
  const n = normalizarTelefoneExt(t);
  if (!n) return [];
  const v = new Set([n]);
  if (n.startsWith("55")) {
    const ddd = n.slice(2, 4);
    const resto = n.slice(4);
    if (resto.length === 9 && resto.startsWith("9")) v.add(`55${ddd}${resto.slice(1)}`);
    if (resto.length === 8 && /^[6-9]/.test(resto)) v.add(`55${ddd}9${resto}`);
  }
  return [...v];
}
