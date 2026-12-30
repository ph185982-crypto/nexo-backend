// 30/12/2026: "Vamos marcar pra depois do réveillon" recebeu de novo os mesmos dois horários; "Semana que vem", depois de
// marcada, recebeu "hoje às 16h"; e a IA ofereceu outras datas no meio de uma conversa do Pedro. Dados inventados.
import test from "node:test";
import assert from "node:assert/strict";
import { deBRT, type Slot } from "@/lib/agenda/slots";
import { SDR_EMPTY_SESSION, type SDRSession } from "@/lib/ai/sdr/types";
import { turnoJulia, turnoPosPassagem } from "@/lib/ai/sdr/julia/motor";
import { lerPreferencia, querAdiar } from "@/lib/ai/sdr/julia/preferencia";
import { lerQuando, quandoDoModelo, restricaoDeData } from "@/lib/ai/sdr/julia/tom";

const temBanco = Boolean(process.env.DATABASE_URL);
const AGORA = deBRT(2026, 12, 30, 10, 47); // quarta
const slot = (mes: number, d: number, h: number, label: string): Slot => ({ iso: deBRT(mes === 1 ? 2027 : 2026, mes, d, h).toISOString(), label }) as Slot;
const QUI = slot(12, 31, 14, "amanhã (quinta, 31/12) às 14h"), SAB = slot(1, 2, 10, "sábado (02/01) às 10h");
const SEG = slot(1, 4, 9, "segunda (04/01) às 9h"), TER = slot(1, 5, 12, "terça (05/01) às 12h");
const pronta: SDRSession = { ...SDR_EMPTY_SESSION, mode: "SDR", nome: "Marta Teste", loja_fisica: "sim", tem_loja_fisica: true, cnpj: "tem", faixa_faturamento: 3, faturamento_perguntado: true, ultima_pergunta: "horario", slots_oferecidos: [QUI.iso, SAB.iso] };
const turno = (sessao: SDRSession, mensagem: string, extra: Partial<Parameters<typeof turnoJulia>[0]> = {}, up = {}, msgs: string[] = []) =>
  turnoJulia({ sessao, mensagem, llm: { messages: msgs.map((text) => ({ text, delay: 0 })), updateSession: up, action: "continue" }, slotsLivres: [QUI, SAB], agora: AGORA, nomePerfil: "Marta Teste", ...extra });
const dia = (d: Date | undefined | null) => d && new Date(d.getTime() - 3 * 3_600_000).toISOString().slice(0, 10);

test("entende a data de muitos jeitos e sabe dizer de volta", () => {
  for (const [m, data, frase] of [
    ["Vamos marcar pra depois do réveillon", "2027-01-04", "depois do Réveillon"], ["só depois do reveion", "2027-01-04", "depois do Réveillon"], ["Passando o revellon a gente vê", "2027-01-04", "depois do Réveillon"],
    ["depois da virada", "2027-01-04", "depois do ano novo"], ["deixa passar essas festas", "2027-01-04", "depois das festas"], ["depois do feriado", "2027-01-04", "depois do feriado"], ["depois do final de ano", "2027-01-04", "depois do ano novo"],
    ["Em janeiro", "2027-01-04", "em janeiro"], ["Janeiro", "2027-01-04", "em janeiro"], ["no começo do ano", "2027-01-04", "em janeiro"],
    ["Semana que vem", "2027-01-04", "semana que vem"], ["Pode ser na próxima semana", "2027-01-04", "semana que vem"], ["semana que vem não consigo", "2027-01-11", "na outra semana"], ["semana que vem eu viajo", "2027-01-11", "na outra semana"],
    ["Estou de ferias chego na loja dia 8", "2027-01-08", "a partir do dia 08"], ["Mas vou viajar e só volto dia 8 de janeiro", "2027-01-08", "a partir do dia 08"], ["do dia 5 em diante", "2027-01-05", "a partir do dia 05"], ["lá pelo dia 10", "2027-01-10", "a partir do dia 10"], ["Depois do dia 02", "2027-01-03", "depois do dia 02"],
    ["volto de viagem na segunda", "2027-01-04", "a partir da segunda"], ["depois de quinta", "2027-01-01", "depois da quinta"], ["daqui a 10 dias", "2027-01-09", "a partir do dia 09"], ["daqui duas semanas", "2027-01-13", "a partir do dia 13"], ["em fevereiro", "2027-02-01", "em fevereiro"],
  ] as const) { const q = lerQuando(m, AGORA); assert.equal(dia(q?.apos), data, m); assert.equal(q?.frase, frase, m); }
  for (const m of ["amanhã às 14h", "pode ser quinta", "Ok", "sim", "sábado", "depois te falo", "só que dia 5 não dá", "vendo desde o ano novo passado", "abro de segunda a sexta", "depois das duas horas seria melhor", "02/01"]) assert.equal(lerQuando(m, AGORA), null, m);
  assert.equal(lerQuando("depois do feriado", deBRT(2027, 4, 10, 9)), null, "feriado de outra época não vira janeiro");
  assert.equal(lerPreferencia("depois de quinta", AGORA), null, "não é escolher a quinta"); assert.equal(lerPreferencia("só volto dia 8", AGORA), null);
  assert.deepEqual(lerPreferencia("dia 5", AGORA), { data: "01-05" }); assert.deepEqual(lerPreferencia("depois do réveillon, dia 5", AGORA), { data: "01-05" }); assert.deepEqual(lerPreferencia("depois do réveillon dia 5", AGORA), { data: "01-05" });
  for (const m of ["assim que eu chegar eu volto chamar vocês aí, pode ser?", "Eu vou olhar meus pedidos e falo com você, tá? Te dou uma posição."]) assert.equal(querAdiar(m, AGORA), true, m);
});

