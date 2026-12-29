// Funil único (09/12/2026): Leads → 1ª/2ª/3ª tentativa → Qualificação → Reunião → Proposta e negociação → Contrato →
// Ganho → Perdido, só com leads do tráfego. Cobre as regras puras, o quadro, o mover manual, os motivos por etapa,
// a cadência da IA (tentativas e Perdido 24 h depois), os turnos da IA e o script de dados (simular/aplicar/desfazer).
// As partes com banco são puladas sem DATABASE_URL. Nada sai para a Meta nem para a OpenAI (fetch falso).
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  CHAVES_FUNIL, ETAPAS_FUNIL, FILTRO_TRAFEGO, MOTIVOS_PERDA_DESATIVADOS, MOTIVOS_PERDA_POR_ETAPA, colunaDaEtapa, destinoDoTurno,
  ehDoTrafego, emTentativa, etapaDaColuna, fimDoMes, inicioDoMes, mesDe, motivosDaEtapa, tentativaDoFollowup,
} from "@/lib/crm/funil-unico";

process.env.OWNER_WHATSAPP_NUMBER = "5562900000001";
const temBanco = Boolean(process.env.DATABASE_URL);

// Layout de colunas de produção (09/12/2026).
const PRODUCAO: Array<[string, string]> = [
  ["Novos", "TRIAGE"], ["Em qualificação", "CUSTOM"], ["Qualificados", "CUSTOM"], ["Ligação marcada", "ESCALATED"],
  ["1º Contato", "CONTATO_1"], ["2º Contato", "CONTATO_2"], ["3º Contato", "CONTATO_3"], ["Reunião Agendada", "REUNIAO_AGENDADA"],
  ["Proposta", "PROPOSTA"], ["Em Contrato", "CONTRATO"], ["Ganho", "GANHO"], ["Mornos", "CUSTOM"], ["Fora do ICP", "JUNK"], ["Perdido", "LOST"],
];
const colunas = PRODUCAO.map(([name, type], i) => ({ id: `c${i}`, name, type }));

test("etapas: ordem e agrupamento das colunas de produção", () => {
  assert.deepEqual(ETAPAS_FUNIL.map((e) => e.nome), ["Leads", "1ª tentativa", "2ª tentativa", "3ª tentativa", "Qualificação", "Consultoria", "Proposta e negociação", "Contrato", "Ganho", "Perdido"]);
  const grupo = Object.fromEntries(PRODUCAO.map(([name, type]) => [name, etapaDaColuna({ name, type })]));
  assert.deepEqual(grupo, {
    "Novos": "leads", "1º Contato": "tentativa1", "2º Contato": "tentativa2", "3º Contato": "tentativa3",
    "Em qualificação": "qualificacao", "Qualificados": "qualificacao", "Ligação marcada": "reuniao", "Reunião Agendada": "reuniao",
    "Proposta": "proposta", "Em Contrato": "contrato", "Ganho": "ganho", "Mornos": "perdido", "Fora do ICP": "perdido", "Perdido": "perdido",
  });
  // Coluna desconhecida não some: cai em Qualificação.
  assert.equal(etapaDaColuna({ name: "Coluna nova", type: "CUSTOM" }), "qualificacao");
  // Coluna-alvo de cada etapa: o tipo preferido primeiro (Perdido = LOST, não "Fora do ICP"/"Mornos").
  const alvo = Object.fromEntries(CHAVES_FUNIL.map((k) => [k, colunaDaEtapa(colunas, k)?.name]));
  assert.deepEqual(alvo, {
    leads: "Novos", tentativa1: "1º Contato", tentativa2: "2º Contato", tentativa3: "3º Contato", qualificacao: "Em qualificação",
    reuniao: "Ligação marcada", proposta: "Proposta", contrato: "Em Contrato", ganho: "Ganho", perdido: "Perdido",
  });
});

test("filtro do tráfego, mês do Ganho e regras dos turnos da IA", () => {
  assert.ok(ehDoTrafego({ adSourceId: "123" }));
  assert.ok(ehDoTrafego({ ctwaClid: "abc" }));
  assert.ok(!ehDoTrafego({ adSourceId: null, ctwaClid: null }));
  assert.deepEqual(FILTRO_TRAFEGO, { OR: [{ adSourceId: { not: null } }, { ctwaClid: { not: null } }] });
  // Mês no horário de Brasília: 01/12 00:30 BRT = 01/12 03:30 UTC é dezembro; 30/11 23:30 BRT é novembro.
  const dez = inicioDoMes(new Date("2026-12-09T15:00:00Z"));
  assert.equal(dez.toISOString(), "2026-12-01T03:00:00.000Z");
  assert.equal(fimDoMes(dez).toISOString(), "2027-01-01T03:00:00.000Z");
  assert.equal(mesDe(dez), "2026-12");
  assert.equal(inicioDoMes(new Date("2026-12-01T02:30:00Z")).toISOString(), "2026-11-01T03:00:00.000Z");
  assert.equal(inicioDoMes(new Date("2026-12-09T15:00:00Z"), "2026-10").toISOString(), "2026-10-01T03:00:00.000Z");
  assert.equal(inicioDoMes(new Date("2026-12-09T15:00:00Z"), "lixo").toISOString(), "2026-12-01T03:00:00.000Z");

  const col = (name: string, type: string) => ({ name, type });
  // abertura: Leads → 1ª tentativa; em outra etapa não mexe.
  assert.equal(destinoDoTurno({ primeira: true, qualificado: false, coluna: col("Novos", "TRIAGE") }), "CONTATO_1");
  assert.equal(destinoDoTurno({ primeira: true, qualificado: false, coluna: col("Em qualificação", "CUSTOM") }), null);
  // respondeu: tentativa → Qualificação; quem já está em Qualificação ou foi qualificado fica.
  for (const c of [col("1º Contato", "CONTATO_1"), col("3º Contato", "CONTATO_3"), col("Novos", "TRIAGE"), col("Perdido", "LOST")]) {
    assert.equal(destinoDoTurno({ primeira: false, qualificado: false, coluna: c }), "EM_QUALIFICACAO", c.name);
  }
  assert.equal(destinoDoTurno({ primeira: false, qualificado: true, coluna: col("2º Contato", "CONTATO_2") }), null);
  assert.equal(destinoDoTurno({ primeira: false, qualificado: false, coluna: col("Em qualificação", "CUSTOM") }), null);
  // etapas do dono: a IA nunca mexe.
  for (const c of [col("Ligação marcada", "ESCALATED"), col("Proposta", "PROPOSTA"), col("Em Contrato", "CONTRATO"), col("Ganho", "GANHO")]) {
    assert.equal(destinoDoTurno({ primeira: false, qualificado: false, coluna: c }), null, c.name);
    assert.equal(destinoDoTurno({ primeira: true, qualificado: false, coluna: c }), null, c.name);
  }
  assert.equal(tentativaDoFollowup(1), "CONTATO_2");
  assert.equal(tentativaDoFollowup(2), "CONTATO_3");
  assert.ok(emTentativa(col("Novos", "TRIAGE")) && emTentativa(col("2º Contato", "CONTATO_2")));
  assert.ok(!emTentativa(col("Em qualificação", "CUSTOM")) && !emTentativa(null));
});

