// 28/12/2026: conversas em que a IA se atrapalhou. Perguntou o que o lead tinha acabado de dizer na legenda de uma foto,
// repetiu a pergunta do CNPJ logo depois da resposta, marcou consultoria no dia em que a pessoa disse que ia trabalhar e
// confirmou o horário de quem pediu para deixar para depois das festas. Nomes, textos e números são inventados.
import test from "node:test";
import assert from "node:assert/strict";
import { deBRT, gerarSlotsConsultoria, partesBRT, type Slot } from "@/lib/agenda/slots";
import { SDR_EMPTY_SESSION, type SDRSession } from "@/lib/ai/sdr/types";
import { lerCnpj, lerLojaEstoque, perguntaDoTexto, turnoJulia } from "@/lib/ai/sdr/julia/motor";
import { diasImpossiveis, juntarPreferencia, lerPreferencia, querAdiar, serve } from "@/lib/ai/sdr/julia/preferencia";
import { jaRespondida, marcarLidas, pendentesDoLead, textoDaRajada, type MsgConversa } from "@/lib/ai/sdr/julia/rajada";
import { REFORMULADAS, TEXTOS_ADIAR } from "@/lib/ai/sdr/julia/roteiro";
import { escolherSlot } from "@/lib/ai/sdr/julia/sinais";
import { lerDisponivelApos } from "@/lib/ai/sdr/julia/tom";

const temBanco = Boolean(process.env.DATABASE_URL);
const AGORA = deBRT(2026, 12, 28, 8, 0); // segunda
const slot = (d: number, h: number): Slot => ({ iso: deBRT(2026, 12, d, h).toISOString(), label: `dia ${d} às ${h}h` }) as Slot;
const TER = slot(29, 11), QUA = slot(30, 9), QUI = slot(31, 9);
const base: SDRSession = { ...SDR_EMPTY_SESSION, mode: "SDR", nome: "Marta Teste", status: "em_qualificacao", etapa: "qualificacao" };
const pronta: SDRSession = { ...base, loja_fisica: "sim", tem_loja_fisica: true, cnpj: "tem", faixa_faturamento: 1, faturamento_perguntado: true, slots_oferecidos: [TER.iso, QUA.iso], ultima_pergunta: "horario" };
const turno = (sessao: SDRSession, mensagem: string, msgs: string[] = [], up: Record<string, unknown> = {}, extra: { mudouData?: boolean; semVaga?: boolean; slotsLivres?: Slot[] } = {}) =>
  turnoJulia({ sessao, mensagem, llm: { messages: msgs.map((text) => ({ text, delay: 0 })), updateSession: up, action: "continue" }, slotsLivres: [TER, QUA], agora: AGORA, nomePerfil: "Marta Teste", ...extra });

const t0 = AGORA.getTime();
const m = (id: string, role: string, content: string, seg: number): MsgConversa => ({ id, role, content, sentAt: new Date(t0 + seg * 1000) });

test("rajada: lê tudo o que ainda não foi lido, uma vez, com a legenda", () => {
  const conversa = [m("p", "ASSISTANT", "Tem loja?", 0), m("a", "USER", "[unsupported]", 10), m("b", "USER", "[Imagem recebida]", 11), m("c", "USER", '[Imagem recebida] "Confecciono"', 11), m("d", "USER", "[Imagem recebida]", 11)];
  const pend = pendentesDoLead(conversa, "d");
  assert.deepEqual(pend.map((x) => x.id), ["a", "b", "c", "d"]);
  assert.equal(textoDaRajada(pend), '[Imagem recebida] "Confecciono"');
  const lidas = marcarLidas([], pend);
  // uma foto da mesma leva gravada depois da resposta: já está respondida
  const depois = [...conversa, m("e", "USER", "[Imagem recebida]", 11), m("r", "ASSISTANT", "Boa! E você já tem CNPJ ativo?", 20)];
  const resto = pendentesDoLead(depois, "e", lidas);
  assert.deepEqual(resto.map((x) => x.id), ["e"]);
  assert.equal(jaRespondida(textoDaRajada(resto), resto, depois), true);
  // já uma resposta de verdade, ou uma foto mandada depois, não some
  assert.equal(jaRespondida("Não", [m("f", "USER", "Não", 15)], depois), false);
  assert.equal(jaRespondida("[Imagem recebida]", [m("g", "USER", "[Imagem recebida]", 25)], depois), false);
  for (const oi of ["Opa.", "Oi, bom dia!", "👍"]) assert.equal(jaRespondida(oi, [m("h", "USER", oi, 15)], depois), true, oi);
  assert.equal(textoDaRajada([m("x", "USER", "Tenho loja", 1), m("y", "USER", "[Reação a mensagem]", 2), m("z", "USER", "[Áudio transcrito]: de calçados", 3)]), "Tenho loja\nde calçados");
  assert.equal(pendentesDoLead([m("velha", "USER", "Oi", -900), m("p", "ASSISTANT", "Oi!", 0), m("n", "USER", "Sim", 5)], "n", ["outra"]).length, 1, "mensagem antiga não volta");
});

