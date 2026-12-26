// Caso LYON DIESEL (17/11/2026): depois do handoff o lead mandou uma reação e "Até logo";
// o modelo devolveu `messages: []` (nada a dizer) e o sistema tratou como falha — o lead
// recebeu "tive um probleminha" e o dono um alerta falso. Agora: sem resposta e sem alerta.
// Roteiro da Júlia (25/11): depois da passagem a IA fica em silêncio; só foto ("Recebi!") e
// troca de horário (2 novos horários) têm resposta, decidida pelo código.
import test from "node:test";
import assert from "node:assert/strict";
import { ehApenasCortesia, TEXTO_REACAO } from "@/lib/ai/sdr/cortesia";

process.env.OWNER_WHATSAPP_NUMBER = "5562900000001";
const temBanco = Boolean(process.env.DATABASE_URL);

test("cortesia: reação, emoji e despedidas curtas; perguntas e respostas de verdade não", () => {
  for (const t of [TEXTO_REACAO, "👍", "🙏🙏", "Ok", "Ok obrigado", "Até logo", "ate amanhã", "Valeu!", "Muito obrigada", "blz, combinado", "Perfeito, obrigado!", "Tá bom", "Amém 🙌🙏", "  "]) {
    assert.equal(ehApenasCortesia(t), true, `deveria ser cortesia: "${t}"`);
  }
  for (const t of ["Qual o preço?", "Pode ser às 10h", "Não, prefiro à tarde", "obrigado mas quanto custa", "Bom dia", "sim", "ok mas e se eu não puder amanhã de manhã", "Quero mudar o horário"]) {
    assert.equal(ehApenasCortesia(t), false, `NÃO deveria ser cortesia: "${t}"`);
  }
});

