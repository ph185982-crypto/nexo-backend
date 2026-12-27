// 26/12/2026: perfil do WhatsApp que não é nome de pessoa ("tudo tem teu retorno") virou "Perfeito, Tudo" e foi parar na
// passagem. A IA pergunta o nome antes de agendar, uma vez, e nunca deixa de marcar por causa dele. Dados inventados.
import test from "node:test";
import assert from "node:assert/strict";
import { SDR_EMPTY_SESSION, type SDRSession } from "@/lib/ai/sdr/types";
import { primeiroNome, turnoJulia } from "@/lib/ai/sdr/julia/motor";
import { lerNome } from "@/lib/ai/sdr/julia/sinais";
import { avisoDaConsultoria, nomeDoGrupo } from "@/lib/ai/sdr/julia/aviso";
import { partesDoAviso } from "@/lib/whatsapp/aviso-dono-regras";
import { pareceNomeDePessoa } from "@/lib/ai/sdr/handoff-gate";
import { deBRT, type Slot } from "@/lib/agenda/slots";

const AGORA = deBRT(2026, 12, 28, 10, 0);
const slot = (d: number, h: number): Slot => ({ iso: deBRT(2026, 12, d, h, 0).toISOString(), label: `dia ${d} às ${h}h` }) as Slot;
const A = slot(29, 14), B = slot(30, 17);
const FRASE = "tudo tem teu retorno";
const base: SDRSession = {
  ...SDR_EMPTY_SESSION, mode: "SDR", nome: "", loja_fisica: "sim", tem_loja_fisica: true, cnpj: "nao tem", faixa_faturamento: 1,
  faturamento_perguntado: true, slots_oferecidos: [A.iso, B.iso], ultima_pergunta: "horario", status: "em_qualificacao", etapa: "qualificacao",
};
const turno = (sessao: SDRSession, mensagem: string, o: { perfil?: string | null; msgs?: string[]; up?: Record<string, unknown> } = {}) =>
  turnoJulia({ sessao, mensagem, llm: { messages: (o.msgs ?? []).map((text) => ({ text, delay: 0 })), updateSession: (o.up ?? {}) as Partial<SDRSession>, action: "continue" }, slotsLivres: [A, B], agora: AGORA, nomePerfil: o.perfil === undefined ? FRASE : o.perfil });

test("frase de perfil não é nome de pessoa nem de loja", () => {
  for (const n of [FRASE, "Tudo", "Sempre em frente", "Minha vida", "Boa noite", "sim"]) assert.equal(pareceNomeDePessoa(n), false, n);
  for (const n of ["Maria da Luz", "Vitória", "José dos Santos", "Dulce"]) assert.equal(pareceNomeDePessoa(n), true, n);
});

test("lê o nome da resposta; não confunde conversa com nome", () => {
  for (const [t, n] of [["Carlos", "Carlos"], ["é carlos souza", "Carlos Souza"], ["Boa noite, sou o Carlos", "Carlos"], ["me chamo Ana e vendo roupas", "Ana"], ["Aqui é a Joana da loja Bela", "Joana"], ["MARIA DAS DORES", "Maria das Dores"]] as const) assert.equal(lerNome(t, true), n, t);
  for (const t of ["ok", "sim", "pode ser", "não quero falar", "boa noite", "[Imagem recebida]", "11222333000181", "segunda feira", "prefiro terça", "é pago?", "quanto custa", "é golpe"]) assert.equal(lerNome(t, true), null, t);
  assert.equal(lerNome("Boa noite meu nome e Dulce"), "Dulce");
  assert.equal(lerNome("sou atacadista"), null, "fora da pergunta do nome, só vale quem se apresenta");
});

test("sem nome confiável: pergunta antes de agendar, e a resposta marca com o nome", () => {
  const p = turno(base, "o primeiro");
  assert.equal(p.acao, "pedir_nome"); assert.equal(p.sessao.horario_escolhido, A.iso);
  assert.match(p.mensagens.join("\n"), /^Perfeito! [^\n]*\nMe diz seu nome, por favor, pra eu fazer o agendamento\?$/);
  const r = turno(p.sessao, "Carlos");
  assert.equal(r.acao, "marcar_ligacao"); assert.equal(r.slotEscolhido, A.iso); assert.equal(r.sessao.nome, "Carlos");
});

test("com nome no perfil ou já dito, não pergunta; o modelo pode avisar que o perfil não é nome", () => {
  assert.equal(turno(base, "o primeiro", { perfil: "Carlos Souza" }).acao, "marcar_ligacao");
  assert.equal(turno({ ...base, nome: "Carlos" }, "o primeiro").acao, "marcar_ligacao");
  const o = turno(base, "o primeiro", { perfil: "Vencedor", up: { perfil_e_nome: "nao", nome: "Vencedor" } });
  assert.equal(o.acao, "pedir_nome"); assert.equal(primeiroNome(o.sessao, "Vencedor"), null);
});

test("tem CNPJ: pergunta o nome e depois o CNPJ, sem repetir o horário", () => {
  const p = turno({ ...base, cnpj: "tem" }, "o primeiro");
  assert.equal(p.acao, "pedir_nome");
  const c = turno(p.sessao, "Carlos");
  assert.equal(c.acao, "pedir_cnpj"); assert.match(c.mensagens[0], /^Prazer, Carlos!$/); assert.match(c.mensagens[1], /CNPJ/);
  assert.equal(turno(c.sessao, "11.222.333/0001-81").slotEscolhido, A.iso);
});

test("não disse o nome: tira a dúvida uma vez e marca do mesmo jeito; troca de horário continua valendo", () => {
  const p = turno(base, "o primeiro").sessao;
  assert.deepEqual([turno(p, "ok").acao, turno(p, "ok").mensagens.length], ["pedir_nome", 0]);
  const porque = turno(p, "pra que você quer meu nome?");
  assert.match(porque.mensagens[0], /agendamento/);
  assert.equal(turno(porque.sessao, "pra que?").slotEscolhido, A.iso, "não insiste de novo");
  assert.match(turno(p, "é pago?", { msgs: ["A consultoria é gratuita."] }).mensagens.join("\n"), /gratuita\.\n.*como você se chama\?/);
  assert.equal(turno(p, "prefiro não dizer").slotEscolhido, A.iso);
  assert.equal(turno(p, "melhor às 17h").slotEscolhido, B.iso);
  const o = turno(p, "não consigo nesse dia, tem outro dia?");
  assert.equal(o.acao, "oferecer_horarios"); assert.equal(turno(o.sessao, "o primeiro").acao, "marcar_ligacao", "o nome não é pedido outra vez");
});

test("aviso sem nome: diz que não foi informado e não usa a frase do perfil como nome nem como loja", () => {
  const lead = { phoneNumber: "5562900001111", profileName: FRASE };
  const [resumo, grupo, msg] = partesDoAviso(avisoDaConsultoria(lead, base, new Date(A.iso), "https://meet.google.com/x"));
  assert.match(resumo, /👤 \*Nome não informado\*\n\(perfil do WhatsApp: "tudo tem teu retorno"\)/);
  assert.match(resumo, /passando pra você: este lead\./);
  for (const t of [grupo, msg]) assert.doesNotMatch(t, /teu retorno|, Tudo/i);
  assert.match(msg, /^Oi! /);
  assert.match(nomeDoGrupo({ ...base, nome: "Carlos" }, FRASE, new Date(A.iso)), /^Diagnóstico Carlos - /);
});
