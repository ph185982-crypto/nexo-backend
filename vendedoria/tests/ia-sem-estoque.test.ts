// Quem quer vender sem estoque não marca reunião (dono, 29/12/2026). Conversas com nomes e falas de exemplo.
import test from "node:test";
import assert from "node:assert/strict";
import { SDR_EMPTY_SESSION, type SDRLLMResponse, type SDRSession } from "@/lib/ai/sdr/types";
import { faltaEstoque, lerEstoque } from "@/lib/ai/sdr/julia/estoque";
import { classificar } from "@/lib/ai/sdr/julia/icp";
import { lerLojaEstoque, planoFollowup, turnoAbertura, turnoJulia, turnoPosPassagem } from "@/lib/ai/sdr/julia/motor";
import { PERGUNTA_ESTOQUE, REFORMULADAS, TEXTOS_SEM_ESTOQUE, PROIBIDO } from "@/lib/ai/sdr/julia/roteiro";
import { avisoSemEstoque } from "@/lib/ai/sdr/julia/aviso";
import { deBRT, gerarSlotsLigacao } from "@/lib/agenda/slots";

const AGORA = deBRT(2026, 11, 24, 9, 0);
const SLOTS = gerarSlotsLigacao({ agora: AGORA, horarios: [[12, 15], [18, 30]] });
const llm = (textos: string[], up: Record<string, unknown> = {}): SDRLLMResponse => ({ messages: textos.map((text) => ({ text, delay: 0 })), updateSession: up as Partial<SDRSession>, action: "continue" });
const turno = (sessao: SDRSession, mensagem: string, m: SDRLLMResponse | null = null) => turnoJulia({ sessao, mensagem, llm: m, slotsLivres: SLOTS, agora: AGORA, nomePerfil: "Marina Exemplo" });
const conversa = (...falas: string[]) => {
  let o = turnoAbertura({ ...SDR_EMPTY_SESSION }, falas[0]);
  for (const f of falas.slice(1)) o = turno(o.sessao, f);
  return o;
};

test("o caso do dono: sem loja nem estoque, afiliada → explica e não oferece horário", () => {
  const a = conversa("Boa tarde", "Não tenho loja física nem estoque");
  assert.equal(a.acao, "perguntar");
  assert.equal(a.mensagens.at(-1), PERGUNTA_ESTOQUE);
  const b = turno(a.sessao, "Sou apenas afiliada da chopee e mercado livre", llm(["Boa, já dá pra entender seu caso."]));
  assert.equal(b.acao, "sem_estoque");
  assert.deepEqual(b.mensagens, TEXTOS_SEM_ESTOQUE);
  assert.equal(b.sessao.status, "fora");
  assert.equal(classificar(b.sessao), "FORA");
  assert.doesNotMatch(b.mensagens.join(" "), /Tenho .* ou |\d{1,2}h/);
  for (const t of b.mensagens) assert.doesNotMatch(t, PROIBIDO);
  assert.equal(planoFollowup(b.sessao, 1, SLOTS).acao, "pular", "não recebe follow-up");
});

test("lê quem quer vender sem estoque, sem confundir com quem tem", () => {
  for (const t of ["Quero vender sem estoque", "Trabalho com dropshipping", "faço drop", "sou afiliado", "Não, queria vender sem estoque, usando estoque de terceiros", "trabalho como afiliada na Shopee", "não quero ter estoque", "Marketing de afiliados", "vendo sem precisar ter estoque", "uso o estoque do fornecedor"]) assert.equal(lerEstoque(t), "nao", t);
  for (const t of ["dá pra vender sem estoque?", "Vocês trabalham com dropshipping?"]) assert.equal(lerEstoque(t), "duvida", t);
  for (const t of ["Não trabalho com dropshipping", "não sou afiliada", "quero afiliados pra vender meus produtos", "vendo só online", "Revendo roupas", "Não tenho estoque", "Não tenho loja física", "estou sem estoque de tamanho P", "bom dia"]) assert.equal(lerEstoque(t), null, t);
  for (const t of ["Tenho estoque em casa", "vou comprar as mercadorias", "Consigo estoque rápido", "compro pra revender", "Compro e vendo", "pretendo montar um estoque"]) assert.equal(lerEstoque(t), "sim", t);
  assert.equal(lerEstoque("não", "estoque"), "nao"); assert.equal(lerEstoque("sim", "estoque"), "sim");
  assert.equal(lerEstoque("Pretendo", "estoque"), "sim"); assert.equal(lerEstoque("não pretendo", "estoque"), "nao");
});

test("'tenho estoque, porém não tenho loja' vale como estoque próprio", () => {
  assert.deepEqual(lerLojaEstoque("Eu tenho estoque porém não tenho loja"), { valor: true, tipo: "estoque próprio" });
  assert.deepEqual(lerLojaEstoque("Não tenho estoque"), { valor: false });
  assert.deepEqual(lerLojaEstoque("Não tenho loja nem tenho estoque"), { valor: false });
});

