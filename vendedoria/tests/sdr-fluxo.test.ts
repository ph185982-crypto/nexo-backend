// Fluxo do SDR de ponta a ponta com a IA e a Meta SIMULADAS (fetch falso), no roteiro da Júlia (25/11):
// 1) o modelo tenta DESQUALIFICAR/encerrar em todo turno (caso Ozias, 31/10) — o código segue o roteiro
//    (loja → CNPJ → faixa), a desqualificação nunca sai, e quem tem loja + CNPJ vai para o Pedro (faturamento baixo não elimina);
// 2) lead qualificado escolhe um dos horários oferecidos → ligação marcada, card movido, aviso completo pro Pedro.
import test from "node:test";
import assert from "node:assert/strict";

// Lido na carga do módulo do agente — precisa estar definido antes de qualquer import dele.
process.env.OWNER_WHATSAPP_NUMBER = "5562900000001";

const RECEITA = { razao_social: "RL COMERCIO DE PECAS LTDA", nome_fantasia: "RL AUTOPECAS", descricao_situacao_cadastral: "ATIVA", data_inicio_atividade: "2019-03-10",
  porte: "MICRO EMPRESA", opcao_pelo_mei: false, cnae_fiscal: 4530703, cnae_fiscal_descricao: "Comércio a varejo de peças", municipio: "ANAPOLIS", uf: "GO", capital_social: 20000, qsa: [{ nome_socio: "RAFAEL LIMA" }] };
const temBanco = Boolean(process.env.DATABASE_URL);