test("pediu depois do Réveillon: oferece depois do Réveillon, com as palavras dele, e nunca as datas antigas", () => {
  const o = turno(pronta, "Vamos marcar pra depois do réveillon", { mudouData: true, quando: "depois do Réveillon", slotsLivres: [SEG, TER] });
  assert.deepEqual(o.mensagens, ["Combinado, depois do Réveillon então! Tenho segunda (04/01) às 9h ou terça (05/01) às 12h. Qual fica melhor?"]);
  assert.deepEqual(o.sessao.slots_oferecidos, [SEG.iso, TER.iso]);
  // a IA perguntou "pra qual semana?" e ele respondeu: oferece, em vez de "quando decidir me avisa"
  const p = turno({ ...pronta, adiou: 1 }, "Semana que vem", { mudouData: true, quando: "semana que vem", slotsLivres: [SEG, TER] });
  assert.equal(p.acao, "oferecer_horarios"); assert.match(p.mensagens[0], /^Combinado, semana que vem então! Tenho segunda \(04\/01\)/);
});

test("não entendeu: pergunta, sem repetir as datas que ele acabou de ler; explica quando ele pede", () => {
  const o = turno(pronta, "Vendo no varejo", {}, {}, ["Anotado, varejo."]);
  assert.deepEqual(o.mensagens, ["Anotado, varejo.", "E sobre a consultoria: algum desses dois horários dá certo pra você, ou prefere outra data?"]);
  assert.match(turno(pronta, "Vendo no varejo", { slotsLivres: [SEG, TER] }).mensagens.at(-1)!, /tenho segunda \(04\/01\)/, "horário novo precisa ser dito");
  assert.match(turno(pronta, "Poderia explicar melhor", {}, {}, ["Na consultoria gratuita o Pedro olha a sua loja por vídeo."]).mensagens[0], /o Pedro olha a sua loja/);
  const adia = turno(pronta, "Esse final de ano tá muito corrido", {}, { prefere_depois: true });
  assert.equal(adia.acao, "aguardar"); assert.match(adia.mensagens[0], /Pra qual semana/);
});

test("data lida pelo modelo: só futura e próxima; a guardada na sessão vale mais que a conversa", () => {
  assert.equal(dia(quandoDoModelo("2027-01-05", AGORA)?.apos), "2027-01-05"); assert.equal(quandoDoModelo("2027-01-05", AGORA)?.frase, "a partir do dia 05/01");
  for (const v of ["2026-12-30", "2026-01-05", "2027-06-01", "2027-02-31", "amanhã", "", null, 5]) assert.equal(quandoDoModelo(v, AGORA), null, String(v));
  const msgs = [{ role: "ASSISTANT", content: "Qual horário?", sentAt: AGORA }, { role: "USER", content: "semana que vem", sentAt: AGORA }];
  assert.equal(dia(restricaoDeData({}, msgs)), "2027-01-04"); assert.equal(restricaoDeData({ disponivel_apos: "" }, msgs), null);
});

