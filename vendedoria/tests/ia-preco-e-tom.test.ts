// 28/12/2026 (pedido do dono, sobre uma conversa real): quem pergunta o valor ouve "a partir de R$ 2.499,99"; emoji é raro;
// a IA nunca larga a conversa sem uma pergunta; "só depois do dia 06" muda os horários oferecidos. Dados inventados.
import test from "node:test";
import assert from "node:assert/strict";
import { SDR_EMPTY_SESSION, type SDRSession } from "@/lib/ai/sdr/types";
import { limparMensagensDoModelo, turnoJulia } from "@/lib/ai/sdr/julia/motor";
import { perguntouPreco, TEXTOS_PRECO } from "@/lib/ai/sdr/julia/roteiro";
import { disponivelAposNaConversa, dosarEmojis, garantirPergunta, lerDisponivelApos, semEmoji } from "@/lib/ai/sdr/julia/tom";
import { escolherSlot } from "@/lib/ai/sdr/julia/sinais";
import { pareceNomeDePessoa } from "@/lib/ai/sdr/handoff-gate";
import { deBRT, gerarSlotsConsultoria } from "@/lib/agenda/slots";

const AGORA = deBRT(2026, 12, 27, 23);
const SLOTS = gerarSlotsConsultoria({ agora: AGORA });
const pronta: SDRSession = { ...SDR_EMPTY_SESSION, mode: "SDR", abertura: "outra", loja_fisica: "sim", cnpj: "tem", faixa_faturamento: 1, faturamento_perguntado: true, ultima_pergunta: "horario", slots_oferecidos: SLOTS.map((s) => s.iso), horario_lembrado: 3 };
const turno = (sessao: SDRSession, mensagem: string, msgs: string[] = [], extra = {}) =>
  turnoJulia({ sessao, mensagem, llm: { messages: msgs.map((text) => ({ text, delay: 0 })), action: "continue" }, slotsLivres: SLOTS, agora: AGORA, ...extra });

test("reconhece pergunta de preço, sem confundir com faturamento", () => {
  for (const m of ["Quanto custa?", "qual o valor", "Qual é o valor da mensalidade?", "quanto vcs cobram", "Vcs  cobram  alguma  porcentagem sobre  ,o anúncio", "valor?", "Me passa o valor", "quais os valores", "tem alguma taxa?", "e quanto é o serviço", "queria saber o preço", "quanto que eu pago por isso", "Quanto fica pra contratar"]) assert.ok(perguntouPreco(m), m);
  for (const m of ["Ainda  não  vende  ,estes valores", "30 mil", "vendo uns 20 mil por mês", "eu cobro 50 reais por peça", "meu valor de venda é 80", "o preço dos meus produtos é baixo", "Tenho CNPJ", "não sei o valor", "Vc e de onde"]) assert.ok(!perguntouPreco(m), m);
});

test("preço: diz a partir de R$ 2.499,99 e volta para o agendamento; de novo, com outro texto; só esse valor passa", () => {
  const a = turno(pronta, "Vcs cobram alguma porcentagem sobre o anúncio", ["A mensalidade é R$ 3.000."]);
  assert.equal(a.mensagens[0], `Não, a gente não cobra porcentagem sobre as suas vendas. ${TEXTOS_PRECO[0]}`);
  assert.equal(turno(pronta, "quanto custa?").mensagens[0], TEXTOS_PRECO[0]); assert.match(a.mensagens.at(-1)!, /\?/); assert.equal(a.acao, "oferecer_horarios");
  const b = turno(a.sessao, "qual o valor mesmo?");
  assert.equal(b.mensagens[0], TEXTOS_PRECO[1]);
  const c = turno(b.sessao, "e quanto custa?", ["É a partir de R$ 2.499,99."]);
  assert.equal(c.mensagens[0], "É a partir de R$ 2.499,99.");
  assert.deepEqual(limparMensagensDoModelo([{ text: "Fica R$ 1.999,99 por mês" }, { text: "A partir de R$ 2.499,99 ou R$ 2.000 no desconto" }, { text: "A partir de R$ 2.499,99." }]), ["A partir de R$ 2.499,99."]);
  const fat = turno({ ...pronta, faixa_faturamento: undefined, ultima_pergunta: "faturamento" }, "Quanto custa?");
  assert.match(fat.mensagens.join("\n"), /2\.499,99[^]*quanto por mês\?/);
  const primeira = turno({ ...pronta, ultima_pergunta: "cnpj", cnpj: SDR_EMPTY_SESSION.cnpj, faixa_faturamento: undefined, faturamento_perguntado: false }, "quanto custa?");
  assert.match(primeira.mensagens.join("\n"), /2\.499,99[^]*CNPJ ativo\?/);
});

test("não larga o lead nem fala da classificação interna", () => {
  assert.deepEqual(limparMensagensDoModelo(["Fica tranquila, sem pressa 🙂 Quando voltar da viagem, é só me chamar que a gente marca.", "Entendi! Então fica na faixa 1.", "Boa viagem!"].map((text) => ({ text }))), ["Boa viagem!"]);
  let s = pronta; const ditas: string[] = [];
  for (let i = 0; i < 4; i++) { const o = turno(s, "Ata"); assert.match(o.mensagens.at(-1)!, /\?/); ditas.push(o.mensagens.at(-1)!); s = o.sessao; }
  assert.equal(new Set(ditas).size, 4);
  const cnpj = "E você já tem CNPJ ativo?";
  assert.deepEqual(garantirPergunta(["Tamanho não é problema."], "cnpj", [cnpj]), ["Tamanho não é problema.", "Só pra eu seguir: a empresa já tem CNPJ? Pode responder só sim ou não."]);
  assert.deepEqual(garantirPergunta([cnpj], "cnpj", []), [cnpj]);
});

