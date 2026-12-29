// Regras da tela de Conversas (29/12/2026, pedido do dono: tela limpa). Sem React nem banco: tests/conversas-tela.test.ts.
export interface UltimaMensagem { content: string; role: string; sentAt: string; type: string }
export interface Conversa {
  id: string;
  customerWhatsappBusinessId: string;
  profileName: string | null;
  lastMessageAt: string | null;
  humanTakeover: boolean;
  /** Hora da última mensagem do cliente que alguém já viu. */
  vistoEm: string | null;
  aiLockUntil: string | null;
  etapa: string;
  localizacaoRecebida: boolean;
  lead: { id: string; profileName: string | null; phoneNumber: string; status: string } | null;
  messages: UltimaMensagem[];
  followUp: { status: string; step: number; nextSendAt: string } | null;
}
export interface Mensagem { id: string; content: string; role: string; sentAt: string; type: string; status?: string; mediaUrl?: string | null }

const FUSO = "America/Sao_Paulo";
const diaDe = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: FUSO });
const diasAtras = (d: Date, agora: Date) => Math.round((Date.parse(diaDe(agora)) - Date.parse(diaDe(d))) / 86_400_000);

export const hora = (iso: string) => new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: FUSO });

/** Na lista: hora se foi hoje, "ontem", dia da semana na última semana e, depois, a data. */
export function quandoLista(iso: string | null, agora: Date): string {
  if (!iso) return "";
  const d = new Date(iso), n = diasAtras(d, agora);
  if (n <= 0) return hora(iso);
  if (n === 1) return "ontem";
  if (n < 7) return d.toLocaleDateString("pt-BR", { weekday: "short", timeZone: FUSO }).replace(".", "");
  return d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", timeZone: FUSO });
}

export function rotuloDoDia(iso: string, agora: Date): string {
  const d = new Date(iso), n = diasAtras(d, agora);
  if (n === 0) return "Hoje";
  if (n === 1) return "Ontem";
  const comAno = diaDe(d).slice(0, 4) !== diaDe(agora).slice(0, 4);
  return d.toLocaleDateString("pt-BR", { day: "numeric", month: "long", ...(comAno ? { year: "numeric" } : {}), timeZone: FUSO });
}

export interface Bloco { chave: string; nossa: boolean; mensagens: Mensagem[] }
export interface Dia { chave: string; rotulo: string; blocos: Bloco[] }
/** Mensagens seguidas da mesma pessoa, com até 5 minutos entre elas, formam um bloco. */
export function agrupar(mensagens: Mensagem[], agora: Date): Dia[] {
  const dias: Dia[] = [];
  let anterior: Mensagem | null = null;
  for (const m of mensagens) {
    const chave = diaDe(new Date(m.sentAt)), nossa = m.role === "ASSISTANT";
    let dia = dias[dias.length - 1];
    if (!dia || dia.chave !== chave) { dia = { chave, rotulo: rotuloDoDia(m.sentAt, agora), blocos: [] }; dias.push(dia); anterior = null; }
    const bloco = dia.blocos[dia.blocos.length - 1];
    if (bloco && anterior && bloco.nossa === nossa && Date.parse(m.sentAt) - Date.parse(anterior.sentAt) <= 300_000) bloco.mensagens.push(m);
    else dia.blocos.push({ chave: m.id, nossa, mensagens: [m] });
    anterior = m;
  }
  return dias;
}

/** Quem responde agora. Com o card escalado a IA fica parada, então a resposta é da pessoa. */
export const quemAtende = (c: Pick<Conversa, "humanTakeover" | "lead">): "ia" | "voce" => (c.humanTakeover || c.lead?.status === "ESCALATED" ? "voce" : "ia");

export const DIAS_NAO_LIDA = 7;
/** O cliente falou por último, a IA não vai responder e ninguém abriu desde então. O filtro do servidor usa a mesma regra. */
export function naoLida(c: Conversa, agora: Date): boolean {
  if (quemAtende(c) !== "voce" || c.lead?.status === "BLOCKED" || c.lead?.status === "CLOSED") return false;
  const ultima = c.messages[0];
  if (ultima?.role !== "USER" || (c.vistoEm && Date.parse(ultima.sentAt) <= Date.parse(c.vistoEm))) return false;
  return !!c.lastMessageAt && agora.getTime() - Date.parse(c.lastMessageAt) < DIAS_NAO_LIDA * 86_400_000;
}

export const iaEscrevendo = (c: Pick<Conversa, "aiLockUntil">, agora: Date) => !!c.aiLockUntil && Date.parse(c.aiLockUntil) > agora.getTime();

const MIDIA: Record<string, string> = { IMAGE: "Foto", VIDEO: "Vídeo", AUDIO: "Áudio", LOCATION: "Localização", DOCUMENT: "Documento" };
export function previa(m: UltimaMensagem | undefined): string {
  if (!m) return "";
  if (MIDIA[m.type]) return MIDIA[m.type];
  if (m.content.startsWith("[CONTATO_CARD]")) return "Contato";
  return m.content.replace(/\s+/g, " ").trim().slice(0, 90);
}

/** O WhatsApp só entrega mensagem livre até 24 h depois da última do cliente. Sem mensagem dele, também não entrega. */
export function janelaFechada(mensagens: Mensagem[], agora: Date): boolean {
  if (!mensagens.length) return false;
  const dele = [...mensagens].reverse().find((m) => m.role === "USER");
  return !dele || agora.getTime() - Date.parse(dele.sentAt) > 24 * 3_600_000;
}

/** Muda quando chega mensagem ou quando o WhatsApp avisa que entregou, leu ou recusou. */
export const assinatura = (mensagens: Mensagem[]) => mensagens.map((m) => `${m.id}:${m.status ?? ""}`).join("|");

export const nomeDaConversa = (c: Conversa) => (c.lead?.profileName ?? c.profileName)?.trim() || telefoneBr(c.lead?.phoneNumber ?? c.customerWhatsappBusinessId);

export function iniciaisDe(nome: string): string {
  const p = nome.split(/\s+/).map((x) => x.replace(/[^\p{L}\p{N}]/gu, "")).filter(Boolean);
  if (!p.length || /^\d/.test(p[0])) return "";
  return ([...p[0]][0] + (p.length > 1 ? [...p[p.length - 1]][0] : "")).toUpperCase();
}

export function telefoneBr(bruto: string): string {
  const d = bruto.replace(/\D/g, ""), local = d.startsWith("55") && d.length > 11 ? d.slice(2) : d;
  if (local.length === 11) return `(${local.slice(0, 2)}) ${local.slice(2, 7)}-${local.slice(7)}`;
  if (local.length === 10) return `(${local.slice(0, 2)}) ${local.slice(2, 6)}-${local.slice(6)}`;
  return local || bruto;
}

export const FILTROS_PRINCIPAIS = [["all", "Todas"], ["esperando", "Não lidas"], ["ia", "Com a IA"]] as const;
export const FILTROS_DO_MENU = [["voce", "Com você"], ["hot", "Quentes"], ["open", "Abertas"], ["escalated", "Escaladas"], ["blocked", "Bloqueadas"], ["closed", "Fechadas"]] as const;
