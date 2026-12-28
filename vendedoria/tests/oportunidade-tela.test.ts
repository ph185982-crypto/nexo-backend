// Tela da oportunidade (28/12/2026): uma leitura só (contato, anúncio, etapas, feedback + conversa), etapa pelo caminho
// único do funil e cadastro que vira pessoa jurídica com o CNPJ. Banco de teste; rede bloqueada; dados inventados.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { prisma } from "@/lib/prisma/client";
import { cenario } from "./_comercial-cenario";
import { montarLinha, nomeLimpo } from "@/lib/comercial/oportunidades/linha";
import { linkDeAnuncio, visaoDaOportunidade } from "@/lib/comercial/oportunidades/visao";
import { lerCliente, salvarCliente } from "@/lib/comercial/oportunidades/cliente";
import { telaDaOportunidade } from "@/lib/comercial/oportunidades/endereco";
import { SDR_EMPTY_SESSION } from "@/lib/ai/sdr/types";
import { loadSdrSession, saveSdrSession } from "@/lib/ai/sdr/session";
import { TITULO_CONSULTORIA } from "@/lib/agenda/reuniao";
import { deBRT } from "@/lib/agenda/slots";

const CNPJ = "11222333000181"; // número de exemplo, com dígitos certos
const OUTRO = "11444777000161";
const ator = { id: "u-teste", nome: "Pessoa Teste" };

test("linha do tempo: feedback, conversa do dia e etapas juntos, do mais novo para o mais antigo", () => {
  const linha = montarLinha({
    feedbacks: [
      { id: "f1", tipo: "NOTA", texto: "Pediu proposta", intencao: null, importante: false, autorNome: "Ana", autor: "u", criadoEm: new Date("2031-01-02T15:00:00Z") },
      { id: "f2", tipo: "SISTEMA", texto: "Editou o cliente\nCNPJ no cadastro", intencao: null, importante: false, autorNome: null, autor: null, criadoEm: new Date("2031-01-03T12:00:00Z") },
    ],
    notas: [{ id: "n1", content: "Nota do lead", autorNome: "Ana", createdAt: new Date("2031-01-01T11:00:00Z") }],
    etapas: [{ etapa: "Proposta", entrou: "2031-01-02T16:00:00.000Z", origem: "MANUAL", motivo: "Funil: movido para Proposta" }, { etapa: "Novos", entrou: "2031-01-01T10:00:00.000Z", origem: "BACKFILL", motivo: null }],
    mensagens: [
      { id: "m2", deles: true, texto: "[Áudio transcrito]: tenho loja", em: "2031-01-02T01:30:00.000Z" }, // 22h30 do dia 1 em Brasília
      { id: "m1", deles: false, texto: "Oi", em: "2031-01-01T20:00:00.000Z" },
      { id: "m3", deles: true, texto: "Bom dia", em: "2031-01-02T13:00:00.000Z" },
    ],
  });
  assert.deepEqual(linha.map((i) => i.id), ["f2", "etapa-2031-01-02T16:00:00.000Z", "f1", "conversa-2031-01-02", "conversa-2031-01-01", "n1"]);
  const dia1 = linha[4];
  assert.ok(dia1.tipo === "conversa");
  assert.deepEqual(dia1.mensagens.map((m) => [m.id, m.texto, !!m.audio]), [["m1", "Oi", false], ["m2", "tenho loja", true]]);
  assert.ok(linha[0].tipo === "evento" && linha[0].texto === "Editou o cliente" && linha[0].detalhe === "CNPJ no cadastro");
  assert.ok(linha[1].tipo === "evento" && linha[1].texto === "Foi para Proposta" && linha[1].detalhe === null);
  assert.equal(nomeLimpo("Loja X — qualificado pelo Vendedor IA"), "Loja X");
  assert.equal(nomeLimpo("Loja X - Centro"), "Loja X - Centro");
});

