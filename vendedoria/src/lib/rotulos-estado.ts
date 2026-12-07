// Estados em português (etapa 7, igual à Central): a tela nunca mostra "APPROVED", "PENDING" ou "ENVIADA" cru.
// Estado desconhecido vira texto legível ("NOVO_ESTADO" → "Novo estado").
const ESTADOS: Record<string, string> = {
  // modelos de mensagem da Meta (WhatsApp)
  approved: "Aprovado", rejected: "Rejeitado", pending: "Em análise", in_appeal: "Em recurso",
  paused: "Pausado", disabled: "Desativado", flagged: "Sinalizado", pending_deletion: "Sendo excluído", deleted: "Excluído",
  limit_exceeded: "Limite atingido",
  // ofertas
  enviada: "Enviada", pronta: "Pronta", falha: "Falhou",
  // escalações para o vendedor
  accepted: "Aceita", resolved: "Resolvida",
  // genéricos
  active: "Ativo", inactive: "Inativo", open: "Aberto", closed: "Fechado", error: "Com erro",
};

export function humanizar(codigo: string): string {
  const t = codigo.trim().replace(/[_-]+/g, " ").toLowerCase();
  return t ? t[0].toUpperCase() + t.slice(1) : "";
}

export function rotuloEstado(s: string | null | undefined): string {
  if (!s) return "—";
  return ESTADOS[s.trim().toLowerCase()] ?? humanizar(s);
}