test("CNPJ: 'estou reorganizando', 'está baixado' e 'vou criar um' respondem a pergunta; quem tem, tem", () => {
  for (const t of ["Estou reorganizando meu CNPJ", "tá baixado", "está em andamento", "tenho cnpj mas está inapto", "Vou abrir meu CNPJ", "não tem cnpj", "meu cnpj não está ativo"]) assert.equal(lerCnpj(t, "cnpj"), false, t);
  for (const t of ["Não, o meu está ativo, mas é de eletricista", "CPJ eu tenho como eletricista, mas vou criar um pra moda", "tenho mas não é na área de vendas", "tenho cnpj", "sim"]) assert.equal(lerCnpj(t, "cnpj"), true, t);
  assert.equal(lerCnpj("estou reorganizando a loja", "loja"), null);
  assert.equal(lerCnpj("preciso regularizar o CNPJ pra vender?", "cnpj"), null, "é pergunta, não resposta");
  const o = turno({ ...base, loja_fisica: "sim", tem_loja_fisica: true, ultima_pergunta: "cnpj" }, "Estou reorganizando meu CNPJ", ["Boa, então já está em andamento."]);
  assert.match(o.mensagens.join("\n"), /quanto por mês\?/);
  assert.doesNotMatch(o.mensagens.join("\n"), /CNPJ ativo\?/);
});

test("loja: 'não' solto não apaga 'confecciono'; as perguntas de novo são de sim ou não e são reconhecidas", () => {
  const o = turno({ ...base, ultima_pergunta: "loja" }, '[Imagem recebida] "Confecciono"', ["Então você confecciona as peças."]);
  assert.equal(o.sessao.loja_fisica, "sim"); assert.equal(o.sessao.tipo_estoque, "fábrica"); assert.match(o.mensagens.at(-1)!, /CNPJ ativo\?/);
  assert.equal(turno({ ...o.sessao, ultima_pergunta: "loja" }, "Nao").sessao.loja_fisica, "sim");
  assert.equal(turno({ ...o.sessao, ultima_pergunta: "loja" }, "não tenho loja").sessao.loja_fisica, "nao");
  assert.deepEqual(lerLojaEstoque("Temos apenas a fábrica, que despacha"), { valor: true, tipo: "fábrica" });
  assert.equal(lerLojaEstoque("tenho loja online"), null);
  for (const t of ["So on-line", "só online", "vendo somente on line"]) assert.deepEqual(lerLojaEstoque(t, "loja"), { valor: false }, t);
  const ou = turno({ ...base, ultima_pergunta: "loja" }, "Bolsas", ["Boa! E você tem loja física com estoque próprio, ou vende só online mesmo?"]);
  assert.equal(ou.mensagens[0], "Boa!"); assert.doesNotMatch(ou.mensagens.join(" "), /ou vende/);
  for (const t of [...REFORMULADAS.loja!, ...REFORMULADAS.cnpj!]) { assert.doesNotMatch(t, / ou (você|ainda)/, t); assert.ok(perguntaDoTexto(t), t); }
  // quem revende ouve direto se tem estoque, e a mesma pergunta não sai igual duas vezes
  const r = turno({ ...base, ultima_pergunta: "loja" }, "Compro pra revender", ["Entendi!"]);
  assert.equal(r.mensagens.at(-1), "Os produtos já ficam em estoque aí com você?");
});

test("uma pergunta por vez e um convite só, mesmo que o modelo escreva a mais", () => {
  const duas = turno({ ...base, ultima_pergunta: "loja" }, "Quero vender roupa, entendeu? Dá pra marcar uma conversa?", ["Dá sim! Você já tem CNPJ ativo?"]);
  assert.equal(duas.mensagens.join(" ").match(/\?/g)!.length, 1, duas.mensagens.join(" | "));
  assert.match(duas.mensagens[0], /^Dá sim!$/);
  const convite = turno({ ...pronta, faixa_faturamento: undefined, ultima_pergunta: "faturamento", slots_oferecidos: undefined }, "Não faturo nada ainda, entendeu?", ["Perfeito. Pelo que você me contou, dá pra fazer uma consultoria gratuita com o Pedro."], { faixa_faturamento: 1 });
  assert.equal(convite.mensagens.filter((t) => /consultoria gratuita/.test(t)).length, 1, convite.mensagens.join(" | "));
});

