// Conferência da passagem de bastão (26/12): 2 áudios seguidos não são resposta automática; lead passado pelo fluxo antigo
// que volta a escrever é atendido; a consultoria tem um compromisso só, também depois de remarcar. Dados inventados.
import test from "node:test";
import assert from "node:assert/strict";
import { AUDIO_FALHOU } from "@/lib/whatsapp/audio-regras";
import { ehRespostaAutomatica, lerProduto } from "@/lib/ai/sdr/julia/sinais";
import { lerLojaEstoque, turnoJulia } from "@/lib/ai/sdr/julia/motor";
import { SDR_EMPTY_SESSION, type SDRSession } from "@/lib/ai/sdr/types";

const temBanco = Boolean(process.env.DATABASE_URL);

test("repetir mídia ou o botão do anúncio não é resposta automática; repetir saudação de robô é", () => {
  for (const t of [AUDIO_FALHOU, "[Imagem recebida]", "[Vídeo recebido]", "Já vendo online e quero crescer", "Tenho loja física e quero vender online"]) {
    assert.equal(ehRespostaAutomatica(t, t), false, t);
  }
  const robo = "Bem-vindo à Loja Modelo! Deixe seu recado";
  assert.equal(ehRespostaAutomatica(robo, robo), true);
  assert.equal(ehRespostaAutomatica("Loja Modelo agradece seu contato"), true);
});

test("o que o lead vende é lido da fala dele", () => {
  for (const [fala, produto] of [["Tenho loja de perfumes importados", "perfumes importados"], ["Vendo acessórios, tenho uma loja no centro", "acessórios"], ["trabalho com moda fitness e quero crescer", "moda fitness"],
    ["Já vendo online e quero crescer", null], ["Vendo na feira", null], ["Tenho loja física", null], ["loja de Goiânia", null], ["Sim", null]] as const) assert.equal(lerProduto(fala), produto, fala);
});

test("'estou começando' responde a pergunta da loja; quem disse que tem loja continua com loja", () => {
  for (const fala of ["Estou começando agora", "Vendo calçados mais tô começando agora", "vou começar do zero"]) assert.deepEqual(lerLojaEstoque(fala, "loja"), { valor: false }, fala);
  assert.equal(lerLojaEstoque("Tenho uma loja e estou começando no online", "loja")?.valor, true);
  assert.equal(lerLojaEstoque("Estou começando agora", "cnpj"), null);
});

test("escolha do horário: as datas que ele acabou de ler não se repetem e só é 'Sem problema!' quando o lead pediu troca", () => {
  const slots = [["2031-03-12T12:00:00.000Z", "quarta (12/03) às 9h"], ["2031-03-13T18:00:00.000Z", "quinta (13/03) às 15h"]].map(([iso, label]) => ({ iso, label, inicio: new Date(iso), fim: new Date(new Date(iso).getTime() + 45 * 60_000) }));
  const sessao: SDRSession = { ...SDR_EMPTY_SESSION, mode: "SDR", loja_fisica: "sim", tem_loja_fisica: true, cnpj: "tem", faturamento_perguntado: true, faixa_faturamento: 1, ultima_pergunta: "horario", slots_oferecidos: slots.map((s) => s.iso) };
  const turno = (mensagem: string, textos: string[]) => turnoJulia({
    sessao, mensagem, slotsLivres: slots, agora: new Date("2031-03-10T15:00:00Z"), llm: { messages: textos.map((text) => ({ text, delay: 0 })), updateSession: {}, action: "continue" } as never,
  }).mensagens;
  const oferta = (m: string[]) => m.filter((t) => /9h/.test(t)).length;

  const pergunta = turno("Como funciona?", ["A consultoria é por vídeo, com um consultor nosso.", "Sobre os horários, tenho quarta às 9h ou quinta às 15h."]);
  assert.equal(oferta(pergunta), 0, pergunta.join(" | ")); assert.match(pergunta.at(-1)!, /prefere outra data\?$/);
  assert.match(pergunta[0], /por vídeo/);
  const outra = turno("Quero aprender a calcular meu lucro", ["Isso entra na consultoria."]);
  assert.doesNotMatch(outra.join(" "), /Sem problema/);
  assert.equal(oferta(outra), 0);
  assert.match(outra[0], /entra na consultoria/);
  assert.match(turno("Não consigo nesse horário", []).join(" "), /Sem problema!/);
});

