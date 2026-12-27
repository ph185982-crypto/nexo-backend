// Funil v2 (10/12/2026) com banco: quadro com próxima ação e follow-up junto, barra do funil com custo (gasto da Central
// por fetch falso), visão Hoje, lista, ficha, mover em lote e etiqueta do grupo de diagnóstico.
// Pulado sem DATABASE_URL. Nada sai para fora (fetch falso só responde a Central).
import test from "node:test";
import assert from "node:assert/strict";
import { MOTIVOS_PERDA_POR_ETAPA } from "@/lib/crm/funil-unico";

const temBanco = Boolean(process.env.DATABASE_URL);
const PRODUCAO: Array<[string, string]> = [
  ["Novos", "TRIAGE"], ["Em qualificação", "CUSTOM"], ["Qualificados", "CUSTOM"], ["Ligação marcada", "ESCALATED"],
  ["1º Contato", "CONTATO_1"], ["2º Contato", "CONTATO_2"], ["3º Contato", "CONTATO_3"], ["Reunião Agendada", "REUNIAO_AGENDADA"],
  ["Proposta", "PROPOSTA"], ["Em Contrato", "CONTRATO"], ["Ganho", "GANHO"], ["Mornos", "CUSTOM"], ["Fora do ICP", "JUNK"], ["Perdido", "LOST"],
];
const H = 3_600_000;

async function cenario(marca: string) {
  const { prisma } = await import("@/lib/prisma/client");
  const org = await prisma.whatsappBusinessOrganization.create({ data: { name: `v2${marca}`, documentId: "1", documentType: "CNPJ", tipo: "PROSPECCAO" } });
  const col: Record<string, string> = {};
  for (const [i, [name, type]] of PRODUCAO.entries()) col[name] = (await prisma.kanbanColumn.create({ data: { name, order: i, type, color: "#000", organizationId: org.id, isDefaultEntry: i === 0 } })).id;
  const cfg = await prisma.whatsappProviderConfig.create({ data: { organizationId: org.id, businessPhoneNumberId: `PV${marca}`, accountName: "t", displayPhoneNumber: "1", accessToken: "x" } });
  for (const [ordem, m] of MOTIVOS_PERDA_POR_ETAPA.entries()) await prisma.motivoEncerramento.create({ data: { organizationId: org.id, tipo: "PERDA", nome: m.nome, ordem, etapas: m.etapas } });
  let n = 0;
  const lead = async (coluna: string, o: { nome: string; extra?: Record<string, unknown>; msgs?: Array<["USER" | "ASSISTANT", number]>; fu?: number; humano?: boolean } ) => {
    const l = await prisma.lead.create({ data: { phoneNumber: `5562${String(Date.now() + n++).slice(-9)}`, profileName: `${o.nome} ${marca}`, leadOrigin: "INBOUND", organizationId: org.id, kanbanColumnId: col[coluna], adSourceId: `AD${marca}`, adHeadline: `Anúncio ${marca}`, ...o.extra } });
    const conv = await prisma.whatsappConversation.create({ data: { customerWhatsappBusinessId: l.phoneNumber, leadOrigin: "INBOUND", leadId: l.id, whatsappProviderConfigId: cfg.id, humanTakeover: !!o.humano, lastMessageAt: new Date() } });
    for (const [role, h] of o.msgs ?? []) await prisma.whatsappMessage.create({ data: { content: role, type: "TEXT", role, sentAt: new Date(Date.now() + h * H), conversationId: conv.id } });
    if (o.fu != null) await prisma.conversationFollowUp.create({ data: { conversationId: conv.id, step: 1, status: "ACTIVE", aiMessageAt: new Date(), nextSendAt: new Date(Date.now() + o.fu * H), phoneNumber: "1", phoneNumberId: "1" } });
    return l;
  };
  const limpar = async () => {
    const ids = (await prisma.lead.findMany({ where: { organizationId: org.id }, select: { id: true } })).map((l) => l.id);
    const convs = (await prisma.whatsappConversation.findMany({ where: { leadId: { in: ids } }, select: { id: true } })).map((c) => c.id);
    await prisma.conversationFollowUp.deleteMany({ where: { conversationId: { in: convs } } });
    await prisma.whatsappMessage.deleteMany({ where: { conversationId: { in: convs } } });
    await prisma.whatsappConversation.deleteMany({ where: { id: { in: convs } } });
    await prisma.whatsappProviderConfig.deleteMany({ where: { organizationId: org.id } });
    await prisma.calendarEvent.deleteMany({ where: { leadId: { in: ids } } });
    await prisma.leadTag.deleteMany({ where: { leadId: { in: ids } } });
    await prisma.tag.deleteMany({ where: { organizationId: org.id } });
    await prisma.metaConversionEvent.deleteMany({ where: { leadId: { in: ids } } });
    await prisma.leadActivity.deleteMany({ where: { leadId: { in: ids } } });
    await prisma.ownerNotification.deleteMany({ where: { organizationId: org.id } });
    await prisma.leadStageHistory.deleteMany({ where: { leadId: { in: ids } } });
    await prisma.comOportunidade.deleteMany({ where: { leadId: { in: ids } } });
    await prisma.lead.deleteMany({ where: { organizationId: org.id } });
    await prisma.motivoEncerramento.deleteMany({ where: { organizationId: org.id } });
    await prisma.kanbanColumn.deleteMany({ where: { organizationId: org.id } });
    await prisma.whatsappBusinessOrganization.delete({ where: { id: org.id } });
  };
  return { prisma, org, col, lead, limpar };
}

