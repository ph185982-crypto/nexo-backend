// 26/12/2026: CNPJ antes de confirmar a consultoria (nunca trava a marcação) e aviso ao dono (resumo + mensagem pronta).
// Todos os nomes, telefones e CNPJs são inventados.
import test from "node:test";
import assert from "node:assert/strict";
import { SDR_EMPTY_SESSION, type SDRSession } from "@/lib/ai/sdr/types";
import { turnoJulia, turnoPosPassagem } from "@/lib/ai/sdr/julia/motor";
import { buscarReceita, cnpjValido, lerNumeroCnpj, lerReceita, negocioDaReceita, pontosDeAtencao } from "@/lib/ai/sdr/julia/cnpj-lead";
import { avisoCnpjDepois, avisoDaConsultoria, descricaoDaAgenda } from "@/lib/ai/sdr/julia/aviso";
import { partesDoAviso } from "@/lib/whatsapp/aviso-dono-regras";
import { pareceNomeDePessoa } from "@/lib/ai/sdr/handoff-gate";
import { deBRT, type Slot } from "@/lib/agenda/slots";

const AGORA = deBRT(2026, 12, 28, 10, 0);
const slot = (d: number, h: number): Slot => ({ iso: deBRT(2026, 12, d, h, 0).toISOString(), label: `dia ${d} às ${h}h` }) as Slot;
const A = slot(29, 14), B = slot(30, 17);
const base: SDRSession = {
  ...SDR_EMPTY_SESSION, mode: "SDR", nome: "Marcos Teste", segmento: "bermudas", loja_fisica: "sim", tem_loja_fisica: true, cnpj: "tem",
  faixa_faturamento: 3, faturamento_perguntado: true, slots_oferecidos: [A.iso, B.iso], ultima_pergunta: "horario", status: "qualificado", etapa: "qualificacao",
};
const turno = (sessao: SDRSession, mensagem: string, msgs: string[] = []) =>
  turnoJulia({ sessao, mensagem, llm: { messages: msgs.map((text) => ({ text, delay: 0 })), updateSession: {}, action: "continue" }, slotsLivres: [A, B], agora: AGORA });
const pedido = () => turno(base, "o primeiro").sessao;
const CNPJ = "11222333000181";
const BRUTO = { razao_social: "LOJA FICTICIA COMERCIO LTDA", nome_fantasia: "", descricao_situacao_cadastral: "BAIXADA", data_inicio_atividade: "2026-10-01", porte: "MICRO EMPRESA",
  opcao_pelo_mei: true, cnae_fiscal: 9602501, cnae_fiscal_descricao: "Cabeleireiros", cnaes_secundarios: [], municipio: "GOIANIA", uf: "GO", qsa: null, capital_social: 1000 };

test("lê e valida o CNPJ, com e sem pontuação, com letras, e separa número errado de texto comum", () => {
  assert.equal(lerNumeroCnpj("é 11.222.333/0001-81 viu"), CNPJ);
  assert.equal(lerNumeroCnpj("11222333000181"), CNPJ);
  assert.equal(lerNumeroCnpj("12.ABC.345/01DE-35"), "12ABC34501DE35");
  assert.equal(lerNumeroCnpj("11.222.333/0001-82"), "invalido");
  assert.equal(lerNumeroCnpj("às 14h"), null);
  assert.equal(lerNumeroCnpj("tenho sim"), null);
  assert.ok(!cnpjValido("00000000000000"));
});

test("escolheu o horário e tem CNPJ: pede o número uma vez, antes de confirmar", () => {
  const o = turno(base, "o primeiro");
  assert.equal(o.acao, "pedir_cnpj");
  assert.match(o.mensagens.join("\n"), /^Perfeito, Marcos![^\n]*\nPra eu confirmar e já passar o seu caso pro Pedro, me manda o CNPJ da empresa\?/);
  assert.equal(o.sessao.horario_escolhido, A.iso);
});