test("emoji: no máximo 1 a cada 5 mensagens, sem quebrar o texto", () => {
  assert.equal(semEmoji("Fica tranquila 🙂 Quando voltar, me avisa ❤️"), "Fica tranquila. Quando voltar, me avisa");
  assert.equal(semEmoji("Boa! 🎉👏 Já anotei\n1) até 20 mil"), "Boa! Já anotei\n1) até 20 mil");
  assert.equal(semEmoji("Pode ser só o número da lista 🙂"), "Pode ser só o número da lista");
  assert.deepEqual(dosarEmojis(["Boa 🙂", "E o CNPJ? 🙂"], ["a", "b", "c", "d"]), ["Boa 🙂", "E o CNPJ?"]);
  assert.deepEqual(dosarEmojis(["Boa 🙂"], ["Oi 👋", "b", "c", "d"]), ["Boa"]);
  assert.deepEqual(dosarEmojis(["Boa 🙂"], ["Oi 👋", "a", "b", "c", "d"]), ["Boa 🙂"]);
});

test("'só depois do dia 06': a oferta e o lembrete do dia seguinte respeitam a data", () => {
  const dia = (d: Date | null) => d && new Date(d.getTime() - 3 * 3_600_000).toISOString().slice(0, 10);
  const casos: Array<[string, string | null]> = [["Vou viajar  só  depois do dia 06", "2027-01-07"], ["a partir do dia 10/01", "2027-01-10"], ["só volto no dia 5 de janeiro", "2027-01-05"], ["só posso depois do dia 29", "2026-12-30"], ["semana que vem", "2026-12-28"], ["só ano que vem", "2027-01-04"], ["dia 30 às 14h", null], ["pode ser quarta", null], ["comecei no dia 5", null]];
  for (const [m, esperado] of casos) assert.equal(dia(lerDisponivelApos(m, AGORA)), esperado, m);
  const apos = lerDisponivelApos("Vou viajar só depois do dia 06", AGORA)!;
  const novos = gerarSlotsConsultoria({ agora: AGORA, apos });
  assert.equal(novos.length, 2); assert.ok(novos.every((s) => s.inicio >= apos)); assert.match(novos[0].label, /07\/01/);
  const o = turno({ ...pronta, horario_lembrado: 2 }, "Vou viajar só depois do dia 06", ["Boa viagem!"], { slotsLivres: novos, mudouData: true });
  assert.match(o.mensagens.at(-1)!, /^Sem problema! Tenho quinta \(07\/01\)/); assert.deepEqual(o.sessao.slots_oferecidos, novos.map((s) => s.iso));
  const m = (role: string, content: string) => ({ role, content, sentAt: AGORA });
  const oferta = m("ASSISTANT", "Consegue terça (29/12) às 9h ou quarta (30/12) às 14h?");
  assert.equal(dia(disponivelAposNaConversa([oferta, m("USER", "Vou viajar  só  depois do dia 06"), m("ASSISTANT", "ok"), m("USER", "Ata")])), "2027-01-07");
  assert.equal(disponivelAposNaConversa([m("ASSISTANT", "O que você vende?"), m("USER", "vou abrir depois do dia 10")]), null);
  assert.equal(disponivelAposNaConversa([oferta, m("USER", "só depois do dia 06"), oferta, m("USER", "consigo amanhã sim")]), null);
});

test("escolha pela data ('30/12', 'dia 30', '30/12 às 14h') marca na primeira; recado do perfil não é nome", () => {
  const of = [deBRT(2026, 12, 29, 9).toISOString(), deBRT(2026, 12, 30, 14).toISOString()];
  for (const m of ["30/12", "Dia 30", "30", "pode ser 30/12 às 14h", "30/12\n14h", "dia 30 à tarde", "Quarta 30/12"]) assert.equal(escolherSlot(m, of, AGORA), of[1], m);
  for (const m of ["29/12", "dia 29 de manhã", "29 / 12 9h"]) assert.equal(escolherSlot(m, of, AGORA), of[0], m);
  for (const m of ["31/12", "dia 30 não posso", "só depois do dia 30", "30/12 às 10h", "dia 02/01", "2/1", "dia 29 à noite"]) assert.equal(escolherSlot(m, of, AGORA), null, m);
  const mesmoDia = [deBRT(2026, 12, 30, 9).toISOString(), deBRT(2026, 12, 30, 14).toISOString()];
  assert.equal(escolherSlot("30/12", mesmoDia, AGORA), null); assert.equal(escolherSlot("30/12 14h", mesmoDia, AGORA), mesmoDia[1]);
  for (const n of ["DISPONÍVEL", "Disponível", "Ocupado", "Só urgente", "WhatsApp Business"]) assert.equal(pareceNomeDePessoa(n), false, n);
});