test("dia em que não pode não é escolha; o dia pedido é procurado", () => {
  const of = [TER.iso, QUA.iso];
  assert.equal(escolherSlot("Terça é quarta vou trabalhar. O dia todo", of, AGORA), null);
  assert.deepEqual(diasImpossiveis("Terça é quarta vou trabalhar. O dia todo", AGORA), [2, 3]);
  assert.equal(escolherSlot("terça não consigo, quarta pode ser", of, AGORA), QUA.iso);
  // mesma hora em outro dia, ou outra hora no mesmo dia, não é escolha
  for (const t of ["quinta às 9h", "quarta às 15h", "hoje às 11h"]) assert.equal(escolherSlot(t, of, AGORA), null, t);
  assert.equal(escolherSlot("não, pode ser terça", of, AGORA), TER.iso);
  assert.equal(escolherSlot("terça às 11h, não tem problema", of, AGORA), TER.iso);
  for (const [t, p] of [["quinta de manhã", { dia: 4, periodo: "manha" }], ["só consigo sexta à tarde", { dia: 5, periodo: "tarde" }], ["pode ser amanhã?", { data: "12-29" }], ["dia 5", { data: "01-05" }], ["de tarde", { periodo: "tarde" }], ["quarta às 15h", { dia: 3, hora: 15 }], ["às 2 da tarde", { hora: 14, periodo: "tarde" }]] as const) assert.deepEqual(lerPreferencia(t, AGORA), p, t);
  for (const t of ["Boa tarde", "Abro a loja de segunda a sexta", "Ata", "mais tarde", "minha loja fica aberta até a sexta no shopping da cidade"]) assert.equal(lerPreferencia(t, AGORA), null, t);
  const pref = juntarPreferencia(juntarPreferencia(undefined, { evitar: [2, 3] }), { dia: 3 });
  assert.equal(serve(QUA.iso, pref), true, "mudou de ideia sobre a quarta"); assert.equal(serve(TER.iso, pref), false);
  // a agenda respeita: sem terça e quarta; e, com o dia escolhido, os dois horários são desse dia
  const evita = gerarSlotsConsultoria({ agora: AGORA, serve: (i) => serve(i, { evitar: [1, 2, 3] }) });
  assert.ok(evita.length === 2 && evita.every((s) => ![1, 2, 3].includes(partesBRT(s.inicio).diaSemana)));
  const quinta = gerarSlotsConsultoria({ agora: AGORA, serve: (i) => serve(i, { dia: 4 }), mesmoDia: true });
  assert.deepEqual(quinta.map((s) => partesBRT(s.inicio).dia), [31, 31]);
  // o modelo achar que ela escolheu não vale quando ela disse que não pode
  const o = turno(pronta, "Terça e quarta vou trabalhar", ["Ótimo!"], { horario_escolhido: TER.iso }, { mudouData: true, slotsLivres: [QUI] });
  assert.equal(o.acao, "oferecer_horarios"); assert.match(o.mensagens.join(" "), /^Sem problema! Tenho dia 31 às 9h/);
  assert.match(turno(pronta, "sábado de tarde", [], {}, { mudouData: true, semVaga: true }).mensagens.join(" "), /^Nesse dia e horário eu não tenho vaga\. Tenho/);
});

