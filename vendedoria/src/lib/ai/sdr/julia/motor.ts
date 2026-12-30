// Motor do roteiro da Júlia — funções PURAS (sem banco, sem rede): o agente (../agent.ts) faz a entrada/saída e
// aplica os efeitos. O modelo só ajuda a ler o que o lead disse e a escrever a reação/resposta de FAQ; quem decide
// rota, pergunta, horário, passagem e encerramento é o código.
import { rotuloSlot, type Slot } from "@/lib/agenda/slots";
import type { SDRSession, SDRLLMResponse } from "../types";
import { pareceNomeDePessoa } from "../handoff-gate";
import {
  ABERTURAS, PERGUNTA_CNPJ, PERGUNTA_ESTOQUE, TEXTOS_SEM_ESTOQUE, textoPrecoSemEstoque, PERGUNTA_FATURAMENTO, PERGUNTA_LOJA, PROIBIDO, REFORMULADAS, TEXTOS_ADIAR, FATURAMENTO_FUTURO, TEXTO_FATURAMENTO_DE_NOVO, TEXTO_TROCA_SEM_HORARIO, textoPresencaConfirmada,
  TEXTO_FOLLOWUP_2, TEXTO_PRESENCIAL, textoPresencialComHorarios, TEXTO_RECEBI_FOTO, TEXTO_RESPOSTA_AUTOMATICA,
  TEXTO_CNPJ_DEPOIS, TEXTO_CNPJ_INVALIDO, TEXTO_CNPJ_LEMBRETE, TEXTO_CNPJ_PORQUE, TEXTO_NOME_LEMBRETE, TEXTO_NOME_PORQUE, textoNomeRecebido, textoPedirCnpj, textoPedirNome,
  PRECO_INICIAL, perguntouPorcentagem, perguntouPreco, TEXTO_SEM_PORCENTAGEM, TEXTOS_PRECO, sem, textoFollowup1, textoFollowup1Pergunta, textoFollowup1Qualificado, textosConfirmacao, textosNovosHorarios, textosRetomarHorarios, textosQualificado,
  tipoDeAbertura, type Abertura,
} from "./roteiro";
import { classificar, cnpjAtivo, lerFaixa, lojaOuEstoque, proximaPergunta, simOuNao, type Icp, type Pergunta } from "./icp";
import { faltaEstoque, lerEstoque, vendeSemEstoque } from "./estoque";
import { lerNumeroCnpj } from "./cnpj-lead";
import { querAdiar } from "./preferencia";
import { lerNome, lerProduto, ehMidia, ehRespostaAutomatica, escolherSlot, extrairEmail, lerConfirmacao, pediuTrocarHorario } from "./sinais";

export type AcaoTurno =
  | "abertura" | "perguntar" | "oferecer_horarios" | "pedir_nome" | "pedir_cnpj" | "marcar_ligacao"
  | "sem_estoque" | "aguardar" | "silencio" | "auto_resposta_pausa" | "auto_resposta_parar";

export interface SaidaTurno {
  acao: AcaoTurno;
  mensagens: string[];
  sessao: SDRSession;
  icp: Icp;
  /** ISO do horário escolhido (acao = marcar_ligacao). */
  slotEscolhido?: string;
}

export const PERGUNTA_TEXTO: Record<Pergunta, string> = { loja: PERGUNTA_LOJA, estoque: PERGUNTA_ESTOQUE, cnpj: PERGUNTA_CNPJ, faturamento: PERGUNTA_FATURAMENTO };

/** Nome da pessoa: o que ela disse; senão o do perfil, quando é nome de pessoa. */
export function nomeDaPessoa(s: Pick<SDRSession, "nome" | "perfil_nao_e_nome">, perfil?: string | null): string | null {
  if (pareceNomeDePessoa(s.nome)) return s.nome.trim();
  return !s.perfil_nao_e_nome && pareceNomeDePessoa(perfil) ? String(perfil).trim() : null;
}

export function primeiroNome(s: Pick<SDRSession, "nome" | "perfil_nao_e_nome">, perfil?: string | null): string | null {
  const n = nomeDaPessoa(s, perfil) ?? "";
  const p = n.trim().split(/\s+/)[0];
  return p ? p.charAt(0).toUpperCase() + p.slice(1) : null;
}

/** Qual pergunta do roteiro este texto faz (para ler a resposta curta no próximo turno). */
export function perguntaDoTexto(t: string): Pergunta | "horario" | null {
  const x = sem(t);
  if (!x.includes("?") && !/1\) ate 20 mil/.test(x)) return null;
  if (/cnpj/.test(x)) return "cnpj";
  if (/fatura/.test(x)) return "faturamento";
  if (/pretende ter (o |os )?(estoque|produto)|ideia e comprar os produtos/.test(x)) return "estoque";
  if (/loja fisica|estoque proprio|fabrica|atacado|algum dos dois|loja ou estoque|em estoque|tem (uma )?loja/.test(x)) return "loja";
  if (/te ligar|horario|qual fica melhor|fica bom pra voce/.test(x)) return "horario";
  return null;
}

const LOJA_SIM = /(tenho|temos|tem|possuo|minha|nossa)\s+((uma|um|a|o|so|apenas|somente|pouco|ja)\s+)*(loja(?! (online|virtual|n[ao] (insta|shopee|mercado|internet|tik)))|fabrica|confeccao|atacado|distribuidora|estoque|ponto)|loja fisica|loja de rua|fabrica propria|estoque proprio|sou (fabricante|atacadista)|produzo|fabrico|confecciono/;
const LOJA_NAO = /(nao tenho|nao temos|nao tem|sem) (loja|estoque|fabrica)|(so|somente|apenas) (vendo |vendemos )?(online|pela internet|no instagram|no insta)|vendo so online|ainda e (uma )?ideia|so a ideia|ainda nao (tenho|comecei)|nenhum dos dois|nao tenho nenhum/;

/** Resposta de uma palavra à pergunta da loja: "Loja", "Física", "Fabricante". */
const LOJA_CURTA = /^((e |so |somente |uma |a )*)(loja( propria| de \w+)?|fisica|fabric\w+|confeccao|atacad\w+|distribuidora|estoque)[\s.!]*$/;
const COMECANDO = /comecando|(vou|quero|pretendo) comecar|do zero|nunca vendi/;

