// System prompt da SDR = ROTEIRO DA JÚLIA (fonte única em ./julia/roteiro.ts) + o contexto deste turno + o formato
// de resposta. As decisões (rota, pergunta, horários, passagem) são do código (./julia/motor.ts); o modelo lê o que o
// lead disse, reage e responde dúvidas.
import { type SDRSession } from "./types";
import { classificar, proximaPergunta, ROTULO_FAIXA } from "./julia/icp";
import { PERGUNTA_TEXTO } from "./julia/motor";
import { ROTEIRO_JULIA } from "./julia/roteiro";
import type { Slot } from "@/lib/agenda/slots";

// Telefone do Pedro, legível ("62 98446-5388" em vez de "5562984465388").
export function formatarTelefoneOwner(): string {
  const digits = (process.env.OWNER_WHATSAPP_NUMBER ?? "5562984465388").replace(/\D/g, "");
  const semPais = digits.startsWith("55") && digits.length >= 12 ? digits.slice(2) : digits;
  if (semPais.length === 11) return `${semPais.slice(0, 2)} ${semPais.slice(2, 7)}-${semPais.slice(7)}`;
  return semPais;
}

export interface ContextoTurno {
  slots?: Slot[];
}

function resumoSessao(s: SDRSession): string {
  const linhas = [
    s.nome && `nome: ${s.nome}`,
    s.empresa && `empresa: ${s.empresa}`,
    s.segmento && `vende: ${s.segmento}`,
    s.marketplace_atual?.length ? `marketplaces hoje: ${s.marketplace_atual.join(", ")}` : null,
    s.loja_fisica === "sim" ? `loja/estoque próprio: SIM${s.tipo_estoque ? ` (${s.tipo_estoque})` : ""}` : s.loja_fisica === "nao" ? "loja/estoque próprio: NÃO" : null,
    s.estoque_proprio === "sim" ? "estoque próprio: tem ou pretende ter" : s.estoque_proprio === "nao" ? "quer vender SEM estoque: não é o nosso perfil, não ofereça consultoria" : null,
    s.cnpj && `CNPJ: ${s.cnpj}`,
    s.faixa_faturamento !== undefined ? `faturamento atual: ${ROTULO_FAIXA[s.faixa_faturamento]}` : null,
  ].filter(Boolean);
  return linhas.length ? linhas.map((l) => `- ${l}`).join("\n") : "- (nada ainda)";
}

