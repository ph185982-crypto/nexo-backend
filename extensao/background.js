// Service worker da extensão "Avanteza no WhatsApp".
//
// É o ÚNICO lugar que conhece o token e fala com a API (contrato em API.md).
// O content script (na aba do WhatsApp) só manda mensagens { tipo, ... } e recebe
// { ok: true, dados } ou { ok: false, status, erro }. Ele nunca vê o token.
//
// Armazenamento (chrome.storage.local): só { token, base } e a preferência de
// interface { painelRecolhido }. Nada de lead, conversa ou nota fica guardado no
// navegador (LGPD): os dados vêm da API a cada abertura e vivem só na memória.

export const BASES = [
  { url: "https://app.avanteza.com.br/comercial/api/ext", nome: "app.avanteza.com.br (padrão)" },
  { url: "https://nexo-vendedoria.vercel.app/api/ext", nome: "nexo-vendedoria.vercel.app (teste)" },
];
const BASE_PADRAO = BASES[0].url;
const COLUNAS = ["leads", "followup", "qualificacao", "reuniao", "proposta", "contrato", "ganho", "perdido"];
const TEMPO_LIMITE_MS = 20000;
const MSG_401 = "Sua sessão acabou (token inválido ou revogado). Cole um token novo.";

// Só o content script deixa o armazenamento visível; com isto ele nem consegue ler.
try {
  chrome.storage.local.setAccessLevel?.({ accessLevel: "TRUSTED_CONTEXTS" });
} catch {
  /* navegador antigo: segue, o content script não lê o storage de qualquer forma */
}

function basePermitida(base) {
  return BASES.some((b) => b.url === base);
}

function tokenComFormatoValido(token) {
  return typeof token === "string" && /^avz_ext_[A-Za-z0-9_-]{16,200}$/.test(token);
}

async function lerSessao() {
  const { token, base } = await chrome.storage.local.get(["token", "base"]);
  return { token: tokenComFormatoValido(token) ? token : null, base: basePermitida(base) ? base : BASE_PADRAO };
}

class ErroApi extends Error {
  constructor(status, erro) {
    super(erro);
    this.status = status;
    this.erro = erro;
  }
}

function mensagemPadrao(status) {
  if (status === 0) return "Sem conexão com a Avanteza. Confira a internet e tente de novo.";
  if (status === 401) return MSG_401;
  if (status === 403) return "Seu usuário não tem acesso a isso.";
  if (status === 404) return "Não encontrado. Pode ter sido apagado.";
  if (status === 409) return "Conflito: alguém mudou isso agora. Atualize e tente de novo.";
  if (status === 503) return "Serviço indisponível no momento.";
  if (status >= 500) return "A Avanteza teve um problema. Tente de novo em instantes.";
  return "Não deu certo. Tente de novo.";
}

/** Chamada à API. Lança ErroApi; em 401 apaga o token (o painel volta para o login). */
async function chamar(metodo, caminho, { query, corpo, sessao } = {}) {
  const { token, base } = sessao || (await lerSessao());
  if (!token) throw new ErroApi(401, "Entre com o token da extensão.");

  const url = new URL(base + caminho);
  for (const [k, v] of Object.entries(query || {})) {
    if (v !== undefined && v !== null) url.searchParams.set(k, String(v));
  }

  const controle = new AbortController();
  const relogio = setTimeout(() => controle.abort(), TEMPO_LIMITE_MS);
  let resposta;
  try {
    resposta = await fetch(url.toString(), {
      method: metodo,
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/json",
        ...(corpo !== undefined ? { "Content-Type": "application/json" } : {}),
      },
      body: corpo !== undefined ? JSON.stringify(corpo) : undefined,
      credentials: "omit",
      cache: "no-store",
      redirect: "error",
      signal: controle.signal,
    });
  } catch {
    throw new ErroApi(0, mensagemPadrao(0));
  } finally {
    clearTimeout(relogio);
  }

  let json = null;
  try {
    json = await resposta.json();
  } catch {
    json = null;
  }

  if (!resposta.ok) {
    if (resposta.status === 401 && !sessao) await chrome.storage.local.remove("token");
    const erro = json && typeof json.erro === "string" && json.erro.trim() ? json.erro.trim() : mensagemPadrao(resposta.status);
    throw new ErroApi(resposta.status, resposta.status === 401 && !sessao ? MSG_401 : erro);
  }
  if (json === null || typeof json !== "object") throw new ErroApi(502, "Resposta inesperada da Avanteza.");
  return json;
}

// ---- validação simples do que vem do content script ----
function texto(v, max = 5000) {
  if (typeof v !== "string") return null;
  const t = v.trim();
  return t ? t.slice(0, max) : null;
}
function id(v) {
  const t = typeof v === "number" ? String(v) : texto(v, 200);
  if (!t) throw new ErroApi(400, "Identificador inválido.");
  return t;
}
function exigir(v, msg) {
  if (!v) throw new ErroApi(400, msg);
  return v;
}
function soDigitos(v) {
  const d = String(v ?? "").replace(/\D/g, "");
  if (d.length < 8 || d.length > 15) throw new ErroApi(400, "Telefone inválido.");
  return d;
}
function isoValido(v) {
  const t = texto(v, 64);
  if (!t || Number.isNaN(Date.parse(t))) throw new ErroApi(400, "Data inválida.");
  return t;
}
const seg = (v) => encodeURIComponent(id(v));