function centralFalsa(gasto: Record<string, number> | null) {
  const original = globalThis.fetch;
  const pedidos: string[] = [];
  globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
    const u = String(url);
    if (u.includes("/api/marketing/gasto")) {
      pedidos.push(u);
      if (!gasto) return new Response("{}", { status: 503 });
      const anuncios = Object.entries(gasto).map(([ad_id, g]) => ({ ad_id, nome: null, campanha: null, gasto: g }));
      return Response.json({ de: "x", ate: "y", total: anuncios.reduce((a, b) => a + b.gasto, 0), anuncios, atualizadoEm: null });
    }
    return original(url, init);
  }) as typeof fetch;
  return { pedidos, restaurar: () => { globalThis.fetch = original; } };
}

test("quadro v2: follow-up numa coluna só, próxima ação e urgentes primeiro", { skip: !temBanco, timeout: 60_000 }, async () => {
  const marca = `a${Date.now()}`;
  const o = await cenario(marca);
  try {
    const { montarQuadroV2 } = await import("@/lib/crm/funil-v2-servidor");
    await o.lead("1º Contato", { nome: "T1", msgs: [["ASSISTANT", -3]], fu: 20 });
    await o.lead("3º Contato", { nome: "T3", msgs: [["ASSISTANT", -30]], fu: 10 });
    await o.lead("Em qualificação", { nome: "Calmo", msgs: [["USER", -3], ["ASSISTANT", -2.9]] });
    const travado = await o.lead("Em qualificação", { nome: "Travado", msgs: [["ASSISTANT", -5], ["USER", -2]] });
    await o.lead("Novos", { nome: "Esquecido", extra: { etapaDesdeEm: new Date(Date.now() - 35 * 24 * H), createdAt: new Date(Date.now() - 35 * 24 * H) } });
    await o.lead("Ligação marcada", { nome: "Consultoria", extra: { reuniaoEm: new Date(Date.now() + 26 * H) }, msgs: [["ASSISTANT", -1]] });
    const q = await montarQuadroV2({ busca: marca });
    const tot = Object.fromEntries(q.colunas.map((c) => [c.chave, c.total]));
    assert.deepEqual(tot, { leads: 1, followup: 2, qualificacao: 2, reuniao: 1, proposta: 0, contrato: 0, ganho: 0, perdido: 0 });
    const fu = q.colunas.find((c) => c.chave === "followup")!;
    assert.deepEqual(fu.cartoes.map((c) => c.tentativa).sort(), [1, 3]);
    assert.match(fu.cartoes.find((c) => c.tentativa === 1)!.acao.texto, /1º follow-up/);
    const qual = q.colunas.find((c) => c.chave === "qualificacao")!;
    assert.equal(qual.cartoes[0].id, travado.id, "quem espera resposta vem primeiro");
    assert.equal(qual.cartoes[0].acao.tom, "parado");
    assert.equal(qual.urgentes, 1);
    assert.equal(q.colunas.find((c) => c.chave === "leads")!.cartoes[0].acao.tom, "parado");
    assert.equal(q.colunas.find((c) => c.chave === "reuniao")!.cartoes[0].acao.tom, "ok");
    assert.ok(q.anuncios.some((a) => a.id === `AD${marca}` && a.nome === `Anúncio ${marca}` && a.total === 6));
    // filtro por anúncio
    const outro = await montarQuadroV2({ busca: marca, anuncio: "NAOEXISTE" });
    assert.equal(outro.colunas.reduce((a, c) => a + c.total, 0), 0);
  } finally {
    await o.limpar();
  }
});