test("SDR: reação e 'Até logo' depois do handoff não chamam a IA, não mandam 'probleminha' e não alertam o dono", { skip: !temBanco, timeout: 60_000 }, async () => {
  process.env.SDR_DEBOUNCE_MS = "0";
  process.env.OPENAI_API_KEY = "fake-openai-key";
  delete process.env.DEEPSEEK_API_KEY;
  delete process.env.ANTHROPIC_API_KEY;
  delete process.env.GOOGLE_AI_API_KEY;

  let chamadasIA = 0;
  const enviados: string[] = [];
  const fetchOriginal = globalThis.fetch;
  globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
    const u = String(url);
    if (u.includes("api.openai.com")) {
      chamadasIA++;
      // O modelo "corretamente" não tem nada a dizer depois da despedida.
      return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ messages: [], updateSession: {}, action: "continue" }) } }] }), { status: 200 });
    }
    if (u.includes("graph.facebook.com")) {
      const corpo = init?.body ? JSON.parse(String(init.body)) as { text?: { body?: string }; to?: string } : {};
      if (corpo.text?.body) enviados.push(`${corpo.to}: ${corpo.text.body}`);
      return new Response(JSON.stringify({ messages: [{ id: `wamid.C${Math.random()}` }] }), { status: 200 });
    }
    return fetchOriginal(url, init);
  }) as typeof fetch;

  const { prisma } = await import("@/lib/prisma/client");
  const { processSdrResponse } = await import("@/lib/ai/sdr/agent");
  const { saveSdrSession, loadSdrSession } = await import("@/lib/ai/sdr/session");
  const { SDR_EMPTY_SESSION } = await import("@/lib/ai/sdr/types");
  const { buscarSlotsLigacao } = await import("@/lib/agenda/reuniao");
  const org = await prisma.whatsappBusinessOrganization.create({ data: { name: `c${Date.now()}`, documentId: "1", documentType: "CNPJ", tipo: "PROSPECCAO" } });
  await prisma.kanbanColumn.create({ data: { name: "Novos", order: 0, type: "TRIAGE", color: "#000", organizationId: org.id, isDefaultEntry: true } });
  const col = (await prisma.kanbanColumn.findFirst({ where: { organizationId: org.id } }))!;
  const cfg = await prisma.whatsappProviderConfig.create({ data: { organizationId: org.id, businessPhoneNumberId: `PC${Date.now()}`, accountName: "t", displayPhoneNumber: "1", accessToken: "fake-wa-token" } });
  // Estado real depois da passagem (roteiro da Júlia): ligação marcada, lead ESCALATED e humanTakeover ligado.
  const lead = await prisma.lead.create({ data: { phoneNumber: "5562955556666", profileName: "Eloisa", leadOrigin: "INBOUND", organizationId: org.id, kanbanColumnId: col.id, status: "ESCALATED" } });
  const conv = await prisma.whatsappConversation.create({ data: { customerWhatsappBusinessId: "5562955556666", leadOrigin: "INBOUND", leadId: lead.id, whatsappProviderConfigId: cfg.id, humanTakeover: true } });
  const [marcado] = await buscarSlotsLigacao(org.id, 1);
  await saveSdrSession(conv.id, { ...SDR_EMPTY_SESSION, mode: "SDR", nome: "Eloisa", loja_fisica: "sim", cnpj: "tem", status: "handoff_enviado", etapa: "ligacao_marcada", horario_reuniao: marcado.iso });
  await prisma.whatsappMessage.create({ data: { content: "Fechado: hoje às 12h15. Te ligo do (62) 98446-5388.", type: "TEXT", role: "ASSISTANT", sentAt: new Date(Date.now() - 60_000), conversationId: conv.id } });

  const agent = { id: "a", aiProvider: "OPENAI", aiModel: "gpt-4o" };
  const msg = async (texto: string, i: number) => {
    const id = `wamid.C${Date.now()}${i}`;
    await prisma.whatsappMessage.create({ data: { id, content: texto, type: "TEXT", role: "USER", sentAt: new Date(Date.now() + i), conversationId: conv.id } });
    await processSdrResponse(conv.id, texto, agent, id);
  };
  const daIA = () => prisma.whatsappMessage.count({ where: { conversationId: conv.id, role: "ASSISTANT" } });
  try {
    await msg(TEXTO_REACAO, 1);
    await msg("Até logo", 2);
    await msg("Ok obrigado", 3);
    assert.equal(chamadasIA, 0, "nem chamou o modelo");
    assert.equal(enviados.length, 0, `nada enviado ao lead: ${enviados.join(" | ")}`);
    assert.equal(await daIA(), 1, "sem 'tive um probleminha' (só a confirmação de antes)");
    assert.equal(await prisma.ownerNotification.count({ where: { leadId: lead.id } }), 0, "sem alerta falso para o dono");

    // Pedido de verdade depois da passagem não é engolido como cortesia: troca de horário → 2 novos horários,
    // decidido pelo código (o modelo não é consultado depois da passagem).
    await msg("Posso mudar o horário?", 4);
    assert.equal(enviados.length, 1, `só os novos horários: ${enviados.join(" | ")}`);
    assert.match(enviados[0], /^5562955556666: Sem problema! .+ Qual fica melhor\?$/);
    assert.ok(!enviados[0].includes(marcado.label), "não oferece o horário que já era dele");
    assert.equal((await loadSdrSession(conv.id))?.etapa, "remarcando");
    assert.equal(chamadasIA, 0, "o modelo segue de fora");
    assert.equal(await prisma.ownerNotification.count({ where: { leadId: lead.id } }), 0);

    // Pedro assumiu a conversa (transferência): nem cortesia nem pergunta fazem a IA falar.
    await saveSdrSession(conv.id, { ...SDR_EMPTY_SESSION, mode: "SDR", nome: "Eloisa", status: "handoff_enviado", etapa: "humano_assumiu" });
    await msg("Quanto custa?", 5);
    await msg("Ok obrigado", 6);
    assert.equal(enviados.length, 1, `a IA ficou quieta com o Pedro no comando: ${enviados.join(" | ")}`);
    assert.equal(chamadasIA, 0);
  } finally {
    globalThis.fetch = fetchOriginal;
    await prisma.conversationFollowUp.deleteMany({ where: { conversationId: conv.id } });
    await prisma.whatsappMessage.deleteMany({ where: { conversationId: conv.id } });
    await prisma.whatsappConversation.delete({ where: { id: conv.id } });
    await prisma.leadActivity.deleteMany({ where: { leadId: lead.id } });
    await prisma.ownerNotification.deleteMany({ where: { organizationId: org.id } });
    await prisma.lead.delete({ where: { id: lead.id } });
    await prisma.whatsappProviderConfig.delete({ where: { id: cfg.id } });
    await prisma.kanbanColumn.deleteMany({ where: { organizationId: org.id } });
    await prisma.whatsappBusinessOrganization.delete({ where: { id: org.id } });
    await prisma.$disconnect();
  }
});
