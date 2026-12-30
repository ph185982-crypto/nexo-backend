// 27/12/2026: lead na etapa do horário falou de outras coisas ("Pode ser presencial") e a IA passou a conversa por não ter
// frase nova. Agora responde, lembra os horários com outro texto e nunca sai da conversa. Dados inventados.
import test from "node:test";
import assert from "node:assert/strict";
import { SDR_EMPTY_SESSION, type SDRSession } from "@/lib/ai/sdr/types";
import { lerLojaEstoque, limparMensagensDoModelo, planoFollowup, turnoAbertura, turnoJulia } from "@/lib/ai/sdr/julia/motor";
import { lerFaixa } from "@/lib/ai/sdr/julia/icp";
import { ROTEIRO_JULIA, textosConfirmacao } from "@/lib/ai/sdr/julia/roteiro";
import { mensagemDoPedro } from "@/lib/ai/sdr/julia/aviso";
import { parseFaturamentoMensal } from "@/lib/ai/sdr/qualificacao";
import { deBRT, gerarSlotsConsultoria, type Slot } from "@/lib/agenda/slots";

const AGORA = deBRT(2026, 12, 27, 9, 0);
const slot = (d: number, h: number): Slot => ({ iso: deBRT(2026, 12, d, h, 0).toISOString(), label: `dia ${d} às ${h}h` }) as Slot;
const SLOTS = [slot(28, 11), slot(31, 15)];
const turno = (sessao: SDRSession, mensagem: string, msgs: string[] = []) =>
  turnoJulia({ sessao, mensagem, llm: { messages: msgs.map((text) => ({ text, delay: 0 })), updateSession: {}, action: "continue" }, slotsLivres: SLOTS, agora: AGORA, nomePerfil: "Marcos Teste" });

test("a conversa de 27/12 inteira: ninguém repete, 'presencial' tem resposta e o horário ainda pode ser marcado no fim", () => {
  let o = turnoAbertura({ ...SDR_EMPTY_SESSION, mode: "SDR" }, "Tenho loja física e quero vender online");
  assert.match(o.mensagens.at(-1)!, /o que você vende\?$/, "não pergunta de novo se tem loja");
  const ditas = [...o.mensagens];
  const diz = (m: string, msgs: string[] = []) => { o = turno(o.sessao, m, msgs); ditas.push(...o.mensagens); return o.mensagens.join("\n"); };
  assert.match(diz("Sou fabricante", ["Boa! Fábrica ajuda bastante."]), /CNPJ ativo/);
  const fat = diz("Sim", ["1) até 20 mil (ou ainda não vendo)"]);
  assert.match(fat, /^Última: hoje você fatura/, "sem o pedaço solto da lista");
  assert.match(diz("Até 2020 vendia cerca 60mil"), /Qual fica melhor pra você\?/);
  assert.equal(o.sessao.faixa_faturamento, 3);
  assert.match(diz("Tenho loja na galeria", ["Legal!"]), /^Legal!\nE sobre a consultoria: algum desses dois horários dá certo pra você, ou prefere outra data\?$/);
  assert.match(diz("Pode ser presencial"), /é por vídeo[^\n]*\nConsegue dia 28 às 11h ou dia 31 às 15h\?/);
  assert.match(diz("Estou querendo ir pra online", ["Dá pra fazer uma consultoria gratuita: 45 minutos por vídeo."]), /^Qual dia e período/);
  assert.match(diz("Auri plus"), /^O que falta pra gente marcar\?/, "28/12: nunca para de puxar");
  assert.equal(new Set(ditas).size, ditas.length, `repetiu: ${ditas.join(" | ")}`);
  diz("então pode ser dia 31 às 15h");
  assert.equal(o.acao, "pedir_cnpj"); assert.equal(o.sessao.horario_escolhido, SLOTS[1].iso);
});

test("botões do anúncio: a abertura já aproveita o que o lead disse", () => {
  const abre = (m: string) => turnoAbertura({ ...SDR_EMPTY_SESSION, mode: "SDR" }, m);
  assert.equal(abre("Tenho confecção ou atacado").sessao.loja_fisica, "sim");
  assert.equal(abre("Já vendo online e quero crescer").sessao.abertura, "ja_vendo");
  for (const m of ["Tenho confecção ou atacado", "Já vendo online e quero crescer", "Tenho loja física e quero vender online"]) assert.doesNotMatch(abre(m).mensagens.join(" "), /tem loja física/, m);
  assert.equal(abre("bom dia").sessao.abertura, "outra");
});