test("métricas v2: barra do funil da coorte, custo por consultoria com o gasto da Central; sem Central, custo nulo", { skip: !temBanco, timeout: 60_000 }, async () => {
  const marca = `m${Date.now()}`;
  const o = await cenario(marca);
  const prev = process.env.AVANTEZA_CAPTURE_KEY;
  process.env.AVANTEZA_CAPTURE_KEY = "chave-de-teste";
  let central = centralFalsa({ [`AD${marca}`]: 300 });
  try {
    const { montarMetricasV2 } = await import("@/lib/crm/funil-v2-servidor");
    await o.lead("Novos", { nome: "N" });
    await o.lead("Em qualificação", { nome: "Q", msgs: [["USER", -2], ["ASSISTANT", -1.9]] });
    await o.lead("Ligação marcada", { nome: "C", extra: { icpStatus: "QUALIFICADO", reuniaoEm: new Date(Date.now() + 5 * H) }, msgs: [["USER", -3]] });
    const m = await montarMetricasV2({ anuncio: `AD${marca}`, periodo: "7" });
    const v = Object.fromEntries(m.barra.etapas.map((e) => [e.chave, e.valor]));
    assert.deepEqual(v, { leads: 3, responderam: 2, qualificados: 1, marcadas: 1, feitas: 0, propostas: 0, ganhos: 0 });
    assert.equal(m.gasto, 300);
    assert.equal(m.custos.porConsultoria, 300);
    assert.equal(m.custos.porLead, 100);
    assert.equal(m.fonteGasto, "Central");
    assert.equal(m.porAnuncio.length, 1);
    assert.equal(m.porAnuncio[0].custoPorConsultoria, 300);
    assert.match(central.pedidos[0], /de=\d{4}-\d{2}-\d{2}&ate=\d{4}-\d{2}-\d{2}/);
    central.restaurar();
    central = centralFalsa(null);
    const sem = await montarMetricasV2({ anuncio: `AD${marca}`, periodo: "7" });
    assert.equal(sem.gasto, null);
    assert.equal(sem.custos.porConsultoria, null);
    assert.equal(sem.fonteGasto, null);
  } finally {
    central.restaurar();
    if (prev === undefined) delete process.env.AVANTEZA_CAPTURE_KEY; else process.env.AVANTEZA_CAPTURE_KEY = prev;
    await o.limpar();
  }
});

