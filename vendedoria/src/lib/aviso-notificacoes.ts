// Aviso "Notificações de vendas": aparece no máximo UMA vez por navegador. Visto (mesmo ignorado) ou recusado, não volta;
// depois disso o convite fica só em Configurações → Notificações. Puro (recebe o storage) para poder testar.
export const CHAVE_AVISO_NOTIFICACOES = "avanteza-aviso-notificacoes";
type Armazem = Pick<Storage, "getItem" | "setItem">;

export function deveMostrarAviso(armazem: Armazem | null | undefined): boolean {
  try { return !!armazem && !armazem.getItem(CHAVE_AVISO_NOTIFICACOES); } catch { return false; }
}
export function registrarAviso(armazem: Armazem | null | undefined, decisao: "mostrado" | "recusado" | "ativado"): void {
  try { armazem?.setItem(CHAVE_AVISO_NOTIFICACOES, decisao); } catch { /* navegador sem armazenamento: só não lembra */ }
}
