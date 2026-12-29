// Tela de Conversas refeita em 29/12/2026: regras da lista, dos blocos e de quem atende.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { agrupar, assinatura, naoLida, iniciaisDe, janelaFechada, nomeDaConversa, previa, quandoLista, quemAtende, type Conversa, type Mensagem } from "@/lib/conversas/tela";

const AGORA = new Date("2026-12-29T18:00:00Z"); // 15:00 em Brasília
const m = (id: string, role: string, sentAt: string, extra: Partial<Mensagem> = {}): Mensagem => ({ id, role, sentAt, content: "oi", type: "TEXT", ...extra });
const c = (extra: Partial<Conversa> = {}, status = "OPEN", ultima = "USER"): Conversa => ({
  id: "c", customerWhatsappBusinessId: "5562900000117", profileName: null, lastMessageAt: "2026-12-29T17:00:00Z", humanTakeover: false, vistoEm: null, aiLockUntil: null, etapa: "NOVO", localizacaoRecebida: false,
  lead: { id: "l", profileName: "Dona Teste", phoneNumber: "5562900000117", status }, messages: [{ content: "oi", role: ultima, sentAt: "2026-12-29T17:00:00Z", type: "TEXT" }], followUp: null, ...extra,
});

test("lista: hora hoje, ontem, dia da semana e data, no fuso de Brasília", () => {
  assert.equal(quandoLista("2026-12-29T17:05:00Z", AGORA), "14:05");
  assert.equal(quandoLista("2026-12-29T02:30:00Z", AGORA), "ontem"); // 23:30 do dia 28
  assert.equal(quandoLista("2026-12-25T15:00:00Z", AGORA), "sex");
  assert.equal(quandoLista("2026-12-10T15:00:00Z", AGORA), "10/12");
});

test("conversa: separa por dia e junta mensagens seguidas da mesma pessoa", () => {
  const dias = agrupar([m("1", "USER", "2026-12-28T12:00:00Z"), m("2", "ASSISTANT", "2026-12-28T12:00:10Z"), m("3", "ASSISTANT", "2026-12-28T12:00:20Z"), m("4", "ASSISTANT", "2026-12-28T13:00:00Z"), m("5", "ASSISTANT", "2026-12-29T12:00:00Z")], AGORA);
  assert.deepEqual(dias.map((d) => [d.rotulo, d.blocos.map((b) => b.mensagens.map((x) => x.id).join("+"))]), [["Ontem", ["1", "2+3", "4"]], ["Hoje", ["5"]]]);
});

test("quem atende: escalado é com a pessoa; não lida só quando o cliente falou por último, é recente e ninguém abriu", () => {
  assert.equal(quemAtende(c()), "ia");
  assert.equal(quemAtende(c({}, "ESCALATED")), "voce");
  assert.equal(naoLida(c(), AGORA), false);
  assert.equal(naoLida(c({ humanTakeover: true }), AGORA), true);
  assert.equal(naoLida(c({}, "ESCALATED"), AGORA), true);
  assert.equal(naoLida(c({ humanTakeover: true }, "OPEN", "ASSISTANT"), AGORA), false);
  assert.equal(naoLida(c({ humanTakeover: true }, "CLOSED"), AGORA), false);
  assert.equal(naoLida(c({ humanTakeover: true, vistoEm: "2026-12-29T17:00:00.000Z" }), AGORA), false, "abriu, saiu da lista");
  assert.equal(naoLida(c({ humanTakeover: true, vistoEm: "2026-12-29T16:00:00.000Z" }), AGORA), true, "o cliente escreveu depois");
  assert.equal(naoLida(c({ humanTakeover: true, lastMessageAt: "2026-12-01T00:00:00Z" }), AGORA), false);
});

test("janela de 24 h, status que muda sem mensagem nova e textos curtos", () => {
  assert.equal(janelaFechada([m("1", "USER", "2026-12-28T17:00:00Z"), m("2", "ASSISTANT", "2026-12-29T17:00:00Z")], AGORA), true);
  assert.equal(janelaFechada([m("1", "USER", "2026-12-29T10:00:00Z")], AGORA), false);
  assert.equal(janelaFechada([], AGORA), false, "ainda carregando não é aviso");
  assert.notEqual(assinatura([m("1", "ASSISTANT", "", { status: "SENT" })]), assinatura([m("1", "ASSISTANT", "", { status: "FAILED" })]));
  assert.equal(previa({ content: "[Áudio transcrito]: bom dia", role: "USER", sentAt: "", type: "AUDIO" }), "Áudio");
  assert.deepEqual([iniciaisDe("Dona Teste"), iniciaisDe("🌸 Ana"), iniciaisDe("(62) 90000-0117")], ["DT", "A", ""]);
  assert.equal(nomeDaConversa(c({ lead: null })), "(62) 90000-0117");
});