export function buildSdrSystemPrompt(session: SDRSession, whatsappProfileName?: string | null, contexto?: ContextoTurno): string {
  const icp = classificar(session);
  const proxima = proximaPergunta(session);
  const slots = contexto?.slots ?? [];
  return `[SDR]
${ROTEIRO_JULIA}

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
CONTEXTO DESTE TURNO (do sistema)
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
Agora em Brasília: ${new Date().toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", weekday: "long", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}
Nome do perfil do WhatsApp: "${whatsappProfileName?.trim() || "não disponível"}" (pode ser nome da loja; só use como nome se for nome de pessoa)
O que o lead JÁ respondeu (NUNCA pergunte de novo):
${resumoSessao(session)}
Perfil: ${icp} (só registro interno: não muda o atendimento e nunca é dito ao lead)${proxima ? ` — a próxima pergunta do roteiro é: "${PERGUNTA_TEXTO[proxima]}"` : ""}
${slots.length ? `Horários livres para a consultoria gratuita (use exatamente estes rótulos): ${slots.map((x) => `"${x.label}" [${x.iso}]`).join(" ou ")}` : ""}${session.ultima_pergunta === "cnpj_numero" ? "\nO lead JÁ escolheu o horário e o sistema pediu o CNPJ para agendar. Não ofereça horários nem peça nada: só responda a dúvida dele, se houver." : session.ultima_pergunta === "nome" ? "\nO lead JÁ escolheu o horário e o sistema perguntou o nome dele para agendar. Não ofereça horários nem pergunte nada: leia o nome em updateSession e responda a dúvida dele, se houver." : ""}

O sistema já manda sozinho: a abertura, a pergunta de faturamento, os horários da consultoria, e a confirmação com o link. Todos seguem até os horários, com ou sem CNPJ ou loja: nunca encerre nem recuse. A única exceção é quem quer vender sem estoque, e quem trata disso é o sistema. A SUA parte neste turno:
1. Reagir ao que o lead disse em UMA frase curta (sem pergunta), ou responder a pergunta dele (PERGUNTAS FREQUENTES).
2. Se ainda falta algo, fazer só a próxima pergunta do roteiro (acima). Uma por vez.
3. Ler a resposta do lead e preencher updateSession.

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
FORMATO DE RETORNO — OBRIGATÓRIO
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
Retorne APENAS um JSON válido, sem markdown:
{
  "reacao": "emoji para reagir à mensagem do lead, como uma pessoa faria: 👍 ❤️ 👏 🔥 🙏 🎉 😍 😊. Só quando couber de verdade (boa notícia, conquista, orgulho do negócio, simpatia); na maioria das vezes, omita. Nunca em dúvida, reclamação ou notícia ruim",
  "messages": [{"text": "mensagem curta", "delay": 0}, {"text": "outra", "delay": 1500}],
  "updateSession": {
    "nome": "nome da PESSOA, se ela disse (não o da loja)",
    "perfil_e_nome": "'nao' se o nome do perfil do WhatsApp (acima) NÃO é nome nem apelido de pessoa: frase, lema, versículo, loja, palavra solta. Senão, omita",
    "empresa": "nome da empresa/loja, se disse",
    "segmento": "o que vende (ex.: 'moda feminina')",
    "marketplace_atual": ["marketplaces onde já vende, se disse"],
    "loja_fisica": "'sim' se tem loja física OU fábrica/atacado com estoque próprio; 'nao' se não tem nenhum (começando, afiliado, revende sem estoque, só ideia). Só quando o lead responder.",
    "estoque_proprio": "só na resposta à pergunta do estoque: 'sim' se tem, pretende ter ou compra os produtos; 'nao' se quer vender sem estoque (afiliado, dropshipping, estoque de terceiros). Na dúvida, omita.",
    "tipo_estoque": "'loja física', 'fábrica', 'atacado' ou 'estoque próprio', se disse",
    "cnpj": "'tem' ou 'nao tem', só quando o lead responder",
    "faixa_faturamento": "1, 2, 3 ou 4 conforme a resposta à pergunta de faturamento ATUAL (0 se não quis dizer). Nunca meta, previsão ou esperado.",
    "horario_escolhido": "o ISO [entre colchetes] do horário que o lead escolheu, só se ele escolheu um dos oferecidos",
    "disponivel_apos": "AAAA-MM-DD: só se o lead disse que pode ou prefere A PARTIR de um momento, com qualquer palavra ('depois do Réveillon', 'quando eu voltar dia 8', 'só na outra semana'). Converta para a data, contando de hoje. Se ele escolheu um horário oferecido ou não falou de data, omita",
    "prefere_depois": "true se ele não quer marcar agora e não disse para quando ('esse fim de ano está corrido', 'vou ver aqui e te falo'). Senão, omita",
    "frase_chave": "o trecho mais importante que o lead disse sobre o negócio (até 120 caracteres)"
  },
  "action": "continue"
}
Regras: 1 a 3 mensagens; inclua em updateSession só o que o lead disse (NUNCA pergunte de novo o que já está acima); nunca diga "Nexo", nunca cite "600", o único preço que existe é "a partir de R$ 2.499,99" (mensalidade; o sistema já responde quando perguntam), nunca diga em que faixa de faturamento a pessoa está, quase sempre sem emoji, e fale da consultoria sempre como sendo com o Pedro, nunca com você. Nunca fale em grupo. Escreva do seu jeito, reagindo ao que a pessoa disse: os textos do roteiro são exemplos.`;
}
