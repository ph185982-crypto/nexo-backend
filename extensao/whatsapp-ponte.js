// whatsapp-ponte.js — roda no "mundo" da página do WhatsApp Web (world: MAIN).
//
// Por quê: desde 2025 o WhatsApp Web troca o telefone por um código interno (LID,
// "123456789012345@lid") no HTML das conversas. O número continua disponível no
// próprio WhatsApp, só que dentro dos módulos internos dele, que o content script
// (mundo isolado) não enxerga. Esta ponte lê a conversa aberta e avisa o content
// script por um evento com texto JSON: { id, telefone, grupo, nome }.
//
// Só LÊ. Não envia mensagem, não clica, não guarda nada. Tudo em try/catch: se o
// WhatsApp mudar os nomes internos, a ponte só fica calada e o painel usa os outros
// caminhos (data-id, cabeçalho, dados do contato ou número digitado).
//
// >>> TROCAR AQUI QUANDO O WHATSAPP MUDAR OS MÓDULOS INTERNOS. <<<

(() => {
  "use strict";
  if (window.__avantezaPonte) return;
  window.__avantezaPonte = true;

  const EVENTO_SAIDA = "avanteza:ponte";
  const EVENTO_PEDIDO = "avanteza:pedir";

  function modulo(nome) {
    try {
      return typeof window.require === "function" ? window.require(nome) : null;
    } catch {
      return null;
    }
  }

  function textoDoWid(w) {
    if (!w) return "";
    if (typeof w === "string") return w;
    if (typeof w._serialized === "string") return w._serialized;
    if (w.user && w.server) return `${w.user}@${w.server}`;
    try { return String(w.toString()); } catch { return ""; }
  }

  function telefoneDoWid(w) {
    const m = /^(\d{8,15})@(?:c\.us|s\.whatsapp\.net)$/.exec(textoDoWid(w));
    return m ? m[1] : null;
  }

  function chatAtivo() {
    for (const nome of ["WAWebChatCollection", "WAWebCollections"]) {
      const m = modulo(nome);
      const colecao = m && (m.ChatCollection || m.Chat);
      if (!colecao) continue;
      try {
        if (typeof colecao.getActive === "function") {
          const c = colecao.getActive();
          if (c) return c;
        }
        const lista = typeof colecao.getModelsArray === "function" ? colecao.getModelsArray() : colecao._models || [];
        const c = lista.find((x) => x && x.active);
        if (c) return c;
      } catch { /* segue */ }
    }
    return null;
  }

  function contatoDo(chat) {
    try {
      if (chat.contact) return chat.contact;
      const m = modulo("WAWebContactCollection");
      const col = m && m.ContactCollection;
      return col && typeof col.get === "function" ? col.get(chat.id) : null;
    } catch {
      return null;
    }
  }

  function telefoneDoChat(chat) {
    const direto = telefoneDoWid(chat.id);
    if (direto) return direto;
    const contato = contatoDo(chat);
    const candidatos = [];
    try { if (contato) candidatos.push(contato.phoneNumber, contato.__x_phoneNumber, contato.id); } catch { /* segue */ }
    try {
      const api = modulo("WAWebApiContact");
      if (api && typeof api.getPhoneNumber === "function") candidatos.push(api.getPhoneNumber(chat.id));
    } catch { /* segue */ }
    try {
      const cache = modulo("WAWebLidPnCache");
      const c = cache && (cache.LidPnCache || cache.default || cache);
      if (c && typeof c.getPhoneNumber === "function") candidatos.push(c.getPhoneNumber(chat.id));
    } catch { /* segue */ }
    for (const c of candidatos) {
      const t = telefoneDoWid(c);
      if (t) return t;
    }
    return null;
  }

  function situacao() {
    const chat = chatAtivo();
    if (!chat || !chat.id) return { id: null, telefone: null, grupo: false, nome: null };
    const id = textoDoWid(chat.id);
    const grupo = /@g\.us$/.test(id) || chat.isGroup === true;
    let nome = null;
    try { nome = chat.formattedTitle || chat.name || (chat.contact && (chat.contact.name || chat.contact.pushname)) || null; } catch { nome = null; }
    return { id, telefone: grupo ? null : telefoneDoChat(chat), grupo, nome: nome ? String(nome) : null };
  }

  let ultimo = "";
  function publicar(forcar) {
    let s;
    try { s = situacao(); } catch { return; }
    const texto = JSON.stringify(s);
    if (!forcar && texto === ultimo) return;
    ultimo = texto;
    document.dispatchEvent(new CustomEvent(EVENTO_SAIDA, { detail: texto }));
  }

  document.addEventListener(EVENTO_PEDIDO, () => publicar(true));
  setInterval(() => publicar(false), 400);
  publicar(true);
})();
