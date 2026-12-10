// Extensão "Avanteza no WhatsApp" (10/12/2026): regras puras (telefone, modelos de retomada, ações por etapa, token,
// CORS, rota pública) e, com banco, a API /api/ext inteira por token pessoal — 401 em tudo sem token, criar lead, mover
// (Perdido exige motivo), tarefas, notas, consultoria (409 no horário ocupado) e registro com origem "extensao".
// Nada sai para fora: fetch é trocado por um que recusa tudo (Central, Google e IA ficam "indisponíveis").
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { variantesTelefone, normalizarTelefoneExt } from "@/lib/extensao/telefone";
import { preencher, primeiroNome, retomadaIndicada, modelosDeRetomada, modeloMeta, RETOMADAS, dataDaConsultoria } from "@/lib/extensao/modelos";
import { gerarTokenExtensao, tokenDoCabecalho, hashToken } from "@/lib/extensao/token";
import { rotaPublica, decidirAcessoApi } from "@/lib/auth/rotas-publicas";

const temBanco = Boolean(process.env.DATABASE_URL);
const H = 3_600_000;
const D = 24 * H;
const AGORA = new Date("2026-12-10T15:00:00Z"); // quinta, 12h em Brasília

test("telefone: normaliza com 55 e casa com e sem o 9º dígito", () => {
  assert.equal(normalizarTelefoneExt("(62) 99999-8888"), "5562999998888");
  assert.equal(normalizarTelefoneExt("+55 62 99999-8888"), "5562999998888");
  assert.equal(normalizarTelefoneExt("123"), null);
  assert.deepEqual(variantesTelefone("5562999998888").sort(), ["556299998888", "5562999998888"].sort());
  assert.deepEqual(variantesTelefone("556299998888").sort(), ["556299998888", "5562999998888"].sort());
  assert.deepEqual(variantesTelefone("556233334444"), ["556233334444"], "fixo não ganha 9");
});

test("modelos: textos do Pedro, preenchimento e o que falta", () => {
  assert.equal(RETOMADAS.length, 5);
  assert.equal(primeiroNome("MARIA DA SILVA"), "Maria");
  assert.equal(primeiroNome("Sem nome"), null);
  const p = preencher("Oi, {nome}! A {empresa} às {horario_1}.", { nome: "Ana", empresa: null, horario_1: "amanhã às 13h" });
  assert.equal(p.texto, "Oi, Ana! A {empresa} às amanhã às 13h.");
  assert.deepEqual(p.faltando, ["empresa"]);
  const ms = modelosDeRetomada({ nome: "Ana", empresa: "Loja X", horario_1: "a", horario_2: "b", data_consultoria: "ontem" }, "nao_compareceu");
  assert.equal(ms.filter((m) => m.sugerido).length, 1);
  assert.equal(ms.find((m) => m.sugerido)!.texto, "Oi, Ana! Ficou faltando a nossa conversa de ontem. Imprevisto acontece, sem problema nenhum.\n\nQuer remarcar? Tenho a ou b.");
  assert.ok(ms.every((m) => m.faltando.length === 0));
  const meta = modeloMeta({ id: "t1", nome: "retomada_meta", corpo: "Olá {{1}}, sobre a {{2}}: {{3}}", variaveis: ["nome", "empresa", "link"] }, { nome: "Ana", empresa: "Loja X" });
  assert.equal(meta.texto, "Olá Ana, sobre a Loja X: {{3}}");
  assert.deepEqual(meta.faltando, ["link"]);
  assert.equal(dataDaConsultoria(new Date(AGORA.getTime() - D), AGORA), "ontem");
});