/** Lê loja/estoque da mensagem: explícito sempre; "sim"/"não" curto só se a pergunta foi essa. */
export function lerLojaEstoque(mensagem: string, perguntaAnterior?: string | null): { valor: boolean; tipo?: string } | null {
  const t = sem(mensagem).replace(/\bon[- ]line\b/g, "online");
  const estoque = lerEstoque(mensagem);
  if (estoque === "nao") return { valor: false };
  // "tenho estoque, porém não tenho loja": tem um dos dois
  if (/(?<!\bnao )(?<!\bnem )\b(tenho|temos|possuo) ((um|o|algum|pouco|meu|ja|bastante|so) )*estoque\b/.test(t)) return { valor: true, tipo: "estoque próprio" };
  if (LOJA_NAO.test(t)) return { valor: false };
  if (LOJA_SIM.test(t)) {
    const tipo = /fabrica|fabrico|produzo|confecc/.test(t) ? "fábrica" : /atacad|distribuidora/.test(t) ? "atacado" : /estoque/.test(t) ? "estoque próprio" : "loja física";
    return { valor: true, tipo };
  }
  if (perguntaAnterior === "loja") {
    // resposta ao 1º follow-up: 1) tenho loja ou estoque 2) vendo só online 3) estou começando
    const num = lerRespostaFollowup(mensagem);
    if (num !== null && t.trim().length <= 3) return { valor: num, ...(num ? { tipo: "loja ou estoque" } : {}) };
    const sn = simOuNao(mensagem);
    if (sn !== null) return { valor: sn, ...(sn ? { tipo: "loja ou estoque" } : {}) };
    if (LOJA_CURTA.test(t.trim())) return { valor: true, tipo: /fabric|confec/.test(t) ? "fábrica" : /atacad|distrib/.test(t) ? "atacado" : /estoque/.test(t) ? "estoque próprio" : "loja física" };
    // "Estou começando agora" responde a pergunta: ainda não tem loja (26/12: a IA perguntou a mesma coisa 3 vezes).
    if (COMECANDO.test(t)) return { valor: false };
  }
  return null;
}

const CNPJ_PARADO = /\b(re)?(organizando|regularizando|regularizar)\b|\b(resolvendo|reativando|reativar|abrindo|tirando|dando entrada|em andamento|em abertura|baixad[oa]|dei baixa|inativ[oa]|suspens[oa]|inapt[oa]|cancelad[oa]|irregular|encerrad[oa]|nao (esta|ta) ativo)\b/;

export function lerCnpj(mensagem: string, perguntaAnterior?: string | null): boolean | null {
  const t = sem(mensagem).replace(/\bc[pn]{1,2}j\b/g, "cnpj"); // o áudio às vezes sai "CPJ"
  const falaDoCnpj = perguntaAnterior === "cnpj" || /cnpj/.test(t);
  if (/(nao tenho|nao temos|nao tem|sem|ainda nao tenho|nao possuo) (o )?cnpj|cnpj (ainda )?nao\b(?! (e|na)\b)/.test(t)) return false;
  // "estou reorganizando meu CNPJ", "está baixado", "em andamento": respondeu, e hoje não está ativo (28/12: a IA perguntou de novo)
  if (falaDoCnpj && CNPJ_PARADO.test(t) && !leadFezPergunta(mensagem)) return false;
  if (falaDoCnpj && /\b(esta|ta|meu e|tenho|tem)( \w+)? ativo\b/.test(t) && !/nao (esta|ta) ativo/.test(t)) return true;
  if (/cnpj (eu )?(ja )?(tenho|temos)\b/.test(t)) return true;
  if (/(tenho|temos|tem|possuo) (um |meu |o )?cnpj|cnpj (ativo|sim)|\bmei\b|\bltda\b|\beireli\b/.test(t) || mensagem.replace(/\D/g, "").length === 14) return true;
  if (/\bvou (abrir|criar|fazer|tirar) (o |um |meu )?cnpj/.test(t)) return false;
  return perguntaAnterior === "cnpj" ? simOuNao(mensagem) : null;
}

/** Vai mandar o CNPJ já já ("vou pegar aqui", "um minuto") ou só concordou ("ok", "claro"): espera, não confirma sem ele. */
const VAI_MANDAR = /\b(ja (te )?(mando|passo|envio)|(vou|deixa eu|estou|to) (pegar|ver|procurar|buscar|mandar|enviar|pegando|procurando|vendo)|(um|1) (momento|minuto|minutinho|instante|segundo)|pera ?i|calma|aguarda|so um)/;
const SO_CONCORDOU = /^(ok|okay|sim|claro|certo|beleza|blz|ta|ta bom|ta certo|pode ser|perfeito|combinado|isso|com certeza|otimo|opa)$/;

/** Limpa a resposta curta para comparar com SO_CONCORDOU. */
const enxuto = (mensagem: string) => sem(mensagem).replace(/[!.,;🙂👍]+/gu, " ").replace(/\s+/g, " ").trim();

/** Com o horário já escolhido, o lead fala de outro: o ISO do outro oferecido, "outro_dia" (reoferecer) ou null (não falou de horário). */
function mudouHorario(s: SDRSession, mensagem: string, agora: Date): string | null {
  const t = enxuto(mensagem);
  // Só quando fala mesmo do horário: "te mando à noite" é sobre o CNPJ, não uma troca para o horário da noite.
  const falaDoHorario = /(\d ?(h|:)|\bas \d|horario|\bprimeiro\b|\bsegundo\b|\bo outro\b)/.test(t) && !/(mand|envi|pass[oa]|cnpj)/.test(t);
  const outro = falaDoHorario ? escolherSlot(mensagem, s.slots_oferecidos ?? [], agora) : null;
  if (outro && outro !== s.horario_escolhido) return outro;
  return !/cnpj/.test(t) && pediuTrocarHorario(mensagem) && /hor|dia|remarc|reagend|amanha|mais tarde|\d ?h\b/.test(t) ? "outro_dia" : null;
}

