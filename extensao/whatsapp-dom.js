// whatsapp-dom.js — o ÚNICO arquivo que conhece o HTML do WhatsApp Web.
//
// >>> TROCAR AQUI QUANDO O WHATSAPP MUDAR O HTML. <<<
// Se o painel parar de achar o telefone, de perceber a troca de conversa ou de
// colocar texto na caixa, o conserto é neste arquivo (seletores abaixo). O resto
// da extensão (content.js) só chama as funções exportadas em `AvantezaWhatsApp`.
//
// Content scripts do Chrome não podem ser módulos ES; por isso as funções ficam em
// um objeto global do mundo isolado da extensão (a página do WhatsApp não o vê).

(() => {
  "use strict";

  const SELETORES = {
    app: "#app",                                   // raiz do WhatsApp Web (encolhida para o painel caber)
    conversa: "#main",                             // painel da conversa aberta
    linhasComId: "[data-id]",                      // linhas de mensagem (data-id="false_5562...@c.us_3EB0...")
    cabecalho: "header",                           // cabeçalho da conversa (dentro de #main)
    tituloCabecalho: "span[dir='auto'][title], span[title], [data-testid='conversation-info-header-chat-title']",
    caixaDeTexto: "footer div[contenteditable='true']", // caixa de digitação (dentro de #main)
    listaDeConversas: "#pane-side, #side",          // lista de conversas à esquerda (ignorada ao procurar o número)
  };

  const RE_INDIVIDUAL = /(?:^|[_\s])(\d{8,15})@(?:c\.us|s\.whatsapp\.net)(?:_|$)/;
  const RE_LID = /(?:^|[_\s])(\d{6,20})@lid(?:_|$)/;
  const RE_GRUPO = /@g\.us/;
  // Telefone visível na tela "Dados do contato" (ao clicar no nome no topo da conversa).
  const RE_TELEFONE_VISIVEL = /^\+\d[\d\s().-]{7,20}$/;

  // ---------------------------------------------------------------- ponte (whatsapp-ponte.js)
  // Desde 2025 o WhatsApp esconde o telefone (LID) no HTML; a ponte lê o número da conversa
  // aberta nos módulos internos do WhatsApp e avisa por evento. Só memória, nada salvo.
  let ponte = null; // { id, telefone, grupo, nome }
  const ouvintesPonte = new Set();
  document.addEventListener("avanteza:ponte", (e) => {
    try {
      const d = JSON.parse(typeof e.detail === "string" ? e.detail : "null");
      ponte = d && typeof d === "object" ? d : null;
    } catch {
      ponte = null;
    }
    ouvintesPonte.forEach((f) => { try { f(); } catch { /* segue */ } });
  });
  document.dispatchEvent(new CustomEvent("avanteza:pedir"));

  // Números achados nos dados do contato ou digitados no painel, por conversa (só memória da aba).
  const telefonesDaSessao = new Map();

  function normalizarNome(t) {
    return String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").trim().toLowerCase();
  }

  /** A ponte fala da mesma conversa que está na tela? (evita o número da conversa anterior) */
  function ponteCombina(titulo) {
    if (!ponte || !ponte.id) return false;
    if (!titulo || !ponte.nome) return true;
    const a = normalizarNome(titulo);
    const b = normalizarNome(ponte.nome);
    if (a === b) return true;
    if (pareceTelefone(titulo) && ponte.telefone) return soDigitos(titulo).endsWith(ponte.telefone.slice(-8));
    return false;
  }

  /** Procura um "+55 62 99999-8888" na tela de dados do contato (fora da conversa e da lista). */
  function telefoneNosDadosDoContato() {
    const app = document.querySelector(SELETORES.app) || document.body;
    const spans = app.querySelectorAll("span");
    for (const el of spans) {
      if (el.childElementCount > 0) continue;
      if (el.closest(SELETORES.conversa) || el.closest(SELETORES.listaDeConversas)) continue;
      const t = (el.textContent || "").trim();
      if (t.length > 24 || !RE_TELEFONE_VISIVEL.test(t)) continue;
      const d = soDigitos(t);
      if (d.length >= 10 && d.length <= 15) return d;
    }
    return null;
  }

  function soDigitos(t) {
    return String(t || "").replace(/\D/g, "");
  }

  /** Texto parece telefone? ("+55 62 99999-8888", "(62) 99999-8888", "5562999998888") */
  function pareceTelefone(t) {
    const s = String(t || "").trim();
    if (!/^\+?[\d\s().-]+$/.test(s)) return false;
    const d = soDigitos(s);
    return d.length >= 10 && d.length <= 15;
  }

  function conversaAberta() {
    return document.querySelector(SELETORES.conversa);
  }

  function textosDoCabecalho(main) {
    const header = main.querySelector(SELETORES.cabecalho);
    if (!header) return { titulo: null, outros: [] };
    const tituloEl = header.querySelector(SELETORES.tituloCabecalho);
    const titulo = tituloEl ? (tituloEl.getAttribute("title") || tituloEl.textContent || "").trim() : null;
    const outros = Array.from(header.querySelectorAll("span"))
      .map((s) => (s.getAttribute("title") || s.textContent || "").trim())
      .filter(Boolean);
    return { titulo: titulo || null, outros };
  }

  /**
   * Situação da conversa aberta.
   * Ordem: data-id com telefone → ponte (módulos do WhatsApp) → cabeçalho → dados do contato
   * abertos → número digitado no painel. `chave` identifica a conversa mesmo sem telefone.
   * @returns {{ tipo: "nenhuma"|"grupo"|"individual"|"desconhecido", telefone: string|null, nome: string|null, chave: string|null }}
   */
  function getConversaAtual() {
    const main = conversaAberta();
    if (!main) return { tipo: "nenhuma", telefone: null, nome: null, chave: null };

    const { titulo, outros } = textosDoCabecalho(main);
    const nome = titulo && !pareceTelefone(titulo) ? titulo : null;
    const combina = ponteCombina(titulo);

    // (a) data-id das linhas de mensagem: "<true|false>_<digitos>@c.us_<id>" (ou @lid / @g.us).
    const linhas = main.querySelectorAll(SELETORES.linhasComId);
    let lid = null;
    for (const el of linhas) {
      const dataId = el.getAttribute("data-id") || "";
      if (RE_GRUPO.test(dataId)) return { tipo: "grupo", telefone: null, nome, chave: "grupo:" + (titulo || "") };
    }
    for (const el of linhas) {
      const dataId = el.getAttribute("data-id") || "";
      const m = RE_INDIVIDUAL.exec(dataId);
      if (m) return { tipo: "individual", telefone: m[1], nome, chave: m[1] };
      if (!lid) {
        const l = RE_LID.exec(dataId);
        if (l) lid = l[1];
      }
    }

    // (b) ponte: o próprio WhatsApp diz qual é a conversa e o número.
    if (combina && ponte.grupo) return { tipo: "grupo", telefone: null, nome, chave: ponte.id };
    if (combina && ponte.telefone) return { tipo: "individual", telefone: ponte.telefone, nome, chave: ponte.id };

    const chave = (combina && ponte.id) || (lid ? lid + "@lid" : null) || (titulo ? "t:" + titulo : null);

    // (c) cabeçalho: título (contato não salvo) ou subtítulo com cara de telefone.
    if (titulo && pareceTelefone(titulo)) return { tipo: "individual", telefone: soDigitos(titulo), nome: null, chave };
    for (const t of outros) {
      if (pareceTelefone(t)) return { tipo: "individual", telefone: soDigitos(t), nome, chave };
    }

    // (d) já achado/digitado nesta sessão para esta conversa.
    if (chave && telefonesDaSessao.has(chave)) return { tipo: "individual", telefone: telefonesDaSessao.get(chave), nome, chave };

    // (e) tela "Dados do contato" aberta (clicar no nome no topo mostra o número).
    const doContato = telefoneNosDadosDoContato();
    if (doContato) {
      if (chave) telefonesDaSessao.set(chave, doContato);
      return { tipo: "individual", telefone: doContato, nome, chave };
    }
    return { tipo: "desconhecido", telefone: null, nome, chave };
  }

  /** Usa o número digitado no painel para a conversa aberta (só memória desta aba). */
  function definirTelefoneDaConversa(chave, telefone) {
    const d = soDigitos(telefone);
    if (!chave || d.length < 10 || d.length > 15) return false;
    telefonesDaSessao.set(chave, d);
    forcarVerificacao.forEach((f) => f());
    return true;
  }
  const forcarVerificacao = new Set();

  /** Telefone (só dígitos) da conversa individual aberta; null em grupo, sem conversa ou se não achou. */
  function getTelefoneConversaAtual() {
    const c = getConversaAtual();
    return c.tipo === "individual" ? c.telefone : null;
  }

  /** Nome do contato no cabeçalho (se não for só o número). */
  function getNomeConversaAtual() {
    return getConversaAtual().nome;
  }

  /**
   * Chama `aoMudar(conversa)` quando a conversa aberta muda (MutationObserver, ~300 ms).
   * O WhatsApp troca o #main inteiro ao mudar de conversa; por isso observamos o corpo
   * e relemos o #main, no máximo uma vez a cada 300 ms. Só avisa quando a chave
   * (tipo + telefone) muda. Retorna uma função para parar de observar.
   */
  function observarTrocaDeConversa(aoMudar, intervaloMs = 300) {
    let chaveAnterior;
    let agendado = null;
    const verificar = () => {
      agendado = null;
      const c = getConversaAtual();
      const chave = `${c.tipo}:${c.telefone || ""}:${c.chave || ""}`;
      if (chave === chaveAnterior) return;
      chaveAnterior = chave;
      aoMudar(c);
    };
    const obs = new MutationObserver(() => {
      if (agendado === null) agendado = setTimeout(verificar, intervaloMs);
    });
    obs.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["data-id", "title"] });
    const agora = () => { if (agendado === null) agendado = setTimeout(verificar, 0); };
    ouvintesPonte.add(agora);
    forcarVerificacao.add(agora);
    verificar();
    return () => {
      obs.disconnect();
      ouvintesPonte.delete(agora);
      forcarVerificacao.delete(agora);
      if (agendado !== null) clearTimeout(agendado);
    };
  }

  /** CSS que encolhe o WhatsApp para o painel (largura em px) não cobrir a conversa. */
  function cssEspacoParaPainel(larguraPx) {
    return `
      html.avanteza-painel-aberto ${SELETORES.app} {
        width: calc(100% - ${larguraPx}px) !important;
        max-width: calc(100% - ${larguraPx}px) !important;
        margin-right: ${larguraPx}px !important;
      }
      html.avanteza-painel-aberto ${SELETORES.app} > div {
        max-width: 100% !important;
      }`;
  }

  function colocarCursorNoFim(el) {
    const sel = window.getSelection();
    const faixa = document.createRange();
    faixa.selectNodeContents(el);
    faixa.collapse(false);
    sel.removeAllRanges();
    sel.addRange(faixa);
  }

  function textoDaCaixa(el) {
    return (el.innerText || el.textContent || "").replace(/\s+/g, " ").trim();
  }

  /**
   * Escreve `texto` na caixa de digitação da conversa aberta, para o vendedor revisar.
   *
   * NUNCA aperta Enter, nunca clica no botão de enviar e não dispara eventos de tecla.
   * Por quê: envio automático (sem um humano apertando enviar) é tratado pelo WhatsApp
   * como automação e pode BLOQUEAR O NÚMERO. Quem envia é sempre a pessoa.
   *
   * @returns {{ ok: boolean, motivo?: string }}
   */
  function inserirTextoNaCaixa(texto) {
    const main = conversaAberta();
    const caixa = main && main.querySelector(SELETORES.caixaDeTexto);
    if (!caixa) return { ok: false, motivo: "Abra uma conversa para colocar o texto." };

    const antes = textoDaCaixa(caixa);
    const esperado = String(texto).replace(/\s+/g, " ").trim();
    caixa.focus();
    colocarCursorNoFim(caixa);

    let ok = false;
    try {
      // execCommand passa pelo editor do WhatsApp como se fosse digitação/colagem
      // (mantém o estado interno dele), sem gerar eventos de teclado.
      ok = document.execCommand("insertText", false, texto);
    } catch {
      ok = false;
    }
    if (!ok || !textoDaCaixa(caixa).includes(esperado)) {
      // Plano B: InputEvent (beforeinput + input), ainda sem nenhuma tecla.
      if (textoDaCaixa(caixa) === antes) {
        const prosseguir = caixa.dispatchEvent(
          new InputEvent("beforeinput", { inputType: "insertText", data: texto, bubbles: true, cancelable: true }),
        );
        if (prosseguir && textoDaCaixa(caixa) === antes) {
          colocarCursorNoFim(caixa);
          const faixa = window.getSelection().getRangeAt(0);
          faixa.insertNode(document.createTextNode(texto));
          colocarCursorNoFim(caixa);
        }
        caixa.dispatchEvent(new InputEvent("input", { inputType: "insertText", data: texto, bubbles: true }));
      }
      ok = textoDaCaixa(caixa).includes(esperado);
    }
    return ok ? { ok: true } : { ok: false, motivo: "Não consegui colocar o texto. Copie e cole manualmente." };
  }

  globalThis.AvantezaWhatsApp = Object.freeze({
    getConversaAtual,
    getTelefoneConversaAtual,
    getNomeConversaAtual,
    definirTelefoneDaConversa,
    observarTrocaDeConversa,
    cssEspacoParaPainel,
    inserirTextoNaCaixa,
  });
})();
