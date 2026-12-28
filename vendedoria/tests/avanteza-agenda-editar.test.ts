// Agenda da Central (28/12/2026): editar e excluir a consultoria que a IA marcou. PATCH/DELETE de
// /api/integracoes/avanteza/agenda. Banco de teste; a rede fica bloqueada: nada pode sair para o lead. Dados inventados.
import test from "node:test";
import assert from "node:assert/strict";
import { prisma } from "@/lib/prisma/client";
import { cenario } from "./_comercial-cenario";
import { deBRT } from "@/lib/agenda/slots";
import { TITULO_CONSULTORIA } from "@/lib/agenda/reuniao";
import { SDR_EMPTY_SESSION } from "@/lib/ai/sdr/types";
import { loadSdrSession, saveSdrSession } from "@/lib/ai/sdr/session";
import { lerMudanca } from "@/lib/comercial/integracao/agenda-editar";
import { DELETE, GET, PATCH } from "@/app/api/integracoes/avanteza/agenda/route";

const CHAVE = "chave-de-teste-avanteza-agenda-0123456789";
const rq = (method: string, corpo: unknown, chave: string | null = CHAVE) =>
  new Request("http://x/api/integracoes/avanteza/agenda", { method, body: JSON.stringify(corpo), headers: chave ? { authorization: `Bearer ${chave}` } : {} });

test("mudança: data, duração e nome conferidos; vazio ou inválido não passa", () => {
  assert.deepEqual(lerMudanca({ nome: "  Lia   Prado ", duracao: 30 }), { nome: "Lia Prado", duracao: 30 });
  for (const c of [{}, { inicio: "ontem" }, { duracao: 2 }, { duracao: "30" }, { nome: "  " }]) assert.throws(() => lerMudanca(c as never));
});