test("motivos de perda: o seletor mostra só os da etapa de onde o card sai", () => {
  const m = (nome: string, etapas: string[] = [], ativo = true) => ({ nome, etapas, ativo });
  const catalogo = [
    ...MOTIVOS_PERDA_POR_ETAPA.map((x) => m(x.nome, x.etapas)),
    m("Sem interesse", [], false), m("Sem orçamento", [], false), m("Sem retorno do cliente", [], false),
    m("Motivo livre (sem etapa)"),
  ];
  const nomes = (de: Parameters<typeof motivosDaEtapa>[1]) => motivosDaEtapa(catalogo, de).map((x) => x.nome);
  const livre = "Motivo livre (sem etapa)";
  for (const de of ["leads", "tentativa1", "tentativa2", "tentativa3"] as const) {
    assert.deepEqual(nomes(de), ["Sem resposta", "Resposta automática", "Contato inválido ou spam", "Pediu para não receber mensagens", livre], de);
  }
  assert.deepEqual(nomes("qualificacao"), ["Fora do perfil (ICP)", "Sem interesse agora", "Sem capital para investir", "Parou de responder", livre]);
  assert.deepEqual(nomes("reuniao"), ["Não compareceu", "Desmarcou e sumiu", "Não é o decisor", livre]);
  for (const de of ["proposta", "contrato"] as const) {
    assert.deepEqual(nomes(de), ["Preço", "Escolheu concorrente", "Adiou a decisão", "Desistiu antes de assinar", livre], de);
  }
  // Desativados nunca aparecem; saindo de Ganho (sem motivo próprio) mostra todos os ativos.
  for (const de of CHAVES_FUNIL) for (const d of MOTIVOS_PERDA_DESATIVADOS) assert.ok(!nomes(de).includes(d));
  assert.deepEqual(nomes("ganho"), [livre], "saindo de Ganho: só os sem etapa");
  assert.equal(motivosDaEtapa(catalogo.filter((x) => x.nome !== livre), "ganho").length, MOTIVOS_PERDA_POR_ETAPA.length, "sem nenhum: todos os ativos");
  // Sem etapas configuradas (antes do script), vale tudo — o seletor nunca fica vazio.
  assert.equal(motivosDaEtapa([m("A"), m("B")], "reuniao").length, 2);
});

test("script espelha as etapas e os motivos do código (e decide o destino de cada lead)", async () => {
  const s = await import("../scripts/funil-unico.mjs");
  assert.deepEqual(s.ETAPAS.map((e) => e[0]), [...CHAVES_FUNIL]);
  for (const [name, type] of [...PRODUCAO, ["Fora do ICP", "LOST"], ["Mornos", "MORNO"], ["Handoff enviado", "ESCALATED"], ["Qualquer", "CUSTOM"]]) {
    assert.equal(s.etapaDaColuna({ name, type }), etapaDaColuna({ name, type }), name);
  }
  for (const k of CHAVES_FUNIL) assert.equal(s.colunaDaEtapa(colunas, k)?.id, colunaDaEtapa(colunas, k)?.id, k);
  assert.deepEqual(s.MOTIVOS.map(([n, e]) => [n, e]), MOTIVOS_PERDA_POR_ETAPA.map((x) => [x.nome, x.etapas]));
  assert.deepEqual(s.DESATIVAR, [...MOTIVOS_PERDA_DESATIVADOS]);

  const agora = Date.parse("2026-12-09T15:00:00Z");
  const h = (n: number) => agora - n * 3_600_000;
  const novos = { name: "Novos", type: "TRIAGE" };
  assert.deepEqual(s.destinoDoLead({ name: "Mornos", type: "CUSTOM" }, null, agora), { etapa: "perdido", motivo: "Sem interesse agora", por: "Mornos → Perdido" });
  assert.equal(s.destinoDoLead({ name: "Fora do ICP", type: "JUNK" }, null, agora)!.motivo, "Fora do perfil (ICP)");
  assert.equal(s.destinoDoLead(novos, null, agora), null, "a IA ainda não falou: fica em Leads");
  assert.equal(s.destinoDoLead(novos, { primeiraIa: h(5), ultimaIa: h(5), ultimaLead: h(4), passo: null, ativo: false }, agora)!.etapa, "qualificacao");
  assert.equal(s.destinoDoLead(novos, { primeiraIa: h(5), ultimaIa: h(5), ultimaLead: h(6), passo: 1, ativo: true }, agora)!.etapa, "tentativa1");
  assert.equal(s.destinoDoLead(novos, { primeiraIa: h(30), ultimaIa: h(5), ultimaLead: null, passo: 2, ativo: true }, agora)!.etapa, "tentativa2");
  assert.equal(s.destinoDoLead(novos, { primeiraIa: h(80), ultimaIa: h(5), ultimaLead: null, passo: 3, ativo: true }, agora)!.etapa, "tentativa3");
  assert.deepEqual(s.destinoDoLead(novos, { primeiraIa: h(200), ultimaIa: h(120), ultimaLead: null, passo: 3, ativo: false }, agora)!.motivo, "Sem resposta");
  assert.equal(s.destinoDoLead(novos, { primeiraIa: h(10), ultimaIa: h(10), ultimaLead: null, passo: null, ativo: false }, agora)!.etapa, "tentativa1", "recente sem cadência: ainda espera");
  assert.equal(s.destinoDoLead({ name: "Em qualificação", type: "CUSTOM" }, { primeiraIa: h(5) }, agora), null, "só mexe em Leads/Mornos/Fora do ICP");
});