test("depois de marcada: a troca segue a data pedida; com o Pedro na conversa a IA fica quieta", () => {
  const marcada: SDRSession = { ...pronta, status: "handoff_enviado", etapa: "ligacao_marcada", horario_reuniao: QUI.iso, reuniao_evento_id: "e" };
  const pos = (sessao: SDRSession, mensagem: string, extra = {}) => turnoPosPassagem({ sessao, mensagem, slotsLivres: [SEG, TER], agora: AGORA, ...extra });
  const o = pos(marcada, "Hoje não posso\nSemana que vem", { pediuData: true, quando: "semana que vem" });
  assert.equal(o.acao, "oferecer_novos_horarios"); assert.match(o.mensagens[0], /^Combinado, semana que vem então! Tenho segunda \(04\/01\)/);
  assert.equal(pos(o.sessao, "melhor depois do dia 10", { pediuData: true, quando: "depois do dia 10" }).acao, "oferecer_novos_horarios");
  const audio = "[Áudio transcrito]: Oi Pedro, pode, o horário de movimento começa às 11, se fosse mais tarde um pouquinho seria melhor, não posso deixar o cliente sem atendimento";
  for (const s of [marcada, { ...marcada, etapa: "remarcando" as const }]) for (const m of [audio, "às 14h", "segunda às 9h", "outro dia", "[Imagem recebida]"]) assert.equal(pos(s, m, { pedroNaConversa: true }).acao, "silencio", m);
  assert.equal(pos({ ...marcada, confirmacao_pedida_em: AGORA.toISOString() }, "1", { pedroNaConversa: true }).acao, "confirmou");
  assert.equal(pos({ ...marcada, confirmacao_pedida_em: AGORA.toISOString() }, "2", { pedroNaConversa: true }).acao, "trocar_sem_horario", "com o Pedro na conversa, a IA não oferece horário");
  assert.equal(pos({ ...marcada, etapa: "remarcando" as const, slots_oferecidos: ["2027-01-04T12:00:00.000Z"] }, "1", { pedroNaConversa: true }).acao, "silencio");
});