test("modelos: o indicado segue a situação do lead", () => {
  const base = { etapaDesdeEm: new Date(AGORA.getTime() - 5 * D), reuniaoEm: null, ultimaDoLead: null, ultimaNossa: null, motivo: null };
  assert.equal(retomadaIndicada({ ...base, coluna: "qualificacao", ultimaDoLead: new Date(AGORA.getTime() - 2 * D) }, AGORA), "sem_resposta");
  assert.equal(retomadaIndicada({ ...base, coluna: "qualificacao" }, AGORA), "sem_consultoria");
  assert.equal(retomadaIndicada({ ...base, coluna: "reuniao", reuniaoEm: new Date(AGORA.getTime() - D) }, AGORA), "nao_compareceu");
  assert.equal(retomadaIndicada({ ...base, coluna: "perdido", motivo: "Não compareceu" }, AGORA), "nao_compareceu");
  assert.equal(retomadaIndicada({ ...base, coluna: "proposta" }, AGORA), "sumiu_apos_consultoria");
  // Mandamos a retomada (depois da proposta) e 3 dias sem resposta: a pergunta sincera.
  assert.equal(retomadaIndicada({ ...base, coluna: "proposta", ultimaDoLead: new Date(AGORA.getTime() - 6 * D), ultimaNossa: new Date(AGORA.getTime() - 4 * D) }, AGORA), "sem_resposta_3_dias");
  assert.equal(retomadaIndicada({ ...base, coluna: "reuniao", reuniaoEm: new Date(AGORA.getTime() + D) }, AGORA), null, "consultoria futura: nada a retomar");
  assert.equal(retomadaIndicada({ ...base, coluna: "ganho" }, AGORA), null);
});

test("token: formato avz_ext_ + 48 hex, só o hash, cabeçalho Bearer estrito", () => {
  const g = gerarTokenExtensao();
  assert.match(g.token, /^avz_ext_[0-9a-f]{48}$/);
  assert.equal(g.hash, hashToken(g.token));
  assert.ok(!g.hash.includes(g.token));
  const h = (v: string) => ({ get: (n: string) => (n === "authorization" ? v : null) });
  assert.equal(tokenDoCabecalho(h(`Bearer ${g.token}`)), g.token);
  assert.equal(tokenDoCabecalho(h(`Bearer ${g.token}x`)), null);
  assert.equal(tokenDoCabecalho(h("Bearer nexo_live_abc")), null);
  assert.equal(tokenDoCabecalho(h(g.token)), null);
});

test("middleware: /api/ext e /comercial/api/ext passam para a rota conferir o token", () => {
  const sem = { get: () => null };
  assert.equal(rotaPublica("/api/ext/painel"), true);
  assert.equal(rotaPublica("/comercial/api/ext/me"), true);
  assert.equal(decidirAcessoApi("/comercial/api/ext/me", false, sem), "permitir");
  assert.equal(rotaPublica("/api/extra"), false);
});

test("ações por etapa: consultoria que passou pede o resultado", async () => {
  const { acoesDoCartao } = await import("@/lib/extensao/painel");
  const passou = acoesDoCartao({ coluna: "reuniao", reuniaoEm: new Date(AGORA.getTime() - 2 * H).toISOString() }, AGORA);
  assert.deepEqual(passou.map((a) => a.id), ["aconteceu", "nao_compareceu", "remarcar"]);
  assert.equal(passou[1].motivoSugerido, "Não compareceu");
  assert.equal(passou[0].para, "proposta");
  assert.ok(acoesDoCartao({ coluna: "qualificacao", reuniaoEm: null }, AGORA).some((a) => a.tipo === "consultoria"));
  assert.ok(acoesDoCartao({ coluna: "proposta", reuniaoEm: null }, AGORA).some((a) => a.id === "perdido" && a.pedeMotivo));
  assert.deepEqual(acoesDoCartao({ coluna: "ganho", reuniaoEm: null }, AGORA), []);
});