// ─── Com banco ─────────────────────────────────────────────────────────────────────────────────────

async function organizacao(marca: string) {
  const { prisma } = await import("@/lib/prisma/client");
  const org = await prisma.whatsappBusinessOrganization.create({ data: { name: `fu${marca}`, documentId: "1", documentType: "CNPJ", tipo: "PROSPECCAO" } });
  const col: Record<string, { id: string; name: string; type: string }> = {};
  for (const [i, [name, type]] of PRODUCAO.entries()) {
    col[name] = await prisma.kanbanColumn.create({ data: { name, order: i, type, color: "#000", organizationId: org.id, isDefaultEntry: i === 0 }, select: { id: true, name: true, type: true } });
  }
  let n = 0;
  const lead = (coluna: string, trafego = true, extra: Record<string, unknown> = {}) => prisma.lead.create({
    data: { phoneNumber: `5562${String(Date.now() + n++).slice(-9)}`, profileName: `Lead ${marca} ${n}`, leadOrigin: "INBOUND", organizationId: org.id, kanbanColumnId: col[coluna].id, ...(trafego ? { adSourceId: `AD${marca}` } : {}), ...extra },
  });
  const coluna = async (id: string) => (await prisma.lead.findUnique({ where: { id }, include: { kanbanColumn: true, motivoEncerramento: true } }))!;
  const limpar = async () => {
    const ids = (await prisma.lead.findMany({ where: { organizationId: org.id }, select: { id: true } })).map((l) => l.id);
    const convs = (await prisma.whatsappConversation.findMany({ where: { leadId: { in: ids } }, select: { id: true } })).map((c) => c.id);
    await prisma.conversationFollowUp.deleteMany({ where: { conversationId: { in: convs } } });
    await prisma.whatsappMessage.deleteMany({ where: { conversationId: { in: convs } } });
    await prisma.whatsappConversation.deleteMany({ where: { id: { in: convs } } });
    await prisma.whatsappProviderConfig.deleteMany({ where: { organizationId: org.id } });
    await prisma.metaConversionEvent.deleteMany({ where: { leadId: { in: ids } } });
    await prisma.leadActivity.deleteMany({ where: { leadId: { in: ids } } });
    await prisma.ownerNotification.deleteMany({ where: { organizationId: org.id } });
    await prisma.leadStageHistory.deleteMany({ where: { leadId: { in: ids } } });
    await prisma.comOportunidade.deleteMany({ where: { leadId: { in: ids } } });
    await prisma.calendarEvent.deleteMany({ where: { organizationId: org.id } });
    await prisma.lead.deleteMany({ where: { organizationId: org.id } });
    await prisma.motivoEncerramento.deleteMany({ where: { organizationId: org.id } });
    await prisma.kanbanColumn.deleteMany({ where: { organizationId: org.id } });
    await prisma.whatsappBusinessOrganization.delete({ where: { id: org.id } });
  };
  return { prisma, org, col, lead, coluna, limpar };
}

/** Catálogo como o script deixa em produção (motivos novos com etapa, três desativados). */
async function motivosDoFunil(orgId: string) {
  const { prisma } = await import("@/lib/prisma/client");
  const { garantirMotivosPadrao } = await import("@/lib/crm/motivos");
  await garantirMotivosPadrao(orgId);
  for (const [ordem, m] of MOTIVOS_PERDA_POR_ETAPA.entries()) {
    await prisma.motivoEncerramento.upsert({
      where: { organizationId_tipo_nome: { organizationId: orgId, tipo: "PERDA", nome: m.nome } },
      create: { organizationId: orgId, tipo: "PERDA", nome: m.nome, ordem, etapas: m.etapas }, update: { etapas: m.etapas, ativo: true },
    });
  }
  await prisma.motivoEncerramento.updateMany({ where: { organizationId: orgId, nome: { in: [...MOTIVOS_PERDA_DESATIVADOS] } }, data: { ativo: false } });
}

function fetchFalso(resposta: () => unknown) {
  const original = globalThis.fetch;
  const enviados: string[] = [];
  globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
    const u = String(url);
    if (u.includes("api.openai.com")) return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(resposta()) } }] }), { status: 200 });
    if (u.includes("graph.facebook.com")) {
      const corpo = init?.body ? JSON.parse(String(init.body)) as { text?: { body?: string }; to?: string } : {};
      if (corpo.text?.body) enviados.push(`${corpo.to}: ${corpo.text.body}`);
      return new Response(JSON.stringify({ messages: [{ id: `wamid.F${Math.random()}` }], success: true }), { status: 200 });
    }
    if (u.includes("googleapis.com")) return new Response("{}", { status: 401 });
    return original(url, init);
  }) as typeof fetch;
  return { enviados, restaurar: () => { globalThis.fetch = original; } };
}