/** Horário escolhido: pede o que ainda falta para agendar (nome, depois CNPJ), uma vez cada; sem mais nada a pedir, marca. */
function agendar(s: SDRSession, iso: string, icp: Icp, perfil: string | null | undefined, agora: Date, depoisDoNome = false): SaidaTurno {
  const rotulo = rotuloSlot(new Date(iso), agora);
  const nome = primeiroNome(s, perfil);
  if (!nome && !s.nome_pedido_em) {
    return { acao: "pedir_nome", mensagens: textoPedirNome(rotulo), icp, sessao: { ...s, horario_escolhido: iso, nome_pedido_em: agora.toISOString(), ultima_pergunta: "nome" } };
  }
  if (cnpjAtivo(s) === true && !s.cnpj_numero && !s.cnpj_pedido_em) {
    return { acao: "pedir_cnpj", mensagens: textoPedirCnpj(nome, depoisDoNome ? null : rotulo), icp, sessao: { ...s, horario_escolhido: iso, cnpj_pedido_em: agora.toISOString(), ultima_pergunta: "cnpj_numero" } };
  }
  return { acao: "marcar_ligacao", mensagens: [], icp, slotEscolhido: iso, sessao: { ...s, horario_reuniao: iso, horario_escolhido: undefined, ultima_pergunta: undefined } };
}

/** Turno em que a IA espera o nome. O horário já foi escolhido: sem o nome, segue o agendamento do mesmo jeito. */
function turnoNome(s: SDRSession, mensagem: string, icp: Icp, respostas: string[], perfil: string | null | undefined, agora: Date): SaidaTurno | null {
  const seguir = (iso = s.horario_escolhido!) => agendar(s, iso, icp, perfil, agora, iso === s.horario_escolhido);
  const esperar = (msgs: string[], insistiu = s.nome_insistiu): SaidaTurno => ({ acao: "pedir_nome", mensagens: msgs, icp, sessao: { ...s, nome_pedido_em: agora.toISOString(), nome_insistiu: insistiu, ultima_pergunta: "nome" } });
  if (primeiroNome(s, perfil)) return seguir();
  const outro = mudouHorario(s, mensagem, agora);
  if (outro) return outro === "outro_dia" ? null : seguir(outro);
  if (SO_CONCORDOU.test(enxuto(mensagem))) return esperar([]);
  if (leadFezPergunta(mensagem) && !s.nome_insistiu) {
    const sobreNome = /nome|pra que|para que|por ?que|precisa|golpe/.test(sem(mensagem));
    return esperar(!sobreNome && respostas.length ? [...respostas, TEXTO_NOME_LEMBRETE] : [TEXTO_NOME_PORQUE], true);
  }
  return seguir();
}

/** Turno em que a IA espera o número do CNPJ. O horário já foi escolhido: qualquer saída que não seja esperar, confirma. */
function turnoCnpj(s: SDRSession, mensagem: string, icp: Icp, respostas: string[], agora: Date): SaidaTurno | null {
  const lido = lerNumeroCnpj(mensagem);
  const t = enxuto(mensagem);
  const marcar = (iso: string): SaidaTurno => ({ acao: "marcar_ligacao", mensagens: [], sessao: { ...s, horario_reuniao: iso, horario_escolhido: undefined, ultima_pergunta: undefined }, icp, slotEscolhido: iso });
  const esperar = (msgs: string[], insistiu = s.cnpj_insistiu): SaidaTurno => ({ acao: "pedir_cnpj", mensagens: msgs, sessao: { ...s, cnpj_pedido_em: agora.toISOString(), cnpj_insistiu: insistiu, ultima_pergunta: "cnpj_numero" }, icp });
  if (lido && lido !== "invalido") return marcar(s.horario_escolhido!);
  if (lido === "invalido") return s.cnpj_insistiu ? marcar(s.horario_escolhido!) : esperar([TEXTO_CNPJ_INVALIDO], true);
  // Mudou de ideia sobre o horário: outro dos oferecidos já confirma; "outro dia/horário" volta a oferecer.
  const outro = mudouHorario(s, mensagem, agora);
  if (outro) return outro === "outro_dia" ? null : marcar(outro);
  if (VAI_MANDAR.test(t) && !/\bnao\b/.test(t)) return esperar(["Combinado, fico no aguardo 🙂"]);
  if (SO_CONCORDOU.test(t)) return esperar([]);
  if (leadFezPergunta(mensagem)) {
    const sobreCnpj = /cnpj|pra que|para que|por ?que|precisa|necessario|seguro|golpe/.test(t);
    if (!sobreCnpj && respostas.length) return esperar([...respostas, TEXTO_CNPJ_LEMBRETE]);
    if (!s.cnpj_insistiu) return esperar([TEXTO_CNPJ_PORQUE], true);
  }
  return marcar(s.horario_escolhido!);
}

/** Abertura (1ª mensagem do lead): texto fixo pela opção do anúncio. */
export function turnoAbertura(sessao: SDRSession, mensagem: string): SaidaTurno {
  const abertura: Abertura = tipoDeAbertura(mensagem);
  const s: SDRSession = { ...sessao, abertura, etapa: "descoberta", status: "em_qualificacao" };
  if (abertura === "tenho_fabrica") { s.loja_fisica = "sim"; s.tem_loja_fisica = true; s.tipo_estoque ||= "confecção ou atacado"; }
  if (abertura === "tenho_loja") { s.loja_fisica = "sim"; s.tem_loja_fisica = true; s.tipo_estoque ||= "loja física"; }
  if (lerEstoque(mensagem) === "nao" || lerEstoque(mensagem) === "duvida") s.estoque_proprio = "duvida"; // a abertura sai igual; a pergunta do estoque vem depois
  s.ultima_pergunta = abertura === "comecando" || abertura === "outra" ? "loja" : undefined;
  return { acao: "abertura", mensagens: [...ABERTURAS[abertura]], sessao: s, icp: classificar(s) };
}