test("lead antigo volta a ser atendido; quem está com o dono, não", { skip: !temBanco, timeout: 90_000 }, async () => {
  process.env.SDR_DEBOUNCE_MS = "0";
  process.env.OPENAI_API_KEY = "fake-openai-key";
  process.env.META_CAPI_DRY_RUN = "true";
  const enviados: string[] = [];
  const original = globalThis.fetch;
  globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
    const u = String(url);
    if (u.includes("api.openai.com")) return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ messages: [], updateSession: {}, action: "continue" }) } }] }), { status: 200 });
    if (u.includes("graph.facebook.com")) {
      const corpo = init?.body ? JSON.parse(String(init.body)) as { text?: { body?: string } } : {};
      if (corpo.text?.body) enviados.push(corpo.text.body);
      return new Response(JSON.stringify({ messages: [{ id: `wamid.P${Math.random()}` }], success: true }), { status: 200 });
    }
    return new Response("{}", { status: 401 });
  }) as typeof fetch;

  const { prisma } = await import("@/lib/prisma/client");
  const { processSdrResponse } = await import("@/lib/ai/sdr/agent");
  const { loadSdrSession, saveSdrSession } = await import("@/lib/ai/sdr/session");
  const org = await prisma.whatsappBusinessOrganization.create({ data: { name: `pb${Date.now()}`, documentId: "1", documentType: "CNPJ", tipo: "PROSPECCAO" } });
  const colunas: Record<string, string> = {};
  for (const [i, [name, type]] of ([["Novos", "TRIAGE"], ["1º Contato", "CONTATO_1"], ["Em qualificação", "EM_QUALIFICACAO"], ["Ligação marcada", "ESCALATED"], ["Proposta", "PROPOSTA"]] as const).entries()) {
    colunas[type] = (await prisma.kanbanColumn.create({ data: { name, order: i, type, color: "#000", organizationId: org.id, isDefaultEntry: i === 0 } })).id;
  }
  const cfg = await prisma.whatsappProviderConfig.create({ data: { organizationId: org.id, businessPhoneNumberId: `PB${Date.now()}`, accountName: "t", displayPhoneNumber: "1", accessToken: "fake" } });
  let n = 0;
  const DIA = 86_400_000;
  const caso = async (o: { coluna: string; diasParado: number; humano?: boolean; reuniaoEm?: Date; mensagem?: string }) => {
    n++;
    const tel = `55629444${String(10000 + n)}`;
    const lead = await prisma.lead.create({ data: { phoneNumber: tel, profileName: "Lead Teste", leadOrigin: "INBOUND", organizationId: org.id, kanbanColumnId: colunas[o.coluna], status: "ESCALATED", reuniaoEm: o.reuniaoEm ?? null } });
    const conv = await prisma.whatsappConversation.create({ data: { customerWhatsappBusinessId: tel, leadOrigin: "INBOUND", leadId: lead.id, whatsappProviderConfigId: cfg.id, humanTakeover: o.humano ?? false } });
    await saveSdrSession(conv.id, { ...SDR_EMPTY_SESSION, mode: "SDR", etapa: "rota_a", status: "handoff_enviado", loja_fisica: "nao" });
    await prisma.whatsappMessage.create({ data: { content: "Vou te conectar com o time.", type: "TEXT", role: "ASSISTANT", sentAt: new Date(Date.now() - o.diasParado * DIA), conversationId: conv.id } });
    enviados.length = 0;
    const id = `wamid.PB${Date.now()}${n}`;
    const texto = o.mensagem ?? "Já vendo online e quero crescer";
    await prisma.whatsappMessage.create({ data: { id, content: texto, type: "TEXT", role: "USER", sentAt: new Date(), conversationId: conv.id } });
    await processSdrResponse(conv.id, texto, { id: "a", aiProvider: "OPENAI", aiModel: "gpt-4o" }, id);
    const l = (await prisma.lead.findUnique({ where: { id: lead.id }, include: { kanbanColumn: true } }))!;
    return { textos: [...enviados], status: l.status, coluna: l.kanbanColumn.type, sessao: await loadSdrSession(conv.id) };
  };
  try {
    const antigo = await caso({ coluna: "TRIAGE", diasParado: 100 });
    assert.match(antigo.textos[0] ?? "", /^Oi! Aqui é/, "recomeça pela abertura");
    assert.equal(antigo.status, "OPEN");
    assert.equal(antigo.coluna, "CONTATO_1");
    assert.ok(!antigo.sessao.reaberta);
    assert.equal(antigo.sessao.loja_fisica ?? null, SDR_EMPTY_SESSION.loja_fisica ?? null, "não reaproveita resposta de meses atrás");
    const audio = await caso({ coluna: "TRIAGE", diasParado: 100, mensagem: AUDIO_FALHOU });
    assert.match(audio.textos[0] ?? "", /^Oi! Aqui é/, "áudio também é atendido");
    const parado = await caso({ coluna: "ESCALATED", diasParado: 40 });
    assert.equal(parado.status, "OPEN", "card parado em Consultoria sem reunião marcada");

    for (const [nome, o] of Object.entries({
      "pessoa atendendo": { coluna: "TRIAGE", diasParado: 100, humano: true },
      "em proposta": { coluna: "PROPOSTA", diasParado: 100 },
      "consultoria por vir": { coluna: "ESCALATED", diasParado: 100, reuniaoEm: new Date(Date.now() + DIA) },
      "conversa recente em Consultoria": { coluna: "ESCALATED", diasParado: 1 },
    })) {
      const r = await caso(o);
      assert.deepEqual(r.textos, [], nome);
      assert.equal(r.status, "ESCALATED", nome);
    }
  } finally {
    globalThis.fetch = original;
    const convs = (await prisma.whatsappConversation.findMany({ where: { whatsappProviderConfigId: cfg.id }, select: { id: true } })).map((c) => c.id);
    const leads = (await prisma.lead.findMany({ where: { organizationId: org.id }, select: { id: true } })).map((l) => l.id);
    await prisma.conversationFollowUp.deleteMany({ where: { conversationId: { in: convs } } });
    await prisma.whatsappMessage.deleteMany({ where: { conversationId: { in: convs } } });
    await prisma.whatsappConversation.deleteMany({ where: { id: { in: convs } } });
    await prisma.leadActivity.deleteMany({ where: { leadId: { in: leads } } });
    await prisma.leadStageHistory.deleteMany({ where: { leadId: { in: leads } } }).catch(() => {});
    await prisma.lead.deleteMany({ where: { id: { in: leads } } });
    await prisma.whatsappProviderConfig.delete({ where: { id: cfg.id } });
    await prisma.kanbanColumn.deleteMany({ where: { organizationId: org.id } });
    await prisma.whatsappBusinessOrganization.delete({ where: { id: org.id } });
  }
});