test("hoje v2: consultoria de hoje, resultado pendente, sem resposta, qualificado sem horário, grupo e parados; lote e grupo", { skip: !temBanco, timeout: 90_000 }, async () => {
  const marca = `h${Date.now()}`;
  const o = await cenario(marca);
  try {
    const { montarHojeV2, moverEmLote, marcarGrupo, fichaV2, listarV2 } = await import("@/lib/crm/funil-v2-servidor");
    const agora = new Date();
    // "hoje": daqui a 10 min (sempre no mesmo dia de Brasília, salvo perto da meia-noite — então usa 1 min)
    const hoje = await o.lead("Ligação marcada", { nome: "Hoje", extra: { reuniaoEm: new Date(agora.getTime() + 60_000) }, msgs: [["ASSISTANT", -1]] });
    await o.prisma.calendarEvent.create({ data: { title: `Consultoria Avanteza – Hoje`, startTime: new Date(agora.getTime() + 60_000), endTime: new Date(agora.getTime() + 46 * 60_000), organizationId: o.org.id, leadId: hoje.id, googleMeetLink: "https://meet.google.com/abc-defg-hij" } });
    const passou = await o.lead("Ligação marcada", { nome: "Passou", extra: { reuniaoEm: new Date(agora.getTime() - 3 * H) }, msgs: [["ASSISTANT", -5]] });
    const semResp = await o.lead("Em qualificação", { nome: "SemResp", msgs: [["ASSISTANT", -5], ["USER", -1]] });
    const qualif = await o.lead("Qualificados", { nome: "Qualif", extra: { icpStatus: "QUALIFICADO" }, msgs: [["USER", -2], ["ASSISTANT", -1.9]] });
    const parado1 = await o.lead("Em qualificação", { nome: "Parado1", extra: { etapaDesdeEm: new Date(agora.getTime() - 20 * 24 * H) }, msgs: [["USER", -20 * 24], ["ASSISTANT", -20 * 24 + 0.1]] });
    const parado2 = await o.lead("Em qualificação", { nome: "Parado2", extra: { etapaDesdeEm: new Date(agora.getTime() - 9 * 24 * H) }, msgs: [["USER", -9 * 24], ["ASSISTANT", -9 * 24 + 0.1]] });

    const h = await montarHojeV2({ agora });
    const tem = (lista: Array<{ id: string }>, id: string) => lista.some((c) => c.id === id);
    assert.ok(tem(h.consultoriasHoje, hoje.id), "consultoria de hoje");
    assert.equal(h.consultoriasHoje.find((c) => c.id === hoje.id)!.meet, "https://meet.google.com/abc-defg-hij");
    assert.ok(tem(h.resultadoPendente, passou.id), "resultado pendente");
    assert.ok(!tem(h.resultadoPendente, hoje.id));
    assert.ok(tem(h.semResposta, semResp.id), "lead sem resposta");
    assert.ok(tem(h.qualificadosSemHorario, qualif.id), "qualificado sem horário");
    assert.ok(tem(h.grupoDiagnostico, passou.id), "consultoria feita → grupo");
    assert.ok(tem(h.parados, parado1.id) && tem(h.parados, parado2.id), "parados");
    assert.ok(h.totalParados >= 2);

    // grupo de diagnóstico: marcou, sai da lista; desmarcou, volta
    assert.ok(await marcarGrupo(passou.id, true));
    assert.ok(await marcarGrupo(passou.id, true), "idempotente");
    assert.ok(!tem((await montarHojeV2({ agora })).grupoDiagnostico, passou.id));
    assert.ok((await fichaV2(passou.id))!.cartao.noGrupo);
    await marcarGrupo(passou.id, false);
    assert.ok(tem((await montarHojeV2({ agora })).grupoDiagnostico, passou.id));

    // lote: encerra os parados como "Parou de responder"
    const motivo = await o.prisma.motivoEncerramento.findFirstOrThrow({ where: { organizationId: o.org.id, nome: "Parou de responder" } });
    const r = await moverEmLote({ leadIds: [parado1.id, parado2.id, parado2.id], para: "perdido", ator: "teste", motivoId: motivo.id });
    assert.deepEqual(r, { pedidos: 2, movidos: 2, falhas: [] });
    const depois = await o.prisma.lead.findMany({ where: { id: { in: [parado1.id, parado2.id] } }, include: { kanbanColumn: true, motivoEncerramento: true } });
    for (const l of depois) { assert.equal(l.kanbanColumn.type, "LOST"); assert.equal(l.motivoEncerramento?.nome, "Parou de responder"); }
    const de2 = await moverEmLote({ leadIds: [parado1.id], para: "perdido", ator: "teste", motivoId: motivo.id });
    assert.equal(de2.movidos, 0, "de novo não muda nada");

    // ficha: conversa em ordem, consultorias e histórico legível
    const f = (await fichaV2(hoje.id))!;
    assert.equal(f.consultorias[0].meet, "https://meet.google.com/abc-defg-hij");
    assert.equal(f.mensagens.length, 1);
    const fp = (await fichaV2(parado1.id))!;
    assert.ok(fp.historico.some((x) => x.etapa === "Perdido"));
    assert.equal(fp.mensagens[0].deles, true, "mais antiga primeiro");

    // lista: filtra por coluna e pagina
    const l = await listarV2({ busca: marca, coluna: "qualificacao", ordem: "urgencia" });
    assert.equal(l.total, 2);
    assert.equal(l.linhas[0].id, semResp.id);
    const rec = await listarV2({ busca: marca, ordem: "recentes", periodo: "tudo" });
    assert.equal(rec.total, 6);
  } finally {
    await o.limpar();
  }
});