/** Valor em dinheiro que não seja o case permitido (Lumière: "R$ 1 milhão de faturamento"). Só sai o preço inicial do roteiro. */
export function citaPreco(t: string): boolean {
  const semCase = t.replace(/R\$\s?1 milh[aã]o de faturamento/gi, "").replaceAll(PRECO_INICIAL, "");
  return /R\$\s?\d|\d[\d.,]*\s?(reais|mil reais)\b|\bpor m[eê]s\b.*\d|\bmensalidade\b.*\d/i.test(semCase);
}

/**
 * O modelo anunciando uma rota — que só o código decide e escreve: passagem para o Pedro / ligação combinada, ou
 * desqualificação. Caso Ozias (31/10): "não faz sentido te passar pro especialista — falta capital" para quem respondeu
 * tudo. Casos Eloisa/Daniela (17/11): "vou te conectar com o Pedro… salva o contato dele" sem passagem nenhuma — o lead
 * ficava esperando uma ligação que o Pedro não sabia que existia.
 */
const ANUNCIA_ROTA = /(vou te (conectar|passar|encaminhar)|te (conectar|passar|encaminhar) (com|pro|pra|para)\b|ja passei (o )?(seu|teu) contato|salv[ae]r? o contato|contato dele|(pedro|ele|especialista|fundador|consultor( nosso)?) (vai|ira) te (ligar|chamar)|(pedro|ele|consultor( nosso)?) te (liga|chama)\b|ficou (combinado|agendado|marcado)|deixar agendado|nao faz sentido|nao e (o|um bom) momento|falta (um )?minimo|falta de (capital|experiencia))/;
export function anunciaRota(t: string): boolean {
  return ANUNCIA_ROTA.test(sem(t));
}

/** Pedido de foto dos produtos: o dono tirou do roteiro em 27/12/2026. */
const PEDE_FOTO = /\b(mand[ae]r?|envi[ae]r?|pass[ae]r?|mostr[ae]r?|tem|teria)\b[^.!?\n]*\b(fotos?|imagens?|imagem)\b/i;

/** Encerrar a conversa ("sem pressa, é só me chamar") ou falar da classificação interna ("fica na faixa 1"). */
const SOLTA_O_LEAD = /\bsem pressa\b|\b(e so|so|pode) (me )?(chamar|chama)\b|\bfico (a|no) (disposicao|aguardo)\b|\bfaixa \d/;

/** Mensagens do modelo que podem sair: sem Nexo/600, sem pedir foto, sem pergunta de faturamento futuro, sem anunciar rota, no máximo 3. */
export function limparMensagensDoModelo(msgs: Array<{ text: string }> | undefined): string[] {
  return (msgs ?? [])
    .map((m) => String(m?.text ?? "").replace(/\*\*/g, "").trim())
    .filter((t) => !/^[1-4]\s?\)/.test(t)) // pedaço solto da lista de faturamento, que só o código manda
    .filter((t) => t && !PROIBIDO.test(t) && !FATURAMENTO_FUTURO.test(t) && !citaPreco(t) && !anunciaRota(t) && !PEDE_FOTO.test(t) && !SOLTA_O_LEAD.test(sem(t)))
    .slice(0, 3);
}

/** O convite da consultoria é do código: o modelo escrevendo junto fazia o lead receber o mesmo texto duas vezes. */
const CONVITE = /45 minutos|3 a[cç][oõ]es|consultoria gratuita|pelo que voc[eê] me contou/i;

const DUAS_OPCOES = /\bou (voce |vcs? |ja |e |so |ainda )*(vende|revende|esta|vai|compra|online|comecando)/;

/** Tira as frases de pergunta e deixa o resto do texto. */
const semPergunta = (t: string) => (t.includes("?") ? (t.match(/[^.!?\n]+[.!?]*(?:\s*\p{Emoji_Presentation})?/gu) ?? []).filter((f) => !f.includes("?")).join("").trim() : t);

const PERGUNTOU = /\?|\bexplica\w*\b|\bcomo assim\b|\bn[aã]o entendi\b|\b(saber|entender) (mais|melhor)\b|^(quanto|como|qual|quais|quem|onde|quando|por ?que|voces|vc|você|e se|tem como|da pra|dá pra)\b/i;
export function leadFezPergunta(mensagem: string): boolean {
  return PERGUNTOU.test(mensagem.trim()) || perguntouPreco(mensagem);
}

/** Quer vender sem estoque: explica uma vez, sem oferecer horário. Se voltar a escrever, só responde o que ela perguntar. */
function turnoSemEstoque(s: SDRSession, mensagem: string, llm: SDRLLMResponse | null, jaEraFora: boolean): SaidaTurno {
  const sessao: SDRSession = { ...s, status: "fora", etapa: "fora_sem_estoque", icp: "FORA", ultima_pergunta: undefined, horario_escolhido: undefined, slots_oferecidos: [] };
  const mensagens = !jaEraFora ? [...TEXTOS_SEM_ESTOQUE]
    : !leadFezPergunta(mensagem) ? []
    : perguntouPreco(mensagem) ? [textoPrecoSemEstoque()]
    : limparMensagensDoModelo(llm?.messages).filter((t) => !/consultoria|hor[aá]rio/i.test(t)).map(semPergunta).filter(Boolean).slice(0, 2);
  return { acao: "sem_estoque", mensagens, sessao, icp: "FORA" };
}

/**
 * Turno normal (depois da abertura, antes da passagem). Aplica primeiro o que o código lê da mensagem, depois o que
 * o modelo leu, decide a rota e monta as mensagens. `llm` pode ser null (modelo fora do ar): o roteiro segue com os
 * textos fixos.
 */
