// Não respondeu à pergunta do nome: a consultoria é confirmada do mesmo jeito pelo cron. Dados inventados.
import test from "node:test";
import assert from "node:assert/strict";
import { SDR_EMPTY_SESSION } from "@/lib/ai/sdr/types";

test("perguntou o nome e ficou sem resposta: em 15 min marca sem ele, e o compromisso não leva a frase do perfil", { skip: !process.env.DATABASE_URL, timeout: 60_000 }, async () => {
  const enviados: string[] = [];
  const original = globalThis.fetch;
  globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
    if (!String(url).includes("graph.facebook.com")) return new Response("{}", { status: 401 }); // nenhum outro serviço é chamado de verdade
    const c = init?.body ? JSON.parse(String(init.body)) as { text?: { body?: string }; to?: string } : {};
    if (c.text?.body) enviados.push(`${c.to}: ${c.text.body}`);
    return new Response(JSON.stringify({ messages: [{ id: `wamid.N${Math.random()}` }] }), { status: 200 });
  }) as typeof fetch;
  const { prisma } = await import("@/lib/prisma/client");
  const { confirmarSemCnpj, pedirNomesPendentes, tratarPosPassagem } = await import("@/lib/ai/sdr/julia/efeitos");
  const { saveSdrSession, loadSdrSession } = await import("@/lib/ai/sdr/session");
  const { buscarSlotsConsultoria } = await import("@/lib/agenda/reuniao");
  const org = await prisma.whatsappBusinessOrganization.create({ data: { name: `n${Date.now()}`, documentId: "1", documentType: "CNPJ", tipo: "PROSPECCAO" } });
  const col = await prisma.kanbanColumn.create({ data: { name: "Ligação marcada", order: 0, type: "ESCALATED", color: "#000", organizationId: org.id, isDefaultEntry: true } });
  const cfg = await prisma.whatsappProviderConfig.create({ data: { organizationId: org.id, businessPhoneNumberId: `PN${Date.now()}`, accountName: "t", displayPhoneNumber: "1", accessToken: "fake" } });
  const lead = await prisma.lead.create({ data: { phoneNumber: "5562900004444", profileName: "tudo tem teu retorno", leadOrigin: "INBOUND", organizationId: org.id, kanbanColumnId: col.id } });
  const conv = await prisma.whatsappConversation.create({ data: { customerWhatsappBusinessId: "5562900004444", leadOrigin: "INBOUND", leadId: lead.id, whatsappProviderConfigId: cfg.id } });
  try {
    const [a] = await buscarSlotsConsultoria(org.id);
    const pedidoHa = (min: number) => saveSdrSession(conv.id, { ...SDR_EMPTY_SESSION, mode: "SDR", nome: "", loja_fisica: "sim", tem_loja_fisica: true, cnpj: "tem", faixa_faturamento: 1, faturamento_perguntado: true, etapa: "qualificacao",
      slots_oferecidos: [a.iso], horario_escolhido: a.iso, ultima_pergunta: "nome", nome_pedido_em: new Date(Date.now() - min * 60_000).toISOString() });
    await pedidoHa(3);
    assert.equal(await confirmarSemCnpj(), 0);
    await pedidoHa(16);
    assert.equal(await confirmarSemCnpj(), 1);
    assert.equal((await loadSdrSession(conv.id)).etapa, "ligacao_marcada");
    const ev = await prisma.calendarEvent.findFirst({ where: { leadId: lead.id } });
    assert.ok(ev && !/teu retorno/.test(ev.title), ev?.title);
    assert.ok(enviados.some((m) => /Nome não informado/.test(m)), enviados.join(" | "));
    assert.ok(!enviados.some((m) => /\bTudo[,!.]/.test(m)), enviados.join(" | "));

    // Depois de marcada: pergunta uma vez, e a resposta corrige lead, compromisso e aviso.
    await prisma.whatsappMessage.create({ data: { content: "o primeiro", type: "TEXT", role: "USER", sentAt: new Date(), conversationId: conv.id } });
    await saveSdrSession(conv.id, { ...(await loadSdrSession(conv.id)), pedir_nome_depois: true });
    enviados.length = 0;
    assert.equal(await pedirNomesPendentes(), 1);
    assert.equal(await pedirNomesPendentes(), 0, "não pergunta duas vezes");
    assert.equal(enviados.length, 1); assert.match(enviados[0], /^5562900004444: Só pra completar o seu agendamento de .*como você se chama\?/);
    const responder = async (mensagem: string) => tratarPosPassagem({ conversationId: conv.id, sessao: await loadSdrSession(conv.id), mensagem,
      lead: { id: lead.id, phoneNumber: lead.phoneNumber, profileName: lead.profileName }, provedor: { businessPhoneNumberId: cfg.businessPhoneNumberId, accessToken: "fake", organizationId: org.id } });
    await responder("Perfeito");
    assert.equal(enviados.length, 1, "'Perfeito' não é nome: silêncio");
    await responder("Me chamo Joana");
    assert.ok(enviados.some((m) => /^5562900004444: Obrigado, Joana!/.test(m)), enviados.join(" | "));
    assert.ok(enviados.some((m) => /CHEGOU O NOME: Joana/.test(m)) && enviados.some((m) => /Oi, Joana!/.test(m)), enviados.join(" | "));
    assert.equal((await prisma.calendarEvent.findFirst({ where: { leadId: lead.id, status: "SCHEDULED" } }))?.title, "Consultoria Avanteza – Joana");
    assert.equal((await prisma.lead.findUnique({ where: { id: lead.id } }))?.profileName, "Joana");
    const n = enviados.length; await responder("Carlos"); assert.equal(enviados.length, n, "depois disso, silêncio");
  } finally {
    globalThis.fetch = original;
    await prisma.calendarEvent.deleteMany({ where: { organizationId: org.id } });
    await prisma.leadTag.deleteMany({ where: { leadId: lead.id } });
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