test("SDR: quem responde todas as perguntas vai para o Pedro, mesmo se o modelo tentar desqualificar", { skip: !temBanco, timeout: 90_000 }, async () => {
  process.env.SDR_DEBOUNCE_MS = "0";
  process.env.OPENAI_API_KEY = "fake-openai-key";
  delete process.env.DEEPSEEK_API_KEY;
  delete process.env.ANTHROPIC_API_KEY;
  delete process.env.GOOGLE_AI_API_KEY;
  process.env.META_CAPI_DRY_RUN = "true";

  const enviadosMeta: string[] = [];
  // Em TODOS os turnos o modelo tenta desqualificar e encerrar.
  const DESQUALIFICA = { messages: [{ text: "Entendi o seu momento", delay: 0 },
    { text: "Nesse momento ainda não faz sentido eu te passar pro especialista — falta um mínimo de capital ou experiência", delay: 0 }],
    updateSession: {}, action: "close" };
  let chamadasIA = 0;
  const fetchOriginal = globalThis.fetch;
  globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
    const u = String(url);
    if (u.includes("api.openai.com")) {
      chamadasIA++;
      return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(DESQUALIFICA) } }] }), { status: 200 });
    }
    if (u.includes("graph.facebook.com")) {
      const corpo = init?.body ? JSON.parse(String(init.body)) as { text?: { body?: string }; to?: string } : {};
      if (corpo.text?.body) enviadosMeta.push(`${corpo.to}: ${corpo.text.body}`);
      return new Response(JSON.stringify({ messages: [{ id: `wamid.T${Math.random()}` }], success: true }), { status: 200 });
    }
    if (u.includes("googleapis.com")) return new Response("{}", { status: 401 });
    if (u.includes("brasilapi.com.br") || u.includes("minhareceita.org")) return new Response(JSON.stringify(RECEITA), { status: 200 });
    return fetchOriginal(url, init);
  }) as typeof fetch;

  const { prisma } = await import("@/lib/prisma/client");
  const { processSdrResponse } = await import("@/lib/ai/sdr/agent");
  const org = await prisma.whatsappBusinessOrganization.create({ data: { name: `f${Date.now()}`, documentId: "1", documentType: "CNPJ", tipo: "PROSPECCAO" } });
  for (const [i, [name, type]] of ([["Novos", "TRIAGE"], ["Em qualificação", "CUSTOM"], ["Qualificados", "CUSTOM"], ["Ligação marcada", "ESCALATED"], ["Mornos", "CUSTOM"], ["Fora do ICP", "JUNK"], ["Perdido", "LOST"]] as const).entries()) {
    await prisma.kanbanColumn.create({ data: { name, order: i, type, color: "#000", organizationId: org.id, isDefaultEntry: i === 0 } });
  }
  const col = (await prisma.kanbanColumn.findFirst({ where: { organizationId: org.id, type: "TRIAGE" } }))!;
  const cfg = await prisma.whatsappProviderConfig.create({ data: { organizationId: org.id, businessPhoneNumberId: `PN${Date.now()}`, accountName: "t", displayPhoneNumber: "1", accessToken: "fake-wa-token" } });
  const lead = await prisma.lead.create({ data: { phoneNumber: "5562933334444", profileName: "Geovana Martins", leadOrigin: "INBOUND", organizationId: org.id, kanbanColumnId: col.id } });
  const conv = await prisma.whatsappConversation.create({ data: { customerWhatsappBusinessId: "5562933334444", leadOrigin: "INBOUND", leadId: lead.id, whatsappProviderConfigId: cfg.id } });
  const agent = { id: "a", aiProvider: "OPENAI", aiModel: "gpt-4o" };
  let n = 0;
  const msg = async (texto: string) => {
    const id = `wamid.IN${Date.now()}${n++}`;
    await prisma.whatsappMessage.create({ data: { id, content: texto, type: "TEXT", role: "USER", sentAt: new Date(Date.now() + n), conversationId: conv.id } });
    await processSdrResponse(conv.id, texto, agent, id);
  };
  const paraLead = () => enviadosMeta.filter((m) => m.startsWith("5562933334444"));
  const status = async () => (await prisma.lead.findUnique({ where: { id: lead.id }, include: { kanbanColumn: true } }))!;

  try {
    await msg("Tenho loja e quero vender no Mercado Livre e na Shopee"); // abertura (texto fixo, sem modelo)
    await msg("Vendo acessórios, tenho uma loja no centro");
    assert.match(paraLead().at(-1)!, /CNPJ ativo\?/, "seguiu para o CNPJ");
    await msg("tenho cnpj sim");
    assert.match(paraLead().at(-1)!, /fatura mais ou menos quanto por mês/, "seguiu para a faixa");
    await msg("1"); // até 20 mil: faturamento não elimina
    assert.ok(paraLead().some((m) => /Qual fica melhor/.test(m)), `ofereceu os horários: ${paraLead().join(" | ")}`);
    assert.equal((await status()).kanbanColumn.name, "Qualificados");
    assert.notEqual((await status()).status, "ESCALATED", "passagem só quando escolher o horário");
    await msg("o primeiro");
    assert.match(paraLead().at(-1)!, /me manda o CNPJ/, "antes de confirmar, pede o CNPJ");
    assert.notEqual((await status()).status, "ESCALATED", "ainda não confirmou");
    await msg("prefiro não passar agora"); // não insiste: confirma do mesmo jeito

    assert.ok(chamadasIA >= 3, "o modelo foi consultado (e tentou desqualificar) nos turnos");
    assert.ok(!enviadosMeta.some((m) => /não faz sentido|capital|experiência/.test(m)), `a desqualificação nunca é enviada: ${paraLead().join(" | ")}`);
    assert.ok(paraLead().some((m) => /Fechado: /.test(m)), "confirmação da ligação para o lead");
    const l = await status();
    assert.equal(l.status, "ESCALATED");
    assert.equal(l.kanbanColumn.name, "Ligação marcada");
    assert.equal(l.icpStatus, "QUALIFICADO");
    assert.equal((await prisma.whatsappConversation.findUnique({ where: { id: conv.id } }))?.humanTakeover, true);
    assert.ok(await prisma.ownerNotification.count({ where: { leadId: lead.id, type: "ESCALATION" } }) >= 1);
    assert.ok(enviadosMeta.some((m) => m.startsWith("5562900000001") && /CONSULTORIA MARCADA/.test(m) && /Geovana Martins/.test(m) && /até 20 mil/.test(m)), "aviso ao Pedro");
  } finally {
    globalThis.fetch = fetchOriginal;
    await prisma.calendarEvent.deleteMany({ where: { organizationId: org.id } });
    await prisma.leadTag.deleteMany({ where: { leadId: lead.id } });
    await prisma.conversationFollowUp.deleteMany({ where: { conversationId: conv.id } });
    await prisma.whatsappMessage.deleteMany({ where: { conversationId: conv.id } });
    await prisma.whatsappConversation.delete({ where: { id: conv.id } });
    await prisma.leadActivity.deleteMany({ where: { leadId: lead.id } });
    await prisma.metaConversionEvent.deleteMany({ where: { leadId: lead.id } });
    await prisma.ownerNotification.deleteMany({ where: { organizationId: org.id } });
    await prisma.lead.delete({ where: { id: lead.id } });
    await prisma.whatsappProviderConfig.delete({ where: { id: cfg.id } });
    await prisma.kanbanColumn.deleteMany({ where: { organizationId: org.id } });
    await prisma.tag.deleteMany({ where: { organizationId: org.id } });
    await prisma.whatsappBusinessOrganization.delete({ where: { id: org.id } });
    await prisma.$disconnect();
  }
});