test("de ponta a ponta: réveillon, data lida pelo modelo, troca depois de marcada e o silêncio quando o Pedro fala", { skip: !temBanco, timeout: 60_000 }, async () => {
  Object.assign(process.env, { SDR_DEBOUNCE_MS: "0", SDR_RITMO: "0", OPENAI_API_KEY: "fake-openai-key" });
  for (const k of ["DEEPSEEK_API_KEY", "ANTHROPIC_API_KEY", "GOOGLE_AI_API_KEY"]) delete process.env[k];
  const { prisma } = await import("@/lib/prisma/client");
  const { processSdrResponse } = await import("@/lib/ai/sdr/agent");
  const { partesBRT } = await import("@/lib/agenda/slots");
  const s = `${Date.now()}`;
  const org = await prisma.whatsappBusinessOrganization.create({ data: { name: `d${s}`, documentId: "1", documentType: "CNPJ", tipo: "PROSPECCAO" } });
  const col = await prisma.kanbanColumn.create({ data: { name: "Em qualificação", order: 0, type: "CUSTOM", color: "#000", organizationId: org.id, isDefaultEntry: true } });
  const cfg = await prisma.whatsappProviderConfig.create({ data: { organizationId: org.id, businessPhoneNumberId: `PD${s}`, accountName: "t", displayPhoneNumber: "1", accessToken: "fake" } });
  const enviados: string[] = [];
  let doModelo: Record<string, unknown> = {};
  const original = globalThis.fetch;
  globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
    const u = String(url);
    if (u.includes("api.openai.com")) return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ messages: [{ text: "Entendi." }], updateSession: doModelo, action: "continue" }) } }] }), { status: 200 });
    if (u.includes("graph.facebook.com")) {
      const c = init?.body ? JSON.parse(String(init.body)) as { type?: string; text?: { body: string } } : {};
      if (c.text?.body) enviados.push(c.text.body);
      return new Response(JSON.stringify({ messages: [{ id: `wamid.t${s}${Math.random()}` }] }), { status: 200 });
    }
    return new Response("{}", { status: 200 });
  }) as typeof fetch;
  try {
    let n = 0;
    const conversa = async (sdr: SDRSession, extra = {}, lead = {}) => {
      const phone = `55629770001${10 + ++n}`;
      const l = await prisma.lead.create({ data: { phoneNumber: phone, profileName: "Marta Teste", leadOrigin: "INBOUND", organizationId: org.id, kanbanColumnId: col.id, ...lead } });
      const c = await prisma.whatsappConversation.create({ data: { customerWhatsappBusinessId: phone, leadOrigin: "INBOUND", leadId: l.id, whatsappProviderConfigId: cfg.id, sessaoProspeccao: JSON.parse(JSON.stringify({ sdr })), ...extra } });
      await prisma.whatsappMessage.create({ data: { content: "Qual horário fica melhor?", type: "TEXT", role: "ASSISTANT", sentAt: new Date(Date.now() - 60_000), conversationId: c.id } });
      return c.id;
    };
    const diz = async (conv: string, texto: string) => {
      enviados.length = 0;
      const m = await prisma.whatsappMessage.create({ data: { content: texto, type: "TEXT", role: "USER", sentAt: new Date(), conversationId: conv } });
      await processSdrResponse(conv, texto, { id: "a", aiProvider: "OPENAI", aiModel: "gpt-4o" }, m.id);
      const c = await prisma.whatsappConversation.findUniqueOrThrow({ where: { id: conv } });
      return { texto: enviados.join("\n"), sdr: (c.sessaoProspeccao as unknown as { sdr: SDRSession }).sdr };
    };
    const base: SDRSession = { ...pronta, abertura: "outra", slots_oferecidos: [new Date(Date.now() + 86_400_000).toISOString()] };
    // código entende
    const a = await conversa(base);
    const r = await diz(a, "Vamos marcar pra semana que vem");
    assert.match(r.texto, /^Combinado, semana que vem então! Tenho /);
    const segunda = new Date(r.sdr.disponivel_apos!); assert.equal(partesBRT(segunda).diaSemana, 1);
    assert.ok(r.sdr.slots_oferecidos!.every((i) => new Date(i) >= segunda), r.texto);
    // a data continua valendo na mensagem seguinte, e as datas não são repetidas
    const r2 = await diz(a, "Trabalho com bolsas"); assert.deepEqual(r2.sdr.slots_oferecidos, r.sdr.slots_oferecidos); assert.doesNotMatch(r2.texto, /\d{2}\/\d{2}/);
    // só o modelo entende
    const daqui9 = new Date(Date.now() + 9 * 86_400_000 - 3 * 3_600_000).toISOString().slice(0, 10);
    doModelo = { disponivel_apos: daqui9 };
    const b = await diz(await conversa(base), "quando minha sobrinha chegar de Trindade");
    assert.match(b.texto, /Combinado, a partir do dia \d{2}\/\d{2} então!/); assert.ok(b.sdr.slots_oferecidos!.every((i) => new Date(i) >= new Date(`${daqui9}T03:00:00Z`)));
    doModelo = {};
    // depois de marcada
    const marcada: SDRSession = { ...base, status: "handoff_enviado", etapa: "ligacao_marcada", horario_reuniao: new Date(Date.now() + 86_400_000).toISOString() };
    const c = await conversa(marcada, { humanTakeover: true }, { status: "ESCALATED" });
    const t = await diz(c, "Hoje não posso, semana que vem"); assert.match(t.texto, /^Combinado, semana que vem então!/); assert.ok(t.sdr.slots_oferecidos!.every((i) => new Date(i) >= segunda));
    // o Pedro fala (o id gravado é o da Meta): silêncio, sem reação nem mudança
    const d = await conversa(marcada, { humanTakeover: true }, { status: "ESCALATED" });
    await prisma.whatsappMessage.create({ data: { id: `wamid.p${s}`, content: "[Áudio transcrito]: pode ser à uma?", type: "AUDIO", role: "ASSISTANT", sentAt: new Date(Date.now() - 30_000), conversationId: d } });
    const q = await diz(d, "Pode, se fosse outro horário mais tarde, não posso agora"); assert.equal(q.texto, ""); assert.equal(q.sdr.etapa, "ligacao_marcada");
  } finally { globalThis.fetch = original; }
});