test("quadro: só leads do tráfego; Ganho só do mês (outros meses pelo filtro)", { skip: !temBanco }, async () => {
  const marca = `q${Date.now()}`;
  const o = await organizacao(marca);
  try {
    const { montarQuadroFunil } = await import("@/lib/crm/funil-unico-servidor");
    const agora = new Date("2026-12-09T15:00:00Z");
    await o.lead("Novos");
    await o.lead("Novos", false); // fora do tráfego: escondido
    await o.lead("2º Contato", false, { ctwaClid: `CL${marca}` }); // tráfego pelo ctwaClid
    await o.lead("Mornos");
    await o.lead("Fora do ICP");
    await o.lead("Ganho", true, { encerradoEm: new Date("2026-12-02T12:00:00Z") });
    await o.lead("Ganho", true, { encerradoEm: new Date("2026-11-20T12:00:00Z") });
    const q = await montarQuadroFunil({ busca: `Lead ${marca}`, agora });
    const total = Object.fromEntries(q.etapas.map((e) => [e.chave, e.total]));
    assert.deepEqual(total, { leads: 1, tentativa1: 0, tentativa2: 1, tentativa3: 0, qualificacao: 0, reuniao: 0, proposta: 0, contrato: 0, ganho: 1, perdido: 2 });
    assert.equal(q.mesGanho, "2026-12");
    assert.ok(q.escondidos >= 1);
    const nov = await montarQuadroFunil({ busca: `Lead ${marca}`, agora, mesGanho: "2026-11" });
    assert.equal(nov.etapas.find((e) => e.chave === "ganho")!.total, 1);
    assert.equal(nov.mesGanho, "2026-11");
    // limite por coluna ("ver mais")
    const lim = await montarQuadroFunil({ busca: `Lead ${marca}`, agora, limites: { perdido: 1 } });
    const perdido = lim.etapas.find((e) => e.chave === "perdido")!;
    assert.equal(perdido.cartoes.length, 1); assert.ok(perdido.temMais);
  } finally {
    await o.limpar();
  }
});

test("mover no funil: Perdido exige motivo da etapa; Proposta cria a oportunidade; Lead e oportunidade andam juntos", { skip: !temBanco }, async () => {
  const marca = `m${Date.now()}`;
  const o = await organizacao(marca);
  const { cenario, garantirOrganizacao } = await import("./_comercial-cenario");
  await garantirOrganizacao();
  const c = await cenario(true); // funil padrão de teste: a oportunidade nova cai nele
  try {
    for (const [id, t] of [[c.leads.id, "TRIAGE"], [c.qualif.id, "EM_QUALIFICACAO"], [c.proposta.id, "PROPOSTA_NEGOCIACAO"], [c.ganha.id, "GANHO"], [c.perdida.id, "LOST"]] as const) {
      await o.prisma.comEtapa.update({ where: { id }, data: { kanbanColumnType: t } });
    }
    const { moverNoFunil, motivosParaPerda } = await import("@/lib/crm/funil-unico-servidor");
    await motivosDoFunil(o.org.id);
    const l = await o.lead("Em qualificação");

    // Seletor de motivos pela etapa de saída.
    const sel = (await motivosParaPerda(l.id))!;
    assert.equal(sel.de, "qualificacao");
    assert.deepEqual(sel.motivos.map((m) => m.nome), ["Fora do perfil (ICP)", "Sem interesse agora", "Sem capital para investir", "Parou de responder"]);

    assert.deepEqual(await moverNoFunil({ leadId: l.id, para: "perdido", ator: "u" }), { ok: false, erro: "Escolha o motivo da perda" });
    assert.equal((await o.coluna(l.id)).kanbanColumn.name, "Em qualificação");

    // Para Reunião (sem oportunidade): só o Lead anda.
    const r1 = await moverNoFunil({ leadId: l.id, para: "reuniao", ator: "u" });
    assert.ok(r1.ok && r1.oportunidadeId === null);
    assert.equal((await o.coluna(l.id)).kanbanColumn.name, "Ligação marcada");
    assert.deepEqual((await motivosParaPerda(l.id))!.motivos.map((m) => m.nome), ["Não compareceu", "Desmarcou e sumiu", "Não é o decisor"]);

    // Para Proposta: cria a oportunidade e ela vai para "Proposta e negociação"; o Lead fica em "Proposta".
    const r2 = await moverNoFunil({ leadId: l.id, para: "proposta", ator: "u" });
    assert.ok(r2.ok && r2.oportunidadeId);
    const op = (await o.prisma.comOportunidade.findUnique({ where: { id: r2.oportunidadeId! }, include: { etapa: true } }))!;
    assert.equal(op.leadId, l.id);
    assert.equal(op.etapa.nome, "Proposta e negociação");
    assert.equal((await o.coluna(l.id)).kanbanColumn.name, "Proposta");

    // Perdido com motivo da etapa: oportunidade na Perdida, Lead em Perdido com o motivo.
    const preco = (await motivosParaPerda(l.id))!.motivos.find((m) => m.nome === "Preço")!;
    const r3 = await moverNoFunil({ leadId: l.id, para: "perdido", ator: "u", motivoId: preco.id, motivoDetalhe: "achou caro" });
    assert.ok(r3.ok);
    const lp = await o.coluna(l.id);
    assert.equal(lp.kanbanColumn.name, "Perdido");
    assert.equal(lp.motivoEncerramento?.nome, "Preço");
    assert.ok(lp.encerradoEm);
    const opp = (await o.prisma.comOportunidade.findUnique({ where: { id: op.id }, include: { etapa: true } }))!;
    assert.equal(opp.status, "PERDIDA");
    const hist = await o.prisma.leadStageHistory.findMany({ where: { leadId: l.id }, orderBy: { enteredAt: "asc" } });
    assert.deepEqual(hist.map((h) => h.toName), ["Em qualificação", "Ligação marcada", "Proposta", "Perdido"]);

    // Ganho com o valor fechado: grava no lead (é o que vai no evento de compra da Meta). Valor zero é recusado.
    const g0 = await moverNoFunil({ leadId: l.id, para: "ganho", ator: "u", valor: 0 });
    assert.deepEqual(g0, { ok: false, erro: "Informe um valor maior que zero" });
    const lg = await o.lead("Ligação marcada");
    assert.ok((await moverNoFunil({ leadId: lg.id, para: "ganho", ator: "u", valor: 3500 })).ok);
    const lgd = (await o.prisma.lead.findUnique({ where: { id: lg.id }, include: { kanbanColumn: true } }))!;
    assert.equal(lgd.valorContrato, 3500); assert.equal(lgd.kanbanColumn.name, "Ganho");

    // Sem valor informado, o evento de compra usa o valor da oportunidade (não o padrão de R$ 2.497).
    const { enviarEventoMeta } = await import("@/lib/meta-capi");
    await o.prisma.comOportunidade.update({ where: { id: op.id }, data: { valorUnico: 1200, valorMensal: 300 } });
    await o.prisma.lead.update({ where: { id: l.id }, data: { ctwaClid: `CL${marca}` } });
    assert.equal((await enviarEventoMeta(l.id, "Purchase", { env: { META_CAPI_DRY_RUN: "true" } })).resultado, "DRY_RUN");
    const ev = (await o.prisma.metaConversionEvent.findFirst({ where: { leadId: l.id, eventName: "Purchase" } }))!;
    assert.equal((ev.payload as unknown as { data: Array<{ custom_data: { value: number } }> }).data[0].custom_data.value, 1500);
    await o.prisma.metaConversionEvent.deleteMany({ where: { leadId: l.id } });

    // Mesma etapa: não mexe.
    const r4 = await moverNoFunil({ leadId: l.id, para: "perdido", ator: "u", motivoId: preco.id });
    assert.ok(r4.ok && !r4.mudou);
  } finally {
    await c.limpar();
    await o.limpar();
  }
});

