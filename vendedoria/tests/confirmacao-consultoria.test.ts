// 28/12/2026: pedido de confirmação da consultoria ("responde 1 pra confirmar ou 2 pra trocar"), na voz do Pedro, e a
// resposta do lead. Banco de teste e WhatsApp simulado: nada é enviado de verdade. Dados inventados.
import test from "node:test";
import assert from "node:assert/strict";
import { deBRT } from "@/lib/agenda/slots";
import { SDR_EMPTY_SESSION } from "@/lib/ai/sdr/types";

test("pede a confirmação uma vez, na hora certa; 1 confirma e avisa o Pedro; 2 oferece outros horários", { skip: !process.env.DATABASE_URL, timeout: 60_000 }, async () => {
  const enviados: string[] = [], reacoes: string[] = [], digitando: string[] = [];
  process.env.SDR_RITMO = "0";
  const original = globalThis.fetch;
  globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
    if (String(url).includes("graph.facebook.com")) {
      const c = init?.body ? JSON.parse(String(init.body)) as { text?: { body?: string }; to?: string; reaction?: { emoji: string; message_id: string }; typing_indicator?: unknown; message_id?: string } : {};
      if (c.reaction) reacoes.push(`${c.to} ${c.reaction.message_id} ${c.reaction.emoji}`);
      if (c.typing_indicator) digitando.push(String(c.message_id));
      if (c.text?.body) enviados.push(`${c.to}: ${c.text.body}`);
      return new Response(JSON.stringify({ messages: [{ id: `wamid.K${Math.random()}` }] }), { status: 200 });
    }
    return new Response("{}", { status: 401 });
  }) as typeof fetch;
  const { prisma } = await import("@/lib/prisma/client");
  const { enviarLembretesLigacao, pedirConfirmacoes } = await import("@/lib/ai/sdr/julia/lembretes");
  const { tratarPosPassagem } = await import("@/lib/ai/sdr/julia/efeitos");
  const { saveSdrSession, loadSdrSession } = await import("@/lib/ai/sdr/session");
  const { TITULO_CONSULTORIA } = await import("@/lib/agenda/reuniao");
  const tel = "5562900003333";
  const org = await prisma.whatsappBusinessOrganization.create({ data: { name: `k${Date.now()}`, documentId: "1", documentType: "CNPJ", tipo: "PROSPECCAO" } });
  const col = await prisma.kanbanColumn.create({ data: { name: "Ligação marcada", order: 0, type: "ESCALATED", color: "#000", organizationId: org.id, isDefaultEntry: true } });
  const cfg = await prisma.whatsappProviderConfig.create({ data: { organizationId: org.id, businessPhoneNumberId: `PK${Date.now()}`, accountName: "t", displayPhoneNumber: "1", accessToken: "fake" } });
  const lead = await prisma.lead.create({ data: { phoneNumber: tel, profileName: "Lucia Teste", leadOrigin: "INBOUND", organizationId: org.id, kanbanColumnId: col.id } });
  const conv = await prisma.whatsappConversation.create({ data: { customerWhatsappBusinessId: tel, leadOrigin: "INBOUND", leadId: lead.id, whatsappProviderConfigId: cfg.id } });
  const inicio = deBRT(2030, 1, 22, 11), criada = deBRT(2030, 1, 21, 14), manha = deBRT(2030, 1, 22, 8, 5);
  const evento = (createdAt: Date) => prisma.calendarEvent.create({ data: { title: `${TITULO_CONSULTORIA}: Lucia Teste`, startTime: inicio, endTime: new Date(inicio.getTime() + 45 * 60_000), organizationId: org.id, leadId: lead.id, createdAt } });
  const ids: string[] = [];
  const aoLead = () => enviados.filter((m) => m.startsWith(tel));
  const responder = async (mensagem: string) => tratarPosPassagem({ sessao: await loadSdrSession(conv.id), mensagem, conversationId: conv.id, lead, provedor: cfg, citar: "wamid.LEAD" });
  try {
    await prisma.whatsappMessage.create({ data: { content: "obrigada", type: "TEXT", role: "USER", sentAt: criada, status: "RECEIVED", conversationId: conv.id } as never });
    // marcada antes de 28/12/2026: nunca recebe a pergunta
    const antiga = await evento(deBRT(2026, 12, 27, 14)); ids.push(antiga.id);
    const sessao = { ...SDR_EMPTY_SESSION, nome: "Lucia Teste", etapa: "ligacao_marcada" as const, status: "handoff_enviado" as const, horario_reuniao: inicio.toISOString() };
    await saveSdrSession(conv.id, { ...sessao, reuniao_evento_id: antiga.id });
    assert.equal(await pedirConfirmacoes(manha), 0);
    await prisma.calendarEvent.delete({ where: { id: antiga.id } });

    const ev = await evento(criada); ids.push(ev.id);
    await saveSdrSession(conv.id, { ...sessao, reuniao_evento_id: ev.id });
    assert.equal(await pedirConfirmacoes(deBRT(2030, 1, 22, 7, 50)), 0, "antes das 8h, espera");
    assert.equal(await pedirConfirmacoes(manha), 1);
    assert.deepEqual(aoLead(), [`${tel}: Oi, Lucia! Aqui é o Pedro, da Avanteza 👋\nNossa consultoria é hoje às 11h, por vídeo. Responde 1 pra confirmar ou 2 pra trocar o horário.`]);
    assert.equal(await pedirConfirmacoes(manha), 0, "uma vez só");

    await responder("1");
    assert.match(aoLead().at(-1)!, /Combinado! Te espero .*às 11h 🙂$/);
    assert.ok(enviados.some((m) => !m.startsWith(tel) && /Lucia Teste CONFIRMOU A CONSULTORIA/.test(m)), enviados.join(" | "));
    const s = await loadSdrSession(conv.id);
    assert.ok(s.presenca_confirmada_em && !s.confirmacao_pedida_em);
    const n = aoLead().length;
    await responder("1"); assert.equal(aoLead().length, n, "depois de confirmar, a conversa é do Pedro");
    assert.deepEqual(reacoes, [`${tel} wamid.LEAD 👍`], "reage à confirmação"); assert.deepEqual(digitando, ["wamid.LEAD"], "digita só quando vai responder");
    await responder("Obrigada!"); await responder("obrigada");
    assert.equal(aoLead().length, n); assert.deepEqual(reacoes.slice(1), [`${tel} wamid.LEAD ❤️`], "agradeceu: coração, uma vez");

    // pediu para trocar: oferece outros horários e o Pedro fica sabendo
    await saveSdrSession(conv.id, { ...sessao, reuniao_evento_id: ev.id, confirmacao_pedida_em: new Date(Date.now() + 1000).toISOString() });
    await responder("2");
    assert.equal((await loadSdrSession(conv.id)).etapa, "remarcando");
    assert.equal((await loadSdrSession(conv.id)).slots_oferecidos?.length, 2);
    assert.ok(enviados.some((m) => !m.startsWith(tel) && /Lucia Teste QUER TROCAR O HORÁRIO/.test(m)));
    assert.doesNotMatch(enviados.join("\n"), /grupo/i);

    // 30/12: o Pedro falou com o cliente depois de marcar. Nem confirmação, nem lembrete, nem resposta: só o aviso ao Pedro.
    const calado = aoLead().length, reagiu = reacoes.length;
    await prisma.whatsappConversation.update({ where: { id: conv.id }, data: { humanTakeover: true } });
    await prisma.alertaEnviadoMax.deleteMany({ where: { chave: `confirmar-lead:${ev.id}` } });
    await prisma.whatsappMessage.create({ data: { id: `wamid.PEDRO${Date.now()}`, content: "oi, tudo bem?", type: "TEXT", role: "ASSISTANT", sentAt: new Date(criada.getTime() + 60_000), status: "SENT", conversationId: conv.id } });
    await prisma.whatsappMessage.create({ data: { content: "da IA, depois", type: "TEXT", role: "ASSISTANT", sentAt: new Date(criada.getTime() + 120_000), status: "SENT", conversationId: conv.id } });
    await saveSdrSession(conv.id, { ...sessao, reuniao_evento_id: ev.id });
    assert.equal(await pedirConfirmacoes(manha), 0, "Pedro na conversa: não pede confirmação");
    assert.deepEqual(await enviarLembretesLigacao(new Date(inicio.getTime() - 50 * 60_000)), { lead: 0, pedro: 1 });
    assert.match(enviados.at(-1)!, /Você está nessa conversa, então a IA não mandou lembrete/);
    for (const [r, aviso] of [["1", /CONFIRMOU A CONSULTORIA/], ["2", /QUER TROCAR O HORÁRIO[\s\S]*a IA não respondeu/]] as const) {
      await saveSdrSession(conv.id, { ...sessao, reuniao_evento_id: ev.id, confirmacao_pedida_em: new Date(Date.now() + 1000).toISOString() });
      await responder(r); assert.match(enviados.at(-1)!, aviso);
    }
    assert.equal(aoLead().length, calado, "nada para o cliente"); assert.equal(reacoes.length, reagiu);
    // chave de volta para "IA" (o lead já não está escalado): ela volta a atender
    await prisma.whatsappConversation.update({ where: { id: conv.id }, data: { humanTakeover: false } });
    await saveSdrSession(conv.id, { ...sessao, reuniao_evento_id: ev.id });
    assert.equal(await pedirConfirmacoes(manha), 1);
  } finally {
    globalThis.fetch = original;
    await prisma.alertaEnviadoMax.deleteMany({ where: { chave: { in: ids.flatMap((i) => [`confirmar-lead:${i}`, `lembrete-lead:${i}`, `lembrete-pedro:${i}`]) } } });
    await prisma.calendarEvent.deleteMany({ where: { organizationId: org.id } });
    await prisma.leadTag.deleteMany({ where: { leadId: lead.id } });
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