test("rascunho é por conversa e quem escreve assume antes de a mensagem sair", () => {
  const s = fs.readFileSync("src/app/crm/conversations/page.tsx", "utf8");
  assert.match(s, /rascunhos\[id\]/);
  for (const envio of ["await enviarTexto(", "await enviarMidia("]) assert.ok(s.lastIndexOf("await antesDeEnviar()", s.indexOf(envio)) > s.indexOf(envio) - 120, envio);
  const g = fs.readFileSync("src/components/conversas/Gravador.tsx", "utf8");
  assert.ok(g.indexOf("await antesDeEnviar()") > 0 && g.indexOf("await antesDeEnviar()") < g.indexOf("await fetch(apiUrl("));
});

test("filtro 'Não lidas' do servidor segue a mesma regra da tela; abrir tira, mensagem nova devolve", { skip: !process.env.DATABASE_URL }, async () => {
  const { prisma } = await import("@/lib/prisma/client");
  const { idsNaoLidas, marcarVisto } = await import("@/lib/conversas/nao-lidas");
  const k = `e${Date.now()}`;
  const org = await prisma.whatsappBusinessOrganization.create({ data: { name: k, documentId: k, documentType: "CNPJ" } });
  const cfg = await prisma.whatsappProviderConfig.create({ data: { organizationId: org.id, businessPhoneNumberId: `P${k}`, accountName: "t", displayPhoneNumber: "1", accessToken: "token-de-teste" } });
  const col = await prisma.kanbanColumn.create({ data: { name: "Novos", type: "INBOUND", color: "#000", order: 0, organizationId: org.id } });
  const criar = async (n: number, status: "OPEN" | "ESCALATED" | "CLOSED", humano: boolean, papeis: Array<"USER" | "ASSISTANT">, diasAtras = 0) => {
    const lead = await prisma.lead.create({ data: { phoneNumber: `55${k}${n}`, organizationId: org.id, kanbanColumnId: col.id, leadOrigin: "INBOUND", status } });
    const em = Date.now() - diasAtras * 86_400_000;
    const conv = await prisma.whatsappConversation.create({ data: { customerWhatsappBusinessId: `55${k}${n}`, leadOrigin: "INBOUND", leadId: lead.id, whatsappProviderConfigId: cfg.id, humanTakeover: humano, lastMessageAt: new Date(em) } });
    for (const [i, role] of papeis.entries()) await prisma.whatsappMessage.create({ data: { conversationId: conv.id, content: "oi", type: "TEXT", role, sentAt: new Date(em - (papeis.length - i) * 1000) } });
    return conv.id;
  };
  try {
    const sim = [await criar(1, "ESCALATED", true, ["ASSISTANT", "USER"]), await criar(2, "OPEN", true, ["USER"]), await criar(3, "ESCALATED", false, ["USER"])];
    await criar(4, "OPEN", false, ["USER"]); await criar(5, "ESCALATED", true, ["USER", "ASSISTANT"]); await criar(6, "CLOSED", true, ["USER"]); await criar(7, "ESCALATED", true, ["USER"], 9);
    assert.deepEqual((await idsNaoLidas([cfg.id])).sort(), sim.sort());
    assert.deepEqual(await idsNaoLidas([]), []);
    const [alvo, ...resto] = sim, antes = await prisma.whatsappConversation.findUniqueOrThrow({ where: { id: alvo } });
    const lida = (await prisma.whatsappMessage.findFirstOrThrow({ where: { conversationId: alvo }, orderBy: { sentAt: "desc" } })).sentAt;
    await marcarVisto(alvo, lida);
    assert.deepEqual((await idsNaoLidas([cfg.id])).sort(), [...resto].sort());
    await marcarVisto(alvo, new Date(lida.getTime() - 60_000)); // outro aparelho atrasado não desfaz
    assert.equal((await idsNaoLidas([cfg.id])).includes(alvo), false);
    assert.equal((await prisma.whatsappConversation.findUniqueOrThrow({ where: { id: alvo } })).updatedAt.getTime(), antes.updatedAt.getTime());
    await prisma.whatsappMessage.create({ data: { conversationId: alvo, content: "voltei", type: "TEXT", role: "USER", sentAt: new Date(lida.getTime() + 500) } });
    assert.equal((await idsNaoLidas([cfg.id])).includes(alvo), true);
    await marcarVisto(alvo, new Date()); await marcarVisto(alvo, null);
    assert.equal((await idsNaoLidas([cfg.id])).includes(alvo), true);
  } finally {
    const daCfg = { whatsappProviderConfigId: cfg.id };
    await prisma.whatsappMessage.deleteMany({ where: { conversation: daCfg } });
    await prisma.whatsappConversation.deleteMany({ where: daCfg });
    await prisma.lead.deleteMany({ where: { organizationId: org.id } });
    await prisma.kanbanColumn.deleteMany({ where: { organizationId: org.id } });
    await prisma.whatsappProviderConfig.delete({ where: { id: cfg.id } });
    await prisma.whatsappBusinessOrganization.delete({ where: { id: org.id } });
  }
});