test("cadência da IA: 1º follow-up → 2ª tentativa, 2º → 3ª, 24 h depois → Perdido 'Sem resposta'; resposta cancela", { skip: !temBanco, timeout: 60_000 }, async () => {
  const marca = `c${Date.now()}`;
  const o = await organizacao(marca);
  const f = fetchFalso(() => ({}));
  try {
    await motivosDoFunil(o.org.id);
    const { followupJulia } = await import("@/lib/ai/sdr/julia/followup");
    const { SDR_EMPTY_SESSION } = await import("@/lib/ai/sdr/types");
    const cfg = await o.prisma.whatsappProviderConfig.create({ data: { organizationId: o.org.id, businessPhoneNumberId: `PF${marca}`, accountName: "t", displayPhoneNumber: "1", accessToken: "fake-wa-token" } });
    const montar = async (colunaInicial: string) => {
      const l = await o.lead(colunaInicial);
      const conv = await o.prisma.whatsappConversation.create({ data: { customerWhatsappBusinessId: l.phoneNumber, leadOrigin: "INBOUND", leadId: l.id, whatsappProviderConfigId: cfg.id } });
      const t0 = new Date(Date.now() - 2 * 3_600_000);
      await o.prisma.whatsappMessage.create({ data: { content: "Oi, vi o anúncio", type: "TEXT", role: "USER", sentAt: t0, conversationId: conv.id } });
      await o.prisma.whatsappMessage.create({ data: { content: "Abertura da Júlia", type: "TEXT", role: "ASSISTANT", sentAt: new Date(t0.getTime() + 60_000), conversationId: conv.id } });
      const fu = await o.prisma.conversationFollowUp.create({ data: { conversationId: conv.id, step: 1, status: "ACTIVE", aiMessageAt: t0, nextSendAt: new Date(), phoneNumber: l.phoneNumber, phoneNumberId: cfg.businessPhoneNumberId } });
      const item = (step: number) => ({ id: fu.id, conversationId: conv.id, step, leadName: null, phoneNumber: l.phoneNumber, phoneNumberId: cfg.businessPhoneNumberId, accessToken: "fake-wa-token", aiMessageAt: t0 });
      return { l, conv, fu, item, t0 };
    };
    const sessao = { ...SDR_EMPTY_SESSION, etapa: "descoberta" } as typeof SDR_EMPTY_SESSION;

    // Nunca respondeu à abertura (está na 1ª tentativa).
    const a = await montar("1º Contato");
    const dentro = new Date(); // última do cliente há 2 h: dentro da janela de 24 h (texto livre)
    assert.equal(await followupJulia(a.item(1), sessao, a.t0, "fake-wa-token", dentro), "enviado");
    assert.equal((await o.coluna(a.l.id)).kanbanColumn.name, "2º Contato");
    assert.equal(await followupJulia(a.item(2), sessao, a.t0, "fake-wa-token", dentro), "enviado");
    assert.equal((await o.coluna(a.l.id)).kanbanColumn.name, "3º Contato");
    const fu2 = (await o.prisma.conversationFollowUp.findUnique({ where: { id: a.fu.id } }))!;
    assert.equal(fu2.status, "ACTIVE"); assert.equal(fu2.step, 3);
    assert.ok(Math.abs(fu2.nextSendAt.getTime() - (dentro.getTime() + 24 * 3_600_000)) < 1000, "passo 3 em 24 h");
    const enviadosAntes = f.enviados.length;
    assert.equal(await followupJulia(a.item(3), sessao, a.t0, "fake-wa-token", new Date(dentro.getTime() + 24 * 3_600_000)), "encerrado");
    assert.equal(f.enviados.length, enviadosAntes, "o Perdido não manda mensagem");
    const la = await o.coluna(a.l.id);
    assert.equal(la.kanbanColumn.name, "Perdido");
    assert.equal(la.motivoEncerramento?.nome, "Sem resposta");
    assert.equal((await o.prisma.conversationFollowUp.findUnique({ where: { id: a.fu.id } }))!.status, "DONE");

    // Respondeu depois do 2º follow-up (antes das 24 h): o passo 3 não perde.
    const b = await montar("3º Contato");
    await o.prisma.whatsappMessage.create({ data: { content: "Opa, voltei", type: "TEXT", role: "USER", sentAt: new Date(Date.now() + 1000), conversationId: b.conv.id } });
    await followupJulia(b.item(3), sessao, b.t0, "fake-wa-token", new Date(Date.now() + 2000));
    assert.equal((await o.coluna(b.l.id)).kanbanColumn.name, "3º Contato");
    assert.equal((await o.prisma.conversationFollowUp.findUnique({ where: { id: b.fu.id } }))!.status, "DONE");

    // Sumiu no meio da qualificação: follow-ups não mexem na etapa; no fim, Perdido "Parou de responder".
    const q = await montar("Em qualificação");
    await followupJulia(q.item(1), sessao, q.t0, "fake-wa-token", dentro);
    await followupJulia(q.item(2), sessao, q.t0, "fake-wa-token", dentro);
    assert.equal((await o.coluna(q.l.id)).kanbanColumn.name, "Em qualificação");
    await followupJulia(q.item(3), sessao, q.t0, "fake-wa-token", new Date(dentro.getTime() + 24 * 3_600_000));
    const lq = await o.coluna(q.l.id);
    assert.equal(lq.kanbanColumn.name, "Perdido");
    assert.equal(lq.motivoEncerramento?.nome, "Parou de responder");
  } finally {
    f.restaurar();
    await o.limpar();
  }
});