test("não pede quando não tem CNPJ, quando já mandou o número ou quando já pediu", () => {
  for (const s of [{ ...base, cnpj: "nao tem" }, { ...base, cnpj_numero: CNPJ }, { ...base, cnpj_pedido_em: AGORA.toISOString() }]) {
    const o = turno(s, "o primeiro");
    assert.equal(o.acao, "marcar_ligacao"); assert.equal(o.slotEscolhido, A.iso);
  }
});

test("resposta ao pedido: número, recusa, silêncio de concordância, espera, número errado e dúvida; nunca perde o horário", () => {
  const ok = turno(pedido(), "11.222.333/0001-81");
  assert.equal(ok.acao, "marcar_ligacao"); assert.equal(ok.slotEscolhido, A.iso); assert.equal(ok.sessao.cnpj_numero, CNPJ);
  for (const t of ["prefiro não passar", "não vou mandar", "não tenho aqui agora", "[Imagem recebida]"]) assert.equal(turno(pedido(), t).slotEscolhido, A.iso, t);
  assert.deepEqual([turno(pedido(), "ok").acao, turno(pedido(), "ok").mensagens.length], ["pedir_cnpj", 0]);
  assert.match(turno(pedido(), "vou pegar aqui, um minuto").mensagens[0], /aguardo/);
  const errado = turno(pedido(), "11.222.333/0001-82");
  assert.match(errado.mensagens[0], /14 dígitos/);
  assert.equal(turno(errado.sessao, "11.222.333/0001-83").slotEscolhido, A.iso, "errou de novo: confirma sem ele");
  const porque = turno(pedido(), "pra que você precisa do CNPJ?");
  assert.match(porque.mensagens[0], /Se preferir não mandar/);
  assert.equal(turno(porque.sessao, "prefiro não").slotEscolhido, A.iso);
  const outra = turno(pedido(), "a consultoria é paga?", ["A consultoria é gratuita."]);
  assert.match(outra.mensagens.join("\n"), /gratuita\.\nQuando puder, me manda o CNPJ/);
});

test("muda de horário na hora do CNPJ: outro dos oferecidos confirma; outro dia reoferece sem pedir o CNPJ de novo", () => {
  assert.equal(turno(pedido(), "o segundo").slotEscolhido, B.iso);
  assert.equal(turno(pedido(), "melhor às 17h").slotEscolhido, B.iso);
  for (const t of ["te mando à noite", "te passo no fim da tarde"]) assert.equal(turno(pedido(), t).slotEscolhido, A.iso, t);
  const o = turno(pedido(), "não consigo nesse dia, tem outro dia?");
  assert.equal(o.acao, "oferecer_horarios"); assert.equal(o.sessao.horario_escolhido, undefined);
  assert.equal(turno(o.sessao, "o primeiro").acao, "marcar_ligacao");
});

test("CNPJ que chega depois de marcada: agradece e guarda, uma vez", () => {
  const s: SDRSession = { ...base, etapa: "ligacao_marcada", horario_reuniao: A.iso };
  const o = turnoPosPassagem({ sessao: s, mensagem: CNPJ, slotsLivres: [], agora: AGORA });
  assert.equal(o.acao, "cnpj_depois"); assert.equal(o.sessao.cnpj_numero, CNPJ);
  assert.equal(turnoPosPassagem({ sessao: o.sessao, mensagem: CNPJ, slotsLivres: [], agora: AGORA }).acao, "silencio");
});

test("Receita: usa a segunda fonte se a primeira falhar; fora do ar devolve null", async () => {
  const urls: string[] = [];
  const f = (async (u: string) => { urls.push(String(u)); return urls.length === 1 ? new Response("", { status: 500 }) : new Response(JSON.stringify(BRUTO)); }) as unknown as typeof fetch;
  assert.equal((await buscarReceita(CNPJ, f))?.razao_social, "Loja Ficticia Comercio Ltda");
  assert.equal(urls.length, 2);
  assert.equal(await buscarReceita(CNPJ, (async () => { throw new Error("fora"); }) as unknown as typeof fetch), null);
});

