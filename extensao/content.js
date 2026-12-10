// content.js — painel "Avanteza no WhatsApp" dentro do WhatsApp Web.
//
// - Não conhece o HTML do WhatsApp: tudo isso fica em whatsapp-dom.js (AvantezaWhatsApp).
// - Não vê o token nem fala com a API: pede ao service worker (chrome.runtime.sendMessage).
// - Não guarda dados de cliente no navegador: o que vem da API vive só nesta memória.
// - Todo texto vindo da API entra na tela por textContent (nada de innerHTML com dados).

(() => {
  "use strict";

  const W = globalThis.AvantezaWhatsApp;
  if (!W || globalThis.__avantezaPainelIniciado) return;
  globalThis.__avantezaPainelIniciado = true;

  const LARGURA = 320;
  const ID_HOST = "avanteza-whatsapp-host";
  const FONTE_URL = "https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap";

  // ------------------------------------------------------------------ estado (só memória)
  const est = {
    fase: "iniciando", // iniciando | login | app
    usuario: null,
    base: null,
    bases: [],
    avisoLogin: null,
    entrando: false,
    tokenDigitado: "",
    baseEscolhida: null,
    recolhido: false,
    menuAberto: false,
    conversa: { tipo: "nenhuma", telefone: null, nome: null },
    carregando: false,
    atualizando: false,
    erro: null,
    painel: null,
    ui: novaUi(),
  };

  function novaUi() {
    return {
      ocupado: new Set(),
      avisos: {}, // por seção: { tipo: "erro"|"ok", texto }
      motivoForm: null, // { para, sugerido, motivos, carregando, erro, motivoId, detalhe }
      moverPara: "",
      agenda: null, // { carregando, erro, horarios, escolhido, email }
      consultoriaMarcada: null,
      tarefaTitulo: "",
      tarefaPrazo: "",
      notaTexto: "",
      notasTodas: false,
      concluidasAbertas: false,
      modelosExpandidos: new Set(),
      novoNome: null,
      novaEmpresa: "",
      telefoneDigitado: "",
    };
  }

  // ------------------------------------------------------------------ utilidades de DOM
  const SVG_NS = "http://www.w3.org/2000/svg";

  /** Cria elemento. props: class, text, attrs{}, on{}, value, checked, disabled, type... */
  function h(tag, props, ...filhos) {
    const el = document.createElement(tag);
    if (props) {
      for (const [k, v] of Object.entries(props)) {
        if (v === undefined || v === null || v === false) continue;
        if (k === "class") el.className = v;
        else if (k === "text") el.textContent = String(v);
        else if (k === "on") for (const [ev, fn] of Object.entries(v)) el.addEventListener(ev, fn);
        else if (k === "attrs") for (const [a, av] of Object.entries(v)) { if (av !== null && av !== undefined && av !== false) el.setAttribute(a, String(av)); }
        else if (k === "value") el.value = String(v);
        else if (k === "checked" || k === "disabled" || k === "readOnly" || k === "selected") el[k] = Boolean(v);
        else el.setAttribute(k, String(v));
      }
    }
    anexar(el, filhos);
    return el;
  }
  function anexar(el, filhos) {
    for (const f of filhos.flat(Infinity)) {
      if (f === null || f === undefined || f === false) continue;
      el.append(f instanceof Node ? f : document.createTextNode(String(f)));
    }
  }

  // Ícones: desenhos fixos (nenhum dado da API passa por aqui).
  const ICONES = {
    atualizar: "M20 11a8 8 0 1 0-2.34 5.66M20 4v7h-7",
    recolher: "M9 6l6 6-6 6",
    expandir: "M15 6l-6 6 6 6",
    menu: "M5 12h.01M12 12h.01M19 12h.01",
    externo: "M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5",
    alerta: "M12 8v5M12 16.5h.01M10.3 3.9 2.4 18a2 2 0 0 0 1.7 3h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z",
    calendario: "M7 3v3M17 3v3M4 9h16M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z",
    video: "M15 10l5-3v10l-5-3M4 7h11v10H4z",
    ia: "M12 3l1.8 4.6L18 9l-4.2 1.4L12 15l-1.8-4.6L6 9l4.2-1.4zM18 15l.9 2.1L21 18l-2.1.9L18 21l-.9-2.1L15 18l2.1-.9z",
    fechar: "M6 6l12 12M18 6L6 18",
    usuario: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0",
    texto: "M5 6h14M5 12h14M5 18h9",
  };
  function icone(nome, tamanho = 18) {
    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("width", String(tamanho));
    svg.setAttribute("height", String(tamanho));
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "2");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    svg.setAttribute("aria-hidden", "true");
    const p = document.createElementNS(SVG_NS, "path");
    p.setAttribute("d", ICONES[nome]);
    svg.append(p);
    return svg;
  }
  function marca(tamanho = 30) {
    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("viewBox", "0 0 32 32");
    svg.setAttribute("width", String(tamanho));
    svg.setAttribute("height", String(tamanho));
    svg.setAttribute("aria-hidden", "true");
    const r = document.createElementNS(SVG_NS, "rect");
    for (const [k, v] of Object.entries({ x: 1, y: 1, width: 30, height: 30, rx: 8, fill: "#0B1B33" })) r.setAttribute(k, String(v));
    const a = document.createElementNS(SVG_NS, "path");
    a.setAttribute("d", "M9.5 23 15 9h2.2l5.3 14h-3l-1.2-3.4h-5.8L11.4 23zm4-6h4.1L15.6 11z");
    a.setAttribute("fill", "#F5F0E6");
    const c = document.createElementNS(SVG_NS, "circle");
    for (const [k, v] of Object.entries({ cx: 24.2, cy: 22.4, r: 2.6, fill: "#FF6A1F" })) c.setAttribute(k, String(v));
    svg.append(r, a, c);
    return svg;
  }

  /** Link só se for http(s); senão vira texto simples. */
  function linkSeguro(href, conteudo, classe = "link") {
    let ok = false;
    try {
      const u = new URL(String(href));
      ok = u.protocol === "https:" || u.protocol === "http:";
      href = u.toString();
    } catch {
      ok = false;
    }
    if (!ok) return h("span", { class: classe }, conteudo);
    return h("a", { class: classe, attrs: { href, target: "_blank", rel: "noopener noreferrer" } }, conteudo);
  }

  // ------------------------------------------------------------------ formatação (pt-BR)
  const fmtDia = new Intl.DateTimeFormat("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit" });
  const fmtHora = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit" });
  const fmtData = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit" });
  const fmtMoeda = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });

  function data(iso) {
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  function dataHora(iso) {
    const d = data(iso);
    return d ? `${fmtDia.format(d).replace(",", "")} às ${fmtHora.format(d)}` : "";
  }
  function prazo(iso) {
    const d = data(iso);
    if (!d) return "";
    const fimDoDia = d.getHours() === 23 && d.getMinutes() === 59;
    return fimDoDia ? fmtData.format(d) : `${fmtData.format(d)} ${fmtHora.format(d)}`;
  }
  function relativo(iso) {
    const d = data(iso);
    if (!d) return "";
    const min = Math.round((Date.now() - d.getTime()) / 60000);
    if (min < 1) return "agora";
    if (min < 60) return `há ${min} min`;
    const horas = Math.round(min / 60);
    if (horas < 24) return `há ${horas} h`;
    const dias = Math.round(horas / 24);
    if (dias === 1) return "ontem";
    if (dias < 7) return `há ${dias} dias`;
    return fmtData.format(d);
  }
  function telefoneBonito(t) {
    const d = String(t || "").replace(/\D/g, "");
    if (d.startsWith("55") && (d.length === 12 || d.length === 13)) {
      const ddd = d.slice(2, 4);
      const n = d.slice(4);
      return `+55 ${ddd} ${n.slice(0, n.length - 4)}-${n.slice(-4)}`;
    }
    return d ? `+${d}` : "";
  }
  function diasNaEtapa(n) {
    if (typeof n !== "number" || n < 0) return null;
    if (n === 0) return "Entrou hoje nesta etapa";
    return n === 1 ? "Há 1 dia nesta etapa" : `Há ${n} dias nesta etapa`;
  }
  const QUEM = { IA: "Júlia (IA)", VOCE: "Você", LEAD: "Lead", FIM: "Fim" };
  const TONS = new Set(["parado", "atencao", "quente", "ok", "neutro"]);

  // ------------------------------------------------------------------ conversa com o service worker
  async function enviar(tipo, dados = {}) {
    let r;
    try {
      r = await chrome.runtime.sendMessage({ tipo, ...dados });
    } catch {
      return { ok: false, status: -1, erro: "A extensão foi atualizada. Recarregue a página do WhatsApp." };
    }
    if (!r) return { ok: false, status: -1, erro: "Sem resposta da extensão. Recarregue a página." };
    if (!r.ok && r.status === 401 && tipo !== "login") irParaLogin(r.erro);
    return r;
  }

  function irParaLogin(mensagem) {
    est.fase = "login";
    est.usuario = null;
    est.painel = null;
    est.carregando = false;
    est.atualizando = false;
    est.erro = null;
    est.menuAberto = false;
    est.ui = novaUi();
    est.avisoLogin = mensagem || null;
    render();
  }

  // ------------------------------------------------------------------ host + shadow DOM
  const host = document.createElement("div");
  host.id = ID_HOST;
  host.setAttribute("data-avanteza", "painel");
  const raiz = host.attachShadow({ mode: "open" });
  const estilo = document.createElement("style");
  estilo.textContent = CSS();
  const casca = h("div", { class: "casca" });
  const toastBox = h("div", { class: "toasts", attrs: { role: "status", "aria-live": "polite" } });
  raiz.append(estilo, casca, toastBox);

  const estiloPagina = document.createElement("style");
  estiloPagina.id = "avanteza-whatsapp-espaco";
  estiloPagina.textContent = W.cssEspacoParaPainel(LARGURA);

  function montarNaPagina() {
    (document.head || document.documentElement).append(estiloPagina);
    // @font-face não funciona dentro de shadow root: a fonte entra no documento.
    // Se o WhatsApp bloquear (CSP), cai para system-ui sem quebrar nada.
    if (!document.querySelector(`link[data-avanteza-fonte]`)) {
      const link = document.createElement("link");
      link.rel = "stylesheet";
      link.href = FONTE_URL;
      link.setAttribute("data-avanteza-fonte", "");
      (document.head || document.documentElement).append(link);
    }
    document.body.append(host);
  }

  function aplicarRecolhido() {
    document.documentElement.classList.toggle("avanteza-painel-aberto", !est.recolhido);
    host.style.cssText = est.recolhido
      ? "all:initial;position:fixed;top:0;right:0;width:0;height:0;z-index:2147483000;"
      : `all:initial;position:fixed;top:0;right:0;width:${LARGURA}px;height:100vh;z-index:2147483000;`;
  }

  function alternarRecolhido(valor) {
    est.recolhido = valor;
    est.menuAberto = false;
    aplicarRecolhido();
    render();
    enviar("salvarPreferencias", { painelRecolhido: valor });
  }

  // ------------------------------------------------------------------ toast
  function toast(texto, tipo = "ok") {
    const t = h("div", { class: `toast toast-${tipo}`, text: texto });
    toastBox.append(t);
    setTimeout(() => t.classList.add("saindo"), 3800);
    setTimeout(() => t.remove(), 4300);
  }

  // ------------------------------------------------------------------ carregamento
  let seqPainel = 0;
  async function carregarPainel({ silencioso = false } = {}) {
    const tel = est.conversa.telefone;
    if (est.fase !== "app" || !tel) return;
    const meu = ++seqPainel;
    if (silencioso && est.painel) est.atualizando = true;
    else {
      est.carregando = true;
      est.erro = null;
    }
    render();
    const r = await enviar("painel", { telefone: tel });
    if (meu !== seqPainel || tel !== est.conversa.telefone || est.fase !== "app") return;
    est.carregando = false;
    est.atualizando = false;
    if (!r.ok) {
      if (r.status === 401) return;
      if (silencioso && est.painel) toast(r.erro, "erro");
      else {
        est.painel = null;
        est.erro = r.erro;
      }
      render();
      return;
    }
    est.erro = null;
    est.painel = r.dados;
    if (est.painel && est.painel.encontrado === false && est.ui.novoNome === null) {
      est.ui.novoNome = W.getNomeConversaAtual() || est.conversa.nome || "";
    }
    render();
  }

  function aoMudarConversa(c) {
    const mudouTelefone = c.telefone !== est.conversa.telefone || c.tipo !== est.conversa.tipo;
    const mudouConversa = c.chave !== est.conversa.chave;
    est.conversa = c;
    if (!mudouTelefone) {
      // outra conversa ainda sem número: limpa o campo de digitar o número
      if (mudouConversa && !c.telefone) { est.ui = novaUi(); render(); }
      return;
    }
    seqPainel++; // descarta respostas da conversa anterior
    est.painel = null;
    est.erro = null;
    est.carregando = false;
    est.atualizando = false;
    est.ui = novaUi();
    if (est.fase === "app" && c.tipo === "individual" && c.telefone) carregarPainel();
    else render();
  }

  /** Roda uma escrita: marca ocupado, mostra erro na seção, recarrega o painel no fim. */
  async function executar(chave, secao, tipo, dados, { sucesso, depois, erros } = {}) {
    if (est.ui.ocupado.has(chave)) return null;
    const ui = est.ui;
    ui.ocupado.add(chave);
    delete ui.avisos[secao];
    render();
    const r = await enviar(tipo, dados);
    ui.ocupado.delete(chave);
    if (ui !== est.ui) return null; // trocou de conversa no meio
    if (!r.ok) {
      if (r.status !== 401) ui.avisos[secao] = { tipo: "erro", texto: (erros && erros[r.status]) || r.erro };
      render();
      return null;
    }
    if (depois) depois(r.dados);
    if (sucesso) toast(sucesso);
    await carregarPainel({ silencioso: true });
    render();
    return r.dados;
  }

  // ------------------------------------------------------------------ render
  let ultimoScroll = 0;
  function render() {
    // guarda foco e rolagem para a re-renderização não atrapalhar quem está digitando
    const ativo = raiz.activeElement;
    const chaveFoco = ativo && ativo.getAttribute ? ativo.getAttribute("data-chave") : null;
    let selecao = null;
    if (chaveFoco && typeof ativo.selectionStart === "number") {
      try { selecao = [ativo.selectionStart, ativo.selectionEnd]; } catch { selecao = null; }
    }
    const corpoAntigo = casca.querySelector(".corpo");
    if (corpoAntigo) ultimoScroll = corpoAntigo.scrollTop;

    casca.replaceChildren();
    if (est.recolhido) {
      casca.append(renderAba());
      return;
    }
    const painel = h("section", { class: "painel", attrs: { "aria-label": "Avanteza no WhatsApp" } },
      h("div", { class: "orbe orbe-1" }), h("div", { class: "orbe orbe-2" }),
      renderCabecalho(),
      h("div", { class: "corpo" }, renderCorpo()),
    );
    casca.append(painel);

    const corpo = casca.querySelector(".corpo");
    if (corpo) corpo.scrollTop = ultimoScroll;
    if (chaveFoco) {
      const novo = raiz.querySelector(`[data-chave="${CSS_escape(chaveFoco)}"]`);
      if (novo && !novo.disabled) {
        novo.focus({ preventScroll: true });
        if (selecao) { try { novo.setSelectionRange(selecao[0], selecao[1]); } catch { /* select etc. */ } }
      }
    }
  }
  function CSS_escape(s) {
    return String(s).replace(/["\\]/g, "\\$&");
  }

  function renderAba() {
    return h("button", {
      class: "aba",
      attrs: { type: "button", "aria-label": "Abrir painel Avanteza", title: "Abrir painel Avanteza" },
      on: { click: () => alternarRecolhido(false) },
    }, marca(22));
  }

  function botaoIcone(nomeIcone, rotulo, aoClicar, extra = {}) {
    return h("button", {
      class: `btn-icone ${extra.class || ""}`,
      attrs: { type: "button", "aria-label": rotulo, title: rotulo, "aria-expanded": extra.expandido },
      disabled: extra.disabled,
      on: { click: aoClicar },
    }, icone(nomeIcone));
  }

  function renderCabecalho() {
    const logado = est.fase === "app";
    const podeAtualizar = logado && est.conversa.tipo === "individual" && est.conversa.telefone;
    return h("header", { class: "cabecalho" },
      h("div", { class: "marca" },
        marca(30),
        h("div", { class: "marca-textos" },
          h("span", { class: "marca-nome", text: "Avanteza" }),
          h("span", { class: "marca-sub", text: logado && est.usuario?.nome ? est.usuario.nome : "no WhatsApp" }),
        ),
      ),
      h("div", { class: "cabecalho-acoes" },
        logado ? botaoIcone("atualizar", "Atualizar", () => carregarPainel({ silencioso: !!est.painel }), {
          disabled: !podeAtualizar,
          class: est.atualizando || est.carregando ? "girando" : "",
        }) : null,
        logado ? botaoIcone("menu", "Menu", () => { est.menuAberto = !est.menuAberto; render(); }, { expandido: est.menuAberto ? "true" : "false" }) : null,
        botaoIcone("recolher", "Recolher painel", () => alternarRecolhido(true)),
      ),
      logado && est.menuAberto ? h("div", { class: "menu", attrs: { role: "menu" } },
        est.usuario ? h("div", { class: "menu-usuario" },
          h("strong", { text: est.usuario.nome || "" }),
          h("span", { text: est.usuario.email || "" }),
        ) : null,
        h("button", {
          class: "menu-item",
          attrs: { type: "button", role: "menuitem" },
          on: { click: async () => { await enviar("sair"); irParaLogin("Você saiu. Para entrar de novo, cole o token."); } },
          text: "Sair",
        }),
      ) : null,
    );
  }

  function renderCorpo() {
    if (est.fase === "iniciando") return esqueleto();
    if (est.fase === "login") return renderLogin();
    const c = est.conversa;
    if (c.tipo === "nenhuma") return vazio("Abra uma conversa", "Escolha um contato à esquerda para ver a etapa do funil, as tarefas e os modelos.");
    if (c.tipo === "grupo") return vazio("Conversa em grupo: abra a conversa individual", "O painel funciona com um contato por vez.");
    if (!c.telefone) return renderSemTelefone(c);
    if (est.carregando && !est.painel) return esqueleto();
    if (est.erro) {
      return h("div", { class: "cartao estado-erro" },
        h("div", { class: "estado-titulo" }, icone("alerta"), h("span", { text: "Não deu para carregar" })),
        h("p", { class: "texto-2", text: est.erro }),
        h("button", { class: "btn btn-primario", attrs: { type: "button" }, on: { click: () => carregarPainel() }, text: "Tentar de novo" }),
      );
    }
    const p = est.painel;
    if (!p) return esqueleto();
    if (p.encontrado === false) return renderSemLead(p);
    return [
      renderCartao(p),
      renderAlerta(p),
      renderAcoes(p),
      renderConsultoria(p),
      renderQualificacao(p),
      renderTarefas(p),
      renderNotas(p),
      renderModelos(p),
      h("p", { class: "rodape", text: "A extensão nunca envia mensagens. Você revisa e aperta enviar." }),
    ];
  }

  /** Conversa sem número visível (o WhatsApp esconde o telefone de alguns contatos). */
  function renderSemTelefone(c) {
    const ui = est.ui;
    const buscar = (ev) => {
      ev.preventDefault();
      let d = String(ui.telefoneDigitado || "").replace(/\D/g, "");
      if (d.length === 10 || d.length === 11) d = "55" + d;
      if (d.length < 12 || d.length > 15 || !W.definirTelefoneDaConversa(c.chave, d)) {
        ui.avisos.semTelefone = { tipo: "erro", texto: "Digite o número com DDD, por exemplo 62 99999-8888." };
        render();
      }
    };
    return h("form", { class: "cartao sem-lead", on: { submit: buscar }, attrs: { novalidate: "", "data-secao": "sem-telefone" } },
      h("h2", { class: "secao-titulo" }, icone("usuario", 15), h("span", { text: c.nome ? `Qual é o número de ${c.nome}?` : "Qual é o número deste contato?" })),
      h("p", { class: "texto-2", text: "O WhatsApp não mostra o número desta conversa. Clique no nome do contato no topo da conversa: quando os dados do contato abrirem, o painel pega o número sozinho. Ou digite abaixo." }),
      aviso("semTelefone"),
      h("label", { class: "campo" },
        h("span", { class: "rotulo", text: "Número com DDD" }),
        h("input", {
          class: "entrada",
          type: "tel",
          attrs: { placeholder: "62 99999-8888", autocomplete: "off", inputmode: "tel", "data-chave": "telefoneDigitado", name: "telefoneDigitado" },
          value: ui.telefoneDigitado,
          on: { input: (e) => { ui.telefoneDigitado = e.target.value; } },
        }),
      ),
      h("button", { class: "btn btn-primario btn-largo", attrs: { type: "submit" }, text: "Buscar no Comercial" }),
    );
  }

  function vazio(titulo, texto) {
    return h("div", { class: "cartao vazio" },
      h("div", { class: "vazio-marca" }, marca(40)),
      h("p", { class: "vazio-titulo", text: titulo }),
      texto ? h("p", { class: "texto-2", text: texto }) : null,
    );
  }

  function esqueleto() {
    const linha = (w) => h("div", { class: "sk", attrs: { style: `width:${w}%` } });
    return h("div", { class: "esqueleto", attrs: { "aria-busy": "true", "aria-label": "Carregando" } },
      h("div", { class: "cartao" }, linha(70), linha(45), h("div", { class: "sk sk-bloco" }), linha(55)),
      h("div", { class: "cartao" }, linha(40), h("div", { class: "sk-pilulas" }, h("div", { class: "sk sk-pilula" }), h("div", { class: "sk sk-pilula" }))),
      h("div", { class: "cartao" }, linha(35), linha(80), linha(65)),
    );
  }

  function aviso(secao) {
    const a = est.ui.avisos[secao];
    if (!a) return null;
    return h("p", { class: `aviso aviso-${a.tipo}`, attrs: { role: a.tipo === "erro" ? "alert" : "status" }, text: a.texto });
  }

  function secao(titulo, conteudo, extra = {}) {
    return h("section", { class: `cartao secao ${extra.class || ""}`, attrs: { "data-secao": extra.id } },
      h("h2", { class: "secao-titulo" }, extra.icone ? icone(extra.icone, 15) : null, h("span", { text: titulo }), extra.contador != null ? h("span", { class: "contador", text: String(extra.contador) }) : null),
      conteudo,
    );
  }

  // ------------------------------------------------------------------ login
  function renderLogin() {
    const bases = est.bases.length ? est.bases : [{ url: "https://app.avanteza.com.br/comercial/api/ext", nome: "app.avanteza.com.br (padrão)" }];
    const baseAtual = est.baseEscolhida || est.base || bases[0].url;
    const entrar = async (ev) => {
      ev.preventDefault();
      const token = est.tokenDigitado.trim();
      if (!token) { est.avisoLogin = "Cole o token da extensão."; render(); return; }
      est.entrando = true;
      est.avisoLogin = null;
      render();
      const base = est.baseEscolhida || est.base || bases[0].url;
      const r = await enviar("login", { token, base });
      est.entrando = false;
      if (!r.ok) {
        est.avisoLogin = r.erro;
        render();
        return;
      }
      est.tokenDigitado = "";
      est.fase = "app";
      est.usuario = r.dados.usuario;
      est.base = base;
      est.avisoLogin = null;
      est.ui = novaUi();
      render();
      if (est.conversa.tipo === "individual" && est.conversa.telefone) carregarPainel();
    };
    return h("form", { class: "cartao login", on: { submit: entrar }, attrs: { novalidate: "" } },
      h("h2", { class: "login-titulo", text: "Entrar" }),
      h("p", { class: "texto-2", text: "Cole o token da extensão. Gere em Comercial → Configurações → Extensão do WhatsApp. Ele aparece uma vez só." }),
      est.avisoLogin ? h("p", { class: "aviso aviso-erro", attrs: { role: "alert" }, text: est.avisoLogin }) : null,
      h("label", { class: "campo" },
        h("span", { class: "rotulo", text: "Token" }),
        h("input", {
          class: "entrada",
          type: "password",
          attrs: { placeholder: "avz_ext_…", autocomplete: "off", spellcheck: "false", "data-chave": "token", name: "token" },
          value: est.tokenDigitado,
          on: { input: (e) => { est.tokenDigitado = e.target.value; } },
        }),
      ),
      h("details", { class: "avancado" },
        h("summary", { text: "Avançado" }),
        h("label", { class: "campo" },
          h("span", { class: "rotulo", text: "Endereço da API" }),
          h("select", { class: "entrada", attrs: { "data-chave": "base", name: "base" }, on: { change: (e) => { est.baseEscolhida = e.target.value; } } },
            bases.map((b) => h("option", { value: b.url, selected: b.url === baseAtual, text: b.nome })),
          ),
        ),
      ),
      h("button", { class: "btn btn-destaque btn-largo", attrs: { type: "submit" }, disabled: est.entrando, text: est.entrando ? "Conferindo…" : "Entrar" }),
      h("p", { class: "nota-privacidade", text: "O token fica só neste navegador e pode ser revogado no Comercial. Nada dos clientes é guardado aqui." }),
    );
  }

  // ------------------------------------------------------------------ sem cadastro
  function renderSemLead(p) {
    const ui = est.ui;
    const ocupado = ui.ocupado.has("criar");
    const criar = (ev) => {
      ev.preventDefault();
      const nome = (ui.novoNome || "").trim();
      if (!nome) { ui.avisos.semLead = { tipo: "erro", texto: "Informe o nome do contato." }; render(); return; }
      executar("criar", "semLead", "criarOportunidade", { telefone: p.telefone || est.conversa.telefone, nome, empresa: ui.novaEmpresa }, {
        depois: (d) => toast(d && d.existente ? "Esse contato já tinha cadastro." : "Lead criado em Novos."),
      });
    };
    return h("form", { class: "cartao sem-lead", on: { submit: criar } },
      h("h2", { class: "secao-titulo" }, icone("usuario", 15), h("span", { text: "Contato sem cadastro" })),
      h("p", { class: "texto-2", text: "Este número ainda não está no Comercial. Crie o lead para acompanhar no funil." }),
      aviso("semLead"),
      campoTexto("Nome", "novoNome", ui.novoNome || "", (v) => { ui.novoNome = v; }, { obrigatorio: true }),
      campoTexto("Empresa (opcional)", "novaEmpresa", ui.novaEmpresa, (v) => { ui.novaEmpresa = v; }),
      h("label", { class: "campo" },
        h("span", { class: "rotulo", text: "Telefone" }),
        h("input", { class: "entrada", readOnly: true, value: telefoneBonito(p.telefone || est.conversa.telefone), attrs: { "aria-readonly": "true", name: "telefone" } }),
      ),
      h("button", { class: "btn btn-destaque btn-largo", attrs: { type: "submit" }, disabled: ocupado, text: ocupado ? "Criando…" : "Criar lead e oportunidade" }),
    );
  }

  function campoTexto(rotulo, chave, valor, aoMudar, extra = {}) {
    return h("label", { class: "campo" },
      h("span", { class: "rotulo", text: rotulo }),
      h("input", {
        class: "entrada",
        type: extra.tipo || "text",
        value: valor,
        attrs: { "data-chave": chave, name: chave, placeholder: extra.placeholder, maxlength: extra.max || 200, required: extra.obrigatorio ? "" : null },
        on: { input: (e) => aoMudar(e.target.value) },
      }),
    );
  }

  // ------------------------------------------------------------------ (1) cartão da oportunidade
  function renderCartao(p) {
    const lead = p.lead || {};
    const c = p.cartao || {};
    const acao = c.acao || null;
    const tom = acao && TONS.has(acao.tom) ? acao.tom : "neutro";
    const dias = diasNaEtapa(c.diasNaEtapa);
    return h("section", { class: "cartao oportunidade", attrs: { "data-secao": "cartao" } },
      h("div", { class: "lead-topo" },
        h("div", { class: "lead-nomes" },
          h("p", { class: "lead-nome", text: lead.nome || "Sem nome" }),
          lead.empresa ? h("p", { class: "lead-empresa", text: lead.empresa }) : null,
        ),
        c.oportunidade && typeof c.oportunidade.valor === "number"
          ? h("span", { class: "valor", attrs: { title: "Valor da oportunidade" }, text: fmtMoeda.format(c.oportunidade.valor) })
          : null,
      ),
      h("div", { class: "chips" },
        c.colunaNome ? h("span", { class: `chip chip-etapa etapa-${c.coluna || ""}`, text: c.colunaNome }) : null,
        c.tentativa && c.tentativa >= 2 ? h("span", { class: "chip chip-tentativa", text: `${c.tentativa}ª tentativa` }) : null,
        dias ? h("span", { class: "chip chip-leve", text: dias }) : null,
      ),
      acao && acao.texto ? h("div", { class: `acao tom-${tom}`, attrs: { "data-tom": tom } },
        h("div", { class: "acao-topo" },
          h("span", { class: "acao-quem", text: `Próximo passo · ${QUEM[acao.quem] || "—"}` }),
          acao.urgente ? h("span", { class: "chip chip-urgente", text: "Urgente" }) : null,
        ),
        h("p", { class: "acao-texto", text: acao.texto }),
      ) : null,
      c.coluna === "perdido" && c.motivo ? h("p", { class: "texto-2 motivo-perda", text: `Motivo da perda: ${c.motivo}` }) : null,
      h("div", { class: "links" },
        c.linkFunil ? linkSeguro(c.linkFunil, [h("span", { text: "Abrir no Funil" }), icone("externo", 14)], "link link-forte") : null,
        c.oportunidade && c.oportunidade.link ? linkSeguro(c.oportunidade.link, [h("span", { text: "Oportunidade" }), icone("externo", 14)]) : null,
      ),
    );
  }

  // ------------------------------------------------------------------ (2) alerta
  function renderAlerta(p) {
    const a = p.cartao && p.cartao.alerta;
    if (!a || !a.texto) return null;
    return h("div", { class: "alerta", attrs: { role: "alert", "data-secao": "alerta" } }, icone("alerta", 18), h("span", { text: a.texto }));
  }

  // ------------------------------------------------------------------ (3) ações da etapa
  function abrirMotivo(para, sugerido) {
    const ui = est.ui;
    const lead = est.painel.lead;
    ui.motivoForm = { para, sugerido: sugerido || null, motivos: null, carregando: true, erro: null, motivoId: "", detalhe: "" };
    render();
    enviar("motivos", { leadId: lead.id }).then((r) => {
      if (ui !== est.ui || !ui.motivoForm) return;
      const f = ui.motivoForm;
      f.carregando = false;
      if (!r.ok) { f.erro = r.erro; render(); return; }
      f.motivos = Array.isArray(r.dados.motivos) ? r.dados.motivos : [];
      if (f.sugerido) {
        const alvo = String(f.sugerido).trim().toLowerCase();
        const m = f.motivos.find((x) => String(x.id).toLowerCase() === alvo || String(x.nome || "").trim().toLowerCase() === alvo);
        if (m) f.motivoId = String(m.id);
      }
      render();
    });
  }

  function mover(para, extras = {}) {
    const lead = est.painel.lead;
    const nome = (est.painel.colunas || []).find((c) => c.chave === para)?.nome || para;
    return executar(`mover:${para}`, "acoes", "mover", { leadId: lead.id, para, ...extras }, {
      sucesso: `Movido para ${nome}.`,
      depois: () => { est.ui.motivoForm = null; est.ui.moverPara = ""; },
    });
  }

  function renderAcoes(p) {
    const ui = est.ui;
    const acoes = Array.isArray(p.acoes) ? p.acoes : [];
    const colunaAtual = p.cartao && p.cartao.coluna;
    const colunas = (Array.isArray(p.colunas) ? p.colunas : []).filter((c) => c.chave !== colunaAtual);
    const algumOcupado = [...ui.ocupado].some((k) => k.startsWith("mover:"));

    const botoes = acoes.map((a) => {
      const perder = a.para === "perdido";
      const classe = a.tipo === "consultoria" ? "btn-destaque" : perder ? "btn-perigo" : "btn-primario";
      return h("button", {
        class: `btn ${classe}`,
        attrs: { type: "button", "data-acao": a.id },
        disabled: algumOcupado,
        on: {
          click: () => {
            if (a.tipo === "consultoria") { abrirAgenda(); return; }
            if (!a.para) return;
            if (a.pedeMotivo || a.para === "perdido") abrirMotivo(a.para, a.motivoSugerido);
            else mover(a.para);
          },
        },
        text: ui.ocupado.has(`mover:${a.para}`) ? "Movendo…" : a.rotulo,
      });
    });

    return secao("Ações da etapa", [
      aviso("acoes"),
      botoes.length ? h("div", { class: "pilulas" }, botoes) : h("p", { class: "texto-2", text: "Nenhuma ação sugerida agora." }),
      ui.motivoForm ? renderMotivoForm() : null,
      colunas.length ? h("div", { class: "mover-para" },
        h("label", { class: "rotulo", attrs: { for: "avz-mover" }, text: "Mover para" }),
        h("div", { class: "linha" },
          h("select", {
            class: "entrada",
            attrs: { id: "avz-mover", "data-chave": "moverPara", name: "moverPara" },
            on: { change: (e) => { ui.moverPara = e.target.value; render(); } },
          },
            h("option", { value: "", text: "Escolha a etapa", selected: !ui.moverPara }),
            colunas.map((c) => h("option", { value: c.chave, text: c.nome, selected: ui.moverPara === c.chave })),
          ),
          h("button", {
            class: "btn btn-secundario",
            attrs: { type: "button", "data-acao": "mover-para" },
            disabled: !ui.moverPara || algumOcupado,
            on: {
              click: () => {
                if (!ui.moverPara) return;
                if (ui.moverPara === "perdido") abrirMotivo("perdido", null);
                else mover(ui.moverPara);
              },
            },
            text: "Mover",
          }),
        ),
      ) : null,
    ], { id: "acoes" });
  }

  function renderMotivoForm() {
    const f = est.ui.motivoForm;
    const nomeDestino = (est.painel.colunas || []).find((c) => c.chave === f.para)?.nome || f.para;
    const exige = f.para === "perdido";
    const confirmar = () => {
      if (exige && !f.motivoId) { f.erro = "Escolha o motivo para marcar como perdido."; render(); return; }
      const extras = {};
      if (f.motivoId) extras.motivoId = f.motivoId;
      if (f.detalhe.trim()) extras.motivoDetalhe = f.detalhe.trim();
      mover(f.para, extras);
    };
    return h("div", { class: "subcartao motivo", attrs: { "data-secao": "motivo" } },
      h("p", { class: "subtitulo", text: `Mover para ${nomeDestino}` }),
      f.erro ? h("p", { class: "aviso aviso-erro", attrs: { role: "alert" }, text: f.erro }) : null,
      f.carregando ? h("p", { class: "texto-2", text: "Carregando motivos…" }) : h("label", { class: "campo" },
        h("span", { class: "rotulo", text: exige ? "Motivo (obrigatório)" : "Motivo" }),
        h("select", {
          class: "entrada",
          attrs: { "data-chave": "motivo", name: "motivo" },
          on: { change: (e) => { f.motivoId = e.target.value; f.erro = null; render(); } },
        },
          h("option", { value: "", text: "Escolha o motivo", selected: !f.motivoId }),
          (f.motivos || []).map((m) => h("option", { value: String(m.id), text: m.nome, selected: String(m.id) === f.motivoId })),
        ),
      ),
      campoTexto("Detalhe (opcional)", "motivoDetalhe", f.detalhe, (v) => { f.detalhe = v; }, { max: 500 }),
      h("div", { class: "linha" },
        h("button", {
          class: `btn ${exige ? "btn-perigo-cheio" : "btn-primario"}`,
          attrs: { type: "button", "data-acao": "confirmar-motivo" },
          disabled: f.carregando || (exige && !f.motivoId) || est.ui.ocupado.has(`mover:${f.para}`),
          on: { click: confirmar },
          text: est.ui.ocupado.has(`mover:${f.para}`) ? "Movendo…" : "Confirmar",
        }),
        h("button", { class: "btn btn-fantasma", attrs: { type: "button" }, on: { click: () => { est.ui.motivoForm = null; render(); } }, text: "Cancelar" }),
      ),
    );
  }

  // ------------------------------------------------------------------ consultoria
  function abrirAgenda() {
    const ui = est.ui;
    const lead = est.painel.lead;
    ui.consultoriaMarcada = null;
    ui.agenda = { carregando: true, erro: null, horarios: [], escolhido: "", email: lead.email || "" };
    render();
    raiz.querySelector('[data-secao="consultoria"]')?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    enviar("horarios", { leadId: lead.id }).then((r) => {
      if (ui !== est.ui || !ui.agenda) return;
      ui.agenda.carregando = false;
      if (!r.ok) ui.agenda.erro = r.erro;
      else ui.agenda.horarios = Array.isArray(r.dados.horarios) ? r.dados.horarios : [];
      render();
    });
  }

  async function confirmarConsultoria() {
    const ui = est.ui;
    const ag = ui.agenda;
    if (!ag || !ag.escolhido) return;
    const lead = est.painel.lead;
    ag.erro = null;
    ui.ocupado.add("consultoria");
    render();
    const r = await enviar("marcarConsultoria", { leadId: lead.id, inicio: ag.escolhido, email: ag.email });
    ui.ocupado.delete("consultoria");
    if (ui !== est.ui) return;
    if (!r.ok) {
      if (r.status === 401) return;
      if (r.status === 409) {
        ag.erro = "Esse horário acabou de ser ocupado. Escolha outro.";
        ag.escolhido = "";
        render();
        abrirAgendaRecarregar(ag);
        return;
      }
      ag.erro = r.erro;
      render();
      return;
    }
    const c = (r.dados && r.dados.consultoria) || {};
    ui.agenda = null;
    ui.consultoriaMarcada = { rotulo: c.rotulo || dataHora(c.inicio), meet: c.meet || null };
    toast("Consultoria marcada.");
    await carregarPainel({ silencioso: true });
  }

  function abrirAgendaRecarregar(ag) {
    const ui = est.ui;
    enviar("horarios", { leadId: est.painel.lead.id }).then((r) => {
      if (ui !== est.ui || ui.agenda !== ag) return;
      if (r.ok) ag.horarios = Array.isArray(r.dados.horarios) ? r.dados.horarios : [];
      render();
    });
  }

  function renderConsultoria(p) {
    const ui = est.ui;
    const agora = Date.now();
    const lista = (Array.isArray(p.consultorias) ? p.consultorias : []).slice()
      .sort((a, b) => (data(b.inicio)?.getTime() || 0) - (data(a.inicio)?.getTime() || 0));
    const proximas = lista.filter((c) => c.status === "SCHEDULED" && (data(c.inicio)?.getTime() || 0) >= agora).reverse();
    const passadas = lista.filter((c) => !proximas.includes(c));
    const STATUS = { SCHEDULED: "Marcada", COMPLETED: "Realizada", CANCELLED: "Cancelada" };

    const item = (c, futura) => h("li", { class: `consultoria ${futura ? "futura" : "passada"}` },
      h("div", { class: "consultoria-info" },
        h("span", { class: "consultoria-data", text: dataHora(c.inicio) }),
        h("span", { class: `chip chip-mini status-${String(c.status || "").toLowerCase()}`, text: STATUS[c.status] || c.status || "" }),
      ),
      c.meet && c.status !== "CANCELLED" ? linkSeguro(c.meet, [icone("video", 14), h("span", { text: futura ? "Entrar no Meet" : "Link do Meet" })], "link") : null,
    );

    const ag = ui.agenda;
    return secao("Consultoria", [
      ui.consultoriaMarcada ? h("div", { class: "sucesso", attrs: { role: "status" } },
        h("p", { class: "sucesso-titulo", text: `Consultoria marcada: ${ui.consultoriaMarcada.rotulo || ""}` }),
        ui.consultoriaMarcada.meet ? linkSeguro(ui.consultoriaMarcada.meet, [icone("video", 14), h("span", { text: "Link do Meet" })], "link link-forte") : null,
        h("p", { class: "texto-2", text: "Lembrete de 1 h sai automático." }),
      ) : null,
      proximas.length ? h("ul", { class: "lista" }, proximas.map((c) => item(c, true))) : null,
      passadas.length ? h("ul", { class: "lista" }, passadas.slice(0, 3).map((c) => item(c, false))) : null,
      !lista.length && !ag && !ui.consultoriaMarcada ? h("p", { class: "texto-2", text: "Nenhuma consultoria ainda." }) : null,
      ag ? h("div", { class: "subcartao agenda", attrs: { "data-secao": "agenda" } },
        h("p", { class: "subtitulo", text: "Escolha um horário" }),
        ag.erro ? h("p", { class: "aviso aviso-erro", attrs: { role: "alert" }, text: ag.erro }) : null,
        ag.carregando ? h("p", { class: "texto-2", text: "Buscando horários livres…" }) : null,
        !ag.carregando && !ag.horarios.length && !ag.erro ? h("p", { class: "texto-2", text: "Sem horários livres nos próximos dias." }) : null,
        ag.horarios.length ? h("div", { class: "horarios", attrs: { role: "radiogroup", "aria-label": "Horários" } },
          ag.horarios.map((hr) => h("button", {
            class: `horario ${ag.escolhido === hr.inicio ? "escolhido" : ""}`,
            attrs: { type: "button", role: "radio", "aria-checked": ag.escolhido === hr.inicio ? "true" : "false", "data-inicio": hr.inicio },
            on: { click: () => { ag.escolhido = hr.inicio; ag.erro = null; render(); } },
            text: hr.rotulo || dataHora(hr.inicio),
          })),
        ) : null,
        campoTexto("E-mail do lead (opcional)", "emailConsultoria", ag.email, (v) => { ag.email = v; }, { tipo: "email", placeholder: "nome@empresa.com.br" }),
        h("div", { class: "linha" },
          h("button", {
            class: "btn btn-destaque",
            attrs: { type: "button", "data-acao": "confirmar-consultoria" },
            disabled: !ag.escolhido || ui.ocupado.has("consultoria"),
            on: { click: confirmarConsultoria },
            text: ui.ocupado.has("consultoria") ? "Marcando…" : "Confirmar horário",
          }),
          h("button", { class: "btn btn-fantasma", attrs: { type: "button" }, on: { click: () => { ui.agenda = null; render(); } }, text: "Cancelar" }),
        ),
      ) : h("button", {
        class: "btn btn-secundario",
        attrs: { type: "button", "data-acao": "marcar-consultoria" },
        on: { click: abrirAgenda },
      }, icone("calendario", 16), h("span", { text: "Marcar consultoria" })),
    ], { id: "consultoria", icone: "calendario" });
  }

  // ------------------------------------------------------------------ qualificação
  function renderQualificacao(p) {
    const q = p.qualificacao || {};
    const lead = p.lead || {};
    const simNao = (v) => (v === true ? "Sim" : v === false ? "Não" : null);
    const pares = [
      ["Segmento", q.segmento],
      ["Faturamento", q.faturamento || (typeof lead.faturamentoMensal === "number" ? fmtMoeda.format(lead.faturamentoMensal) + "/mês" : null)],
      ["Canais", Array.isArray(q.canais) && q.canais.length ? q.canais.join(", ") : null],
      ["Já vende em marketplace", simNao(q.jaVendeMarketplace)],
      ["Loja física", q.lojaFisica],
      ["CNPJ", q.cnpj],
      ["Tipo de estoque", q.tipoEstoque],
      ["Produto indicado", q.produtoIndicado],
      ["Dor", q.dor],
      ["ICP", lead.icpQualificado === true ? "Qualificado" : null],
      ["E-mail", lead.email],
      ["Anúncio", lead.anuncio],
    ].filter(([, v]) => v !== null && v !== undefined && String(v).trim() !== "");
    return secao("Qualificação", pares.length
      ? h("dl", { class: "kv" }, pares.map(([k, v]) => [h("dt", { text: k }), h("dd", { text: String(v) })]))
      : h("p", { class: "texto-2", text: "A Júlia ainda não coletou dados deste lead." }),
    { id: "qualificacao" });
  }

  // ------------------------------------------------------------------ (4) tarefas
  function prazoParaIso(diaYmd) {
    // Só a data: vale até o fim do dia (23:59 local), para não nascer "atrasada".
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(diaYmd || "");
    if (!m) return undefined;
    return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 23, 59, 0).toISOString();
  }

  function renderTarefas(p) {
    const ui = est.ui;
    const t = p.tarefas || {};
    const abertas = Array.isArray(t.abertas) ? t.abertas : [];
    const concluidas = Array.isArray(t.concluidasHoje) ? t.concluidasHoje : [];
    const lead = p.lead;

    const linhaTarefa = (tf, concluida) => {
      const chave = `tarefa:${tf.id}`;
      return h("li", { class: `tarefa ${tf.atrasada && !concluida ? "atrasada" : ""} ${concluida ? "feita" : ""}`, attrs: { "data-tarefa": tf.id } },
        h("label", { class: "tarefa-check" },
          h("input", {
            type: "checkbox",
            checked: concluida,
            disabled: ui.ocupado.has(chave),
            attrs: { "aria-label": concluida ? `Reabrir: ${tf.titulo}` : `Concluir: ${tf.titulo}` },
            on: {
              change: () => executar(chave, "tarefas", "atualizarTarefa", { id: tf.id, status: concluida ? "ABERTA" : "CONCLUIDA" }, {
                sucesso: concluida ? "Tarefa reaberta." : "Tarefa concluída.",
              }),
            },
          }),
          h("span", { class: "tarefa-titulo", text: tf.titulo }),
        ),
        tf.prazoEm && !concluida ? h("span", { class: "tarefa-prazo", text: tf.atrasada ? `Atrasada · ${prazo(tf.prazoEm)}` : prazo(tf.prazoEm) }) : null,
      );
    };

    const adicionar = (ev) => {
      ev.preventDefault();
      const titulo = ui.tarefaTitulo.trim();
      if (!titulo) { ui.avisos.tarefas = { tipo: "erro", texto: "Escreva a tarefa." }; render(); return; }
      executar("novaTarefa", "tarefas", "criarTarefa", { leadId: lead.id, titulo, prazoEm: prazoParaIso(ui.tarefaPrazo) }, {
        sucesso: "Tarefa criada.",
        depois: () => { ui.tarefaTitulo = ""; ui.tarefaPrazo = ""; },
      });
    };

    return secao("Tarefas", [
      aviso("tarefas"),
      abertas.length ? h("ul", { class: "lista" }, abertas.map((tf) => linhaTarefa(tf, false))) : h("p", { class: "texto-2", text: "Nenhuma tarefa aberta." }),
      concluidas.length ? h("details", {
        class: "concluidas",
        open: ui.concluidasAbertas ? "" : null,
        on: { toggle: (e) => { ui.concluidasAbertas = e.target.open; } },
      },
        h("summary", { text: `Concluídas hoje: ${concluidas.length}` }),
        h("ul", { class: "lista" }, concluidas.map((tf) => linhaTarefa(tf, true))),
      ) : null,
      h("form", { class: "nova-tarefa", on: { submit: adicionar } },
        h("input", {
          class: "entrada",
          attrs: { placeholder: "Nova tarefa", "data-chave": "tarefaTitulo", name: "tarefaTitulo", maxlength: 300, "aria-label": "Nova tarefa" },
          value: ui.tarefaTitulo,
          on: { input: (e) => { ui.tarefaTitulo = e.target.value; } },
        }),
        h("div", { class: "linha" },
          h("input", {
            class: "entrada entrada-data",
            type: "date",
            attrs: { "data-chave": "tarefaPrazo", name: "tarefaPrazo", "aria-label": "Prazo (opcional)", title: "Prazo (opcional)" },
            value: ui.tarefaPrazo,
            on: { input: (e) => { ui.tarefaPrazo = e.target.value; } },
          }),
          h("button", { class: "btn btn-primario", attrs: { type: "submit", "data-acao": "criar-tarefa" }, disabled: ui.ocupado.has("novaTarefa"), text: ui.ocupado.has("novaTarefa") ? "Salvando…" : "Adicionar" }),
        ),
      ),
    ], { id: "tarefas", contador: abertas.length || null });
  }

  // ------------------------------------------------------------------ (5) notas
  function renderNotas(p) {
    const ui = est.ui;
    const notas = Array.isArray(p.notas) ? p.notas : [];
    const mostradas = ui.notasTodas ? notas : notas.slice(0, 3);
    const lead = p.lead;

    const salvar = (ev) => {
      ev.preventDefault();
      const texto = ui.notaTexto.trim();
      if (!texto) { ui.avisos.notas = { tipo: "erro", texto: "Escreva a nota." }; render(); return; }
      executar("novaNota", "notas", "criarNota", { leadId: lead.id, texto }, {
        sucesso: "Nota salva.",
        depois: () => { ui.notaTexto = ""; },
      });
    };
    const resumir = () => executar("resumo", "notas", "resumirConversa", { leadId: lead.id }, {
      sucesso: "Resumo salvo como nota.",
      // 503 = IA não configurada no servidor
      erros: { 503: "Resumo com IA indisponível agora. Escreva a nota à mão." },
    });

    return secao("Notas", [
      aviso("notas"),
      mostradas.length ? h("ul", { class: "lista notas" }, mostradas.map((n) => h("li", { class: "nota" },
        h("p", { class: "nota-texto", text: n.texto }),
        h("p", { class: "nota-meta" },
          h("span", { text: [n.autor, relativo(n.em)].filter(Boolean).join(" · ") }),
          n.origem ? h("span", { class: "chip chip-mini", text: n.origem === "extensao" ? "extensão" : n.origem }) : null,
        ),
      ))) : h("p", { class: "texto-2", text: "Nenhuma nota ainda." }),
      notas.length > 3 ? h("button", {
        class: "btn-link",
        attrs: { type: "button" },
        on: { click: () => { ui.notasTodas = !ui.notasTodas; render(); } },
        text: ui.notasTodas ? "Mostrar menos" : `Ver todas (${notas.length})`,
      }) : null,
      h("form", { class: "nova-nota", on: { submit: salvar } },
        h("textarea", {
          class: "entrada",
          attrs: { rows: 3, placeholder: "Escreva uma nota…", "data-chave": "notaTexto", name: "notaTexto", maxlength: 10000, "aria-label": "Nova nota" },
          value: ui.notaTexto,
          on: { input: (e) => { ui.notaTexto = e.target.value; } },
        }),
        h("div", { class: "linha" },
          h("button", { class: "btn btn-primario", attrs: { type: "submit", "data-acao": "salvar-nota" }, disabled: ui.ocupado.has("novaNota"), text: ui.ocupado.has("novaNota") ? "Salvando…" : "Salvar nota" }),
          h("button", {
            class: "btn btn-secundario",
            attrs: { type: "button", "data-acao": "resumir" },
            disabled: ui.ocupado.has("resumo"),
            on: { click: resumir },
          }, icone("ia", 15), h("span", { text: ui.ocupado.has("resumo") ? "Resumindo…" : "Resumir conversa com IA" })),
        ),
      ),
    ], { id: "notas" });
  }

  // ------------------------------------------------------------------ modelos
  function renderModelos(p) {
    const ui = est.ui;
    const modelos = Array.isArray(p.modelos) ? p.modelos : [];
    if (!modelos.length) return secao("Modelos", h("p", { class: "texto-2", text: "Nenhum modelo para este lead." }), { id: "modelos" });
    const sugeridos = modelos.filter((m) => m.sugerido);
    const resto = modelos.filter((m) => !m.sugerido);
    const grupos = [
      ["Retomada", resto.filter((m) => m.grupo === "retomada")],
      ["Modelos da Meta", resto.filter((m) => m.grupo === "meta")],
      ["Outros", resto.filter((m) => m.grupo !== "retomada" && m.grupo !== "meta")],
    ].filter(([, lista]) => lista.length);

    const cartaoModelo = (m, destaque) => {
      const aberto = ui.modelosExpandidos.has(m.id);
      const faltando = Array.isArray(m.faltando) ? m.faltando.filter(Boolean) : [];
      return h("li", { class: `modelo ${destaque ? "sugerido" : ""}`, attrs: { "data-modelo": m.id } },
        h("div", { class: "modelo-topo" },
          h("span", { class: "modelo-titulo", text: m.titulo }),
          destaque ? h("span", { class: "chip chip-sugerido", text: "Sugerido" }) : null,
        ),
        h("p", { class: `modelo-texto ${aberto ? "aberto" : ""}`, text: m.texto }),
        String(m.texto || "").length > 140 ? h("button", {
          class: "btn-link",
          attrs: { type: "button" },
          on: { click: () => { aberto ? ui.modelosExpandidos.delete(m.id) : ui.modelosExpandidos.add(m.id); render(); } },
          text: aberto ? "Ver menos" : "Ver tudo",
        }) : null,
        faltando.length ? h("p", { class: "faltando", attrs: { role: "note" } }, icone("alerta", 14), h("span", { text: `faltou: ${faltando.map((f) => `{${f}}`).join(", ")}` })) : null,
        h("button", {
          class: `btn ${destaque ? "btn-destaque" : "btn-secundario"} btn-largo`,
          attrs: { type: "button", "data-acao": "inserir" },
          on: {
            click: () => {
              const r = W.inserirTextoNaCaixa(String(m.texto || ""));
              if (r.ok) toast("Texto colocado na caixa. Revise e aperte enviar.");
              else toast(r.motivo || "Não consegui colocar o texto.", "erro");
            },
          },
        }, icone("texto", 15), h("span", { text: "Inserir na conversa" })),
      );
    };

    return secao("Modelos", [
      sugeridos.length ? h("ul", { class: "lista modelos" }, sugeridos.map((m) => cartaoModelo(m, true))) : null,
      grupos.map(([nome, lista]) => h("div", { class: "grupo-modelos" },
        h("p", { class: "grupo-titulo", text: nome }),
        h("ul", { class: "lista modelos" }, lista.map((m) => cartaoModelo(m, false))),
      )),
    ], { id: "modelos" });
  }

  // ------------------------------------------------------------------ estilos (shadow root)
  function CSS() {
    return `
:host { all: initial; }
* { box-sizing: border-box; }
.casca {
  --marinho: #0B1B33; --creme: #F5F0E6; --areia: #EAD9C2; --laranja: #FF6A1F;
  --fundo: #F5F0E6; --cartao: #FFFDF9; --cartao-a: rgba(255, 253, 249, 0.74);
  --sub: rgba(234, 217, 194, 0.42); --borda: rgba(11, 27, 51, 0.10); --borda-forte: rgba(11, 27, 51, 0.22);
  --texto: #0B1B33; --texto-2: #4A5A73; --link: #0B1B33;
  --primario-fundo: #0B1B33; --primario-texto: #F5F0E6;
  --sombra: 0 10px 30px -12px rgba(11, 27, 51, 0.22), 0 1px 2px rgba(11, 27, 51, 0.06);
  --sombra-suave: 0 1px 2px rgba(11, 27, 51, 0.08);
  --parado-fundo: #FDE8E5; --parado-texto: #8E1B0F; --parado-borda: #F3B4AA;
  --atencao-fundo: #FCF0D3; --atencao-texto: #714400; --atencao-borda: #EBCB82;
  --ok-fundo: #DDF3E5; --ok-texto: #0D5F34; --ok-borda: #9FD8B4;
  --neutro-fundo: rgba(11, 27, 51, 0.05); --neutro-texto: #3E4D66; --neutro-borda: rgba(11, 27, 51, 0.12);
  --pele: rgba(11, 27, 51, 0.06);
  font-family: "Plus Jakarta Sans", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
  font-size: 13px; line-height: 1.45; color: var(--texto);
  -webkit-font-smoothing: antialiased;
}
@media (prefers-color-scheme: dark) {
  .casca {
    --fundo: #081428; --cartao: #12223D; --cartao-a: rgba(24, 41, 70, 0.62);
    --sub: rgba(245, 240, 230, 0.05); --borda: rgba(245, 240, 230, 0.10); --borda-forte: rgba(245, 240, 230, 0.24);
    --texto: #F5F0E6; --texto-2: #B8C2D3; --link: #F5F0E6;
    --primario-fundo: #F5F0E6; --primario-texto: #0B1B33;
    --sombra: 0 12px 32px -14px rgba(0, 0, 0, 0.6), 0 1px 2px rgba(0, 0, 0, 0.3);
    --sombra-suave: 0 1px 2px rgba(0, 0, 0, 0.3);
    --parado-fundo: rgba(240, 82, 62, 0.16); --parado-texto: #FFB8AD; --parado-borda: rgba(255, 140, 120, 0.35);
    --atencao-fundo: rgba(245, 180, 40, 0.14); --atencao-texto: #F6D38A; --atencao-borda: rgba(245, 190, 80, 0.35);
    --ok-fundo: rgba(52, 199, 110, 0.14); --ok-texto: #93E2B2; --ok-borda: rgba(90, 210, 140, 0.32);
    --neutro-fundo: rgba(245, 240, 230, 0.06); --neutro-texto: #C3CBD8; --neutro-borda: rgba(245, 240, 230, 0.14);
    --pele: rgba(245, 240, 230, 0.08);
  }
}
.painel {
  position: fixed; top: 0; right: 0; width: ${LARGURA}px; height: 100vh;
  display: flex; flex-direction: column; overflow: hidden;
  background: var(--fundo); border-left: 1px solid var(--borda);
  box-shadow: -8px 0 28px -18px rgba(11, 27, 51, 0.45);
}
.orbe { position: absolute; border-radius: 50%; filter: blur(40px); pointer-events: none; opacity: .55; }
.orbe-1 { width: 220px; height: 220px; top: -80px; right: -60px; background: var(--areia); }
.orbe-2 { width: 180px; height: 180px; bottom: 40px; left: -90px; background: rgba(255, 106, 31, 0.16); }
@media (prefers-color-scheme: dark) { .orbe-1 { background: rgba(234, 217, 194, 0.10); } .orbe-2 { background: rgba(255, 106, 31, 0.10); } }

.cabecalho {
  position: relative; z-index: 3; flex: none; display: flex; align-items: center; justify-content: space-between; gap: 8px;
  padding: 12px 12px 10px 14px; border-bottom: 1px solid var(--borda);
  background: var(--cartao);
}
@supports ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))) {
  .cabecalho { background: var(--cartao-a); backdrop-filter: blur(16px) saturate(1.2); -webkit-backdrop-filter: blur(16px) saturate(1.2); }
}
.marca { display: flex; align-items: center; gap: 9px; min-width: 0; }
.marca svg { flex: none; border-radius: 8px; }
@media (prefers-color-scheme: dark) { .marca svg, .vazio-marca svg { box-shadow: 0 0 0 1px rgba(245, 240, 230, 0.28); } }
.marca-textos { display: flex; flex-direction: column; min-width: 0; }
.marca-nome { font-weight: 800; font-size: 15px; letter-spacing: -0.01em; line-height: 1.1; }
.marca-sub { font-size: 11.5px; color: var(--texto-2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 150px; }
.cabecalho-acoes { display: flex; gap: 2px; flex: none; }
.btn-icone {
  all: unset; box-sizing: border-box; display: inline-grid; place-items: center; width: 32px; height: 32px;
  border-radius: 999px; color: var(--texto); cursor: pointer;
}
.btn-icone:hover:not(:disabled) { background: var(--pele); }
.btn-icone:focus-visible, .btn:focus-visible, .horario:focus-visible, .aba:focus-visible, .btn-link:focus-visible, .link:focus-visible { outline: 2px solid var(--laranja); outline-offset: 2px; }
.btn-icone:disabled { opacity: .35; cursor: default; }
.girando svg { animation: girar 0.9s linear infinite; }
@keyframes girar { to { transform: rotate(360deg); } }
.menu {
  position: absolute; top: 52px; right: 12px; min-width: 200px; padding: 6px; z-index: 5;
  background: var(--cartao); border: 1px solid var(--borda); border-radius: 16px; box-shadow: var(--sombra);
}
.menu-usuario { display: flex; flex-direction: column; padding: 8px 10px 10px; border-bottom: 1px solid var(--borda); margin-bottom: 4px; }
.menu-usuario span { color: var(--texto-2); font-size: 12px; overflow-wrap: anywhere; }
.menu-item { all: unset; box-sizing: border-box; display: block; width: 100%; padding: 9px 10px; border-radius: 10px; cursor: pointer; font-weight: 600; }
.menu-item:hover, .menu-item:focus-visible { background: var(--pele); }

.corpo { position: relative; z-index: 1; flex: 1; overflow-y: auto; overflow-x: hidden; padding: 12px 12px 24px; display: flex; flex-direction: column; gap: 10px; scrollbar-width: thin; }
.cartao {
  background: var(--cartao); border: 1px solid var(--borda); border-radius: 20px; padding: 14px;
  box-shadow: var(--sombra); min-width: 0;
}
@supports ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))) {
  .cartao { background: var(--cartao-a); backdrop-filter: blur(18px) saturate(1.2); -webkit-backdrop-filter: blur(18px) saturate(1.2); }
}
.secao { display: flex; flex-direction: column; gap: 10px; }
.secao-titulo { margin: 0; display: flex; align-items: center; gap: 6px; font-size: 12px; font-weight: 700; letter-spacing: .04em; text-transform: uppercase; color: var(--texto-2); }
.contador { margin-left: auto; min-width: 20px; height: 20px; padding: 0 6px; border-radius: 999px; display: inline-grid; place-items: center; background: var(--pele); color: var(--texto); font-size: 11px; letter-spacing: 0; }
.texto-2 { margin: 0; color: var(--texto-2); }
p { margin: 0; }
.subcartao { background: var(--sub); border: 1px solid var(--borda); border-radius: 16px; padding: 12px; display: flex; flex-direction: column; gap: 10px; }
.subtitulo { font-weight: 700; }

/* cartão da oportunidade */
.oportunidade { display: flex; flex-direction: column; gap: 10px; }
.lead-topo { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; }
.lead-nomes { min-width: 0; }
.lead-nome { font-size: 16px; font-weight: 800; letter-spacing: -0.01em; overflow-wrap: anywhere; line-height: 1.25; }
.lead-empresa { color: var(--texto-2); overflow-wrap: anywhere; }
.valor { flex: none; font-weight: 800; font-size: 13px; padding: 4px 10px; border-radius: 999px; background: var(--ok-fundo); color: var(--ok-texto); border: 1px solid var(--ok-borda); }
.chips { display: flex; flex-wrap: wrap; gap: 6px; }
.chip { display: inline-flex; align-items: center; gap: 4px; padding: 3px 10px; border-radius: 999px; font-size: 11.5px; font-weight: 600; border: 1px solid var(--borda); background: var(--pele); color: var(--texto); white-space: nowrap; }
.chip-etapa { background: var(--primario-fundo); color: var(--primario-texto); border-color: transparent; font-weight: 700; }
.chip-tentativa { background: var(--atencao-fundo); color: var(--atencao-texto); border-color: var(--atencao-borda); }
.chip-leve { background: transparent; color: var(--texto-2); }
.chip-urgente { background: var(--parado-fundo); color: var(--parado-texto); border-color: var(--parado-borda); }
.chip-sugerido { background: var(--laranja); color: var(--marinho); border-color: transparent; font-weight: 700; }
.chip-mini { padding: 1px 8px; font-size: 11px; }
.status-scheduled { background: var(--atencao-fundo); color: var(--atencao-texto); border-color: var(--atencao-borda); }
.status-completed { background: var(--ok-fundo); color: var(--ok-texto); border-color: var(--ok-borda); }
.status-cancelled { background: var(--neutro-fundo); color: var(--neutro-texto); }
.acao { border-radius: 14px; padding: 10px 12px; border: 1px solid; display: flex; flex-direction: column; gap: 4px; }
.acao-topo { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
.acao-quem { font-size: 11px; font-weight: 700; letter-spacing: .03em; text-transform: uppercase; opacity: .85; }
.acao-texto { font-weight: 600; overflow-wrap: anywhere; }
.tom-parado { background: var(--parado-fundo); color: var(--parado-texto); border-color: var(--parado-borda); }
.tom-atencao { background: var(--atencao-fundo); color: var(--atencao-texto); border-color: var(--atencao-borda); }
.tom-quente { background: var(--laranja); color: var(--marinho); border-color: transparent; }
.tom-ok { background: var(--ok-fundo); color: var(--ok-texto); border-color: var(--ok-borda); }
.tom-neutro { background: var(--neutro-fundo); color: var(--neutro-texto); border-color: var(--neutro-borda); }
.tom-quente .chip-urgente { background: var(--marinho); color: var(--creme); border-color: transparent; }
.motivo-perda { font-weight: 600; }
.links { display: flex; flex-wrap: wrap; gap: 14px; }
.link { display: inline-flex; align-items: center; gap: 5px; color: var(--link); font-weight: 600; text-decoration: underline; text-decoration-color: var(--borda-forte); text-underline-offset: 3px; overflow-wrap: anywhere; border-radius: 6px; }
.link:hover { text-decoration-color: currentColor; }
.link-forte { font-weight: 700; }

/* alerta */
.alerta { display: flex; gap: 8px; align-items: flex-start; padding: 11px 13px; border-radius: 16px; background: #B42318; color: #FFFFFF; font-weight: 700; box-shadow: var(--sombra); }
.alerta svg { flex: none; margin-top: 1px; }
@media (prefers-color-scheme: dark) { .alerta { background: #C4321F; } }

/* botões */
.btn {
  all: unset; box-sizing: border-box; display: inline-flex; align-items: center; justify-content: center; gap: 6px;
  min-height: 34px; padding: 7px 14px; border-radius: 999px; font-weight: 700; font-size: 12.5px; line-height: 1.2;
  cursor: pointer; text-align: center; border: 1px solid transparent; max-width: 100%; overflow-wrap: anywhere;
  transition: transform .08s ease, box-shadow .15s ease, background .15s ease;
}
.btn:active:not(:disabled) { transform: translateY(1px); }
.btn:disabled { opacity: .5; cursor: default; }
.btn svg { flex: none; }
.btn-primario { background: var(--primario-fundo); color: var(--primario-texto); box-shadow: var(--sombra-suave); }
.btn-destaque { background: var(--laranja); color: var(--marinho); box-shadow: 0 6px 16px -8px rgba(255, 106, 31, 0.8); }
.btn-secundario { background: transparent; color: var(--texto); border-color: var(--borda-forte); }
.btn-secundario:hover:not(:disabled) { background: var(--pele); }
.btn-perigo { background: transparent; color: var(--parado-texto); border-color: var(--parado-borda); }
.btn-perigo:hover:not(:disabled) { background: var(--parado-fundo); }
.btn-perigo-cheio { background: #B42318; color: #FFFFFF; }
.btn-fantasma { background: transparent; color: var(--texto-2); }
.btn-fantasma:hover { color: var(--texto); }
.btn-largo { width: 100%; }
.btn-link { all: unset; cursor: pointer; color: var(--texto); font-weight: 600; font-size: 12px; text-decoration: underline; text-underline-offset: 3px; text-decoration-color: var(--borda-forte); align-self: flex-start; border-radius: 4px; }
.pilulas { display: flex; flex-wrap: wrap; gap: 6px; }
.linha { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.linha .entrada { flex: 1; min-width: 0; }

/* campos */
.campo { display: flex; flex-direction: column; gap: 4px; }
.rotulo { font-size: 11.5px; font-weight: 600; color: var(--texto-2); }
.entrada {
  all: unset; box-sizing: border-box; width: 100%; min-height: 36px; padding: 8px 12px; border-radius: 14px;
  background: var(--cartao); color: var(--texto); border: 1px solid var(--borda-forte); font: inherit; font-size: 13px;
}
.entrada::placeholder { color: var(--texto-2); opacity: .8; }
.entrada:focus { border-color: var(--laranja); box-shadow: 0 0 0 3px rgba(255, 106, 31, 0.22); }
.entrada[readonly] { background: var(--pele); color: var(--texto-2); }
select.entrada { appearance: auto; cursor: pointer; padding-right: 8px; }
select.entrada option { color: #0B1B33; background: #FFFFFF; }
input[type="date"].entrada { appearance: auto; }
textarea.entrada { min-height: 70px; resize: vertical; white-space: pre-wrap; }
.entrada-data { max-width: 150px; color-scheme: light dark; }
.mover-para { display: flex; flex-direction: column; gap: 6px; padding-top: 10px; border-top: 1px dashed var(--borda-forte); }

/* avisos */
.aviso { padding: 8px 10px; border-radius: 12px; font-weight: 600; font-size: 12.5px; }
.aviso-erro { background: var(--parado-fundo); color: var(--parado-texto); border: 1px solid var(--parado-borda); }
.aviso-ok { background: var(--ok-fundo); color: var(--ok-texto); border: 1px solid var(--ok-borda); }
.sucesso { background: var(--ok-fundo); color: var(--ok-texto); border: 1px solid var(--ok-borda); border-radius: 16px; padding: 10px 12px; display: flex; flex-direction: column; gap: 6px; }
.sucesso .link, .sucesso .texto-2 { color: var(--ok-texto); }
.sucesso-titulo { font-weight: 700; }

/* listas */
.lista { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
.consultoria { display: flex; flex-direction: column; gap: 4px; padding: 9px 11px; border-radius: 14px; background: var(--sub); border: 1px solid var(--borda); }
.consultoria.passada { opacity: .85; }
.consultoria-info { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
.consultoria-data { font-weight: 700; }
.horarios { display: flex; flex-wrap: wrap; gap: 6px; }
.horario { all: unset; box-sizing: border-box; cursor: pointer; padding: 7px 12px; border-radius: 999px; border: 1px solid var(--borda-forte); font-weight: 600; font-size: 12.5px; background: var(--cartao); }
.horario:hover { background: var(--pele); }
.horario.escolhido { background: var(--primario-fundo); color: var(--primario-texto); border-color: transparent; }

.kv { margin: 0; display: grid; grid-template-columns: minmax(84px, 40%) 1fr; gap: 6px 10px; }
.kv dt { color: var(--texto-2); font-size: 12px; }
.kv dd { margin: 0; font-weight: 600; overflow-wrap: anywhere; }

.tarefa { display: flex; flex-direction: column; gap: 2px; padding: 8px 10px; border-radius: 12px; background: var(--sub); border: 1px solid var(--borda); }
.tarefa-check { display: flex; gap: 8px; align-items: flex-start; cursor: pointer; }
.tarefa-check input { margin: 2px 0 0; width: 16px; height: 16px; flex: none; accent-color: var(--marinho); cursor: pointer; }
@media (prefers-color-scheme: dark) { .tarefa-check input { accent-color: var(--creme); } }
.tarefa-titulo { font-weight: 600; overflow-wrap: anywhere; }
.tarefa-prazo { padding-left: 24px; font-size: 11.5px; color: var(--texto-2); }
.tarefa.atrasada { background: var(--parado-fundo); border-color: var(--parado-borda); }
.tarefa.atrasada .tarefa-titulo, .tarefa.atrasada .tarefa-prazo { color: var(--parado-texto); }
.tarefa.atrasada .tarefa-prazo { font-weight: 700; }
.tarefa.feita .tarefa-titulo { text-decoration: line-through; color: var(--texto-2); }
.concluidas summary, .avancado summary { cursor: pointer; font-weight: 600; color: var(--texto-2); font-size: 12px; }
.concluidas[open] summary { margin-bottom: 6px; }
.nova-tarefa, .nova-nota { display: flex; flex-direction: column; gap: 6px; }
.nova-nota .linha .btn { flex: 1 1 auto; }

.nota { padding: 9px 11px; border-radius: 12px; background: var(--sub); border: 1px solid var(--borda); display: flex; flex-direction: column; gap: 4px; }
.nota-texto { white-space: pre-wrap; overflow-wrap: anywhere; }
.nota-meta { display: flex; justify-content: space-between; gap: 6px; align-items: center; color: var(--texto-2); font-size: 11.5px; }

.modelos { gap: 8px; }
.modelo { padding: 10px 12px; border-radius: 16px; background: var(--sub); border: 1px solid var(--borda); display: flex; flex-direction: column; gap: 6px; }
.modelo.sugerido { background: rgba(255, 106, 31, 0.09); border-color: rgba(255, 106, 31, 0.45); }
.modelo-topo { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
.modelo-titulo { font-weight: 700; overflow-wrap: anywhere; }
.modelo-texto { white-space: pre-wrap; overflow-wrap: anywhere; color: var(--texto-2); display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
.modelo-texto.aberto { display: block; -webkit-line-clamp: unset; }
.faltando { display: flex; gap: 5px; align-items: flex-start; font-size: 12px; font-weight: 600; color: var(--atencao-texto); background: var(--atencao-fundo); border: 1px solid var(--atencao-borda); border-radius: 10px; padding: 5px 8px; overflow-wrap: anywhere; }
.faltando svg { flex: none; margin-top: 1px; }
.grupo-titulo { font-size: 11.5px; font-weight: 700; color: var(--texto-2); margin: 4px 0 6px; }

/* estados */
.vazio { display: flex; flex-direction: column; align-items: center; text-align: center; gap: 8px; padding: 22px 16px; }
.vazio-marca svg { border-radius: 10px; }
.vazio-titulo { font-weight: 700; font-size: 14px; }
.estado-erro { display: flex; flex-direction: column; gap: 10px; }
.estado-titulo { display: flex; gap: 6px; align-items: center; font-weight: 700; color: var(--parado-texto); }
.esqueleto { display: flex; flex-direction: column; gap: 10px; }
.esqueleto .cartao { display: flex; flex-direction: column; gap: 10px; }
.sk { height: 12px; border-radius: 999px; background: linear-gradient(90deg, var(--pele) 25%, var(--borda-forte) 50%, var(--pele) 75%); background-size: 300% 100%; animation: brilho 1.3s ease-in-out infinite; }
.sk-bloco { height: 46px; border-radius: 14px; }
.sk-pilulas { display: flex; gap: 8px; }
.sk-pilula { height: 30px; width: 110px; }
@keyframes brilho { from { background-position: 100% 0; } to { background-position: 0 0; } }
@media (prefers-reduced-motion: reduce) { .sk, .girando svg { animation: none; } .btn { transition: none; } }

.login { display: flex; flex-direction: column; gap: 12px; }
.login-titulo { margin: 0; font-size: 18px; font-weight: 800; }
.avancado { display: flex; flex-direction: column; gap: 6px; }
.avancado[open] summary { margin-bottom: 8px; }
.nota-privacidade { font-size: 11.5px; color: var(--texto-2); }
.sem-lead { display: flex; flex-direction: column; gap: 10px; }
.rodape { font-size: 11.5px; color: var(--texto-2); text-align: center; padding: 2px 8px; }

/* aba recolhida */
.aba {
  all: unset; box-sizing: border-box; position: fixed; right: 0; top: 50%; transform: translateY(-50%);
  display: grid; place-items: center; width: 30px; height: 36px; padding: 0 0 0 2px;
  background: #0B1B33; color: #F5F0E6; border-radius: 12px 0 0 12px; cursor: pointer; opacity: .85;
  box-shadow: -6px 6px 22px -10px rgba(11, 27, 51, 0.6); font-family: "Plus Jakarta Sans", system-ui, sans-serif;
}
.aba:hover { opacity: 1; width: 34px; }
.aba svg:first-child { border-radius: 6px; outline: 1px solid rgba(245, 240, 230, 0.25); }

/* toasts */
.toasts { position: fixed; right: 12px; bottom: 14px; width: ${LARGURA - 24}px; display: flex; flex-direction: column; gap: 8px; z-index: 10; pointer-events: none;
  font-family: "Plus Jakarta Sans", system-ui, sans-serif; }
.toast { padding: 10px 14px; border-radius: 16px; background: #0B1B33; color: #F5F0E6; font-weight: 600; font-size: 13px; box-shadow: 0 12px 28px -10px rgba(11, 27, 51, 0.6); transition: opacity .4s ease, transform .4s ease; }
.toast-erro { background: #B42318; color: #FFFFFF; }
.toast.saindo { opacity: 0; transform: translateY(6px); }
@media (prefers-color-scheme: dark) { .toast { background: #F5F0E6; color: #0B1B33; } .toast-erro { background: #C4321F; color: #FFFFFF; } }
`;
  }

  // ------------------------------------------------------------------ início
  async function iniciar() {
    montarNaPagina();
    const pref = await enviar("lerPreferencias");
    est.recolhido = !!(pref.ok && pref.dados.painelRecolhido);
    aplicarRecolhido();
    render();

    const r = await enviar("estado");
    if (r.ok) {
      est.base = r.dados.base;
      est.bases = r.dados.bases || [];
      if (r.dados.logado) {
        est.fase = "app";
        est.usuario = r.dados.usuario || null;
      } else {
        est.fase = "login";
        est.avisoLogin = r.dados.aviso || null;
      }
    } else {
      est.fase = "login";
      est.avisoLogin = r.erro;
    }
    render();

    W.observarTrocaDeConversa(aoMudarConversa);
    // Fecha o menu ao clicar fora dele.
    raiz.addEventListener("click", (e) => {
      if (!est.menuAberto) return;
      const caminho = e.composedPath();
      if (!caminho.some((n) => n.classList && (n.classList.contains("menu") || n.getAttribute?.("aria-label") === "Menu"))) {
        est.menuAberto = false;
        render();
      }
    });
  }

  if (document.body) iniciar();
  else document.addEventListener("DOMContentLoaded", iniciar, { once: true });
})();
