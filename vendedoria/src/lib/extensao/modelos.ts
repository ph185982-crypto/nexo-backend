// Textos de retomada (escritos pelo Pedro, 10/12/2026) e escolha do indicado para a situação do lead. Regras puras.
// A extensão só põe o texto na caixa do WhatsApp Web; quem envia é a pessoa.
import { diasDeCalendario, semResposta, FIM_CONSULTORIA_MIN, MOTIVOS_NAO_ACONTECEU, type ColunaV2 } from "@/lib/crm/funil-v2";

export type IdRetomada = "sem_resposta" | "sem_consultoria" | "nao_compareceu" | "sumiu_apos_consultoria" | "sem_resposta_3_dias";

export const RETOMADAS: ReadonlyArray<{ id: IdRetomada; titulo: string; texto: string }> = [
  {
    id: "sem_resposta",
    titulo: "1. Escreveu e ficou sem resposta",
    texto: "Oi, {nome}! Aqui é o Pedro, da Avanteza.\n\nVocê mandou mensagem pra gente e acabou ficando sem resposta, peço desculpas por isso.\n\nAinda faz sentido pra você colocar a {empresa} pra vender no Mercado Livre e na Shopee? Se sim, te passo dois horários essa semana pra gente conversar 20 minutinhos.",
  },
  {
    id: "sem_consultoria",
    titulo: "2. Teve interesse, consultoria não foi marcada",
    texto: "Oi, {nome}! Pedro, da Avanteza, tudo bem?\n\nVocê tinha mostrado interesse em vender a {empresa} nos marketplaces e a gente acabou não marcando a conversa.\n\nTenho {horario_1} ou {horario_2}. Qual fica melhor pra você?",
  },
  {
    id: "nao_compareceu",
    titulo: "3a. Não compareceu à consultoria",
    texto: "Oi, {nome}! Ficou faltando a nossa conversa de {data_consultoria}. Imprevisto acontece, sem problema nenhum.\n\nQuer remarcar? Tenho {horario_1} ou {horario_2}.",
  },
  {
    id: "sumiu_apos_consultoria",
    titulo: "3b. Consultoria aconteceu e sumiu",
    texto: "Oi, {nome}! Fiquei pensando na nossa conversa sobre a {empresa}.\n\nFicou alguma dúvida que eu possa tirar? Se ajudar, te mando a proposta por escrito pra você olhar com calma.",
  },
  {
    id: "sem_resposta_3_dias",
    titulo: "4. Sem resposta 3 dias depois",
    texto: "{nome}, pergunta sincera: você desistiu de colocar a {empresa} nos marketplaces? Se for isso, sem problema, só me fala 🙂",
  },
];

export interface Modelo { id: string; grupo: "retomada" | "meta"; titulo: string; texto: string; sugerido: boolean; faltando: string[] }

export interface SituacaoLead {
  coluna: ColunaV2;
  etapaDesdeEm: Date;
  reuniaoEm: Date | null;
  ultimaDoLead: Date | null;
  ultimaNossa: Date | null;
  motivo: string | null;
}

const DIA = 86_400_000;
const SEMANA = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];