test("quadro v2: valor sempre presente (padrão só na leitura), soma da coluna e busca por telefone, CNPJ e empresa", { skip: !temBanco, timeout: 60_000 }, async () => {
  const marca = `v${Date.now()}`;
  const o = await cenario(marca);
  const com = await import("./_comercial-cenario");
  await com.garantirOrganizacao();
  const funil = await com.cenario(true); // funil padrão de teste: o Ganho cria a oportunidade nele
  try {
    const { montarQuadroV2, fichaV2 } = await import("@/lib/crm/funil-v2-servidor");
    const { moverNoFunil } = await import("@/lib/crm/funil-unico-servidor");
    const fone = String(Date.now()).slice(-7);
    const cnpj = `11${String(Date.now()).slice(-10)}81`;
    const cnpj2 = `22${String(Date.now()).slice(-10)}90`;
    const a = await o.lead("Em qualificação", { nome: "Semvalor", extra: { phoneNumber: `5562${fone}0` }, msgs: [["ASSISTANT", -1]] }); // sem o nono dígito
    const b = await o.lead("Em qualificação", { nome: "Comcontrato", extra: { valorContrato: 2500, empresa: `Empresa ${marca} B` }, msgs: [["ASSISTANT", -1]] });
    const c = await o.lead("Ligação marcada", { nome: "Marcada", extra: { reuniaoEm: new Date(Date.now() + 26 * H) }, msgs: [["ASSISTANT", -1]] });
    await o.prisma.whatsappConversation.updateMany({ where: { leadId: c.id }, data: { sessaoProspeccao: { sdr: { cnpj_numero: cnpj, receita: { nome_fantasia: `Fantasia ${marca} 100%`, razao_social: "X" } } } } });
    await o.prisma.contratoEmitido.create({ data: { leadId: b.id, modelo: "growth", razaoSocial: "Teste", cnpj: cnpj2.replace(/(..)(...)(...)(....)(..)/, "$1.$2.$3/$4-$5"), filename: "x.pdf", formJson: {} } });

    const q = await montarQuadroV2({ anuncio: `AD${marca}`, periodo: "tudo" });
    const qual = q.colunas.find((x) => x.chave === "qualificacao")!;
    assert.deepEqual(Object.fromEntries(qual.cartoes.map((x) => [x.id, [x.valor, x.valorPadrao]])), { [a.id]: [1897, true], [b.id]: [2500, false] });
    assert.equal(qual.soma, 4397);
    const um = await montarQuadroV2({ anuncio: `AD${marca}`, limites: { qualificacao: 1 } });
    const cortada = um.colunas.find((x) => x.chave === "qualificacao")!;
    assert.deepEqual([cortada.cartoes.length, cortada.total, cortada.soma], [1, 2, 4397], "a soma é da coluna inteira");
    assert.equal((await o.prisma.lead.findUniqueOrThrow({ where: { id: a.id } })).valorContrato, null, "o padrão não é gravado");

    const achou = async (busca: string) => (await montarQuadroV2({ busca, anuncio: `AD${marca}` })).colunas.flatMap((x) => x.cartoes.map((y) => y.id));
    const nono = `9${fone}0`;
    assert.deepEqual(await achou(`(62) ${nono.slice(0, 5)}-${nono.slice(5)}`), [a.id], "telefone com máscara e nono dígito");
    assert.deepEqual(await achou(`+55 62 ${nono}`), [a.id]);
    assert.deepEqual(await achou(cnpj), [c.id], "CNPJ que o lead mandou");
    assert.deepEqual(await achou(cnpj.replace(/(..)(...)(...)(....)(..)/, "$1.$2.$3/$4-$5")), [c.id], "com pontuação");
    assert.deepEqual(await achou(cnpj2), [b.id], "CNPJ do contrato, gravado com pontuação");
    assert.deepEqual(await achou(`fantasia ${marca} 100%`), [c.id], "nome fantasia da Receita; % é texto");
    assert.deepEqual(await achou(`empresa ${marca} b`), [b.id]);

    for (const [id, tipo] of [[funil.leads.id, "TRIAGE"], [funil.qualif.id, "EM_QUALIFICACAO"], [funil.proposta.id, "PROPOSTA_NEGOCIACAO"], [funil.ganha.id, "GANHO"], [funil.perdida.id, "LOST"]] as const) await o.prisma.comEtapa.update({ where: { id }, data: { kanbanColumnType: tipo } });
    // Ganho: o valor confirmado é o que fica (e é ele que a Meta lê)
    const r = await moverNoFunil({ leadId: c.id, para: "ganho", ator: "teste", valor: 3000 });
    assert.ok(r.ok, JSON.stringify(r));
    assert.equal((await o.prisma.lead.findUniqueOrThrow({ where: { id: c.id } })).valorContrato, 3000);
    assert.equal((await fichaV2(c.id))!.cartao.valor, 3000);
  } finally {
    await o.prisma.contratoEmitido.deleteMany({ where: { lead: { organizationId: o.org.id } } });
    await funil.limpar();
    await o.limpar();
  }
});