test("consultoria: um compromisso só na agenda, e a remarcação acompanha", { skip: !temBanco, timeout: 60_000 }, async () => {
  const { cenario, criarLeadDeTeste, garantirOrganizacao } = await import("./_comercial-cenario");
  const { processarEventoVendedorIa } = await import("@/lib/comercial/integracao/vendedor-ia");
  const { ligacoesParaCentral } = await import("@/lib/comercial/integracao/agenda");
  const c = await cenario(true);
  const { leadId, limpar } = await criarLeadDeTeste(c.marca);
  const organizationId = await garantirOrganizacao();
  const { prisma } = c;
  const marcar = (inicio: Date) => prisma.calendarEvent.create({ data: { title: "Consultoria Avanteza – Lead Teste", startTime: inicio, endTime: new Date(inicio.getTime() + 45 * 60_000), organizationId, leadId } });
  let n = 0;
  const evento = (inicio: Date) => processarEventoVendedorIa({ eventoId: `ev-${c.marca}-${n++}`, tipo: "reuniao.agendada", reuniaoEm: inicio.toISOString(), lead: { id: leadId, nome: `Lead ${c.marca}`, origem: c.marca } });
  const agendados = () => prisma.calendarEvent.findMany({ where: { leadId, status: "SCHEDULED" } });
  const h1 = new Date("2031-03-12T18:00:00Z"), h2 = new Date("2031-03-12T19:00:00Z");
  try {
    const a = await marcar(h1);
    assert.equal((await evento(h1)).status, "PROCESSADO");
    let ev = await agendados();
    assert.deepEqual(ev.map((e) => e.id), [a.id], "não cria um segundo compromisso");
    assert.ok(ev[0].oportunidadeId, "aparece no Comercial");

    await prisma.calendarEvent.update({ where: { id: a.id }, data: { status: "CANCELLED" } });
    const b = await marcar(h2);
    assert.equal((await evento(h1)).status, "IGNORADO", "aviso atrasado do horário antigo não recria nada");
    await evento(h2);
    ev = await agendados();
    assert.deepEqual(ev.map((e) => e.id), [b.id], "horário antigo livre");
    const central = await ligacoesParaCentral(new Date("2031-03-12T00:00:00Z"), new Date("2031-03-13T00:00:00Z"));
    assert.deepEqual(central.filter((l) => l.lead_id === leadId).map((l) => [l.id, l.status]).sort(), [[a.id, "CANCELLED"], [b.id, "SCHEDULED"]].sort(), "a Central continua recebendo a consultoria");
  } finally {
    await prisma.comEventoIntegracao.deleteMany({ where: { eventoId: { startsWith: `ev-${c.marca}` } } });
    await prisma.calendarEvent.deleteMany({ where: { leadId } });
    await c.limpar();
    await limpar();
  }
});