test("pontos de atenção saem dos dados; MEI não expõe o CPF da razão social", () => {
  const d = lerReceita(CNPJ, BRUTO)!;
  const p = pontosDeAtencao(base, d, AGORA).join("\n");
  assert.match(p, /baixada/); assert.match(p, /comércio ou indústria/); assert.match(p, /É MEI e informou faturar 50 a 100 mil por mês \(600 mil a 1,2 milhão por ano\)/); assert.match(p, /aberta há 2 meses/);
  const bom = lerReceita(CNPJ, { ...BRUTO, descricao_situacao_cadastral: "ATIVA", opcao_pelo_mei: false, cnae_fiscal: 4781400, data_inicio_atividade: "2018-01-01" })!;
  assert.deepEqual(pontosDeAtencao({ faixa_faturamento: 2 }, bom, AGORA), []);
  assert.match(pontosDeAtencao(base, bom, AGORA).join(), /Está como ME/);
  assert.equal(negocioDaReceita(bom), "Loja Ficticia Comercio");
  const mei = lerReceita(CNPJ, { ...BRUTO, razao_social: "MARCOS TESTE 12345678909" })!;
  assert.equal(mei.razao_social, "Marcos Teste"); assert.equal(negocioDaReceita(mei), null);
});

test("aviso ao dono: 2 mensagens (resumo com o link da conversa e mensagem pronta do Pedro), sem grupo", () => {
  const lead = { phoneNumber: "5562900001111", profileName: "Marcos", conversationId: "conv1" };
  const s = { ...base, empresa: "Bermudas Teste", cnpj_numero: CNPJ, receita: lerReceita(CNPJ, BRUTO)! };
  const meet = "https://meet.google.com/abc-defg-hij";
  const p = partesDoAviso(avisoDaConsultoria(lead, s, new Date(B.iso), meet, { agora: AGORA }));
  if (process.env.JULIA_MOSTRAR) console.log(p.join("\n\n=====\n\n"));
  assert.equal(p.length, 2);
  assert.doesNotMatch(p.join("\n"), /grupo/i);
  assert.match(p[0], /Mande ainda hoje a mensagem abaixo, nesta conversa:\nhttps:\/\/\S+\/crm\/conversations\?id=conv1$/);
  assert.match(p[0], /CONSULTORIA MARCADA\*\n\*Quarta, 30\/12, às 17h\*/); assert.ok(p[0].includes(meet)); assert.match(p[0], /PARA A REUNIÃO/);
  assert.match(p[0], /Pedro, passando pra você: Marcos, da Bermudas Teste\. Vende bermudas, tem loja ou estoque próprio e fatura 50 a 100 mil por mês/);
  assert.match(p[0], /\*Faturamento: 50 a 100 mil por mês \(600 mil a 1,2 milhão por ano\)\*/);
  assert.equal(p[1], "Oi, Marcos! Agora é o Pedro mesmo 👋\nSou eu que vou te atender na quarta, 30/12, às 17h, por vídeo. Já vi aqui sobre a Bermudas Teste.\nMe conta: qual produto você mais vende hoje?");
  assert.doesNotMatch(p[1], /undefined|null|baixada|CNPJ|50 a 100/, "a mensagem para o cliente não leva dado interno");
  assert.doesNotMatch(descricaoDaAgenda(lead, s), /baixada|50 a 100|CNPJ/);
  // sem nada além do telefone: não inventa
  const vazio = partesDoAviso(avisoDaConsultoria({ phoneNumber: "5562900001111", profileName: null }, { ...SDR_EMPTY_SESSION }, new Date(B.iso), null));
  assert.match(vazio[0], /Nome não informado/); assert.match(vazio[0], /Sem link ainda/); assert.match(vazio[0], /Faturamento: não informado/);
  assert.equal(partesDoAviso(avisoCnpjDepois(lead, { ...s, horario_reuniao: B.iso })).length, 1);
});