export function turnoJulia(e: {
  sessao: SDRSession;
  mensagem: string;
  llm: SDRLLMResponse | null;
  slotsLivres: Slot[];
  agora?: Date;
  nomePerfil?: string | null;
  /** O lead acabou de dizer quando pode ou não pode (os horários livres já vêm de acordo). */
  mudouData?: boolean;
  /** O dia ou período que ele pediu não tem vaga: os horários são os mais próximos. */
  semVaga?: boolean;
  /** Como ele disse a data ("depois do Réveillon"), para a IA responder com as palavras dele. */
  quando?: string;
}): SaidaTurno {
  const agora = e.agora ?? new Date();
  const s: SDRSession = { ...e.sessao };
  const perguntaAnterior = s.ultima_pergunta ?? null;
  const up = (e.llm?.updateSession ?? {}) as Partial<SDRSession> & { horario_escolhido?: string; faixa_faturamento?: number; perfil_e_nome?: string; prefere_depois?: unknown };

  // 1) O que o modelo leu (campos descritivos) — só preenche o que ainda está vazio, menos loja/CNPJ/faixa (abaixo).
  if (up.perfil_e_nome === "nao") s.perfil_nao_e_nome = true;
  if (!pareceNomeDePessoa(s.nome)) {
    const dito = lerNome(e.mensagem, perguntaAnterior === "nome");
    // o modelo às vezes devolve o próprio perfil como "nome": só vale se o perfil for mesmo nome de pessoa
    const doPerfil = s.perfil_nao_e_nome && sem(up.nome ?? "").trim() === sem(e.nomePerfil ?? "").trim();
    const doModelo = up.nome && !doPerfil && pareceNomeDePessoa(up.nome) ? up.nome.trim() : null;
    // resposta solta ("Carlos da Silva aqui"): se o modelo achou o nome dentro dela, vale o recorte dele
    if (doModelo && (!dito || sem(e.mensagem).includes(sem(doModelo)))) s.nome = doModelo;
    else if (dito) s.nome = dito;
  }
  for (const k of ["empresa", "segmento", "frase_chave", "tipo_estoque"] as const) {
    const v = up[k];
    if (typeof v === "string" && v.trim()) (s[k] as string) = v.trim().slice(0, 200);
  }
  if (!s.segmento?.trim()) s.segmento = lerProduto(e.mensagem) ?? s.segmento;
  if (Array.isArray(up.marketplace_atual) && up.marketplace_atual.length) s.marketplace_atual = Array.from(new Set([...(s.marketplace_atual ?? []), ...up.marketplace_atual.filter((x) => typeof x === "string")]));
  if (Array.isArray(up.objecoes_mencionadas) && up.objecoes_mencionadas.length) s.objecoes_mencionadas = Array.from(new Set([...(s.objecoes_mencionadas ?? []), ...up.objecoes_mencionadas.filter((x) => typeof x === "string")]));

  // 2) Loja/estoque e CNPJ: o código lê primeiro; o modelo só completa quando o código não soube.
  const loja = lerLojaEstoque(e.mensagem, perguntaAnterior);
  // "não" solto não apaga o que ele já disse ("confecciono"); só um "não tenho loja" com todas as letras
  const soNao = loja?.valor === false && s.loja_fisica === "sim" && !LOJA_NAO.test(sem(e.mensagem));
  if (soNao) { /* fica como estava */ }
  else if (loja) { s.loja_fisica = loja.valor ? "sim" : "nao"; s.tem_loja_fisica = loja.valor; if (loja.tipo && !s.tipo_estoque) s.tipo_estoque = loja.tipo; }
  else if (lojaOuEstoque(s) === null && (up.loja_fisica === "sim" || up.loja_fisica === "nao")) { s.loja_fisica = up.loja_fisica; s.tem_loja_fisica = up.loja_fisica === "sim"; }
  // Estoque: quem quer vender sem ele não recebe horário (dono, 29/12). Quem já disse ter loja ou estoque ouve a pergunta antes.
  const jaEraFora = vendeSemEstoque(s);
  const estoque = lerEstoque(e.mensagem, perguntaAnterior, s.pergunta_repetida ?? 0)
    ?? (perguntaAnterior === "estoque" && (up.estoque_proprio === "sim" || up.estoque_proprio === "nao") ? up.estoque_proprio : null);
  const tinhaLoja = e.sessao.loja_fisica === "sim" && perguntaAnterior !== "estoque";
  if (estoque === "nao" && tinhaLoja) { s.estoque_proprio = "duvida"; s.loja_fisica = "sim"; s.tem_loja_fisica = true; }
  else if (estoque === "duvida") { if (!jaEraFora) s.estoque_proprio = "duvida"; }
  else if (estoque) s.estoque_proprio = estoque;
  const cnpj = lerCnpj(e.mensagem, perguntaAnterior === "estoque" ? null : perguntaAnterior);
  if (cnpj !== null) s.cnpj = cnpj ? "tem" : "nao tem";
  else if (cnpjAtivo(s) === null && typeof up.cnpj === "string" && up.cnpj.trim()) {
    s.cnpj = up.cnpj.trim();
    if (cnpjAtivo(s) === null && perguntaAnterior === "cnpj" && !leadFezPergunta(e.mensagem)) s.cnpj = "nao tem"; // respondeu, mas não confirmou que está ativo
  }

  const numero = lerNumeroCnpj(e.mensagem);
  if (numero && numero !== "invalido" && !s.cnpj_numero) { s.cnpj_numero = numero; s.cnpj = "tem"; }

  if (vendeSemEstoque(s)) return turnoSemEstoque(s, e.mensagem, e.llm, jaEraFora);

  // A pergunta de faturamento é do código: se o modelo a repete, some (senão tira o lugar da resposta ao lead).
  let doModelo = limparMensagensDoModelo(e.llm?.messages).filter((t) => perguntaDoTexto(t) !== "faturamento");
  // Preço: o texto é do código, na 1ª e na 2ª vez que o lead pergunta (depois, o modelo responde com o mesmo valor).
  if (perguntouPreco(e.mensagem) && (s.preco_dito ?? 0) < TEXTOS_PRECO.length) {
    doModelo = [(perguntouPorcentagem(e.mensagem) ? TEXTO_SEM_PORCENTAGEM : "") + TEXTOS_PRECO[s.preco_dito ?? 0]];
    s.preco_dito = (s.preco_dito ?? 0) + 1;
  }

  // 3) Faturamento ATUAL: só como resposta à pergunta (nunca meta/esperado).
  // (só quando a ÚLTIMA pergunta foi a de faturamento: "às 18h30" na escolha do horário não é faturamento)
  if (perguntaAnterior === "faturamento") {
    const f = lerFaixa(e.mensagem);
    if (f !== null) { s.faixa_faturamento = f; s.faturamento_total = e.mensagem.trim().slice(0, 120); }
    else if (typeof up.faixa_faturamento === "number" && up.faixa_faturamento >= 0 && up.faixa_faturamento <= 4) {
      s.faixa_faturamento = up.faixa_faturamento as SDRSession["faixa_faturamento"];
      s.faturamento_total = e.mensagem.trim().slice(0, 120);
    } else if (leadFezPergunta(e.mensagem) && doModelo.length && !s.faturamento_insistiu) {
      // perguntou outra coisa ("vc é de onde?"): responde primeiro e volta ao faturamento, uma vez
      return { acao: "perguntar", mensagens: [...doModelo.slice(0, 2), TEXTO_FATURAMENTO_DE_NOVO], sessao: { ...s, faturamento_insistiu: true, ultima_pergunta: "faturamento", status: "em_qualificacao" }, icp: classificar(s) };
    } else {
      s.faixa_faturamento = 0; // respondeu outra coisa: segue sem insistir
    }
  }

  const icp = classificar(s);
  s.icp = icp;
  const nome = primeiroNome(s, e.nomePerfil);
  const reacao = doModelo.filter((t) => !t.includes("?")).slice(0, 1);
  const respostaAPergunta = leadFezPergunta(e.mensagem) ? doModelo.slice(0, 2) : [];

  // Loja e CNPJ respondidos (sim ou não): o roteiro é o mesmo para todos — faturamento e depois os horários. O perfil
  // não encerra a conversa (regra do dono, 26/12); só quem bate o ICP ganha a marca de qualificado.
  if (lojaOuEstoque(s) !== null && cnpjAtivo(s) !== null && !faltaEstoque(s)) {
    const naAgenda = perguntaAnterior === "horario" || perguntaAnterior === "cnpj_numero" || perguntaAnterior === "nome";
    // Prefere marcar depois: nunca confirma por cima nem insiste no horário (28/12). Disse a data? Oferece depois dela.
    // (o modelo ajuda quando o jeito de falar é novo: "esse fim de ano tá corrido")
    const modeloDizQueAdia = perguntaAnterior === "horario" && String(up.prefere_depois) === "true" && !up.horario_escolhido && !leadFezPergunta(e.mensagem);
    const adia = naAgenda && (querAdiar(e.mensagem, agora, perguntaAnterior === "horario") || modeloDizQueAdia) && !escolherSlot(e.mensagem, s.slots_oferecidos ?? [], agora);
    if (adia && !e.mudouData) {
      const vez = s.adiou ?? 0;
      const texto = TEXTOS_ADIAR[vez];
      return { acao: "aguardar", mensagens: [...respostaAPergunta.filter((t) => !t.includes("?")).slice(0, 1), ...(texto ? [texto] : [])], sessao: { ...s, horario_escolhido: undefined, adiou: vez + 1, ultima_pergunta: "horario" }, icp };
    }
    if (naAgenda) s.adiou = adia ? 1 : undefined;
    if ((perguntaAnterior === "cnpj_numero" || perguntaAnterior === "nome") && s.horario_escolhido && !e.mudouData) {
      const t = perguntaAnterior === "nome" ? turnoNome(s, e.mensagem, icp, respostaAPergunta, e.nomePerfil, agora) : turnoCnpj(s, e.mensagem, icp, respostaAPergunta, agora);
      if (t) return t;
    }
    s.horario_escolhido = undefined; // quer outro horário: oferece de novo (o CNPJ não é pedido outra vez)
    const oferecidos = s.slots_oferecidos ?? [];
    let escolhido = e.mudouData ? null : escolherSlot(e.mensagem, oferecidos, agora);
    if (!e.mudouData && !escolhido && up.horario_escolhido && oferecidos.includes(up.horario_escolhido)) escolhido = up.horario_escolhido;
    if (escolhido && perguntaAnterior === "horario") return agendar(s, escolhido, icp, e.nomePerfil, agora);
    if (proximaPergunta(s) === "faturamento") {
      return { acao: "perguntar", mensagens: [...(respostaAPergunta.length ? respostaAPergunta : reacao), PERGUNTA_FATURAMENTO].slice(-3), sessao: { ...s, faturamento_perguntado: true, ultima_pergunta: "faturamento", status: "em_qualificacao" }, icp };
    }
    const [a, b] = e.slotsLivres;
    if (!a) {
      // agenda sem horário livre nos próximos 14 dias: o Pedro combina direto
      return { acao: "marcar_ligacao", mensagens: [], sessao: { ...s, ultima_pergunta: undefined }, icp };
    }
    // O modelo às vezes também lista os horários: só o código oferece, para não sair a mesma oferta duas vezes.
    const semHorario = (t: string) => !/hor[aá]rio|\b\d{1,2}\s?h(\d{2})?\b|\b\d{1,2}:\d{2}\b/i.test(t);
    const jaEscolhera = perguntaAnterior === "cnpj_numero" || perguntaAnterior === "nome";
    const quisTrocar = jaEscolhera || e.mudouData || pediuTrocarHorario(e.mensagem);
    const presencial = /presencial|pessoalmente|ao vivo/.test(sem(e.mensagem));
    // Já ofereceu e o lead falou de outra coisa: responde e lembra os horários com outro texto; na 4ª vez, só responde.
    const vez = perguntaAnterior === "horario" && !quisTrocar ? s.horario_lembrado ?? 0 : 0;
    s.horario_lembrado = perguntaAnterior === "horario" && !quisTrocar ? vez + 1 : 0;
    const semConvite = (t: string) => respostaAPergunta.length > 0 || !CONVITE.test(t);
    const msgs = perguntaAnterior === "horario" || jaEscolhera
      ? [...(presencial ? [TEXTO_PRESENCIAL] : (respostaAPergunta.length ? respostaAPergunta : quisTrocar ? [] : reacao).filter((t) => semHorario(t) && semConvite(t))),
        ...(quisTrocar ? textosNovosHorarios(a.label, b?.label ?? null, e.semVaga, e.quando) : textosRetomarHorarios(a.label, b?.label ?? null, vez, oferecidos.join() === [a.iso, ...(b ? [b.iso] : [])].join()))]
      : [...respostaAPergunta.filter((t) => semHorario(t) && !CONVITE.test(t) && !t.includes("?")).slice(0, 1), ...textosQualificado(nome, a.label, b?.label ?? null, lojaOuEstoque(s) === true)];
    return {
      acao: "oferecer_horarios", mensagens: msgs.slice(-3),
      sessao: { ...s, slots_oferecidos: [a.iso, ...(b ? [b.iso] : [])], ultima_pergunta: "horario", ...(icp === "QUALIFICADO" ? { status: "qualificado" as const, qualificado_em: s.qualificado_em ?? agora.toISOString() } : { status: "em_qualificacao" as const }) },
      icp,
    };
  }

  // Falta loja ou CNPJ: o modelo reage/responde; a próxima pergunta é a do roteiro (nunca uma já respondida).
  const proxima = proximaPergunta(s) ?? "loja";
  const vezes = perguntaAnterior === proxima ? s.pergunta_repetida ?? 0 : 0;
  const respondida = (t: string) => {
    const q = perguntaDoTexto(t);
    return (q === "loja" && lojaOuEstoque(s) !== null) || (q === "estoque" && !faltaEstoque(s)) || (q === "cnpj" && cnpjAtivo(s) !== null) || (q === "faturamento" && s.faturamento_perguntado);
  };
  // uma pergunta por vez: a de outro assunto sai, o resto da frase fica. "Tem loja ou vende só online?" também sai: o
  // "não" da resposta ficaria sem sentido, e a do roteiro é de sim ou não
  let msgs = doModelo.map((t) => { const q = perguntaDoTexto(t); return q && (q !== proxima || DUAS_OPCOES.test(sem(t))) ? semPergunta(t) : t; }).filter((t) => t && !respondida(t));
  const temPergunta = msgs.some((t) => perguntaDoTexto(t) === proxima);
  if (!temPergunta) {
    // tira perguntas fora do roteiro e põe a do roteiro no fim
    msgs = msgs.map(semPergunta).filter(Boolean).slice(0, 2);
    // a mesma pergunta de novo: com outras palavras; quem revende ouve direto se tem estoque
    const outras = REFORMULADAS[proxima] ?? [];
    const revende = proxima === "loja" && /\brevend|\bcompro\b/.test(sem(e.mensagem));
    msgs.push(revende ? outras[1] : [PERGUNTA_TEXTO[proxima], ...outras][vezes] ?? PERGUNTA_TEXTO[proxima]);
  }
  return { acao: "perguntar", mensagens: msgs.slice(-3), sessao: { ...s, ultima_pergunta: proxima, pergunta_repetida: vezes + 1, status: "em_qualificacao", etapa: "qualificacao" }, icp };
}