test("CORS: só a origem da extensão recebe Allow-Origin", async () => {
  const { preflight, ORIGEM_EXTENSAO } = await import("@/lib/extensao/http");
  const ok = preflight(new Request("http://x/api/ext/me", { method: "OPTIONS", headers: { origin: ORIGEM_EXTENSAO } }));
  assert.equal(ok.headers.get("access-control-allow-origin"), ORIGEM_EXTENSAO);
  const outro = preflight(new Request("http://x/api/ext/me", { method: "OPTIONS", headers: { origin: "https://site-qualquer.com" } }));
  assert.equal(outro.headers.get("access-control-allow-origin"), null);
});

// ─── Com banco ───────────────────────────────────────────────────────────────────────────────────

const RAIZ = path.join(process.cwd(), "src", "app", "api", "ext");
const rotas = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
  const p = path.join(dir, e.name);
  return e.isDirectory() ? rotas(p) : e.name === "route.ts" ? [p] : [];
});
type Handler = (req: Request, ctx?: unknown) => Promise<Response>;
const rota = async (rel: string) => (await import(path.join(RAIZ, rel, "route.ts"))) as Record<string, Handler>;

function semRede() {
  const original = globalThis.fetch;
  const pedidos: string[] = [];
  globalThis.fetch = (async (url: string | URL) => { pedidos.push(String(url)); throw new Error("rede desligada no teste"); }) as typeof fetch;
  return { pedidos, restaurar: () => { globalThis.fetch = original; } };
}

test("toda rota /api/ext responde 401 sem token (e com token revogado)", { skip: !temBanco }, async () => {
  const arquivos = rotas(RAIZ);
  assert.ok(arquivos.length >= 13, `rotas: ${arquivos.length}`);
  const abertas: string[] = [];
  for (const arq of arquivos) {
    const mod = (await import(arq)) as Record<string, unknown>;
    assert.equal(typeof mod.OPTIONS, "function", `${arq} sem OPTIONS (CORS)`);
    for (const m of ["GET", "POST", "PATCH"]) {
      const h = mod[m];
      if (typeof h !== "function") continue;
      for (const auth of [null, "Bearer avz_ext_" + "0".repeat(48)]) {
        const req = new Request("http://x/api/ext/x?telefone=5562999998888&leadId=x", { method: m, headers: { "content-type": "application/json", ...(auth ? { authorization: auth } : {}) }, ...(m === "GET" ? {} : { body: "{}" }) });
        const r = await (h as Handler)(req, { params: Promise.resolve({ id: "x", leadId: "x" }) });
        if (r.status !== 401) abertas.push(`${m} ${path.relative(RAIZ, arq)} → ${r.status}`);
      }
    }
  }
  assert.deepEqual(abertas, []);
});