test("nome de loja no perfil não vira nome de pessoa", () => {
  for (const n of ["Rei das bermudas", "Skina restaurante", "Casa das Capas"]) assert.equal(pareceNomeDePessoa(n), false, n);
  for (const n of ["Marcos Teste", "Reinaldo Souza", "Ana"]) assert.equal(pareceNomeDePessoa(n), true, n);
});

test("não respondeu ao pedido do CNPJ: em 15 min a consultoria é confirmada; antes disso, espera", { skip: !process.env.DATABASE_URL, timeout: 60_000 }, async () => {
  const enviados: string[] = [];
  const original = globalThis.fetch;
  globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
    const u = String(url);
    if (u.includes("graph.facebook.com")) {
      const c = init?.body ? JSON.parse(String(init.body)) as { text?: { body?: string }; to?: string } : {};
      if (c.text?.body) enviados.push(`${c.to}: ${c.text.body}`);
      return new Response(JSON.stringify({ messages: [{ id: `wamid.C${Math.random()}` }] }), { status: 200 });
    }
    return new Response("{}", { status: 401 }); // nenhum outro serviço é chamado de verdade
  }) as typeof fetch;
  const { prisma } = await import("@/lib/prisma/client");
  const { confirmarSemCnpj } = await import("@/lib/ai/sdr/julia/efeitos");
  const { saveSdrSession, loadSdrSession } = await import("@/lib/ai/sdr/session");
  const { buscarSlotsConsultoria } = await import("@/lib/agenda/reuniao");
  const org = await prisma.whatsappBusinessOrganization.create({ data: { name: `c${Date.now()}`, documentId: "1", documentType: "CNPJ", tipo: "PROSPECCAO" } });
  const col = await prisma.kanbanColumn.create({ data: { name: "Ligação marcada", order: 0, type: "ESCALATED", color: "#000", organizationId: org.id, isDefaultEntry: true } });
  const cfg = await prisma.whatsappProviderConfig.create({ data: { organizationId: org.id, businessPhoneNumberId: `PC${Date.now()}`, accountName: "t", displayPhoneNumber: "1", accessToken: "fake" } });
  const lead = await prisma.lead.create({ data: { phoneNumber: "5562900002222", profileName: "Marcos Teste", leadOrigin: "INBOUND", organizationId: org.id, kanbanColumnId: col.id } });
  const conv = await prisma.whatsappConversation.create({ data: { customerWhatsappBusinessId: "5562900002222", leadOrigin: "INBOUND", leadId: lead.id, whatsappProviderConfigId: cfg.id } });
  try {
    const [a] = await buscarSlotsConsultoria(org.id);
    const pedidoHa = (min: number) => saveSdrSession(conv.id, { ...base, slots_oferecidos: [a.iso], horario_escolhido: a.iso, ultima_pergunta: "cnpj_numero", cnpj_pedido_em: new Date(Date.now() - min * 60_000).toISOString() });
    await pedidoHa(3);
    assert.equal(await confirmarSemCnpj(), 0);
    // o mesmo vale para quem não respondeu à pergunta do nome: antes dos 15 min, espera
    await saveSdrSession(conv.id, { ...base, slots_oferecidos: [a.iso], horario_escolhido: a.iso, ultima_pergunta: "nome", nome_pedido_em: new Date(Date.now() - 3 * 60_000).toISOString() });
    assert.equal(await confirmarSemCnpj(), 0);
    await pedidoHa(16);
    assert.equal(await confirmarSemCnpj(), 1);
    assert.equal((await prisma.lead.findUnique({ where: { id: lead.id } }))?.reuniaoEm?.toISOString(), a.iso);
    assert.equal((await loadSdrSession(conv.id)).etapa, "ligacao_marcada");
    assert.ok(enviados.some((m) => /^5562900002222: Fechado:/.test(m)), enviados.join(" | "));
    assert.ok(enviados.some((m) => /tem, mas não mandou o número/.test(m)));
    const n = enviados.length;
    assert.equal(await confirmarSemCnpj(), 0); assert.equal(enviados.length, n, "não confirma duas vezes");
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
