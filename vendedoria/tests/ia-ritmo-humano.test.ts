// 28/12/2026: a IA reage com emoji a algumas mensagens, aparece "digitando…" e escreve num tempo de gente. Também: quem
// faz uma pergunta na hora do faturamento recebe a resposta. Tudo simulado; nada é enviado.
import test from "node:test";
import assert from "node:assert/strict";
import { comReacao, escolherReacao, ritmo, tempoDeEscrita } from "@/lib/ai/sdr/julia/reacao";
import { turnoJulia } from "@/lib/ai/sdr/julia/motor";
import { mostrarDigitando, sendWhatsAppReaction } from "@/lib/whatsapp/send";
import { gerarSlotsLigacao, deBRT } from "@/lib/agenda/slots";
import { SDR_EMPTY_SESSION, type SDRSession } from "@/lib/ai/sdr/types";

const base: SDRSession = { ...SDR_EMPTY_SESSION };

test("reação: sugestão do modelo só com emoji da lista, no máximo 1 a cada 5 mensagens e sem repetir", () => {
  assert.equal(escolherReacao({ mensagem: "Tenho loja há 10 anos", sugestao: "👏", sessao: base }), "👏");
  assert.equal(escolherReacao({ mensagem: "Amo o que faço", sugestao: "❤", sessao: base }), "❤️", "com ou sem o seletor");
  for (const ruim of ["💩", "", undefined, 3, "👍👍", "legal"]) assert.equal(escolherReacao({ mensagem: "Tenho loja", sugestao: ruim, sessao: base }), null);
  let s = comReacao(base, "👏");
  const saiu: Array<string | null> = [];
  for (let i = 0; i < 6; i++) { const e = escolherReacao({ mensagem: "Tenho loja", sugestao: "🔥", sessao: s }); saiu.push(e); s = comReacao(s, e); }
  assert.deepEqual(saiu, [null, null, null, null, "🔥", null]);
  assert.equal(escolherReacao({ mensagem: "Tenho loja", sugestao: "🔥", sessao: { ultima_reacao: "🔥", msgs_desde_reacao: 5 } }), null);
});

test("reação: marcos sempre; agradecimento ganha coração; notícia ruim, dúvida de golpe e áudio não ouvido, nunca", () => {
  const logo = { ultima_reacao: "👍", msgs_desde_reacao: 0 };
  assert.equal(escolherReacao({ mensagem: "pode ser às 9h", marco: "horario", sessao: logo }), "🎉");
  assert.equal(escolherReacao({ mensagem: "11222333000181", marco: "recebido", sessao: logo }), "👍");
  assert.equal(escolherReacao({ mensagem: "Muito obrigada!", sessao: base }), "❤️");
  for (const m of ["Perdi minha loja na enchente", "isso é golpe?", "Tô com muita dificuldade", "não quero mais", "você é robô?", "[Reação a mensagem]", "[Áudio recebido — transcrição indisponível]"]) {
    assert.equal(escolherReacao({ mensagem: m, sugestao: "🔥", sessao: base }), null, m);
  }
});

test("tempo de escrita cresce com o texto, entre 1,5 s e 5 s", () => {
  assert.equal(tempoDeEscrita("Boa!"), 1500);
  assert.equal(tempoDeEscrita("x".repeat(80)), 3200);
  assert.equal(tempoDeEscrita("x".repeat(400)), 5000);
  const antes = process.env.SDR_RITMO;
  process.env.SDR_RITMO = "abc"; assert.equal(ritmo(), 1);
  process.env.SDR_RITMO = "0"; assert.equal(ritmo(), 0);
  if (antes === undefined) delete process.env.SDR_RITMO; else process.env.SDR_RITMO = antes;
});

test("formato oficial da Meta para digitando e reação; recusa não derruba a conversa", async () => {
  const original = globalThis.fetch;
  const corpos: unknown[] = [];
  let ok = true;
  globalThis.fetch = (async (_u: string, i?: RequestInit) => { corpos.push(JSON.parse(String(i?.body))); return new Response("{}", { status: ok ? 200 : 400 }); }) as typeof fetch;
  try {
    await mostrarDigitando("P1", "wamid.A", "fake");
    assert.equal(await sendWhatsAppReaction("P1", "5562900001111", "wamid.A", "❤️", "fake"), true);
    assert.deepEqual(corpos, [
      { messaging_product: "whatsapp", status: "read", message_id: "wamid.A", typing_indicator: { type: "text" } },
      { messaging_product: "whatsapp", recipient_type: "individual", to: "5562900001111", type: "reaction", reaction: { message_id: "wamid.A", emoji: "❤️" } },
    ]);
    ok = false;
    await mostrarDigitando("P1", "wamid.A", "fake");
    assert.equal(await sendWhatsAppReaction("P1", "5562900001111", "wamid.A", "❤️", "fake"), false);
  } finally { globalThis.fetch = original; }
});

test("perguntou outra coisa na hora do faturamento: responde, volta ao faturamento uma vez e depois segue", () => {
  const agora = deBRT(2026, 12, 28, 9);
  const slots = gerarSlotsLigacao({ agora, horarios: [[12, 15], [18, 30]] });
  const s: SDRSession = { ...base, abertura: "outra", loja_fisica: "sim", cnpj: "tem", faturamento_perguntado: true, ultima_pergunta: "faturamento", status: "em_qualificacao" };
  const llm = { messages: ["A gente fica em Goiânia, e o atendimento é por vídeo 🙂", "Voltando à última: hoje você fatura mais ou menos quanto por mês? Pode responder com o número:"].map((text) => ({ text, delay: 0 })), action: "continue" as const };
  const a = turnoJulia({ sessao: s, mensagem: "Vc e de onde", llm, slotsLivres: slots, agora });
  assert.equal(a.acao, "perguntar"); assert.equal(a.sessao.ultima_pergunta, "faturamento");
  assert.equal(a.mensagens.length, 2); assert.match(a.mensagens[0], /Goiânia/); assert.match(a.mensagens[1], /quanto por mês\?/);
  assert.equal(turnoJulia({ sessao: a.sessao, mensagem: "2", llm: null, slotsLivres: slots, agora }).sessao.faixa_faturamento, 2);
  const b = turnoJulia({ sessao: a.sessao, mensagem: "vc atende aqui?", llm, slotsLivres: slots, agora });
  assert.equal(b.acao, "oferecer_horarios", "não insiste de novo"); assert.match(b.mensagens[0], /Goiânia/, "a resposta não é cortada");
});