test("editar muda o mesmo compromisso, o lead e a sessão da IA; excluir cancela e para os avisos; nada vai para o lead", { skip: !process.env.DATABASE_URL, timeout: 60_000 }, async () => {
  const original = globalThis.fetch;
  const rede: string[] = [];
  globalThis.fetch = (async (u: string | URL) => { rede.push(String(u)); throw new Error("rede bloqueada"); }) as typeof fetch;
  process.env.AVANTEZA_CRM_KEY = CHAVE;
  const c = await cenario();
  const org = await prisma.whatsappBusinessOrganization.findFirstOrThrow({ orderBy: { createdAt: "asc" } });
  const col = await prisma.kanbanColumn.create({ data: { name: `Consultoria ${c.marca}`, order: 91, type: "ESCALATED", color: "#000", organizationId: org.id } });
  const cfg = await prisma.whatsappProviderConfig.create({ data: { organizationId: org.id, businessPhoneNumberId: `PE${c.marca}`, accountName: "t", displayPhoneNumber: "1" } as never });
  const inicio = deBRT(2031, 1, 22, 14), novo = deBRT(2031, 1, 23, 10, 30);
  const tel = `55${Date.now() % 1e11}`;
  const lead = await prisma.lead.create({ data: { phoneNumber: tel, profileName: "OCUPADO", leadOrigin: "INBOUND", organizationId: org.id, kanbanColumnId: col.id, reuniaoEm: inicio } });
  const conv = await prisma.whatsappConversation.create({ data: { customerWhatsappBusinessId: tel, leadOrigin: "INBOUND", leadId: lead.id, whatsappProviderConfigId: cfg.id, lastMessageAt: new Date() } as never });
  const pessoa = await prisma.comContato.create({ data: { tipo: "PESSOA", nome: "OCUPADO", leadId: lead.id, origem: c.marca } });
  const op = await prisma.comOportunidade.create({ data: { nome: "Loja Teste", contatoId: c.contato.id, pessoaId: pessoa.id, funilId: c.funil.id, etapaId: c.leads.id, leadId: lead.id } as never });
  const ev = await prisma.calendarEvent.create({ data: { title: `${TITULO_CONSULTORIA} – OCUPADO`, startTime: inicio, endTime: new Date(inicio.getTime() + 45 * 60_000), organizationId: org.id, leadId: lead.id, oportunidadeId: op.id, googleMeetLink: "https://meet.google.com/aaa-bbbb-ccc" } });
  const doGoogle = await prisma.calendarEvent.create({ data: { title: "Ligação Avanteza – X", startTime: inicio, endTime: novo, organizationId: org.id, leadId: lead.id, provider: "GOOGLE", externalEventId: "g1" } });
  const chaves = [`confirmar-lead:${ev.id}`, `lembrete-lead:${ev.id}`, `lembrete-pedro:${ev.id}`];
  await prisma.alertaEnviadoMax.createMany({ data: chaves.map((chave) => ({ chave })) });
  const avisos = () => prisma.alertaEnviadoMax.count({ where: { chave: { in: chaves } } });
  await saveSdrSession(conv.id, { ...SDR_EMPTY_SESSION, mode: "SDR", nome: "OCUPADO", etapa: "ligacao_marcada", reuniao_evento_id: ev.id, horario_reuniao: inicio.toISOString(), presenca_confirmada_em: "2031-01-21T10:00:00.000Z" });
  try {
    for (const m of [PATCH, DELETE]) {
      assert.equal((await m(rq("X", { id: ev.id }, "errada"))).status, 401);
      assert.equal((await m(rq("X", { id: "nao-existe", nome: "Lia" }))).status, 404);
      assert.equal((await m(rq("X", { id: doGoogle.id, nome: "Lia" }))).status, 409, "o que nasceu no Google do Vendedor IA muda por lá");
      assert.equal((await m(rq("X", { id: "a b", nome: "Lia" }))).status, 400);
    }
    assert.equal((await PATCH(rq("PATCH", { id: ev.id, inicio: "2020-01-01T10:00:00Z" }))).status, 400, "horário que já passou");

    // só o nome: horário, avisos e confirmação ficam como estavam
    let r = await PATCH(rq("PATCH", { id: ev.id, nome: "Lia Prado", inicio: inicio.toISOString() }));
    assert.equal(r.status, 200);
    let l = (await r.json()).ligacao;
    assert.equal(l.nome, "Lia Prado");
    assert.equal(l.oportunidade, `/comercial/oportunidades?funil=${c.funil.id}&abrir=${op.id}`);
    assert.equal(await avisos(), 3);
    assert.equal((await loadSdrSession(conv.id)).nome, "Lia Prado");
    assert.ok((await loadSdrSession(conv.id)).presenca_confirmada_em);
    assert.equal((await prisma.comContato.findUniqueOrThrow({ where: { id: pessoa.id } })).nome, "Lia Prado");
    assert.equal((await prisma.calendarEvent.findUniqueOrThrow({ where: { id: ev.id } })).title, `${TITULO_CONSULTORIA} – Lia Prado`);

    // horário novo: o mesmo compromisso e o mesmo Meet; confirmação e lembretes voltam a valer
    r = await PATCH(rq("PATCH", { id: ev.id, inicio: novo.toISOString(), duracao: 60 }));
    l = (await r.json()).ligacao;
    assert.deepEqual([l.id, l.inicio, l.fim, l.meet, l.status], [ev.id, novo.toISOString(), new Date(novo.getTime() + 3_600_000).toISOString(), "https://meet.google.com/aaa-bbbb-ccc", "SCHEDULED"]);
    assert.equal((await prisma.lead.findUniqueOrThrow({ where: { id: lead.id } })).reuniaoEm?.toISOString(), novo.toISOString());
    let s = await loadSdrSession(conv.id);
    assert.deepEqual([s.horario_reuniao, s.reuniao_evento_id, s.etapa, s.presenca_confirmada_em], [novo.toISOString(), ev.id, "ligacao_marcada", undefined]);
    assert.equal(await avisos(), 0);

    r = await DELETE(rq("DELETE", { id: ev.id }));
    assert.equal(r.status, 200);
    assert.equal((await r.json()).ligacao.status, "CANCELLED");
    const depois = await prisma.lead.findUniqueOrThrow({ where: { id: lead.id } });
    assert.equal(depois.reuniaoEm, null);
    assert.equal(depois.kanbanColumnId, col.id, "a etapa do funil não muda sozinha");
    s = await loadSdrSession(conv.id);
    assert.deepEqual([s.horario_reuniao, s.reuniao_evento_id, s.etapa], [undefined, undefined, "ligacao_marcada"]);
    assert.equal((await DELETE(rq("DELETE", { id: ev.id }))).status, 404, "excluir de novo");
    assert.deepEqual((await prisma.comFeedback.findMany({ where: { oportunidadeId: op.id }, orderBy: { criadoEm: "asc" } })).map((f) => f.texto), [
      "Consultoria mudou de quarta (22/01) às 14h para quinta (23/01) às 10h30.", "Consultoria de quinta (23/01) às 10h30 excluída da agenda."]);
    const lista = (await (await GET(new Request("http://x/api/integracoes/avanteza/agenda?de=2031-01-20&ate=2031-01-30", { headers: { authorization: `Bearer ${CHAVE}` } }))).json()).ligacoes as { id: string; status: string }[];
    assert.equal(lista.find((x) => x.id === ev.id)?.status, "CANCELLED", "a Central ainda recebe, para apagar a cópia no Google");
    assert.equal((await prisma.whatsappConversation.findUniqueOrThrow({ where: { id: conv.id } })).aiLockUntil, null, "solta a trava");
    assert.equal(await prisma.whatsappMessage.count({ where: { conversationId: conv.id } }), 0);
    assert.deepEqual(rede, [], "nada saiu: nem WhatsApp nem Google");
  } finally {
    globalThis.fetch = original;
    await prisma.alertaEnviadoMax.deleteMany({ where: { chave: { in: chaves } } });
    await prisma.calendarEvent.deleteMany({ where: { leadId: lead.id } });
    await prisma.comOportunidade.deleteMany({ where: { id: op.id } });
    await prisma.comContato.deleteMany({ where: { id: pessoa.id } });
    await prisma.whatsappConversation.delete({ where: { id: conv.id } });
    await prisma.lead.delete({ where: { id: lead.id } });
    await prisma.whatsappProviderConfig.delete({ where: { id: cfg.id } });
    await prisma.kanbanColumn.delete({ where: { id: col.id } });
    await c.limpar();
  }
});