test("prefere deixar para depois: nunca confirma por cima nem insiste no mesmo horário", () => {
  const esperandoCnpj: SDRSession = { ...pronta, horario_escolhido: TER.iso, cnpj_pedido_em: AGORA.toISOString(), ultima_pergunta: "cnpj_numero" };
  const festas = "Vou te procura depois do ano novo e melhor deixa passa essa festas blz";
  assert.equal(lerDisponivelApos(festas, AGORA)?.toISOString(), deBRT(2027, 1, 4, 0).toISOString(), "02/01 é sábado: segunda");
  const o = turno(esperandoCnpj, festas, [], {}, { mudouData: true, slotsLivres: [{ iso: deBRT(2027, 1, 4, 9).toISOString(), label: "segunda (04/01) às 9h" } as Slot] });
  assert.equal(o.acao, "oferecer_horarios"); assert.equal(o.sessao.horario_escolhido, undefined); assert.match(o.mensagens[0], /04\/01/);
  // de novo, sem data: aceita e espera
  const p = turno(o.sessao, "Vou entrar em contato novamente");
  assert.equal(p.acao, "aguardar"); assert.deepEqual(p.mensagens, [TEXTOS_ADIAR[1]]);
  assert.deepEqual(turno(p.sessao, "eu te aviso então").mensagens, []);
  const direto = turno(esperandoCnpj, "melhor deixar pra depois, eu te procuro");
  assert.equal(direto.acao, "aguardar"); assert.deepEqual(direto.mensagens, [TEXTOS_ADIAR[0]]); assert.equal(direto.sessao.horario_escolhido, undefined);
  assert.equal(turno(pronta, "Vou ver com a minha esposa primeiro, depois te falo").acao, "aguardar");
  // voltou a querer: segue normal
  assert.equal(turno(pronta, "quarta às 9h").acao, "pedir_cnpj");
  // o CNPJ que fica para depois não desmarca nada
  for (const t of ["não tenho aqui, depois te falo", "vou ver com o meu contador", "te mando o CNPJ semana que vem"]) assert.notEqual(turno(esperandoCnpj, t).acao, "aguardar", t);
  for (const t of ["pode ser terça", "sim", "ok", "tenho loja"]) assert.equal(querAdiar(t, AGORA), false, t);
});

test("'em fevereiro' e 'até o final de janeiro' viram data", () => {
  const fev = deBRT(2027, 2, 1, 0).toISOString();
  for (const t of ["Em fevereiro", "Quero começar em fevereiro", "estou envolvida nisso até o final de janeiro", "depois de janeiro"]) assert.equal(lerDisponivelApos(t, AGORA)?.toISOString(), fev, t);
  for (const t of ["vendi bem em novembro", "em dezembro vendo mais", "em maio"]) assert.equal(lerDisponivelApos(t, AGORA), null, t);
});