test("só online, revenda e começando continuam: basta ter ou pretender ter estoque", () => {
  for (const fala of ["vendo só online", "não tenho nenhum dos dois ainda", "Não tenho loja física"]) {
    const a = conversa("Estou começando agora", fala);
    assert.equal(a.sessao.ultima_pergunta, "estoque", fala);
    const b = turno(a.sessao, "sim");
    assert.equal(b.sessao.ultima_pergunta, "cnpj");
    const d = turno(turno(b.sessao, "não").sessao, "1");
    assert.equal(d.acao, "oferecer_horarios");
  }
  // já disse que tem: não pergunta de novo
  const c = conversa("Estou começando agora", "Vendo só online, mas compro pra revender");
  assert.equal(c.sessao.ultima_pergunta, "cnpj");
});

test("'ainda não' não elimina: pergunta de outro jeito, e aí o não vale", () => {
  const a = conversa("Estou começando agora", "Não");
  const b = turno(a.sessao, "Ainda não");
  assert.equal(b.acao, "perguntar"); assert.equal(b.mensagens.at(-1), REFORMULADAS.estoque![0]);
  assert.equal(turno(b.sessao, "sim").sessao.ultima_pergunta, "cnpj");
  assert.equal(turno(b.sessao, "não").acao, "sem_estoque");
  assert.equal(turno(a.sessao, "não").acao, "sem_estoque");
});

test("quem tem loja e fala em vender sem estoque ouve a pergunta antes de ser dispensado", () => {
  const a = conversa("Tenho loja e quero vender no Mercado Livre e na Shopee", "Trabalho com dropshipping");
  assert.equal(a.acao, "perguntar"); assert.equal(a.mensagens.at(-1), PERGUNTA_ESTOQUE);
  assert.equal(turno(a.sessao, "sim, tenho").sessao.ultima_pergunta, "cnpj");
  assert.equal(turno(a.sessao, "não").acao, "sem_estoque");
  // primeira mensagem do lead já fala nisso
  const p = conversa("Quero vender sem estoque", "não tenho");
  assert.equal(p.sessao.ultima_pergunta, "estoque");
});

test("avisou na hora do horário: não marca", () => {
  const s: SDRSession = { ...SDR_EMPTY_SESSION, loja_fisica: "nao", cnpj: "tem", faixa_faturamento: 1, faturamento_perguntado: true, slots_oferecidos: SLOTS.slice(0, 2).map((x) => x.iso), ultima_pergunta: "horario", status: "em_qualificacao" };
  assert.equal(faltaEstoque(s), false, "quem já ouviu os horários não volta para trás");
  assert.equal(turno(s, "Pode ser às 18h30").sessao.horario_escolhido ?? turno(s, "Pode ser às 18h30").slotEscolhido, SLOTS[1].iso);
  assert.equal(turno(s, "18h30, mas sou só afiliada").acao, "sem_estoque");
});

test("depois de explicar: agradecimento fica sem resposta, dúvida é respondida, e com estoque volta ao roteiro", () => {
  const fora = conversa("Estou começando agora", "quero vender sem estoque").sessao;
  assert.deepEqual(turno(fora, "entendi", llm(["Tenho amanhã às 9h, pode ser?"])).mensagens, []);
  assert.deepEqual(turno(fora, "De onde vocês são?", llm(["A gente fica em Goiânia 🙂", "Quer marcar a consultoria?"])).mensagens, ["A gente fica em Goiânia 🙂"]);
  const preco = turno(fora, "Quanto custa?").mensagens;
  assert.equal(preco.length, 1); assert.match(preco[0], /a partir de R\$ 2\.499,99, só pra quem tem estoque próprio/);
  const volta = turno(fora, "Mas eu vou comprar os produtos");
  assert.equal(volta.acao, "perguntar"); assert.equal(volta.sessao.ultima_pergunta, "cnpj"); assert.equal(volta.sessao.status, "em_qualificacao");
});

test("só contou depois de marcar: avisa o Pedro uma vez e não responde nem cancela", () => {
  const s: SDRSession = { ...SDR_EMPTY_SESSION, nome: "Marina", status: "handoff_enviado", etapa: "ligacao_marcada", horario_reuniao: SLOTS[0].iso };
  const o = turnoPosPassagem({ sessao: s, mensagem: "Quero vender sem estoque", slotsLivres: [], agora: AGORA });
  assert.equal(o.acao, "avisar_sem_estoque"); assert.deepEqual(o.mensagens, []); assert.equal(o.sessao.horario_reuniao, SLOTS[0].iso);
  assert.equal(turnoPosPassagem({ sessao: o.sessao, mensagem: "sem estoque mesmo, sou afiliada", slotsLivres: [], agora: AGORA }).acao, "silencio");
  const t = avisoSemEstoque({ id: "x", phoneNumber: "5562900000000", profileName: "Marina" } as Parameters<typeof avisoSemEstoque>[0], s, "Quero vender sem estoque");
  assert.match(t, /Marina QUER VENDER SEM ESTOQUE/); assert.match(t, /continua marcada/);
});
