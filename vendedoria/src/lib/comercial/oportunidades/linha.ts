// Linha do tempo da oportunidade (28/12/2026, pedido do dono): feedbacks, conversa da IA no WhatsApp e mudanças de etapa
// numa lista só, da mais nova para a mais antiga. A conversa de cada dia vira um item (como um feedback), com as
// mensagens na ordem em que aconteceram. Regra pura: sem banco e sem rede.
import { PREFIXO_AUDIO } from "@/lib/whatsapp/audio-regras";

export interface MensagemLinha { id: string; deles: boolean; texto: string; em: string; audio?: boolean }
export type ItemLinha =
  | { tipo: "feedback"; id: string; em: string; rotulo: string; autor: string | null; texto: string; importante: boolean; sinal: string | null }
  | { tipo: "evento"; id: string; em: string; texto: string; detalhe: string | null }
  | { tipo: "conversa"; id: string; em: string; dia: string; mensagens: MensagemLinha[] };

export interface FontesDaLinha {
  feedbacks: Array<{ id: string; tipo: string; texto: string; intencao: string | null; importante: boolean; autorNome: string | null; autor: string | null; criadoEm: Date }>;
  notas: Array<{ id: string; content: string; autorNome: string | null; createdAt: Date }>;
  etapas: Array<{ etapa: string; entrou: string; origem: string; motivo: string | null }>;
  mensagens: MensagemLinha[];
}

const ROTULO: Record<string, string> = { NOTA: "Feedback", LIGACAO: "Ligação", WHATSAPP: "WhatsApp", EMAIL: "E-mail", REUNIAO: "Reunião" };
const diaBrt = (iso: string) => new Date(new Date(iso).getTime() - 3 * 3_600_000).toISOString().slice(0, 10);

/** Áudio transcrito vira texto com a marca `audio`; o resto passa como está. */
export function limparMensagem(m: MensagemLinha): MensagemLinha {
  return m.texto.startsWith(PREFIXO_AUDIO) ? { ...m, texto: m.texto.slice(PREFIXO_AUDIO.length), audio: true } : m;
}

export function montarLinha(f: FontesDaLinha): ItemLinha[] {
  const itens: ItemLinha[] = [];
  for (const x of f.feedbacks) {
    const em = x.criadoEm.toISOString();
    if (x.tipo === "SISTEMA") {
      const [texto, ...resto] = x.texto.split("\n");
      itens.push({ tipo: "evento", id: x.id, em, texto, detalhe: resto.join("\n").trim() || null });
    } else {
      itens.push({ tipo: "feedback", id: x.id, em, rotulo: ROTULO[x.tipo] ?? x.tipo, autor: x.autorNome ?? (x.autor === "vendedor-ia" ? "Vendedor IA" : null), texto: x.texto, importante: x.importante, sinal: x.intencao });
    }
  }
  for (const n of f.notas) itens.push({ tipo: "feedback", id: n.id, em: n.createdAt.toISOString(), rotulo: "Feedback", autor: n.autorNome, texto: n.content, importante: false, sinal: null });
  // Sincronização e reconstrução não são acontecimentos: só arrumam o banco.
  for (const e of f.etapas) {
    if (e.origem === "SINCRONIZACAO" || e.origem === "BACKFILL") continue;
    itens.push({ tipo: "evento", id: `etapa-${e.entrou}`, em: e.entrou, texto: `${e.origem === "CRIACAO" ? "Chegou em" : "Foi para"} ${e.etapa}`, detalhe: e.motivo && !/^Funil: movido para/.test(e.motivo) ? e.motivo : null });
  }
  const dias = new Map<string, MensagemLinha[]>();
  for (const m of [...f.mensagens].sort((a, b) => a.em.localeCompare(b.em))) {
    const d = diaBrt(m.em);
    (dias.get(d) ?? dias.set(d, []).get(d)!).push(limparMensagem(m));
  }
  for (const [dia, mensagens] of dias) itens.push({ tipo: "conversa", id: `conversa-${dia}`, em: mensagens[mensagens.length - 1].em, dia, mensagens });
  return itens.sort((a, b) => b.em.localeCompare(a.em));
}

/** Nome sem o " — qualificado pelo Vendedor IA" que as oportunidades antigas ganhavam. */
export const nomeLimpo = (nome: string) => nome.replace(/\s+[—–-]\s+qualificado pelo Vendedor IA\s*$/i, "").trim() || nome;
