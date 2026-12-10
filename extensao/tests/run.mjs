// Testes de ponta a ponta da extensão "Avanteza no WhatsApp".
//
//   node extensao/tests/run.mjs
//
// Abre o Chromium do Playwright (já instalado; NÃO rode `playwright install`) com a
// extensão de verdade carregada desta pasta. O WhatsApp Web é uma página falsa
// (tests/fixture/whatsapp.html) e a API é falsa (tests/mock-api.mjs), as duas entregues
// por context.route — que também intercepta os fetch do service worker.
//
// Capturas de tela: em $CAPTURAS_DIR (padrão: <tmp>/avanteza-ext-capturas).
// Variáveis: CAPTURAS_DIR, MOSTRAR=1 (abre a janela, sem headless).

import { createRequire } from "node:module";
import { readFileSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { criarApiFalsa, TOKEN_BOM } from "./mock-api.mjs";

const require = createRequire(import.meta.url);
let chromium;
try {
  ({ chromium } = require("playwright"));
} catch {
  ({ chromium } = require("/opt/node-tools/node_modules/playwright"));
}

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const PASTA_EXTENSAO = path.resolve(AQUI, "..");
const FIXTURE = readFileSync(path.join(AQUI, "fixture", "whatsapp.html"), "utf8");
const CAPTURAS = process.env.CAPTURAS_DIR || path.join(tmpdir(), "avanteza-ext-capturas");
const ID_ESPERADO = "bkoocmelfjpdpjdhmnhcjgfdmcdpkcjh";
const HOST = "#avanteza-whatsapp-host";

const api = criarApiFalsa();
const resultados = [];
let page, contexto, sw;

function P(sel) {
  return page.locator(`${HOST} ${sel}`);
}
async function esperarAte(fn, descricao, timeout = 6000) {
  const fim = Date.now() + timeout;
  let ultimoErro;
  while (Date.now() < fim) {
    try {
      const v = await fn();
      if (v) return v;
    } catch (e) {
      ultimoErro = e;
    }
    await new Promise((r) => setTimeout(r, 60));
  }
  throw new Error(`Tempo esgotado esperando: ${descricao}${ultimoErro ? ` (${ultimoErro.message})` : ""}`);
}
async function teste(nome, fn) {
  const t0 = Date.now();
  try {
    await fn();
    resultados.push({ nome, ok: true, ms: Date.now() - t0 });
    console.log(`  ok   ${nome}`);
  } catch (e) {
    resultados.push({ nome, ok: false, ms: Date.now() - t0, erro: e });
    console.log(`  FALHOU ${nome}\n         ${String(e && e.stack || e).split("\n").slice(0, 4).join("\n         ")}`);
  }
}
const painelCalls = () => api.chamadasDe("GET", "/painel");
async function abrirConversa(chave) {
  await page.evaluate((c) => window.__abrir(c), chave);
}
async function storage() {
  return sw.evaluate(() => chrome.storage.local.get(null));
}

async function main() {
  rmSync(CAPTURAS, { recursive: true, force: true });
  mkdirSync(CAPTURAS, { recursive: true });

  contexto = await chromium.launchPersistentContext("", {
    channel: "chromium", // headless "novo": aceita extensões MV3
    headless: !process.env.MOSTRAR,
    viewport: { width: 1280, height: 800 },
    locale: "pt-BR",
    timezoneId: "America/Sao_Paulo",
    args: [`--disable-extensions-except=${PASTA_EXTENSAO}`, `--load-extension=${PASTA_EXTENSAO}`],
  });

  await contexto.route("https://web.whatsapp.com/**", (route) =>
    route.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: FIXTURE }));
  const rotaApi = async (route) => {
    const req = route.request();
    const { status, json } = api.tratar({
      metodo: req.method(),
      url: req.url(),
      corpo: req.postData(),
      auth: (await req.allHeaders())["authorization"] || null,
    });
    await route.fulfill({ status, contentType: "application/json", body: JSON.stringify(json) });
  };
  await contexto.route("https://app.avanteza.com.br/**", rotaApi);
  await contexto.route("https://nexo-vendedoria.vercel.app/**", rotaApi);

  sw = contexto.serviceWorkers()[0] || (await contexto.waitForEvent("serviceworker", { timeout: 15000 }));
  page = await contexto.newPage();
  page.on("pageerror", (e) => console.log("    [erro na página]", e.message));

  console.log("Avanteza no WhatsApp — testes\n");

  await teste("extensão carrega com o ID fixo pela key do manifest", async () => {
    assert.equal(new URL(sw.url()).host, ID_ESPERADO);
  });

  await teste("painel aparece no WhatsApp Web com a tela de login e encolhe o WhatsApp", async () => {
    await page.goto("https://web.whatsapp.com/");
    await P(".login").waitFor({ timeout: 10000 });
    const larguraApp = await page.evaluate(() => document.querySelector("#app").getBoundingClientRect().width);
    assert.equal(larguraApp, 1280 - 320, "o #app deve encolher 320px");
    const caixaPainel = await page.locator(HOST).boundingBox();
    assert.equal(Math.round(caixaPainel.x), 1280 - 320);
    assert.equal(api.chamadas.length, 0, "sem token não chama a API");
  });

  await teste("token com formato errado não chama a API", async () => {
    await P('input[name="token"]').fill("123-nao-e-token");
    await P('button[type="submit"]').click();
    await P(".login .aviso-erro").waitFor();
    assert.match(await P(".login .aviso-erro").textContent(), /avz_ext_/);
    assert.equal(api.chamadas.length, 0);
  });

  await teste("token recusado (401) mostra mensagem e não é guardado", async () => {
    await P('input[name="token"]').fill("avz_ext_" + "f".repeat(48));
    await P('button[type="submit"]').click();
    await esperarAte(async () => /inválido ou revogado/i.test((await P(".login .aviso-erro").textContent()) || ""), "mensagem de token inválido");
    assert.equal(api.chamadasDe("GET", "/me").length, 1);
    const s = await storage();
    assert.equal(s.token, undefined, "token ruim não pode ser guardado");
  });

  await teste("login: chama GET /me com Bearer e guarda só token e base", async () => {
    await P('input[name="token"]').fill(TOKEN_BOM);
    await P('button[type="submit"]').click();
    await P(".vazio").waitFor();
    const me = api.chamadasDe("GET", "/me").at(-1);
    assert.equal(me.auth, `Bearer ${TOKEN_BOM}`);
    assert.equal(me.base, "https://app.avanteza.com.br/comercial/api/ext");
    const s = await storage();
    assert.equal(s.token, TOKEN_BOM);
    assert.equal(s.base, "https://app.avanteza.com.br/comercial/api/ext");
    assert.match(await P(".marca-sub").textContent(), /Pedro Vendedor/);
    assert.match(await P(".vazio-titulo").textContent(), /Abra uma conversa/);
  });

  await teste("abrir conversa busca /painel com o telefone do data-id", async () => {
    const antes = painelCalls().length;
    await abrirConversa("maria");
    await P(".lead-nome").waitFor();
    const nova = painelCalls().slice(antes);
    assert.equal(nova.length, 1);
    assert.equal(nova[0].query.telefone, "5562999998888");
    assert.equal(await P(".lead-nome").textContent(), "Maria Souza");
    assert.equal(await P(".lead-empresa").textContent(), "Ateliê Maria Bordados");
  });

  await teste("cartão mostra etapa, dias, ação colorida pelo tom e link do Funil", async () => {
    assert.equal(await P(".chip-etapa").textContent(), "Consultoria");
    assert.match(await P(".oportunidade").textContent(), /Há 3 dias nesta etapa/);
    assert.equal(await P(".acao").getAttribute("data-tom"), "parado");
    assert.match(await P(".acao-texto").textContent(), /confirme se aconteceu/);
    const bg = await P(".acao").evaluate((el) => getComputedStyle(el).backgroundColor);
    assert.equal(bg, "rgb(253, 232, 229)", "parado = fundo vermelho claro");
    const href = await P('.links a:has-text("Abrir no Funil")').getAttribute("href");
    assert.equal(href, "https://app.avanteza.com.br/comercial/funil?lead=lead_maria");
    assert.equal(await P('.links a:has-text("Abrir no Funil")').getAttribute("target"), "_blank");
  });

  await teste("alerta vermelho aparece", async () => {
    assert.equal(await P(".alerta").textContent(), "O lead escreveu há 2 dias e ninguém respondeu");
  });

  await teste("qualificação mostra só campos preenchidos", async () => {
    const t = await P('[data-secao="qualificacao"]').textContent();
    assert.match(t, /Moda e bordados/);
    assert.match(t, /Instagram, Loja física/);
    assert.match(t, /Já vende em marketplace\s*Não/);
    assert.doesNotMatch(t, /Tipo de estoque/, "tipoEstoque nulo não aparece");
  });

  await teste("ação com motivo: carrega motivos e pré-seleciona o sugerido", async () => {
    await P('button[data-acao="nao_compareceu"]').click();
    await P('select[name="motivo"]').waitFor();
    assert.equal(api.chamadasDe("GET", "/motivos").at(-1).query.leadId, "lead_maria");
    assert.equal(await P('select[name="motivo"]').inputValue(), "m2");
    await P('.motivo button:has-text("Cancelar")').click();
    await esperarAte(async () => (await P(".motivo").count()) === 0, "fechar motivo");
  });

  await teste("Perdido exige motivo (botão bloqueado sem motivo; nenhum PATCH)", async () => {
    await P('select[name="moverPara"]').selectOption("perdido");
    await P('button[data-acao="mover-para"]').click();
    await P('select[name="motivo"]').waitFor();
    assert.equal(await P('select[name="motivo"]').inputValue(), "");
    assert.equal(await P('button[data-acao="confirmar-motivo"]').isDisabled(), true);
    assert.equal(api.chamadas.filter((c) => c.metodo === "PATCH").length, 0);
    await P('.motivo button:has-text("Cancelar")').click();
  });

  await teste('clicar "Aconteceu → Proposta" manda PATCH para=proposta e recarrega o painel', async () => {
    const antes = painelCalls().length;
    await P('button[data-acao="aconteceu"]').click();
    await esperarAte(() => api.chamadasDe("PATCH", "/oportunidades/lead_maria/etapa").length === 1, "PATCH etapa");
    assert.deepEqual(api.chamadasDe("PATCH", "/oportunidades/lead_maria/etapa")[0].corpo, { para: "proposta" });
    await esperarAte(async () => (await P(".chip-etapa").textContent()) === "Proposta", "etapa Proposta na tela");
    assert.ok(painelCalls().length > antes, "recarregou /painel");
    assert.match(await P(".valor").textContent(), /3\.600/);
  });

  await teste("Perdido com motivo manda motivoId", async () => {
    await P('button[data-acao="perdido"]').click();
    await P('select[name="motivo"] option[value="m1"]').waitFor({ state: "attached" });
    await P('select[name="motivo"]').selectOption("m1");
    await P('input[name="motivoDetalhe"]').fill("Vai tentar no ano que vem");
    await P('button[data-acao="confirmar-motivo"]').click();
    await esperarAte(() => api.chamadasDe("PATCH", "/oportunidades/lead_maria/etapa").length === 2, "PATCH perdido");
    assert.deepEqual(api.chamadasDe("PATCH", "/oportunidades/lead_maria/etapa")[1].corpo, {
      para: "perdido", motivoId: "m1", motivoDetalhe: "Vai tentar no ano que vem",
    });
    await esperarAte(async () => (await P(".chip-etapa").textContent()) === "Perdido", "etapa Perdido");
    assert.match(await P(".motivo-perda").textContent(), /Sem orçamento/);
  });

  await teste("tarefas: atrasada em vermelho, concluir manda PATCH, criar manda POST", async () => {
    assert.equal(await P('li[data-tarefa="t1"]').getAttribute("class").then((c) => c.includes("atrasada")), true);
    await P('li[data-tarefa="t1"] input[type="checkbox"]').check();
    await esperarAte(() => api.chamadasDe("PATCH", "/tarefas/t1").length === 1, "PATCH tarefa");
    assert.deepEqual(api.chamadasDe("PATCH", "/tarefas/t1")[0].corpo, { status: "CONCLUIDA" });
    await esperarAte(async () => /Concluídas hoje: 2/.test(await P(".concluidas summary").textContent()), "contador concluídas");

    await P('input[name="tarefaTitulo"]').fill("Mandar proposta revisada");
    await P('input[name="tarefaPrazo"]').fill("2026-12-20");
    await P('button[data-acao="criar-tarefa"]').click();
    await esperarAte(() => api.chamadasDe("POST", "/tarefas").length === 1, "POST tarefa");
    const c = api.chamadasDe("POST", "/tarefas")[0].corpo;
    assert.equal(c.leadId, "lead_maria");
    assert.equal(c.titulo, "Mandar proposta revisada");
    assert.ok(!Number.isNaN(Date.parse(c.prazoEm)), "prazoEm em ISO");
    await esperarAte(async () => (await P('.tarefa-titulo:has-text("Mandar proposta revisada")').count()) === 1, "tarefa nova na lista");
    assert.equal(await P('input[name="tarefaTitulo"]').inputValue(), "", "campo limpo");
  });

  await teste("notas: salvar manda POST; resumo com IA trata 503", async () => {
    await P('textarea[name="notaTexto"]').fill("Pediu para falar com o sócio antes.");
    await P('button[data-acao="salvar-nota"]').click();
    await esperarAte(() => api.chamadasDe("POST", "/notas").length === 1, "POST nota");
    assert.deepEqual(api.chamadasDe("POST", "/notas")[0].corpo, { leadId: "lead_maria", texto: "Pediu para falar com o sócio antes." });
    await esperarAte(async () => (await P('.nota-texto:has-text("Pediu para falar com o sócio")').count()) === 1, "nota na lista");

    await P('button[data-acao="resumir"]').click();
    await esperarAte(() => api.chamadasDe("POST", "/notas/resumo").length === 1, "POST resumo");
    await esperarAte(async () => /indisponível/.test((await P('[data-secao="notas"] .aviso-erro').textContent()) || ""), "aviso 503");
  });

  await teste('modelos: sugerido primeiro, "faltou" visível e inserir só escreve na caixa', async () => {
    const primeiro = P(".modelo").first();
    assert.equal(await primeiro.getAttribute("data-modelo"), "retomada_consultoria");
    assert.ok((await primeiro.getAttribute("class")).includes("sugerido"));
    assert.match(await P('li[data-modelo="meta_horarios"] .faltando').textContent(), /faltou: \{horario_1\}/);

    await page.evaluate(() => { window.__registro.teclas.length = 0; window.__registro.cliquesEnviar = 0; });
    await P('li[data-modelo="retomada_consultoria"] button[data-acao="inserir"]').click();
    await esperarAte(async () => (await page.evaluate(() => window.__textoDaCaixa())).includes("Ficou alguma dúvida"), "texto na caixa");
    const reg = await page.evaluate(() => window.__registro);
    assert.equal(reg.cliquesEnviar, 0, "nunca clica em enviar");
    assert.equal(reg.teclas.length, 0, `nenhum evento de tecla (veio: ${JSON.stringify(reg.teclas)})`);
    assert.ok(reg.inputs >= 1, "o editor recebeu o evento input");
    await esperarAte(async () => /Revise e aperte enviar/.test(await P(".toasts").textContent()), "toast");

    // modelo com placeholder faltando também entra
    await P('li[data-modelo="meta_horarios"] button[data-acao="inserir"]').click();
    await esperarAte(async () => (await page.evaluate(() => window.__textoDaCaixa())).includes("{horario_1}"), "texto 2 na caixa");
    const reg2 = await page.evaluate(() => window.__registro);
    assert.equal(reg2.cliquesEnviar, 0);
    assert.equal(reg2.teclas.filter((t) => t.key === "Enter").length, 0);
  });

  await teste("nova mensagem na mesma conversa não recarrega o painel", async () => {
    const antes = painelCalls().length;
    await page.evaluate(() => window.__novaMensagem("maria", "Oi, alguém aí?"));
    await page.waitForTimeout(900);
    assert.equal(painelCalls().length, antes);
  });

  await teste("trocar de conversa busca o painel do novo telefone", async () => {
    const antes = painelCalls().length;
    await abrirConversa("carla");
    await esperarAte(async () => (await P(".lead-nome").textContent()) === "Carla Mendes", "Carla na tela");
    const novas = painelCalls().slice(antes);
    assert.equal(novas.length, 1);
    assert.equal(novas[0].query.telefone, "5562988881111");
    assert.equal(await P(".chip-tentativa").textContent(), "2ª tentativa");
    assert.equal(await P(".acao").getAttribute("data-tom"), "quente");
    const cores = await P(".acao").evaluate((el) => [getComputedStyle(el).backgroundColor, getComputedStyle(el).color]);
    assert.deepEqual(cores, ["rgb(255, 106, 31)", "rgb(11, 27, 51)"], "quente = laranja com texto marinho");
    assert.equal(await P(".alerta").count(), 0, "sem alerta");
  });

  await teste("marcar consultoria: horários → escolher → POST → Meet + lembrete", async () => {
    await P('button[data-acao="marcar_consultoria"]').click();
    await P(".horario").first().waitFor();
    assert.equal(api.chamadasDe("GET", "/consultorias/horarios").at(-1).query.leadId, "lead_carla");
    assert.equal(await P(".horario").count(), 4);
    assert.equal(await P('button[data-acao="confirmar-consultoria"]').isDisabled(), true);
    await P('.horario:has-text("amanhã às 16h")').click();
    await P('input[name="emailConsultoria"]').fill("carla@cosmeticos.com.br");
    const inicio = await P('.horario:has-text("amanhã às 16h")').getAttribute("data-inicio");
    await P('button[data-acao="confirmar-consultoria"]').click();
    await esperarAte(() => api.chamadasDe("POST", "/consultorias").length === 1, "POST consultoria");
    assert.deepEqual(api.chamadasDe("POST", "/consultorias")[0].corpo, { leadId: "lead_carla", inicio, email: "carla@cosmeticos.com.br" });
    await P(".sucesso").waitFor();
    const t = await P(".sucesso").textContent();
    assert.match(t, /Lembrete de 1 h sai automático/);
    assert.equal(await P(".sucesso a").getAttribute("href"), "https://meet.google.com/xyz-abcd-efg");
    await esperarAte(async () => (await P(".chip-etapa").textContent()) === "Consultoria", "etapa Consultoria");
  });

  await teste("conversa em grupo mostra o aviso e não chama a API", async () => {
    const antes = painelCalls().length;
    await abrirConversa("grupo");
    await esperarAte(async () => /Conversa em grupo: abra a conversa individual/.test(await P(".vazio-titulo").textContent()), "aviso de grupo");
    await page.waitForTimeout(500);
    assert.equal(painelCalls().length, antes);
  });

  await teste("telefone pelo cabeçalho quando não há data-id (contato não salvo)", async () => {
    await abrirConversa("numero");
    await esperarAte(() => painelCalls().at(-1).query.telefone === "5562988887777", "painel pelo cabeçalho");
    await esperarAte(async () => (await P(".lead-nome").textContent()) === "Contato 7777", "lead do cabeçalho");
    assert.match(await P(".valor").textContent(), /4\.800/);
  });

  await teste("contato com LID: número vem da ponte (módulos internos do WhatsApp)", async () => {
    await abrirConversa("lidPonte");
    await esperarAte(() => painelCalls().at(-1).query.telefone === "5562977771234", "painel pela ponte");
  });

  await teste("contato com LID sem ponte: número da tela Dados do contato", async () => {
    const antes = painelCalls().length;
    await abrirConversa("lidDados");
    await P('[data-secao="sem-telefone"]').waitFor();
    assert.match(await P('[data-secao="sem-telefone"] .secao-titulo').textContent(), /Bia Dados/);
    assert.equal(painelCalls().length, antes, "sem número não chama a API");
    await page.evaluate(() => window.__abrirDadosDoContato("lidDados"));
    await esperarAte(() => painelCalls().at(-1).query.telefone === "5562966665555", "painel pelos dados do contato");
  });

  await teste("contato com LID: número digitado no painel", async () => {
    await abrirConversa("lidManual");
    await P('[data-secao="sem-telefone"]').waitFor();
    await page.emulateMedia({ colorScheme: "light" });
    await page.screenshot({ path: path.join(CAPTURAS, "sem-telefone.png") });
    await P('input[name="telefoneDigitado"]').fill("62 9555");
    await P('[data-secao="sem-telefone"] button[type="submit"]').click();
    await P('[data-secao="sem-telefone"] .aviso-erro').waitFor();
    await P('input[name="telefoneDigitado"]').fill("(62) 95555-4444");
    await P('[data-secao="sem-telefone"] button[type="submit"]').click();
    await esperarAte(() => painelCalls().at(-1).query.telefone === "5562955554444", "painel pelo número digitado");
    // volta para a conversa: o número digitado continua valendo nesta aba
    await abrirConversa("maria");
    await esperarAte(() => painelCalls().at(-1).query.telefone === "5562999998888", "maria");
    await abrirConversa("lidManual");
    await esperarAte(() => painelCalls().at(-1).query.telefone === "5562955554444", "lidManual de novo");
    await abrirConversa("maria");
    await P(".lead-nome").waitFor();
  });

  await teste("sem cadastro: formulário com nome do cabeçalho cria lead (POST /oportunidades)", async () => {
    await abrirConversa("joao");
    await P(".sem-lead").waitFor();
    assert.equal(await P('input[name="novoNome"]').inputValue(), "João Pereira");
    assert.equal(await P('input[name="telefone"]').inputValue(), "+55 11 98888-7777");
    assert.equal(await P('input[name="telefone"]').evaluate((el) => el.readOnly), true);
    await P('input[name="novaEmpresa"]').fill("Pereira Calçados");
    await P('.sem-lead button[type="submit"]').click();
    await esperarAte(() => api.chamadasDe("POST", "/oportunidades").length === 1, "POST oportunidades");
    assert.deepEqual(api.chamadasDe("POST", "/oportunidades")[0].corpo, { telefone: "5511988887777", nome: "João Pereira", empresa: "Pereira Calçados" });
    await esperarAte(async () => (await P(".lead-nome").count()) === 1 && (await P(".lead-nome").textContent()) === "João Pereira", "lead criado na tela");
    assert.equal(await P(".chip-etapa").textContent(), "Novos");
  });

  await teste("recolher/abrir o painel devolve a largura do WhatsApp e guarda a preferência", async () => {
    await P('button[aria-label="Recolher painel"]').click();
    await P(".aba").waitFor();
    assert.equal(await page.evaluate(() => document.querySelector("#app").getBoundingClientRect().width), 1280);
    assert.equal((await storage()).painelRecolhido, true);
    await P(".aba").click();
    await P(".painel").waitFor();
    assert.equal(await page.evaluate(() => document.querySelector("#app").getBoundingClientRect().width), 960);
    assert.equal((await storage()).painelRecolhido, false);
  });

  await teste("o storage guarda só token, base e a preferência de interface", async () => {
    const s = await storage();
    assert.deepEqual(Object.keys(s).sort(), ["base", "painelRecolhido", "token"]);
    const texto = JSON.stringify(s);
    for (const proibido of ["Maria", "5562", "lead_", "nota", "Carla"]) assert.ok(!texto.includes(proibido), `storage não pode ter "${proibido}"`);
  });

  await teste("textos da API entram como texto (sem HTML)", async () => {
    api.estado.leads.lead_carla.lead.nome = '<img src=x onerror="window.__xss=1">Carla';
    await abrirConversa("carla");
    await esperarAte(async () => ((await P(".lead-nome").textContent()) || "").includes("<img"), "nome com HTML como texto");
    assert.equal(await P(".lead-nome img").count(), 0);
    assert.equal(await page.evaluate(() => window.__xss), undefined);
    api.estado.leads.lead_carla.lead.nome = "Carla Mendes";
    api.estado.leads.lead_carla.lead.empresa = "Carla Cosméticos";
  });

  // ---------------------------------------------------------------- capturas
  await teste("capturas de tela (claro/escuro, com lead e sem lead, login)", async () => {
    const capturar = async (nome, conversa, esquema, { alto = false, prep } = {}) => {
      await page.emulateMedia({ colorScheme: esquema });
      await page.setViewportSize({ width: 1280, height: alto ? 2900 : 800 });
      if (conversa) await abrirConversa(conversa);
      if (prep) await prep();
      await esperarAte(async () => (await P(".toast").count()) === 0, "toasts sumirem", 8000);
      await page.waitForTimeout(500);
      await page.screenshot({ path: path.join(CAPTURAS, `${nome}.png`) });
    };
    // devolve Maria para um estado “rico”
    api.reiniciar();
    api.estado.resumoIndisponivel = true;
    await abrirConversa("joao");
    await P(".sem-lead").waitFor();
    await capturar("sem-lead-claro", null, "light");
    await capturar("sem-lead-escuro", null, "dark");
    await abrirConversa("maria");
    await P(".alerta").waitFor();
    await capturar("com-lead-claro", null, "light");
    await capturar("com-lead-escuro", null, "dark");
    await capturar("com-lead-claro-inteiro", null, "light", { alto: true });
    await capturar("com-lead-escuro-inteiro", null, "dark", { alto: true });
    await P('button[data-acao="nao_compareceu"]').click();
    await P('select[name="motivo"]').waitFor();
    await page.waitForTimeout(300);
    await capturar("motivo-claro", null, "light", { alto: true });
    await P('.motivo button:has-text("Cancelar")').click();
    await abrirConversa("carla");
    await P(".lead-nome").waitFor();
    await P('button[data-acao="marcar_consultoria"]').click();
    await P(".horario").first().waitFor();
    await P(".horario").nth(1).click();
    await capturar("agenda-escuro", null, "dark", { alto: true });
    await capturar("agenda-claro", null, "light", { alto: true });
    await P('.agenda button:has-text("Cancelar")').click();
    await P('button[aria-label="Recolher painel"]').click();
    await capturar("recolhido-claro", null, "light");
    await P(".aba").click();
    await abrirConversa("grupo");
    await capturar("grupo-escuro", null, "dark");
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.emulateMedia({ colorScheme: "light" });
  });

  await teste("401 em qualquer chamada volta para o login com mensagem clara", async () => {
    await abrirConversa("maria");
    await P(".lead-nome").waitFor();
    api.estado.tokenRevogado = true;
    await P('button[aria-label="Atualizar"]').click();
    await P(".login").waitFor();
    assert.match(await P(".login .aviso-erro").textContent(), /token inválido ou revogado/i);
    const s = await storage();
    assert.equal(s.token, undefined, "token apagado depois do 401");
    assert.equal(await P(".lead-nome").count(), 0, "dados do lead saem da tela");
    await page.emulateMedia({ colorScheme: "light" });
    await page.screenshot({ path: path.join(CAPTURAS, "login-401-claro.png") });
    await page.emulateMedia({ colorScheme: "dark" });
    await page.screenshot({ path: path.join(CAPTURAS, "login-401-escuro.png") });
  });

  await teste("base alternativa (nexo-vendedoria.vercel.app) pelo Avançado", async () => {
    api.estado.tokenRevogado = false;
    await P(".avancado summary").click();
    await P('select[name="base"]').selectOption("https://nexo-vendedoria.vercel.app/api/ext");
    await P('input[name="token"]').fill(TOKEN_BOM);
    await P('button[type="submit"]').click();
    await P(".lead-nome").waitFor();
    assert.equal(api.chamadasDe("GET", "/me").at(-1).base, "https://nexo-vendedoria.vercel.app/api/ext");
    assert.equal(painelCalls().at(-1).base, "https://nexo-vendedoria.vercel.app/api/ext");
    assert.equal((await storage()).base, "https://nexo-vendedoria.vercel.app/api/ext");
  });

  await teste('menu "Sair" apaga o token', async () => {
    await P('button[aria-label="Menu"]').click();
    await P('.menu-item:has-text("Sair")').click();
    await P(".login").waitFor();
    const s = await storage();
    assert.equal(s.token, undefined);
  });

  await teste("fonte Plus Jakarta Sans (ou queda para system-ui) aplicada no painel", async () => {
    const familia = await P(".casca").evaluate((el) => getComputedStyle(el).fontFamily);
    assert.match(familia, /^"Plus Jakarta Sans", system-ui/);
    const carregou = await page.evaluate(() => document.fonts.check('12px "Plus Jakarta Sans"'));
    console.log(`         (fonte do Google Fonts carregada neste ambiente: ${carregou ? "sim" : "não — usando system-ui"})`);
  });
}

try {
  await main();
} catch (e) {
  console.error("Erro fatal nos testes:", e);
  resultados.push({ nome: "execução", ok: false, erro: e });
} finally {
  await contexto?.close().catch(() => {});
}

const falhas = resultados.filter((r) => !r.ok);
console.log(`\n${resultados.length - falhas.length} passaram, ${falhas.length} falharam.`);
console.log(`Capturas em: ${CAPTURAS}`);
process.exit(falhas.length ? 1 : 0);