/** Pré-turno: resposta automática (não responde e pausa; na 2ª depois da retomada, para). null = segue normal. */
export function turnoRespostaAutomatica(sessao: SDRSession, mensagem: string, anteriorDoLead: string | null, agora: Date = new Date()): SaidaTurno | null {
  if (!ehRespostaAutomatica(mensagem, anteriorDoLead)) return null;
  const icp = classificar(sessao);
  if (sessao.auto_resposta?.retomada_em) return { acao: "auto_resposta_parar", mensagens: [], sessao: { ...sessao, status: "fora", etapa: "perdido_resposta_automatica" }, icp };
  if (sessao.auto_resposta) return { acao: "silencio", mensagens: [], sessao, icp };
  return { acao: "auto_resposta_pausa", mensagens: [], sessao: { ...sessao, auto_resposta: { detectada_em: agora.toISOString() } }, icp };
}

export type AcaoPosPassagem = "silencio" | "recebi_foto" | "oferecer_novos_horarios" | "remarcar" | "convite_email" | "cnpj_depois" | "nome_depois" | "confirmou" | "trocar_sem_horario" | "avisar_sem_estoque";

/**
 * Depois da passagem a conversa é do Pedro e a IA fica em silêncio, com exceções: foto (uma vez), e-mail (convite), CNPJ,
 * a resposta ao pedido de confirmação (1/2), troca de horário e o nome, se ela perguntou. `faleiDepois`: já saiu outra
 * mensagem nossa depois do pedido de confirmação. `pediuData`/`quando`: disse quando pode; os horários já vêm de acordo.
 */