test("turnos da IA: abertura → 1ª tentativa; resposta → Qualificação; sem CNPJ ou sem loja continua em Qualificação e recebe os horários", { skip: !temBanco, timeout: 120_000 }, async () => {
  process.env.SDR_DEBOUNCE_MS = "0";
  process.env.OPENAI_API_KEY = "fake-openai-key";
  process.env.META_CAPI_DRY_RUN = "true";
  delete process.env.DEEPSEEK_API_KEY;
  delete process.env.ANTHROPIC_API_KEY;
  delete process.env.GOOGLE_AI_API_KEY;
  const marca = `t${Date.now()}`;
  const o = await organizacao(marca);
  const f = fetchFalso(() => ({ messages: [{ text: "Entendi!", delay: 0 }], updateSession: {}, action: "continue" }));
  try {
    await motivosDoFunil(o.org.id);
    const { processSdrResponse } = await import("@/lib/ai/sdr/agent");
    const cfg = await o.prisma.whatsappProviderConfig.create({ data: { organizationId: o.org.id, businessPhoneNumberId: `PT${marca}`, accountName: "t", displayPhoneNumber: "1", accessToken: "fake-wa-token" } });
    const agente = { id: "a", aiProvider: "OPENAI", aiModel: "gpt-4o" };
    let n = 0;
    const conversa = async () => {
      const l = await o.lead("Novos");
      const conv = await o.prisma.whatsappConversation.create({ data: { customerWhatsappBusinessId: l.phoneNumber, leadOrigin: "INBOUND", leadId: l.id, whatsappProviderConfigId: cfg.id } });
      const diz = async (texto: string) => {
        const id = `wamid.FU${marca}${n++}`;
        await o.prisma.whatsappMessage.create({ data: { id, content: texto, type: "TEXT", role: "USER", sentAt: new Date(Date.now() + n * 1000), conversationId: conv.id } });
        await processSdrResponse(conv.id, texto, agente, id);
        return o.coluna(l.id);
      };
      return { l, diz };
    };

    const morno = await conversa();
    assert.equal((await morno.diz("Oi, vi o anúncio e quero saber mais")).kanbanColumn.name, "1º Contato", "abertura");
    assert.equal((await morno.diz("Tenho loja física de roupas no centro")).kanbanColumn.name, "Em qualificação", "respondeu");
    const lm = await morno.diz("Não tenho CNPJ, vendo como pessoa física");
    assert.equal(lm.kanbanColumn.name, "Em qualificação", "sem CNPJ não sai do funil");
    const lh = await morno.diz("2");
    assert.equal(lh.kanbanColumn.name, "Em qualificação", "horários oferecidos sem marcar como qualificado");
    assert.equal(lh.motivoEncerramento, null);
    const ultima = await o.prisma.whatsappMessage.findFirst({ where: { role: "ASSISTANT", conversation: { leadId: morno.l.id } }, orderBy: { sentAt: "desc" } });
    assert.match(ultima!.content, /Qual fica melhor pra você\?|Fica bom pra você\?/);
    // Escolhe o horário: vai para "Ligação marcada", como qualquer outro, com o perfil gravado.
    const sess = (await o.prisma.whatsappConversation.findFirst({ where: { leadId: morno.l.id }, select: { id: true } }))!;
    const { loadSdrSession } = await import("@/lib/ai/sdr/session");
    assert.equal((await loadSdrSession(sess.id))?.icp, "MORNO");
    // O perfil não é nome de pessoa: a IA pergunta o nome antes de agendar.
    assert.equal((await morno.diz("o primeiro")).kanbanColumn.name, "Em qualificação");
    const pergunta = await o.prisma.whatsappMessage.findFirst({ where: { role: "ASSISTANT", conversation: { leadId: morno.l.id } }, orderBy: { sentAt: "desc" } });
    assert.match(pergunta!.content, /Me diz seu nome/);
    assert.equal((await morno.diz("Joana")).kanbanColumn.name, "Ligação marcada");
    const aviso = await o.prisma.ownerNotification.findFirst({ where: { leadId: morno.l.id }, orderBy: { createdAt: "desc" } });
    assert.match(aviso!.body, /^📅 \*CONSULTORIA MARCADA\*/);
    assert.match(aviso!.body, /👤 \*Joana\*/);
    assert.match(aviso!.body, /Loja\/estoque: loja física[\s\S]*\*CNPJ:\* não tem/);

    // Quer vender sem estoque (dono, 29/12): explica, vai para Perdido "Fora do perfil", sem horário nem reunião.
    const afil = await conversa();
    await afil.diz("Oi, vi o anúncio e quero saber mais");
    assert.equal((await afil.diz("Não tenho loja física nem estoque")).kanbanColumn.name, "Em qualificação");
    const la = await afil.diz("Sou apenas afiliada da Shopee");
    assert.equal(la.kanbanColumn.name, "Perdido");
    assert.equal(la.motivoEncerramento?.nome, "Fora do perfil (ICP)");
    const convAfil = (await o.prisma.whatsappConversation.findFirst({ where: { leadId: afil.l.id }, select: { id: true } }))!;
    const daIA = () => o.prisma.whatsappMessage.findMany({ where: { role: "ASSISTANT", conversationId: convAfil.id }, orderBy: { sentAt: "asc" } });
    const ditas = await daIA();
    assert.match(ditas.at(-1)!.content, /Se mais pra frente você montar um estoque/);
    assert.equal(await o.prisma.calendarEvent.count({ where: { leadId: afil.l.id } }), 0);
    assert.equal(await o.prisma.conversationFollowUp.count({ where: { conversationId: convAfil.id, status: "ACTIVE" } }), 0, "sem follow-up");
    await afil.diz("Entendi, vou pensar");
    assert.equal((await daIA()).length, ditas.length, "não insiste nem repete");
    assert.equal((await afil.diz("Vou comprar os produtos pra revender")).kanbanColumn.name, "Em qualificação", "com estoque, volta ao roteiro");

    const fora = await conversa();
    await fora.diz("Oi, vi o anúncio e quero saber mais");
    const lf = await fora.diz("Não tenho loja nem estoque, estou começando agora do zero");
    assert.equal(lf.kanbanColumn.name, "Em qualificação", "sem loja não sai do funil");
    assert.equal(lf.motivoEncerramento, null);
  } finally {
    f.restaurar();
    await o.limpar();
  }
});

