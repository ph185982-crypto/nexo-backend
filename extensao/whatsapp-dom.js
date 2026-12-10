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
  };

  const RE_INDIVIDUAL = /(?:^|[_\s])(\d{8,15})@c\.us(?:_|$)/;
  const RE_GRUPO = /@g\.us/;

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
   * @returns {{ tipo: "nenhuma"|"grupo"|"individual"|"desconhecido", telefone: string|null, nome: string|null }}
   */
  function getConversaAtual() {
    const main = conversaAberta();
    if (!main) return { tipo: "nenhuma", telefone: null, nome: null };

    const { titulo, outros } = textosDoCabecalho(main);
    const nome = titulo && !pareceTelefone(titulo) ? titulo : null;

    // (a) data-id das linhas de mensagem: "<true|false>_<digitos>@c.us_<id>".
    //     Em grupo o id da conversa termina em @g.us (e o participante vem depois).
    const linhas = main.querySelectorAll(SELETORES.linhasComId);
    for (const el of linhas) {
      const dataId = el.getAttribute("data-id") || "";
      if (RE_GRUPO.test(dataId)) return { tipo: "grupo", telefone: null, nome };
    }
    for (const el of linhas) {
      const m = RE_INDIVIDUAL.exec(el.getAttribute("data-id") || "");
      if (m) return { tipo: "individual", telefone: m[1], nome };
    }

    // (b) cabeçalho: título (contato não salvo) ou subtítulo com cara de telefone.
    if (titulo && pareceTelefone(titulo)) return { tipo: "individual", telefone: soDigitos(titulo), nome: null };
    for (const t of outros) {
      if (pareceTelefone(t)) return { tipo: "individual", telefone: soDigitos(t), nome };
    }
    return { tipo: "desconhecido", telefone: null, nome };
  }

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
      const chave = `${c.tipo}:${c.telefone || ""}`;
      if (chave === chaveAnterior) return;
      chaveAnterior = chave;
      aoMudar(c);
    };
    const obs = new MutationObserver(() => {
      if (agendado === null) agendado = setTimeout(verificar, intervaloMs);
    });
    obs.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-id", "title"] });
    verificar();
    return () => {
      obs.disconnect();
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
    observarTrocaDeConversa,
    cssEspacoParaPainel,
    inserirTextoNaCaixa,
  });
})();