export function turnoPosPassagem(e: { sessao: SDRSession; mensagem: string; slotsLivres: Slot[]; agora?: Date; faleiDepois?: boolean; pedroNaConversa?: boolean; pediuData?: boolean; quando?: string; semVaga?: boolean }): { acao: AcaoPosPassagem; mensagens: string[]; sessao: SDRSession; slotEscolhido?: string; email?: string } {
  const s = { ...e.sessao };
  const email = extrairEmail(e.mensagem);
  if (email && s.reuniao_evento_id && s.email_convite !== email) return { acao: "convite_email", mensagens: [], sessao: { ...s, email_convite: email }, email };
  const cnpj = s.cnpj_numero ? null : lerNumeroCnpj(e.mensagem);
  if (cnpj && cnpj !== "invalido") return { acao: "cnpj_depois", mensagens: [TEXTO_CNPJ_DEPOIS], sessao: { ...s, cnpj_numero: cnpj, cnpj: "tem" } };
  // O Pedro está falando com ele: a troca é com o Pedro. A IA só anota o "1" ou "2" da confirmação e avisa (30/12).
  if (e.pedroNaConversa) {
    const r = s.confirmacao_pedida_em && s.etapa === "ligacao_marcada" && /^\s*[12]\s*$/.test(e.mensagem) ? lerConfirmacao(e.mensagem, true) : null;
    if (r === "trocar") return { acao: "trocar_sem_horario", mensagens: [], sessao: { ...s, confirmacao_pedida_em: undefined } };
    if (r !== "confirmou") return { acao: "silencio", mensagens: [], sessao: s };
  }
  if (s.etapa === "remarcando") {
    const escolhido = escolherSlot(e.mensagem, s.slots_oferecidos ?? [], e.agora);
    if (escolhido) return { acao: "remarcar", mensagens: [], sessao: { ...s, horario_reuniao: escolhido, etapa: "ligacao_marcada" }, slotEscolhido: escolhido };
  }
  const resposta = s.confirmacao_pedida_em && s.etapa === "ligacao_marcada" ? lerConfirmacao(e.mensagem, e.faleiDepois) : null;
  if (resposta === "confirmou" && s.horario_reuniao) {
    const agora = e.agora ?? new Date();
    return { acao: "confirmou", mensagens: [textoPresencaConfirmada(rotuloSlot(new Date(s.horario_reuniao), agora))], sessao: { ...s, confirmacao_pedida_em: undefined, presenca_confirmada_em: agora.toISOString() } };
  }
  if (resposta === "trocar" || pediuTrocarHorario(e.mensagem) || (s.etapa === "remarcando" && e.pediuData)) {
    const atual = s.horario_reuniao;
    const livres = e.slotsLivres.filter((x) => x.iso !== atual).slice(0, 2);
    if (livres.length) {
      return { acao: "oferecer_novos_horarios", mensagens: textosNovosHorarios(livres[0].label, livres[1]?.label ?? null, e.semVaga, e.quando), sessao: { ...s, etapa: "remarcando", slots_oferecidos: livres.map((x) => x.iso), confirmacao_pedida_em: undefined, presenca_confirmada_em: undefined } };
    }
    if (resposta === "trocar") return { acao: "trocar_sem_horario", mensagens: [TEXTO_TROCA_SEM_HORARIO], sessao: { ...s, confirmacao_pedida_em: undefined } };
  }
  if (s.ultima_pergunta === "nome" && !pareceNomeDePessoa(s.nome)) {
    const nome = lerNome(e.mensagem, true);
    if (nome) return { acao: "nome_depois", mensagens: [textoNomeRecebido(nome.split(" ")[0])], sessao: { ...s, nome, ultima_pergunta: undefined } };
  }
  if (ehMidia(e.mensagem) && !s.foto_respondida) return { acao: "recebi_foto", mensagens: [TEXTO_RECEBI_FOTO], sessao: { ...s, foto_respondida: true } };
  // Só depois de marcar contou que quer vender sem estoque: o Pedro decide se mantém a consultoria.
  if (!vendeSemEstoque(s) && lerEstoque(e.mensagem) === "nao") return { acao: "avisar_sem_estoque", mensagens: [], sessao: { ...s, estoque_proprio: "nao" } };
  return { acao: "silencio", mensagens: [], sessao: s };
}

