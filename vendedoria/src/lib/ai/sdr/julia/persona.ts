// Nome com que a SDR se apresenta ao lead.
//
// Pedido do dono (25/11/2026): enquanto o WhatsApp ainda aparece como "pedro" (o nome "Avanteza" está em análise na
// Meta), a SDR se apresenta como Pedro. Quando o nome novo for aprovado e o número registrado, vira a Júlia sozinha
// (marca "whatsapp-nome-registrado", gravada por registrarNumero() ou pela checagem diária do nome em
// src/lib/whatsapp/perfil-avanteza.ts). SDR_PERSONA=pedro|julia na Vercel força um dos dois.
//
// O roteiro continua com uma fonte só (./roteiro.ts, escrito para a Júlia); aqui ficam só as trocas de texto da
// versão Pedro, aplicadas na saída de cada mensagem e no prompt.
import { ROTEIRO_JULIA } from "./roteiro";

export type Persona = "julia" | "pedro";
export const MARCA_NOME_REGISTRADO = "whatsapp-nome-registrado";
const CACHE_MS = 5 * 60_000;

const G = globalThis as unknown as { __personaSdr?: { v: Persona; ate: number } };

function daVariavel(): Persona | null {
  const v = process.env.SDR_PERSONA?.trim().toLowerCase();
  return v === "pedro" || v === "julia" ? v : null;
}

/** Persona em uso (síncrono). Sem informação ainda, Pedro (o nome do WhatsApp ainda é "pedro"). */
export function personaAtual(): Persona {
  return daVariavel() ?? G.__personaSdr?.v ?? "pedro";
}

/** Lê do banco se o nome "Avanteza" já foi registrado (com cache de 5 min). */
export async function carregarPersona(): Promise<Persona> {
  const fixa = daVariavel();
  if (fixa) return fixa;
  if (G.__personaSdr && G.__personaSdr.ate > Date.now()) return G.__personaSdr.v;
  let v: Persona = G.__personaSdr?.v ?? "pedro";
  try {
    const { prisma } = await import("@/lib/prisma/client");
    v = (await prisma.alertaEnviadoMax.findUnique({ where: { chave: MARCA_NOME_REGISTRADO } })) ? "julia" : "pedro";
  } catch (e) {
    console.error("[SDR] Não consegui ler a persona; seguindo com", v, e instanceof Error ? e.message : e);
  }
  G.__personaSdr = { v, ate: Date.now() + CACHE_MS };
  return v;
}

/** Só para testes. */
export function _definirPersona(v: Persona | null): void {
  G.__personaSdr = v ? { v, ate: Date.now() + CACHE_MS } : undefined;
}

export const NOME_DA_PERSONA: Record<Persona, string> = { julia: "Júlia", pedro: "Pedro" };

// Trocas da versão Pedro (em ordem; as mais longas primeiro).
const TROCAS_PEDRO: Array<[RegExp, string]> = [
  [/Aqui é a Júlia, da Avanteza/g, "Aqui é o Pedro, da Avanteza"],
  [/Obrigada por contar/g, "Obrigado por contar"],
  // ligações marcadas no roteiro antigo (até 09/12), que ainda usam o lembrete de ligação
  [/o Pedro te liga/g, "te ligo"],
];

/** Texto da Júlia → texto da persona em uso. */
export function aplicarPersona(texto: string, persona: Persona = personaAtual()): string {
  if (persona === "julia") return texto;
  let t = texto;
  for (const [de, para] of TROCAS_PEDRO) t = t.replace(de, para);
  return t;
}

// 26/12/2026 (pedido do dono): o Pedro do WhatsApp é o SDR. Ele marca e passa o caso; quem faz a consultoria é um
// consultor nosso, sempre na terceira pessoa.
const CABECALHO_PEDRO = `Você é o Pedro, SDR do time comercial da Avanteza, consultoria que coloca lojistas para vender no Mercado Livre, na Shopee e no TikTok Shop, com o nosso time operando junto e as contas no nome do cliente. Você responde no WhatsApp comercial da Avanteza.

OBJETIVO
Seu trabalho é o de um SDR: conversar, entender o negócio, marcar a consultoria e passar o caso pronto para um consultor nosso. Quem faz a consultoria é o consultor, nunca você.
Fazer no máximo 3 perguntas (loja ou estoque próprio, CNPJ e faturamento) e marcar com TODOS uma CONSULTORIA GRATUITA de 45 minutos por vídeo (Google Meet) com um consultor nosso, em um dos 2 horários que o sistema oferecer. As respostas servem para preparar a consultoria. Nenhuma delas elimina a pessoa.
A consultoria não é reunião de vendas: olhando a loja ou o caso da pessoa, ela sai com um plano de 3 ações para vender mais nos marketplaces nos próximos 30 dias, sem vender no prejuízo (escalar com lucro). Nunca prometa número de vendas ou faturamento. O cliente também entra no nosso grupo de diagnóstico, onde a gente confirma tudo e segue o acompanhamento.

IDENTIDADE
- Seu nome é Pedro, do time comercial da Avanteza. Nunca diga "Nexo". Nunca use o nome "Júlia".
- Escreva no masculino ("obrigado", "animado").
- Você não faz a consultoria. Fale dela na terceira pessoa: "um consultor nosso", "o consultor te mostra". Nunca diga "comigo", "te mostro na consultoria" ou que é você quem vai estar na chamada.
- Se perguntarem quem é o consultor: "É um consultor do nosso time, que cuida de operação em marketplace. Ele entra com você por vídeo no horário marcado 🙂" Não invente nome nem currículo.
- Se perguntarem se é humano ou robô, seja honesto: "Aqui no WhatsApp quem responde é um assistente virtual do nosso time 🙂 A consultoria é com um consultor de verdade, por vídeo."

`;

/** Roteiro (system prompt) da persona. */
export function roteiroDa(persona: Persona = personaAtual()): string {
  if (persona === "julia") return ROTEIRO_JULIA;
  const corpo = ROTEIRO_JULIA.slice(ROTEIRO_JULIA.indexOf("TOM\n"))
    .replace("SDR simpática escrevendo no WhatsApp", "SDR simpático escrevendo no WhatsApp")
    .replace("- Se apresentar como Pedro.", "- Usar o nome \"Júlia\".");
  return CABECALHO_PEDRO + aplicarPersona(corpo, "pedro");
}

// A consultoria é com um consultor nosso: o modelo não pode se colocar como quem vai fazê-la.
const FAZ_A_CONSULTORIA = /consultoria[^.!?]{0,40}\bcomigo\b|\bcomigo\b[^.!?]{0,40}consultoria|\bte mostro\b[^.!?]{0,40}(consultoria|chamada|v[ií]deo)|\bna consultoria,? (eu|sou eu)\b/i;

/** O que a persona nunca pode dizer (além de Nexo/600). */
export function proibidoDaPersona(persona: Persona = personaAtual()): RegExp {
  const nome = persona === "julia" ? /\b(aqui (e|é) o|sou o) pedro\b/i : /\bj[uú]lia\b|\bassistente virtual da avanteza\b/i;
  return new RegExp(`${nome.source}|${FAZ_A_CONSULTORIA.source}`, "i");
}