test("SDR: lead no ICP que escolheu horário → ligação marcada, card movido, bastão completo pro Pedro", { skip: !temBanco, timeout: 60_000 }, async () => {
  process.env.SDR_DEBOUNCE_MS = "0";
  process.env.OPENAI_API_KEY = "fake-openai-key";
  delete process.env.DEEPSEEK_API_KEY;
  const { prisma } = await import("@/lib/prisma/client");
  const { processSdrResponse } = await import("@/lib/ai/sdr/agent");
  const { saveSdrSession } = await import("@/lib/ai/sdr/session");
  const { SDR_EMPTY_SESSION } = await import("@/lib/ai/sdr/types");
  const { buscarSlotsConsultoria } = await import("@/lib/agenda/reuniao");
  const { textosQualificado } = await import("@/lib/ai/sdr/julia/roteiro");

  const enviados: string[] = [];
  let slot = { iso: "", label: "" };
  const fetchOriginal = globalThis.fetch;
  globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
    const u = String(url);
    if (u.includes("api.openai.com")) {
      // "nesse primeiro horário" o código não lê sozinho: o modelo devolve o ISO do horário escolhido (horario_escolhido).
      const r = { messages: [{ text: "Fechado então!", delay: 0 }], updateSession: { horario_escolhido: slot.iso }, action: "continue" };
      return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(r) } }] }), { status: 200 });
    }
    if (u.includes("graph.facebook.com")) {
      const corpo = init?.body ? JSON.parse(String(init.body)) as { text?: { body?: string }; to?: string } : {};
      if (corpo.text?.body) enviados.push(`${corpo.to}: ${corpo.text.body}`);
      return new Response(JSON.stringify({ messages: [{ id: `wamid.Q${Math.random()}` }] }), { status: 200 });
    }
    if (u.includes("googleapis.com")) return new Response("{}", { status: 401 });
    if (u.includes("brasilapi.com.br") || u.includes("minhareceita.org")) return new Response(JSON.stringify(RECEITA), { status: 200 });
    return fetchOriginal(url, init);
  }) as typeof fetch;

  const org = await prisma.whatsappBusinessOrganization.create({ data: { name: `g${Date.now()}`, documentId: "1", documentType: "CNPJ", tipo: "PROSPECCAO" } });
  for (const [i, [name, type]] of ([["Novos", "TRIAGE"], ["Qualificados", "CUSTOM"], ["Ligação marcada", "ESCALATED"], ["Reunião Agendada", "REUNIAO_AGENDADA"]] as const).entries()) {
    await prisma.kanbanColumn.create({ data: { name, order: i, type, color: "#000", organizationId: org.id, isDefaultEntry: i === 0 } });
  }
  const col = (await prisma.kanbanColumn.findFirst({ where: { organizationId: org.id, name: "Qualificados" } }))!;
  const cfg = await prisma.whatsappProviderConfig.create({ data: { organizationId: org.id, businessPhoneNumberId: `PQ${Date.now()}`, accountName: "t", displayPhoneNumber: "1", accessToken: "fake-wa-token" } });
  const lead = await prisma.lead.create({ data: { phoneNumber: "5562955556666", profileName: "Rafa 🚗", leadOrigin: "INBOUND", organizationId: org.id, kanbanColumnId: col.id } });
  const conv = await prisma.whatsappConversation.create({ data: { customerWhatsappBusinessId: "5562955556666", leadOrigin: "INBOUND", leadId: lead.id, whatsappProviderConfigId: cfg.id } });
  // Qualificado pelo roteiro (loja + CNPJ, faixa 3 = "80 mil") e com os 2 horários já oferecidos.
  const [a, b] = await buscarSlotsConsultoria(org.id);
  slot = a;
  await saveSdrSession(conv.id, {
    ...SDR_EMPTY_SESSION, mode: "SDR", nome: "Rafael Lima", segmento: "autopeças", tipo_estoque: "loja física",
    loja_fisica: "sim", tem_loja_fisica: true, cnpj: "tem", faixa_faturamento: 3, faturamento_total: "80 mil", faturamento_perguntado: true,
    frase_chave: "Loja vende bem mas no Mercado Livre não passa de 10 pedidos por mês", score: 90,
    slots_oferecidos: [a.iso, b.iso], ultima_pergunta: "horario", status: "qualificado", etapa: "qualificacao", qualificado_em: new Date().toISOString(),
  });
  for (const [i, t] of textosQualificado("Rafael", a.label, b.label).entries()) {
    await prisma.whatsappMessage.create({ data: { content: t, type: "TEXT", role: "ASSISTANT", sentAt: new Date(Date.now() - 60_000 + i * 1000), conversationId: conv.id } });
  }
  const msgId = `wamid.IQ${Date.now()}`;
  await prisma.whatsappMessage.create({ data: { id: msgId, content: "pode ser nesse primeiro horário", type: "TEXT", role: "USER", sentAt: new Date(), conversationId: conv.id } });

  try {
    await processSdrResponse(conv.id, "pode ser nesse primeiro horário", { id: "a", aiProvider: "OPENAI", aiModel: "gpt-4o" }, msgId);
    assert.ok(enviados.some((m) => /5562955556666: Pra eu confirmar e já passar o seu caso.*me manda o CNPJ/.test(m)), enviados.join(" | "));
    const id2 = `wamid.IC${Date.now()}`;
    await prisma.whatsappMessage.create({ data: { id: id2, content: "11.222.333/0001-81", type: "TEXT", role: "USER", sentAt: new Date(Date.now() + 1000), conversationId: conv.id } });
    await processSdrResponse(conv.id, "11.222.333/0001-81", { id: "a", aiProvider: "OPENAI", aiModel: "gpt-4o" }, id2);
    const l = await prisma.lead.findUnique({ where: { id: lead.id }, include: { kanbanColumn: true } });
    assert.equal(l?.status, "ESCALATED");
    assert.equal(l?.kanbanColumn.name, "Ligação marcada");
    assert.equal(l?.profileName, "Rafael Lima");
    assert.equal(l?.icpStatus, "QUALIFICADO");
    assert.equal(l?.faturamentoMensal, 75000);
    assert.equal(l?.reuniaoEm?.toISOString(), slot.iso);
    assert.equal((await prisma.whatsappConversation.findUnique({ where: { id: conv.id } }))?.humanTakeover, true);
    const ev = await prisma.calendarEvent.findFirst({ where: { leadId: lead.id } });
    assert.equal(ev?.startTime.toISOString(), slot.iso);
    assert.equal(ev?.provider, "LOCAL"); // Google não conectado no teste
    assert.ok(enviados.some((m) => m.startsWith("5562955556666: Fechado: ") && m.includes(slot.label)), `confirmação ao lead: ${enviados.join(" | ")}`);
    const dono = enviados.filter((m) => m.startsWith("5562900000001: ")).map((m) => m.slice(15));
    assert.equal(dono.length, 3, dono.join("\n---\n"));
    assert.match(dono[0], /CONSULTORIA MARCADA/); assert.match(dono[0], /Rafael Lima\* \| Rl Autopecas/); assert.match(dono[0], /50 a 100 mil/);
    assert.match(dono[0], /11\.222\.333\/0001-81 \(ativa\)/); assert.match(dono[0], /ME, até R\$ 360 mil/); assert.match(dono[0], /Anapolis\/GO/);
    assert.match(dono[1], /^Diagnóstico Rafael \| Rl Autopecas - \d\d\/\d\d às \d+h\d* Avanteza$/);
    assert.match(dono[2], /^Oi, Rafael! Tudo bem\? Aqui é o Pedro/); assert.match(dono[2], /confirmar se esse horário/);
    assert.doesNotMatch(ev?.description ?? "", /50 a 100|CNPJ|Receita/, "o convidado vê a descrição do evento");
  } finally {
    globalThis.fetch = fetchOriginal;
    await prisma.calendarEvent.deleteMany({ where: { leadId: lead.id } });
    await prisma.leadTag.deleteMany({ where: { leadId: lead.id } });
    await prisma.conversationFollowUp.deleteMany({ where: { conversationId: conv.id } });
    await prisma.whatsappMessage.deleteMany({ where: { conversationId: conv.id } });
    await prisma.whatsappConversation.delete({ where: { id: conv.id } });
    await prisma.leadActivity.deleteMany({ where: { leadId: lead.id } });
    await prisma.metaConversionEvent.deleteMany({ where: { leadId: lead.id } });
    await prisma.ownerNotification.deleteMany({ where: { organizationId: org.id } });
    await prisma.lead.delete({ where: { id: lead.id } });
    await prisma.whatsappProviderConfig.delete({ where: { id: cfg.id } });
    await prisma.kanbanColumn.deleteMany({ where: { organizationId: org.id } });
    await prisma.tag.deleteMany({ where: { organizationId: org.id } });
    await prisma.whatsappBusinessOrganization.delete({ where: { id: org.id } });
    await prisma.$disconnect();
  }
});