/** Qual retomada serve agora (ou null: lead ativo, ganho, ou nada a retomar). */
export function retomadaIndicada(s: SituacaoLead, agora: Date): IdRetomada | null {
  if (s.coluna === "ganho") return null;
  if (semResposta(s, agora)) return "sem_resposta";
  const naoAconteceu = s.coluna === "perdido" && !!s.motivo && MOTIVOS_NAO_ACONTECEU.includes(s.motivo);
  const consultoriaPassou = !!s.reuniaoEm && agora.getTime() > s.reuniaoEm.getTime() + FIM_CONSULTORIA_MIN * 60_000;
  // Marco da situação: depois dele, se a nossa última mensagem tem 3 dias sem resposta, é a pergunta sincera (4).
  const marco = s.coluna === "reuniao" && consultoriaPassou ? s.reuniaoEm!.getTime() + FIM_CONSULTORIA_MIN * 60_000 : s.etapaDesdeEm.getTime();
  const nossaSemResposta = !!s.ultimaNossa && (!s.ultimaDoLead || s.ultimaNossa > s.ultimaDoLead);
  if (nossaSemResposta && s.ultimaNossa!.getTime() > marco && agora.getTime() - s.ultimaNossa!.getTime() >= 3 * DIA) return "sem_resposta_3_dias";
  if ((s.coluna === "reuniao" && consultoriaPassou) || naoAconteceu) return "nao_compareceu";
  if (s.coluna === "proposta" || s.coluna === "contrato") return "sumiu_apos_consultoria";
  if (s.coluna === "qualificacao" && !s.reuniaoEm) return "sem_consultoria";
  if (s.coluna === "perdido" || s.coluna === "followup") return "sem_resposta_3_dias";
  return null;
}

/** "hoje", "ontem", "terça (09/12)" — para "a nossa conversa de {data_consultoria}". */
export function dataDaConsultoria(d: Date, agora: Date): string {
  const dd = diasDeCalendario(d, agora);
  if (dd === 0) return "hoje";
  if (dd === -1) return "ontem";
  const b = new Date(d.getTime() - 3 * 3_600_000);
  return `${SEMANA[b.getUTCDay()]} (${String(b.getUTCDate()).padStart(2, "0")}/${String(b.getUTCMonth() + 1).padStart(2, "0")})`;
}

/** Primeiro nome, com a inicial maiúscula ("MARIA SILVA" → "Maria"). Nome vazio ou genérico = sem valor. */
export function primeiroNome(nome: string | null | undefined): string | null {
  const p = (nome ?? "").trim().split(/\s+/)[0]?.replace(/[^\p{L}'-]/gu, "") ?? "";
  if (p.length < 2 || /^(sem|lead)$/i.test(p)) return null;
  return p[0].toUpperCase() + p.slice(1).toLowerCase();
}

export type Valores = Partial<Record<"nome" | "empresa" | "horario_1" | "horario_2" | "data_consultoria", string | null>>;

/** Troca {chave} pelo valor; o que não tem valor fica no texto (para a pessoa completar) e vai em `faltando`. */
export function preencher(texto: string, v: Valores): { texto: string; faltando: string[] } {
  const faltando = new Set<string>();
  const t = texto.replace(/\{(\w+)\}/g, (m, k: string) => {
    const x = (v as Record<string, string | null | undefined>)[k];
    if (x && x.trim()) return x.trim();
    faltando.add(k);
    return m;
  });
  return { texto: t, faltando: [...faltando] };
}

export function modelosDeRetomada(v: Valores, indicado: IdRetomada | null): Modelo[] {
  return RETOMADAS.map((r) => ({ id: r.id, grupo: "retomada" as const, titulo: r.titulo, ...preencher(r.texto, v), sugerido: r.id === indicado }));
}

/** Modelo aprovado na Meta (corpo com {{1}}, {{2}}): preenche pelo nome da variável quando dá. */
export function modeloMeta(t: { id: string; nome: string; corpo: string; variaveis: string[] }, v: Valores): Modelo {
  const faltando: string[] = [];
  const texto = t.corpo.replace(/\{\{(\d+)\}\}/g, (m, n: string) => {
    const nomeVar = (t.variaveis[Number(n) - 1] ?? "").toLowerCase();
    const x = /empresa|loja|negocio|negócio/.test(nomeVar) ? v.empresa : /nome/.test(nomeVar) ? v.nome : null;
    if (x) return x;
    faltando.push(t.variaveis[Number(n) - 1] || `{{${n}}}`);
    return m;
  });
  return { id: `meta:${t.id}`, grupo: "meta", titulo: t.nome, texto, sugerido: false, faltando };
}