test("resposta de uma palavra à pergunta da loja vale; ano não é dinheiro; pedaço da lista não sai", () => {
  for (const [m, tipo] of [["Loja", "loja física"], ["Fabricante", "fábrica"], ["só atacado", "atacado"], ["Loja de roupas", "loja física"]]) assert.deepEqual(lerLojaEstoque(m, "loja"), { valor: true, tipo }, m);
  assert.equal(lerLojaEstoque("Loja", "cnpj"), null); assert.equal(lerLojaEstoque("loja online", "loja"), null);
  assert.equal(parseFaturamentoMensal("Até 2020 vendia cerca 60mil"), 60_000);
  assert.equal(parseFaturamentoMensal("até 2020 reais"), 2020);
  assert.equal(lerFaixa("até 20 mil"), 1); assert.equal(lerFaixa("até 20mil"), 1); assert.equal(lerFaixa("uns 20 a 50"), 2);
  assert.deepEqual(limparMensagensDoModelo([{ text: "1) até 20 mil" }, { text: "Legal!" }]), ["Legal!"]);
});

test("os 2 horários ficam em dias seguidos: a tarde cheia de terça e quarta não empurra a oferta para quinta (27/12)", () => {
  const ocupa = (d: number, h: number) => { const i = deBRT(2026, 12, d, h).getTime(); return { start: i, end: i + 45 * 60_000 }; };
  const oferta = (ocupados: Array<{ start: number; end: number }>, agora = AGORA) => gerarSlotsConsultoria({ agora, ocupados }).map((s) => s.label);
  const cheias = [15, 16, 17].flatMap((h) => [ocupa(29, h), ocupa(30, h)]);
  assert.deepEqual(oferta([9, 10].map((h) => ocupa(28, h)).concat(cheias)), ["amanhã (segunda, 28/12) às 11h", "terça (29/12) às 13h"]);
  assert.deepEqual(oferta([9, 10, 11, 13].map((h) => ocupa(28, h)).concat(cheias)), ["amanhã (segunda, 28/12) às 14h", "terça (29/12) às 9h"]);
  assert.deepEqual(oferta([]), ["amanhã (segunda, 28/12) às 9h", "terça (29/12) às 15h"]);
  // terça lotada: aí sim o próximo dia livre
  assert.deepEqual(oferta([9, 10, 11, 13, 14, 15, 16, 17].map((h) => ocupa(29, h)))[1], "quarta (30/12) às 15h");
});

test("devolvido à IA depois de perguntar se podia ser presencial: o follow-up explica o vídeo e oferece os horários, uma vez", () => {
  const s: SDRSession = { ...SDR_EMPTY_SESSION, mode: "SDR", loja_fisica: "sim", tem_loja_fisica: true, cnpj: "tem", faixa_faturamento: 3, faturamento_perguntado: true, status: "qualificado", etapa: "qualificacao", explicar_video: true };
  const p = planoFollowup(s, 1, SLOTS);
  assert.equal(p.texto, "Sobre ser presencial: a consultoria é por vídeo, então você faz daí mesmo, pelo celular, sem precisar se deslocar 🙂\nTenho dia 28 às 11h ou dia 31 às 15h. Qual fica melhor pra você?");
  assert.equal(p.sessao.explicar_video, undefined); assert.equal(p.sessao.ultima_pergunta, "horario");
});

test("27/12: ninguém pede foto dos produtos (roteiro, confirmação, mensagem do grupo e o que o modelo inventar)", () => {
  assert.match(ROTEIRO_JULIA, /PROIBIDO[\s\S]*- Pedir foto, catálogo ou lista de preços dos produtos\./);
  assert.doesNotMatch(ROTEIRO_JULIA, /manda foto|3 produtos/);
  assert.doesNotMatch(textosConfirmacao("terça às 9h").join("\n"), /foto|produtos/i);
  assert.match(textosConfirmacao("terça às 9h").join("\n"), /me passa seu e-mail/);
  assert.doesNotMatch(mensagemDoPedro({ ...SDR_EMPTY_SESSION, nome: "Marcos Teste" }, null, new Date(SLOTS[0].iso)), /foto|produtos|grupo/i);
  assert.deepEqual(limparMensagensDoModelo([{ text: "Me manda umas fotos das suas peças?" }, { text: "Consegue enviar a imagem dos produtos?" }, { text: "Que legal, moda feminina vende bem!" }]), ["Que legal, moda feminina vende bem!"]);
});