test("script funil-unico: simular não grava; aplicar move e é idempotente; desfazer volta tudo", { skip: !temBanco, timeout: 120_000 }, async () => {
  const marca = `s${Date.now()}`;
  const o = await organizacao(marca);
  const { cenario, garantirOrganizacao } = await import("./_comercial-cenario");
  await garantirOrganizacao();
  const c = await cenario();
  const script = fileURLToPath(new URL("../scripts/funil-unico.mjs", import.meta.url));
  const rodar = (...args: string[]) => {
    const r = spawnSync(process.execPath, [script, "--org", o.org.id, "--json", ...args], { env: process.env, encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    return JSON.parse(r.stdout);
  };
  try {
    const { garantirMotivosPadrao } = await import("@/lib/crm/motivos");
    await garantirMotivosPadrao(o.org.id);
    const cfg = await o.prisma.whatsappProviderConfig.create({ data: { organizationId: o.org.id, businessPhoneNumberId: `PS${marca}`, accountName: "t", displayPhoneNumber: "1", accessToken: "x" } });
    const agora = Date.now();
    const conv = async (leadId: string, msgs: Array<["USER" | "ASSISTANT", number]>, fu?: { step: number; status: string }) => {
      const cv = await o.prisma.whatsappConversation.create({ data: { customerWhatsappBusinessId: leadId, leadOrigin: "INBOUND", leadId, whatsappProviderConfigId: cfg.id } });
      for (const [role, h] of msgs) await o.prisma.whatsappMessage.create({ data: { content: role, type: "TEXT", role, sentAt: new Date(agora - h * 3_600_000), conversationId: cv.id } });
      if (fu) await o.prisma.conversationFollowUp.create({ data: { conversationId: cv.id, step: fu.step, status: fu.status, aiMessageAt: new Date(agora), nextSendAt: new Date(agora + 3_600_000), phoneNumber: "1", phoneNumberId: "1" } });
    };
    const morno = await o.lead("Mornos");
    const fora = await o.lead("Fora do ICP");
    const respondeu = await o.lead("Novos"); await conv(respondeu.id, [["USER", 6], ["ASSISTANT", 5], ["USER", 4]]);
    const segunda = await o.lead("Novos"); await conv(segunda.id, [["USER", 30], ["ASSISTANT", 29]], { step: 2, status: "ACTIVE" });
    const sumiu = await o.lead("Novos"); await conv(sumiu.id, [["USER", 200], ["ASSISTANT", 199], ["ASSISTANT", 120]], { step: 3, status: "DONE" });
    const semIa = await o.lead("Novos");
    const naoTrafego = await o.lead("Mornos", false);
    const jaQualificado = await o.lead("Qualificados");
    const op = await o.prisma.comOportunidade.create({ data: { nome: "Op morno", contatoId: c.contato.id, funilId: c.funil.id, etapaId: c.qualif.id, leadId: morno.id } });
    const antes = await o.prisma.lead.findMany({ where: { organizationId: o.org.id }, select: { id: true, kanbanColumnId: true, etapaDesdeEm: true, encerradoEm: true, motivoEncerramentoId: true }, orderBy: { id: "asc" } });

    const sim = rodar();
    assert.equal(sim.modo, "simular");
    assert.deepEqual(sim.totais, { leads: 8, trafego: 7, escondidos: 1 });
    assert.equal(sim.leadsMovidos, 5);
    assert.deepEqual(sim.porMovimento, {
      "Mornos → Perdido (Sem interesse agora)": 1, "Fora do ICP → Perdido (Fora do perfil (ICP))": 1, "Novos → Em qualificação": 1,
      "Novos → 2º Contato": 1, "Novos → Perdido (Sem resposta)": 1,
    });
    assert.equal(sim.oportunidadesParaPerdida, 1);
    assert.deepEqual(sim.motivos.criar, ["Sem interesse agora", "Sem capital para investir", "Parou de responder", "Não compareceu", "Desmarcou e sumiu", "Desistiu antes de assinar"]);
    assert.deepEqual(sim.motivos.desativar, ["Sem interesse", "Sem orçamento", "Sem retorno do cliente"]);
    const depoisSim = await o.prisma.lead.findMany({ where: { organizationId: o.org.id }, select: { id: true, kanbanColumnId: true, etapaDesdeEm: true, encerradoEm: true, motivoEncerramentoId: true }, orderBy: { id: "asc" } });
    assert.deepEqual(depoisSim, antes, "simular não grava");

    const ap = rodar("--aplicar", "--sim");
    assert.equal(ap.gravado.leads, 5);
    assert.equal(ap.gravado.oportunidades, 1);
    assert.equal(ap.gravado.motivosCriados, 6);
    assert.equal(ap.gravado.motivosDesativados, 3);
    const nome = async (id: string) => { const l = await o.coluna(id); return [l.kanbanColumn.name, l.motivoEncerramento?.nome ?? null]; };
    assert.deepEqual(await nome(morno.id), ["Perdido", "Sem interesse agora"]);
    assert.deepEqual(await nome(fora.id), ["Perdido", "Fora do perfil (ICP)"]);
    assert.deepEqual(await nome(respondeu.id), ["Em qualificação", null]);
    assert.deepEqual(await nome(segunda.id), ["2º Contato", null]);
    assert.deepEqual(await nome(sumiu.id), ["Perdido", "Sem resposta"]);
    assert.deepEqual(await nome(semIa.id), ["Novos", null]);
    assert.deepEqual(await nome(naoTrafego.id), ["Mornos", null]);
    assert.deepEqual(await nome(jaQualificado.id), ["Qualificados", null]);
    assert.ok((await o.coluna(morno.id)).encerradoEm);
    const h = await o.prisma.leadStageHistory.findMany({ where: { leadId: morno.id }, orderBy: { enteredAt: "asc" } });
    assert.deepEqual(h.map((x) => [x.toName, x.origem, x.ator]), [["Mornos", "BACKFILL", null], ["Perdido", "SINCRONIZACAO", "funil-unico"]]);
    const opDepois = (await o.prisma.comOportunidade.findUnique({ where: { id: op.id }, include: { motivo: true } }))!;
    assert.equal(opDepois.status, "PERDIDA"); assert.equal(opDepois.etapaId, c.perdida.id); assert.equal(opDepois.motivo?.nome, "Sem interesse agora");
    const motivos = await o.prisma.motivoEncerramento.findMany({ where: { organizationId: o.org.id, tipo: "PERDA" } });
    assert.deepEqual(motivos.find((m) => m.nome === "Preço")?.etapas, ["proposta", "contrato"]);
    assert.equal(motivos.find((m) => m.nome === "Sem interesse")?.ativo, false);

    const de2 = rodar("--aplicar", "--sim");
    assert.equal(de2.leadsMovidos, 0, "idempotente");
    assert.deepEqual(de2.gravado, { motivosCriados: 0, motivosEtapas: 0, motivosReativados: 0, motivosDesativados: 0, leads: 0, oportunidades: 0 });

    const desf = rodar("--desfazer", "--sim");
    assert.equal(desf.desfeito.leads, 5);
    assert.equal(desf.desfeito.oportunidades, 1);
    assert.equal(desf.desfeito.motivosApagados, 6);
    assert.equal(desf.desfeito.motivosReativados, 3);
    const depois = await o.prisma.lead.findMany({ where: { organizationId: o.org.id }, select: { id: true, kanbanColumnId: true, etapaDesdeEm: true, encerradoEm: true, motivoEncerramentoId: true }, orderBy: { id: "asc" } });
    assert.deepEqual(depois, antes, "desfazer volta os leads como estavam");
    const opVolta = (await o.prisma.comOportunidade.findUnique({ where: { id: op.id } }))!;
    assert.equal(opVolta.status, "EM_ANDAMENTO"); assert.equal(opVolta.etapaId, c.qualif.id); assert.equal(opVolta.motivoId, null);
    assert.equal(await o.prisma.leadStageHistory.count({ where: { leadId: { in: [morno.id, fora.id, respondeu.id, segunda.id, sumiu.id] }, origem: "SINCRONIZACAO" } }), 0);
    assert.equal((await o.prisma.motivoEncerramento.findFirst({ where: { organizationId: o.org.id, nome: "Sem interesse" } }))?.ativo, true);
    assert.equal(rodar().leadsMovidos, 5, "de volta ao estado inicial");
  } finally {
    await c.limpar();
    await o.limpar();
  }
});