test("API da extensão de ponta a ponta (token pessoal, lead, mover, tarefas, notas, consultoria)", { skip: !temBanco }, async () => {
  const { prisma } = await import("@/lib/prisma/client");
  const { criarTokenExtensao, revogarTokenExtensao } = await import("@/lib/extensao/token");
  const { MOTIVOS_PERDA_POR_ETAPA } = await import("@/lib/crm/funil-unico");
  const { horariosLivresConsultoria } = await import("@/lib/agenda/slots");
  const { ORIGEM_EXTENSAO } = await import("@/lib/extensao/http");
  const rede = semRede();
  const marca = `ext${Date.now()}`;
  const tel = `556299${String(Date.now()).slice(-7)}`;
  const tel2 = `556299${String(Date.now() + 7).slice(-7)}`;
  const semNove = `5562${tel.slice(5)}`;
  // A org mais recente com lead vira a da extensão: cria-se uma org de teste e um lead nela antes.
  const org = await prisma.whatsappBusinessOrganization.create({ data: { name: `Org ${marca}`, documentId: "1", documentType: "CNPJ" } });
  const colunas: Array<[string, string]> = [["Novos", "TRIAGE"], ["1º Contato", "CONTATO_1"], ["Em qualificação", "EM_QUALIFICACAO"], ["Reunião Agendada", "REUNIAO_AGENDADA"], ["Proposta", "PROPOSTA"], ["Ganho", "GANHO"], ["Perdido", "LOST"]];
  const col: Record<string, string> = {};
  for (const [i, [name, type]] of colunas.entries()) col[name] = (await prisma.kanbanColumn.create({ data: { name, type, order: i, color: "#000", organizationId: org.id, isDefaultEntry: i === 0 } })).id;
  for (const [ordem, m] of MOTIVOS_PERDA_POR_ETAPA.entries()) await prisma.motivoEncerramento.create({ data: { organizationId: org.id, tipo: "PERDA", nome: m.nome, ordem, etapas: m.etapas } });
  const ancora = await prisma.lead.create({ data: { phoneNumber: `5511${String(Date.now()).slice(-9)}`, leadOrigin: "INBOUND", organizationId: org.id, kanbanColumnId: col["Novos"] } });
  const user = await prisma.user.create({ data: { email: `${marca}@teste.local`, name: "Pessoa Teste", role: "SELLER" } });
  const t = await criarTokenExtensao(user.id, "teste");
  const auth = { authorization: `Bearer ${t.token}`, origin: ORIGEM_EXTENSAO, "content-type": "application/json" };
  const chamar = async (rel: string, m: string, o: { q?: string; corpo?: unknown; params?: Record<string, string> } = {}) => {
    const h = (await rota(rel))[m];
    const r = await h(new Request(`http://x/api/ext/${rel}${o.q ? `?${o.q}` : ""}`, { method: m, headers: auth, ...(o.corpo !== undefined ? { body: JSON.stringify(o.corpo) } : {}) }), { params: Promise.resolve(o.params ?? {}) });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- resposta JSON livre, conferida campo a campo
    return { status: r.status, corpo: (await r.json()) as Record<string, any>, cors: r.headers.get("access-control-allow-origin") };
  };
  const ids: string[] = [ancora.id];
  try {
    const me = await chamar("me", "GET");
    assert.equal(me.status, 200);
    assert.equal(me.corpo.usuario.email, user.email);
    assert.equal(me.cors, ORIGEM_EXTENSAO);
    assert.ok((await prisma.tokenExtensao.findUnique({ where: { id: t.id } }))!.hash !== t.token, "banco guarda só o hash");

    assert.deepEqual((await chamar("painel", "GET", { q: `telefone=${tel}` })).corpo, { encontrado: false, telefone: tel });
    assert.equal((await chamar("painel", "GET", { q: "telefone=12" })).status, 400);

    const criado = await chamar("oportunidades", "POST", { corpo: { telefone: tel, nome: "joana teste", empresa: "Loja da Joana" } });
    assert.equal(criado.status, 201);
    const leadId = criado.corpo.leadId as string;
    ids.push(leadId);
    const lead = await prisma.lead.findUnique({ where: { id: leadId }, select: { organizationId: true, kanbanColumnId: true, phoneNumber: true } });
    assert.equal(lead!.organizationId, org.id);
    assert.equal(lead!.kanbanColumnId, col["Novos"]);
    assert.equal(await prisma.leadStageHistory.count({ where: { leadId } }), 1, "histórico de criação");
    const de2 = await chamar("oportunidades", "POST", { corpo: { telefone: semNove, nome: "outra" } });
    assert.deepEqual([de2.status, de2.corpo], [200, { leadId, existente: true }], "mesmo número sem o 9 não duplica");

    let p = await chamar("painel", "GET", { q: `telefone=${encodeURIComponent("+55 " + semNove.slice(2))}` });
    assert.equal(p.status, 200);
    assert.equal(p.corpo.encontrado, true);
    assert.equal(p.corpo.lead.id, leadId);
    assert.equal(p.corpo.cartao.coluna, "leads");
    assert.ok(p.corpo.cartao.linkFunil.includes(leadId));
    assert.equal(p.corpo.colunas.length, 8);
    assert.equal(p.corpo.modelos.filter((m: { grupo: string }) => m.grupo === "retomada").length, 5);
    assert.ok(p.corpo.modelos[0].texto.startsWith("Oi, Joana!"), "primeiro nome com inicial maiúscula");
    assert.ok(p.corpo.modelos[0].texto.includes("Loja da Joana"));

    // Mover: Perdido sem motivo → 400; motivo de outra etapa → 400; certo → ok e registro.
    assert.equal((await chamar("oportunidades/[leadId]/etapa", "PATCH", { corpo: { para: "perdido" }, params: { leadId } })).status, 400);
    assert.equal((await chamar("oportunidades/[leadId]/etapa", "PATCH", { corpo: { para: "voando" }, params: { leadId } })).status, 400);
    const mq = await chamar("oportunidades/[leadId]/etapa", "PATCH", { corpo: { para: "qualificacao" }, params: { leadId } });
    assert.deepEqual([mq.status, mq.corpo], [200, { ok: true, mudou: true }]);
    const motivos = (await chamar("motivos", "GET", { q: `leadId=${leadId}` })).corpo.motivos as Array<{ id: string; nome: string }>;
    assert.ok(motivos.length > 0);

    // Tarefas
    const nt = await chamar("tarefas", "POST", { corpo: { leadId, titulo: "Ligar amanhã", prazoEm: new Date(Date.now() - H).toISOString() } });
    assert.equal(nt.status, 201);
    assert.equal(nt.corpo.tarefa.atrasada, true);
    assert.equal((await chamar("tarefas", "POST", { corpo: { leadId, titulo: "  " } })).status, 400);
    const tid = nt.corpo.tarefa.id as string;
    const tarefa = await prisma.comTarefa.findUnique({ where: { id: tid }, select: { responsavelId: true, contato: { select: { leadId: true } } } });
    assert.equal(tarefa!.responsavelId, user.id);
    assert.equal(tarefa!.contato!.leadId, leadId);
    const feita = await chamar("tarefas/[id]", "PATCH", { corpo: { status: "CONCLUIDA" }, params: { id: tid } });
    assert.equal(feita.corpo.tarefa.status, "CONCLUIDA");
    assert.equal((await chamar("tarefas/[id]", "PATCH", { corpo: { status: "X" }, params: { id: tid } })).status, 400);
    assert.equal((await chamar("tarefas/[id]", "PATCH", { corpo: { status: "ABERTA" }, params: { id: "nao-existe" } })).status, 404);

    // Notas e resumo (sem mensagens deste lead no Vendedor IA → 400; nada sai para a IA)
    const nota = await chamar("notas", "POST", { corpo: { leadId, texto: "Prefere falar à tarde" } });
    assert.equal(nota.status, 201);
    assert.equal(nota.corpo.nota.origem, "extensao");
    assert.equal(nota.corpo.nota.autor, user.email);
    assert.equal((await chamar("notas/resumo", "POST", { corpo: { leadId } })).status, 400);

    p = await chamar("painel", "GET", { q: `telefone=${tel}` });
    assert.equal(p.corpo.cartao.coluna, "qualificacao");
    assert.equal(p.corpo.tarefas.concluidasHoje.length, 1);
    assert.equal(p.corpo.notas[0].texto, "Prefere falar à tarde");
    assert.ok(p.corpo.acoes.some((a: { id: string }) => a.id === "marcar_consultoria"));
    assert.equal(p.corpo.modelos.find((m: { sugerido: boolean }) => m.sugerido)?.id, "sem_consultoria");

    // Consultoria: num horário livre de verdade (sem Central/Google no teste: fica marcada sem Meet)
    const slot = horariosLivresConsultoria({ agora: new Date() })[0];
    assert.equal((await chamar("consultorias", "POST", { corpo: { leadId, inicio: "2020-01-01T15:00:00Z" } })).status, 400);
    const mc = await chamar("consultorias", "POST", { corpo: { leadId, inicio: slot.iso, email: "joana@exemplo.com" } });
    assert.equal(mc.status, 201, JSON.stringify(mc.corpo));
    assert.equal(mc.corpo.consultoria.inicio, slot.iso);
    const l2 = await prisma.lead.findUnique({ where: { id: leadId }, select: { reuniaoEm: true, email: true, kanbanColumnId: true } });
    assert.equal(l2!.reuniaoEm?.toISOString(), slot.iso);
    assert.equal(l2!.email, "joana@exemplo.com");
    assert.equal(l2!.kanbanColumnId, col["Reunião Agendada"]);
    const ev = await prisma.calendarEvent.findFirst({ where: { leadId, status: "SCHEDULED" } });
    assert.ok(ev?.title.startsWith("Consultoria Avanteza"));
    // Outro lead no mesmo horário → 409
    const outro = await chamar("oportunidades", "POST", { corpo: { telefone: tel2, nome: "Bia" } });
    ids.push(outro.corpo.leadId);
    assert.equal((await chamar("consultorias", "POST", { corpo: { leadId: outro.corpo.leadId, inicio: slot.iso } })).status, 409);

    // Registro: toda alteração com origem "extensao" e o e-mail
    const ativ = await prisma.leadActivity.findMany({ where: { leadId, origem: "extensao" } });
    assert.ok(ativ.length >= 6, `atividades: ${ativ.length}`);
    assert.ok(ativ.every((a) => a.createdBy === user.email));
    assert.ok(ativ.some((a) => a.type === "MEETING"));

    // Nada saiu para mensagem: nenhuma WhatsappMessage criada para os leads da extensão
    assert.equal(await prisma.whatsappMessage.count({ where: { conversation: { leadId: { in: ids } } } }), 0);
    assert.ok(rede.pedidos.every((u) => !u.includes("graph.facebook.com")), "nada foi para a Meta");

    // Revogar → 401; usuário desativado → 401
    assert.equal(await revogarTokenExtensao(user.id, t.id), true);
    assert.equal((await chamar("me", "GET")).status, 401);
    const t2 = await criarTokenExtensao(user.id, "outro");
    await prisma.user.update({ where: { id: user.id }, data: { ativo: false } });
    const r = await (await rota("me")).GET(new Request("http://x/api/ext/me", { headers: { authorization: `Bearer ${t2.token}` } }), { params: Promise.resolve({}) });
    assert.equal(r.status, 401);
  } finally {
    rede.restaurar();
    ids.splice(0, ids.length, ...(await prisma.lead.findMany({ where: { organizationId: org.id }, select: { id: true } })).map((l) => l.id));
    const contatos = (await prisma.comContato.findMany({ where: { leadId: { in: ids } }, select: { id: true } })).map((c) => c.id);
    await prisma.comTarefa.deleteMany({ where: { contatoId: { in: contatos } } });
    await prisma.comContato.deleteMany({ where: { id: { in: contatos } } });
    await prisma.calendarEvent.deleteMany({ where: { leadId: { in: ids } } });
    await prisma.leadActivity.deleteMany({ where: { leadId: { in: ids } } });
    await prisma.leadStageHistory.deleteMany({ where: { leadId: { in: ids } } });
    await prisma.metaConversionEvent.deleteMany({ where: { leadId: { in: ids } } });
    await prisma.ownerNotification.deleteMany({ where: { organizationId: org.id } });
    await prisma.comOportunidade.deleteMany({ where: { leadId: { in: ids } } });
    await prisma.lead.deleteMany({ where: { organizationId: org.id } });
    await prisma.motivoEncerramento.deleteMany({ where: { organizationId: org.id } });
    await prisma.kanbanColumn.deleteMany({ where: { organizationId: org.id } });
    await prisma.whatsappBusinessOrganization.delete({ where: { id: org.id } });
    await prisma.tokenExtensao.deleteMany({ where: { userId: user.id } });
    await prisma.user.delete({ where: { id: user.id } });
  }
});
