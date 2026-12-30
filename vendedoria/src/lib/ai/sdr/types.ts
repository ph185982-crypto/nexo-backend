export interface SDRSession {
  mode: "SDR";
  nome: string;
  canais_atuais: string[];
  tem_loja_fisica: boolean;
  faturamento_total: string;
  ja_vende_marketplace: boolean;
  marketplace_atual: string[];
  problema_principal: string;
  cnpj: string;
  opera_com_equipe: boolean | null;
  disponibilidade: string;
  score: number;
  rota: "A" | "B" | "";
  produto_indicado: "Consultoria" | "Gestão" | "";
  objecoes_mencionadas: string[];
  status:
    | "novo"
    | "em_qualificacao"
    | "qualificado"
    | "morno"
    | "frio"
    | "fora"
    | "handoff_enviado"
    | "inativo";
  etapa: string;
  /** ISO da 1ª vez em que o lead bateu os 3 critérios (loja física + faturamento + CNPJ). */
  qualificado_em?: string;
  /** Nome do negócio/empresa do lead (não o nome da pessoa). */
  empresa?: string;
  /** O que a empresa vende / segmento (ex.: "moda feminina", "autopeças"). */
  segmento?: string;
  /** Último emoji com que a IA reagiu e quantas mensagens do lead vieram depois (julia/reacao.ts). */
  ultima_reacao?: string;
  msgs_desde_reacao?: number;
  /** Quantas vezes o lead já ouviu o preço inicial. */
  preco_dito?: number;
  /** Fez uma pergunta em vez de dizer o faturamento: já respondemos e perguntamos de novo (uma vez). */
  faturamento_insistiu?: boolean;
  /** Resposta explícita sobre loja física: "sim" | "nao" | "" (não perguntado). */
  loja_fisica?: "sim" | "nao" | "";
  /** Vende com estoque? "nao" = quer vender sem (afiliado, dropshipping): fora do perfil, sem consultoria (julia/estoque.ts). */
  estoque_proprio?: "sim" | "nao" | "duvida";
  /** Início da ligação combinada com o lead (ISO, horário de Brasília convertido). */
  horario_reuniao?: string;
  /** ID do CalendarEvent criado quando a ligação foi marcada. */
  reuniao_evento_id?: string;

  // ── Roteiro da Júlia (src/lib/ai/sdr/julia) ─────────────────────────────────
  /** Qual opção do anúncio abriu a conversa. */
  abertura?: "tenho_loja" | "tenho_fabrica" | "ja_vendo" | "comecando" | "outra";
  /** Tipo de loja/estoque como o lead disse (ex.: "loja física", "fábrica", "atacado"). */
  tipo_estoque?: string;
  /** Faixa do faturamento ATUAL (1..4; 0 = não quis dizer). */
  faixa_faturamento?: 0 | 1 | 2 | 3 | 4;
  /** A pergunta de faturamento já foi feita (para não insistir). */
  faturamento_perguntado?: boolean;
  /** Última pergunta do roteiro feita pela Júlia (para ler a resposta curta: "sim", "2"…). */
  /** Ids das últimas mensagens do lead que algum turno já leu (julia/rajada.ts). */
  lidas?: string[];
  /** Quando o lead pode ou não pode fazer a consultoria, nas palavras dele (julia/preferencia.ts). */
  preferencia_agenda?: import("./julia/preferencia").PreferenciaAgenda;
  /** A partir de quando ele pode (ISO): "depois do Réveillon", "chego dia 8". "" = voltou atrás. */
  disponivel_apos?: string;
  /** Quantas vezes seguidas ele disse que prefere marcar depois. */
  adiou?: number;
  /** Quantas vezes seguidas a pergunta atual do roteiro já foi feita (cada vez com outro texto). */
  pergunta_repetida?: number;
  ultima_pergunta?: "loja" | "estoque" | "cnpj" | "faturamento" | "horario" | "nome" | "cnpj_numero";
  /** Horários oferecidos (ISO), na ordem em que apareceram para o lead. */
  slots_oferecidos?: string[];
  /** Quantas vezes já lembrou os horários porque o lead falou de outra coisa (cada vez com outro texto; depois para de insistir). */
  horario_lembrado?: number;
  /** Perguntou se a consultoria pode ser presencial e ficou sem resposta: o próximo follow-up explica que é por vídeo. */
  explicar_video?: boolean;
  /** Horário que o lead escolheu, esperando o CNPJ para confirmar (ISO). */
  horario_escolhido?: string;
  /** Quando a IA perguntou o nome para o agendamento (pergunta uma vez; sem resposta, marca assim mesmo). */
  nome_pedido_em?: string;
  /** Consultoria já marcada sem o nome: o cron pergunta uma vez (e a resposta corrige a agenda e o aviso). */
  pedir_nome_depois?: boolean;
  /** Já insistiu uma vez no nome. */
  nome_insistiu?: boolean;
  /** O nome do perfil do WhatsApp não é nome de pessoa (frase, loja, apelido solto): não chamar o lead por ele. */
  perfil_nao_e_nome?: boolean;
  /** Quando saiu o pedido "responde 1 pra confirmar ou 2 pra trocar"; some quando o lead responde ou remarca. */
  confirmacao_pedida_em?: string;
  /** O lead confirmou presença na consultoria marcada (ISO). */
  presenca_confirmada_em?: string;
  /** Quando a IA pediu o número do CNPJ (pede uma vez; sem resposta, a consultoria é confirmada assim mesmo). */
  cnpj_pedido_em?: string;
  /** Já insistiu uma vez (número errado ou dúvida): na próxima, confirma sem ele. */
  cnpj_insistiu?: boolean;
  /** Lead antigo (passado pelo fluxo velho) que voltou a escrever: a próxima resposta é a abertura do roteiro. */
  reaberta?: boolean;
  /** CNPJ que o lead mandou (14 caracteres) e os dados públicos da Receita. */
  cnpj_numero?: string;
  receita?: import("./julia/cnpj-lead").DadosReceita;
  /** Trecho mais importante que o lead disse (vai no aviso ao Pedro). */
  frase_chave?: string;
  /** Classificação calculada no código. */
  icp?: "QUALIFICADO" | "MORNO" | "FORA" | "PENDENTE";
  /** Resposta automática detectada: quando, e quando saiu a mensagem única de retomada. */
  auto_resposta?: { detectada_em: string; retomada_em?: string };
  /** A Júlia já respondeu "Recebi! Já passei pro Pedro" depois da passagem. */
  foto_respondida?: boolean;
  /** E-mail que o lead mandou depois de marcar a consultoria (convite do Google Agenda). */
  email_convite?: string;
}

export interface SDRMessage {
  text: string;
  delay: number;
  /** true → esse balão é enviado como nota de voz (TTS) em vez de texto. */
  audio?: boolean;
}

export interface SDRLLMResponse {
  messages: SDRMessage[];
  updateSession?: Partial<SDRSession>;
  /** Emoji sugerido para reagir à mensagem do lead (conferido em julia/reacao.ts). */
  reacao?: string;
  action: "continue" | "handoff" | "nurture" | "close";
}

export const SDR_EMPTY_SESSION: SDRSession = {
  mode: "SDR",
  nome: "",
  canais_atuais: [],
  tem_loja_fisica: false,
  faturamento_total: "",
  ja_vende_marketplace: false,
  marketplace_atual: [],
  problema_principal: "",
  cnpj: "",
  opera_com_equipe: null,
  disponibilidade: "",
  score: 0,
  rota: "",
  produto_indicado: "",
  objecoes_mencionadas: [],
  status: "novo",
  etapa: "boas_vindas",
};