// ---- tratadores por tipo de mensagem ----
const TRATADORES = {
  async estado() {
    const { token, base } = await lerSessao();
    if (!token) return { logado: false, base, bases: BASES };
    try {
      const me = await chamar("GET", "/me");
      return { logado: true, base, bases: BASES, usuario: me.usuario ?? null };
    } catch (e) {
      if (e.status === 401) return { logado: false, base, bases: BASES, aviso: MSG_401 };
      // Sem rede etc.: continua logado, o painel mostra o erro na hora de buscar.
      return { logado: true, base, bases: BASES, usuario: null, aviso: e.erro };
    }
  },

  async login({ token, base }) {
    const t = texto(token, 300);
    if (!tokenComFormatoValido(t)) {
      throw new ErroApi(400, "Esse não parece o token da extensão. Ele começa com avz_ext_.");
    }
    const b = base ? String(base) : BASE_PADRAO;
    if (!basePermitida(b)) throw new ErroApi(400, "Endereço da API não permitido.");
    let me;
    try {
      me = await chamar("GET", "/me", { sessao: { token: t, base: b } });
    } catch (e) {
      if (e.status === 401) throw new ErroApi(401, "Token inválido ou revogado. Gere outro no Comercial.");
      throw e;
    }
    await chrome.storage.local.set({ token: t, base: b });
    return { usuario: me.usuario ?? null };
  },

  async sair() {
    await chrome.storage.local.remove("token");
    return {};
  },

  async lerPreferencias() {
    const { painelRecolhido } = await chrome.storage.local.get("painelRecolhido");
    return { painelRecolhido: painelRecolhido === true };
  },

  async salvarPreferencias({ painelRecolhido }) {
    await chrome.storage.local.set({ painelRecolhido: painelRecolhido === true });
    return {};
  },

  painel: ({ telefone }) => chamar("GET", "/painel", { query: { telefone: soDigitos(telefone) } }),
  motivos: ({ leadId }) => chamar("GET", "/motivos", { query: { leadId: id(leadId) } }),
  horarios: ({ leadId }) => chamar("GET", "/consultorias/horarios", { query: { leadId: id(leadId) } }),

  mover({ leadId, para, motivoId, motivoDetalhe }) {
    if (!COLUNAS.includes(para)) throw new ErroApi(400, "Etapa inválida.");
    if (para === "perdido" && !texto(String(motivoId ?? ""))) throw new ErroApi(400, "Escolha o motivo da perda.");
    const corpo = { para };
    if (motivoId !== undefined && motivoId !== null && motivoId !== "") corpo.motivoId = id(motivoId);
    const detalhe = texto(motivoDetalhe, 1000);
    if (detalhe) corpo.motivoDetalhe = detalhe;
    return chamar("PATCH", `/oportunidades/${seg(leadId)}/etapa`, { corpo });
  },

  criarOportunidade({ telefone, nome, empresa }) {
    const corpo = { telefone: soDigitos(telefone), nome: exigir(texto(nome, 200), "Informe o nome.") };
    const emp = texto(empresa, 200);
    if (emp) corpo.empresa = emp;
    return chamar("POST", "/oportunidades", { corpo });
  },

  criarTarefa({ leadId, titulo, prazoEm }) {
    const corpo = { leadId: id(leadId), titulo: exigir(texto(titulo, 300), "Escreva a tarefa.") };
    if (prazoEm) corpo.prazoEm = isoValido(prazoEm);
    return chamar("POST", "/tarefas", { corpo });
  },

  atualizarTarefa({ id: tarefaId, status }) {
    if (status !== "CONCLUIDA" && status !== "ABERTA") throw new ErroApi(400, "Situação inválida.");
    return chamar("PATCH", `/tarefas/${seg(tarefaId)}`, { corpo: { status } });
  },

  criarNota({ leadId, texto: t }) {
    return chamar("POST", "/notas", { corpo: { leadId: id(leadId), texto: exigir(texto(t, 10000), "Escreva a nota.") } });
  },

  resumirConversa: ({ leadId }) => chamar("POST", "/notas/resumo", { corpo: { leadId: id(leadId) } }),

  marcarConsultoria({ leadId, inicio, email }) {
    const corpo = { leadId: id(leadId), inicio: isoValido(inicio) };
    const e = texto(email, 200);
    if (e) {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) throw new ErroApi(400, "E-mail inválido.");
      corpo.email = e;
    }
    return chamar("POST", "/consultorias", { corpo });
  },
};

function remetenteConfiavel(remetente) {
  if (remetente.id !== chrome.runtime.id) return false;
  // Só a aba do WhatsApp Web (content script) ou páginas da própria extensão.
  const url = remetente.url || remetente.tab?.url || "";
  return url.startsWith("https://web.whatsapp.com/") || url.startsWith(`chrome-extension://${chrome.runtime.id}/`);
}

chrome.runtime.onMessage.addListener((msg, remetente, responder) => {
  if (!remetenteConfiavel(remetente) || !msg || typeof msg.tipo !== "string") return false;
  const tratar = Object.hasOwn(TRATADORES, msg.tipo) ? TRATADORES[msg.tipo] : null;
  if (!tratar) {
    responder({ ok: false, status: 400, erro: "Pedido desconhecido." });
    return false;
  }
  Promise.resolve()
    .then(() => tratar(msg))
    .then((dados) => responder({ ok: true, dados }))
    .catch((e) => {
      const status = e instanceof ErroApi ? e.status : 500;
      const erro = e instanceof ErroApi ? e.erro : "Erro inesperado na extensão.";
      responder({ ok: false, status, erro });
    });
  return true; // resposta assíncrona
});