export interface PlanoFollowup {
  /** pular = não manda nada e encerra a sequência; perder = não manda nada e vai para Perdido (24 h sem resposta à 3ª tentativa). */
  acao: "pular" | "enviar" | "perder";
  texto?: string;
  /** Depois de mandar, move para Perdido com este motivo. */
  perdido?: string;
  /** Encerra a sequência depois deste envio. */
  encerrar: boolean;
  sessao: SDRSession;
}

export const MOTIVO_SEM_RESPOSTA = "Sem resposta";
export const MOTIVO_RESPOSTA_AUTOMATICA = "Resposta automática";

/**
 * Follow-up do roteiro: 1º (dia seguinte) e 2º (3º dia). Funil único (09/12): o 2º NÃO encerra na hora — o lead fica
 * em "3ª tentativa" e, 24 h depois sem resposta, o passo 3 (sem mensagem) leva para Perdido. Nunca para quem já foi passado.
 */
export function planoFollowup(sessao: SDRSession, step: number, slotsLivres: Slot[], nomePerfil?: string | null): PlanoFollowup {
  const s = { ...sessao };
  if (s.auto_resposta && !s.auto_resposta.retomada_em) {
    return { acao: "enviar", texto: TEXTO_RESPOSTA_AUTOMATICA, encerrar: true, sessao: { ...s, auto_resposta: { ...s.auto_resposta, retomada_em: new Date().toISOString() } } };
  }
  // "fora"/"morno" no status: conversas encerradas antes de 26/12, resposta automática ou pedido para parar.
  if (s.auto_resposta || ["fora", "morno", "handoff_enviado"].includes(s.status)) return { acao: "pular", encerrar: true, sessao: s };
  const nome = primeiroNome(s, nomePerfil);
  if (step <= 1) {
    const falta = proximaPergunta(s);
    if (!falta && slotsLivres[0]) {
      return { acao: "enviar", texto: s.explicar_video ? textoPresencialComHorarios(slotsLivres[0].label, slotsLivres[1]?.label ?? null) : textoFollowup1Qualificado(nome, slotsLivres[0].label, slotsLivres[1]?.label ?? null), encerrar: false, sessao: { ...s, explicar_video: undefined, slots_oferecidos: slotsLivres.slice(0, 2).map((x) => x.iso), ultima_pergunta: "horario" } };
    }
    if (falta && falta !== "loja") {
      return { acao: "enviar", texto: textoFollowup1Pergunta(nome, PERGUNTA_TEXTO[falta]), encerrar: false, sessao: { ...s, ultima_pergunta: falta, ...(falta === "faturamento" ? { faturamento_perguntado: true } : {}) } };
    }
    return { acao: "enviar", texto: textoFollowup1(nome), encerrar: false, sessao: { ...s, ultima_pergunta: "loja" } };
  }
  if (step === 2) return { acao: "enviar", texto: TEXTO_FOLLOWUP_2, encerrar: false, sessao: s };
  return { acao: "perder", encerrar: true, perdido: MOTIVO_SEM_RESPOSTA, sessao: { ...s, status: "inativo" } };
}

/** Resposta ao 1º follow-up ("1", "2", "3"): 1 = tem loja/estoque; 2 = só online; 3 = começando (2 e 3: sem loja). */
export function lerRespostaFollowup(mensagem: string): boolean | null {
  const t = sem(mensagem).trim();
  if (/^1\b/.test(t)) return true;
  if (/^(2|3)\b/.test(t)) return false;
  return null;
}

export { textosConfirmacao };