test("entrada do cliente: CNPJ conferido e com empresa; link do anúncio só http e que abre", () => {
  assert.equal(lerCliente({ nome: " Lia  Prado ", empresa: "Loja", cnpj: "11.222.333/0001-81" }).cnpj, CNPJ);
  for (const c of [{ nome: "" }, { nome: "Lia", cnpj: "11222333000180", empresa: "x" }, { nome: "Lia", cnpj: CNPJ }, { nome: "Lia", email: "nada" }]) assert.throws(() => lerCliente(c));
  assert.equal(linkDeAnuncio("https://www.instagram.com/p/abc/"), "https://www.instagram.com/p/abc/");
  for (const u of [null, "javascript:alert(1)", "https://wa.me/wamo/status/preview/x"]) assert.equal(linkDeAnuncio(u), null);
  assert.equal(telaDaOportunidade("op1", "zé", "/editar"), "/comercial/oportunidades/op1/editar?q=z%C3%A9");
});

test("tela, feedback sem oportunidade, CNPJ → pessoa jurídica e a IA sabendo o mesmo", { skip: !process.env.DATABASE_URL, timeout: 60_000 }, async () => {
  const original = globalThis.fetch;
  const rede: string[] = [];
  globalThis.fetch = (async (u: string | URL) => { rede.push(String(u)); throw new Error("rede bloqueada"); }) as typeof fetch;
  const c = await cenario();
  const org = await prisma.whatsappBusinessOrganization.findFirstOrThrow({ orderBy: { createdAt: "asc" } });
  const col = await prisma.kanbanColumn.create({ data: { name: `Qualificação ${c.marca}`, order: 91, type: "EM_QUALIFICACAO", color: "#000", organizationId: org.id } });
  const cfg = await prisma.whatsappProviderConfig.create({ data: { organizationId: org.id, businessPhoneNumberId: `OT${c.marca}`, accountName: "t", displayPhoneNumber: "1" } as never });
  const tel = `5562${String(Date.now()).slice(-9)}`;
  const anuncio = `AD${c.marca}`;
  const base = { leadOrigin: "INBOUND", organizationId: org.id, kanbanColumnId: col.id };
  const lead = await prisma.lead.create({ data: { ...base, phoneNumber: tel, profileName: `Bia ${c.marca}`, adSourceId: anuncio, adHeadline: "Venda mais", adSourceUrl: "https://wa.me/wamo/status/preview/1" } });
  const irmao = await prisma.lead.create({ data: { ...base, phoneNumber: `${tel}1`, profileName: "Outra", adSourceId: anuncio, adHeadline: "Venda mais", adSourceUrl: "https://www.instagram.com/p/teste/" } });
  const conv = await prisma.whatsappConversation.create({ data: { customerWhatsappBusinessId: tel, leadOrigin: "INBOUND", leadId: lead.id, whatsappProviderConfigId: cfg.id, lastMessageAt: new Date() } as never });
  await prisma.whatsappMessage.create({ data: { conversationId: conv.id, content: "Oi, vi o anúncio", type: "TEXT", role: "USER", sentAt: new Date() } });
  await saveSdrSession(conv.id, { ...SDR_EMPTY_SESSION, mode: "SDR", nome: `Bia ${c.marca}`, cnpj_numero: CNPJ });
  const ev = await prisma.calendarEvent.create({ data: { title: `${TITULO_CONSULTORIA} – Bia`, startTime: deBRT(2031, 1, 22, 14), endTime: deBRT(2031, 1, 22, 15), organizationId: org.id, leadId: lead.id } });
  const limparContatos: string[] = [];
  try {
    // aberta pelo lead, ainda sem oportunidade: nada é criado só por abrir
    let v = (await visaoDaOportunidade(lead.id))!;
    assert.equal(v.oportunidadeId, null);
    assert.equal(await prisma.comOportunidade.count({ where: { leadId: lead.id } }), 0);
    assert.deepEqual([v.modo, v.etapa, v.situacao, v.cliente.telefone, v.cliente.pessoaJuridica, v.cliente.cnpj, v.cliente.cnpjDaConversa], ["lead", "qualificacao", "aberta", tel, false, CNPJ, true]);
    assert.deepEqual(v.anuncio, { nome: "Venda mais", url: "https://www.instagram.com/p/teste/" }, "sem link que abra, usa o do mesmo anúncio");
    assert.deepEqual(v.etapas.map((e) => e.nome), ["Novos", "Follow-up", "Qualificação", "Consultoria", "Proposta", "Contrato"]);
    assert.ok(v.linha.some((i) => i.tipo === "conversa" && i.mensagens[0].texto === "Oi, vi o anúncio"));
    assert.equal(await visaoDaOportunidade("nao-existe"), null);

    // com oportunidade: abre pelo id dela e pelo do lead
    const pessoa = await prisma.comContato.create({ data: { tipo: "PESSOA", nome: `Bia ${c.marca}`, leadId: lead.id, telefone: tel } });
    const op = await prisma.comOportunidade.create({ data: { nome: `Bia ${c.marca} — qualificado pelo Vendedor IA`, contatoId: pessoa.id, pessoaId: pessoa.id, funilId: c.funil.id, etapaId: c.leads.id, leadId: lead.id } as never });
    assert.equal((await visaoDaOportunidade(lead.id))!.oportunidadeId, op.id);
    v = (await visaoDaOportunidade(op.id))!;
    assert.deepEqual([v.leadId, v.nome], [lead.id, `Bia ${c.marca}`]);

    // CNPJ: a empresa nasce, vira a cliente da oportunidade e a pessoa fica ligada a ela
    const dados = { nome: `Beatriz ${c.marca}`, email: "bia@exemplo.com", empresa: `Modas ${c.marca}`, segmento: "Roupas", cnpj: CNPJ };
    await prisma.comContato.deleteMany({ where: { documento: { in: [CNPJ, OUTRO] } } });
    assert.equal(await salvarCliente(op.id, dados, ator), true);
    const depois = await prisma.comOportunidade.findUniqueOrThrow({ where: { id: op.id }, include: { contato: true, pessoa: true } });
    limparContatos.push(depois.contatoId);
    assert.deepEqual([depois.contato.tipo, depois.contato.nome, depois.contato.documento, depois.pessoa?.nome, depois.pessoa?.empresaId, depois.pessoaId], ["EMPRESA", `Modas ${c.marca}`, CNPJ, `Beatriz ${c.marca}`, depois.contatoId, pessoa.id]);
    assert.equal(depois.nome, `Modas ${c.marca}`, "o nome da oportunidade era só o do cliente: acompanha");
    const l = await prisma.lead.findUniqueOrThrow({ where: { id: lead.id } });
    assert.deepEqual([l.profileName, l.empresa, l.cnpjStatus, l.email, l.phoneNumber], [`Beatriz ${c.marca}`, `Modas ${c.marca}`, "TEM", "bia@exemplo.com", tel]);
    const s = await loadSdrSession(conv.id);
    assert.deepEqual([s.nome, s.empresa, s.cnpj_numero, s.cnpj], [`Beatriz ${c.marca}`, `Modas ${c.marca}`, CNPJ, "sim"]);
    assert.equal((await prisma.calendarEvent.findUniqueOrThrow({ where: { id: ev.id } })).title, `${TITULO_CONSULTORIA} – Beatriz ${c.marca}`);
    v = (await visaoDaOportunidade(op.id))!;
    assert.deepEqual([v.cliente.pessoaJuridica, v.cliente.cnpjDaConversa, v.cliente.cnpj], [true, false, CNPJ]);
    assert.ok(v.linha.some((i) => i.tipo === "evento" && i.texto === "Editou o cliente" && /pessoa jurídica/.test(i.detalhe ?? "")));

    // empresa com outro nome: a oportunidade que levava o nome dela acompanha; nome escolhido à mão fica
    await salvarCliente(op.id, { ...dados, empresa: `Modas II ${c.marca}` }, ator);
    assert.equal((await prisma.comOportunidade.findUniqueOrThrow({ where: { id: op.id } })).nome, `Modas II ${c.marca}`);
    await prisma.comOportunidade.update({ where: { id: op.id }, data: { nome: "Projeto X" } });
    await salvarCliente(op.id, dados, ator);
    assert.equal((await prisma.comOportunidade.findUniqueOrThrow({ where: { id: op.id } })).nome, "Projeto X");

    // salvar igual não escreve de novo na linha do tempo
    const n = () => prisma.comFeedback.count({ where: { oportunidadeId: op.id } });
    const antes = await n();
    await salvarCliente(op.id, dados, ator);
    assert.equal(await n(), antes);

    // CNPJ que já existe no cadastro: usa aquela empresa, sem duplicar
    const existente = await prisma.comContato.create({ data: { tipo: "EMPRESA", nome: `Antiga ${c.marca}`, documento: "11.444.777/0001-61" } });
    await salvarCliente(op.id, { ...dados, cnpj: OUTRO }, ator);
    assert.equal((await prisma.comOportunidade.findUniqueOrThrow({ where: { id: op.id } })).contatoId, existente.id);

    // empresa dividida com outra pessoa não é renomeada por baixo dela
    await prisma.comContato.create({ data: { tipo: "PESSOA", nome: `Sócio ${c.marca}`, empresaId: existente.id } });
    await salvarCliente(op.id, { ...dados, empresa: `Nova ${c.marca}`, cnpj: null }, ator);
    const nova = await prisma.comOportunidade.findUniqueOrThrow({ where: { id: op.id }, include: { contato: true } });
    limparContatos.push(nova.contatoId);
    assert.notEqual(nova.contatoId, existente.id);
    assert.deepEqual([nova.contato.nome, (await prisma.comContato.findUniqueOrThrow({ where: { id: existente.id } })).nome], [`Nova ${c.marca}`, `Modas ${c.marca}`]);
    assert.ok(rede.every((u) => /brasilapi|minhareceita/.test(u)), "só a consulta do CNPJ; nada para o cliente");
  } finally {
    globalThis.fetch = original;
    await prisma.calendarEvent.deleteMany({ where: { leadId: lead.id } });
    await prisma.comOportunidade.deleteMany({ where: { leadId: lead.id } });
    await prisma.comContato.deleteMany({ where: { OR: [{ leadId: lead.id }, { tipo: "PESSOA", nome: { contains: c.marca } }] } });
    await prisma.comContato.deleteMany({ where: { id: { in: limparContatos } } });
    await prisma.whatsappMessage.deleteMany({ where: { conversationId: conv.id } });
    await prisma.whatsappConversation.delete({ where: { id: conv.id } });
    await prisma.lead.deleteMany({ where: { id: { in: [lead.id, irmao.id] } } });
    await prisma.whatsappProviderConfig.delete({ where: { id: cfg.id } });
    await prisma.kanbanColumn.delete({ where: { id: col.id } });
    await c.limpar();
  }
});

test("telas: o funil e os links antigos abrem a página; mover o lead só pelo caminho único", () => {
  const ler = (f: string) => readFileSync(new URL(`../src/${f}`, import.meta.url), "utf8");
  const funil = ler("app/comercial/(app)/funil/page.tsx"), quadro = ler("app/comercial/(app)/oportunidades/page.tsx"), tela = ler("components/comercial/oportunidade/tela.tsx");
  assert.match(funil, /router\.replace\(telaDaOportunidade\(lead\)\)/);
  assert.match(funil, /router\.push\(telaDaOportunidade\(c\.id/);
  assert.match(quadro, /params\.get\("abrir"\)[\s\S]{0,60}router\.replace\(telaDaOportunidade\(id\)\)/);
  assert.match(tela, /\/api\/comercial\/funil\/mover/);
  for (const aba of ["AbaProdutos", "AbaPropostas", "AbaContratos", "AbaTarefas", "AbaCombinados"]) assert.match(tela, new RegExp(`<${aba}`), `${aba} continua ao alcance`);
});