test("de ponta a ponta: cinco mensagens juntas ganham UMA resposta, que leu a legenda; mensagem no meio da leitura é lida junto", { skip: !temBanco, timeout: 60_000 }, async () => {
  Object.assign(process.env, { SDR_DEBOUNCE_MS: "0", SDR_RITMO: "0", OPENAI_API_KEY: "fake-openai-key" });
  for (const k of ["DEEPSEEK_API_KEY", "ANTHROPIC_API_KEY", "GOOGLE_AI_API_KEY"]) delete process.env[k];
  const { prisma } = await import("@/lib/prisma/client");
  const { processSdrResponse } = await import("@/lib/ai/sdr/agent");
  const s = `${Date.now()}`;
  const org = await prisma.whatsappBusinessOrganization.create({ data: { name: `r${s}`, documentId: "1", documentType: "CNPJ", tipo: "PROSPECCAO" } });
  const col = await prisma.kanbanColumn.create({ data: { name: "Em qualificação", order: 0, type: "CUSTOM", color: "#000", organizationId: org.id, isDefaultEntry: true } });
  const cfg = await prisma.whatsappProviderConfig.create({ data: { organizationId: org.id, businessPhoneNumberId: `PR${s}`, accountName: "t", displayPhoneNumber: "1", accessToken: "fake" } });
  const phone = "5562977000001";
  const lead = await prisma.lead.create({ data: { phoneNumber: phone, profileName: "Marta Teste", leadOrigin: "INBOUND", organizationId: org.id, kanbanColumnId: col.id } });
  const conv = await prisma.whatsappConversation.create({ data: { customerWhatsappBusinessId: phone, leadOrigin: "INBOUND", leadId: lead.id, whatsappProviderConfigId: cfg.id, sessaoProspeccao: JSON.parse(JSON.stringify({ sdr: { ...base, abertura: "outra", ultima_pergunta: "loja" } })) } });
  const agente = { id: "a", aiProvider: "OPENAI", aiModel: "gpt-4o" };
  const enviados: string[] = [], lidasPeloModelo: string[] = [];
  let durante: (() => Promise<void>) | null = null, noDigitando: (() => Promise<void>) | null = null, digitou = 0;
  const original = globalThis.fetch;
  globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
    const u = String(url);
    if (u.includes("api.openai.com")) {
      const corpo = JSON.parse(String(init?.body)) as { messages: Array<{ content: string }> };
      lidasPeloModelo.push(corpo.messages.at(-1)!.content);
      const f = durante; durante = null; await f?.();
      return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ messages: [{ text: "Entendi." }], action: "continue" }) } }] }), { status: 200 });
    }
    if (u.includes("graph.facebook.com")) {
      const corpo = init?.body ? JSON.parse(String(init.body)) as { text?: { body?: string }; typing_indicator?: unknown } : {};
      // o 1º "digitando…" é durante a leitura; o 2º já é escrevendo a resposta
      if (noDigitando && corpo.typing_indicator && ++digitou === 2) { const f = noDigitando; noDigitando = null; await f(); }
      if (corpo.text?.body) enviados.push(corpo.text.body);
      return new Response(JSON.stringify({ messages: [{ id: `wamid.R${Math.random()}` }] }), { status: 200 });
    }
    return original(url, init);
  }) as typeof fetch;
  const chega = async (id: string, content: string, sentAt = new Date()) => { await prisma.whatsappMessage.create({ data: { id: `${id}${s}`, content, type: "TEXT", role: "USER", sentAt, conversationId: conv.id } }); return () => processSdrResponse(conv.id, content, agente, `${id}${s}`); };
  try {
    await prisma.whatsappMessage.create({ data: { content: "Hoje você já tem uma loja ou estoque montado?", type: "TEXT", role: "ASSISTANT", sentAt: new Date(Date.now() - 60_000), conversationId: conv.id } });
    const mesmoSegundo = new Date();
    const rajada = [];
    for (const [id, t] of [["a", "[unsupported]"], ["b", "[Imagem recebida]"], ["c", '[Imagem recebida] "Confecciono"'], ["d", "[Imagem recebida]"], ["e", "[Imagem recebida]"]]) rajada.push(await chega(id, t, mesmoSegundo));
    await Promise.all(rajada.map((f) => f()));
    assert.deepEqual(enviados, ["Entendi.", "E você já tem CNPJ ativo?"], "uma resposta só, e sem perguntar de novo da loja");
    assert.deepEqual(lidasPeloModelo, ['[Imagem recebida] "Confecciono"']);

    // o lead completa a frase enquanto a IA lê a primeira parte
    enviados.length = 0; lidasPeloModelo.length = 0;
    let segunda: (() => Promise<void>) | undefined;
    durante = async () => { segunda = await chega("g", "meu CNPJ", new Date(Date.now() + 1000)); };
    await (await chega("f", "Estou reorganizando"))();
    assert.deepEqual(enviados, [], "a primeira leitura não responde pela metade");
    await segunda!();
    assert.deepEqual(lidasPeloModelo, ["Estou reorganizando", "Estou reorganizando\nmeu CNPJ"]);
    assert.match(enviados.join("\n"), /quanto por mês\?/);
    assert.doesNotMatch(enviados.join("\n"), /CNPJ ativo\?/);

    // ... ou durante o "digitando…": a resposta pela metade não sai e a sessão volta como estava
    enviados.length = 0;
    const antes = (await prisma.whatsappConversation.findUnique({ where: { id: conv.id } }))!.sessaoProspeccao;
    noDigitando = async () => { segunda = await chega("i", "por mês", new Date(Date.now() + 5000)); };
    await (await chega("h", "uns 15 mil", new Date(Date.now() + 3000)))();
    assert.deepEqual(enviados, []);
    assert.deepEqual((await prisma.whatsappConversation.findUnique({ where: { id: conv.id } }))!.sessaoProspeccao, antes);
    await segunda!();
    assert.equal(enviados.filter((t) => /consultoria gratuita/.test(t)).length, 1, enviados.join(" | "));
  } finally {
    globalThis.fetch = original;
    await prisma.conversationFollowUp.deleteMany({ where: { conversationId: conv.id } });
    await prisma.whatsappMessage.deleteMany({ where: { conversationId: conv.id } });
    await prisma.whatsappConversation.delete({ where: { id: conv.id } });
    await prisma.leadActivity.deleteMany({ where: { leadId: lead.id } });
    await prisma.ownerNotification.deleteMany({ where: { organizationId: org.id } });
    await prisma.lead.delete({ where: { id: lead.id } });
    await prisma.whatsappProviderConfig.delete({ where: { id: cfg.id } });
    await prisma.kanbanColumn.deleteMany({ where: { organizationId: org.id } });
    await prisma.whatsappBusinessOrganization.delete({ where: { id: org.id } });
  }
});
