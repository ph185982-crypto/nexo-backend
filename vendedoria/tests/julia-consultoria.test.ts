// Consultoria gratuita (roteiro de 09/12/2026): horários (seg a sex 12h, 13h e 17h; sábado 9h às 13h), as 2 opções
// (a mais próxima + outro dia e outro período), escolha pelo lead, e-mail depois de marcar (convite), lembrete de 1 h
// com o link e o pedido à Central (Meet no Google do dono). Funções puras e cliente HTTP com fetch falso — nada real sai.
import test from "node:test";
import assert from "node:assert/strict";
import {
  deBRT, gerarSlotsConsultoria, horariosLivresConsultoria, horarioAceitavel, periodoConsultoria, DURACAO_CONSULTORIA_MIN,
} from "@/lib/agenda/slots";
import { escolherSlot, extrairEmail } from "@/lib/ai/sdr/julia/sinais";
import { turnoPosPassagem } from "@/lib/ai/sdr/julia/motor";
import * as R from "@/lib/ai/sdr/julia/roteiro";
import { SDR_EMPTY_SESSION, type SDRSession } from "@/lib/ai/sdr/types";
import { consultoriaNaCentral, type PedidoConsultoria } from "@/lib/integracoes/avanteza-central";

const SEM_ENV = { semana: [12, 13, 17], sabado: [9, 10, 11, 12, 13] };
const labels = (agora: Date, ocupados: { start: number; end: number }[] = []) =>
  gerarSlotsConsultoria({ agora, ocupados, horarios: SEM_ENV }).map((s) => s.label);

test("quinta de manhã → 'hoje às 12h' e o próximo em outro dia e outro período (sexta às 17h)", () => {
  // quinta 10/12/2026, 9h em Brasília
  assert.deepEqual(labels(deBRT(2026, 12, 10, 9)), ["hoje às 12h", "amanhã (sexta, 11/12) às 17h"]);
});

test("quinta 12h20 → hoje às 13h ou amanhã às 17h (o exemplo do dono)", () => {
  assert.deepEqual(labels(deBRT(2026, 12, 10, 12, 20)), ["hoje às 13h", "amanhã (sexta, 11/12) às 17h"]);
});

test("quinta 15h → hoje às 17h ou amanhã no almoço", () => {
  assert.deepEqual(labels(deBRT(2026, 12, 10, 15)), ["hoje às 17h", "amanhã (sexta, 11/12) às 12h"]);
});

test("sexta 17h30 → sábado de manhã e segunda (outro período)", () => {
  assert.deepEqual(labels(deBRT(2026, 12, 11, 17, 30)), ["amanhã (sábado, 12/12) às 9h", "segunda (14/12) às 12h"]);
});

test("sábado 13h30 → segunda 12h e terça 17h; domingo não tem horário", () => {
  assert.deepEqual(labels(deBRT(2026, 12, 12, 13, 30)), ["segunda (14/12) às 12h", "terça (15/12) às 17h"]);
  const todos = horariosLivresConsultoria({ agora: deBRT(2026, 12, 12, 13, 30), horarios: SEM_ENV, dias: 7 });
  assert.ok(!todos.some((s) => /domingo/.test(s.label)), "domingo nunca");
});

test("antecedência de 30 min e horários ocupados (Google/outro lead) ficam de fora", () => {
  // quinta 11h40: 12h começa em 20 min (antecedência mínima de 30) → pula para 13h
  assert.equal(labels(deBRT(2026, 12, 10, 11, 40))[0], "hoje às 13h");
  const doze = deBRT(2026, 12, 10, 12).getTime();
  assert.equal(labels(deBRT(2026, 12, 10, 9), [{ start: doze, end: doze + 30 * 60_000 }])[0], "hoje às 13h");
});

test("excluir: na remarcação não oferece o horário atual", () => {
  const agora = deBRT(2026, 12, 10, 9);
  const [a] = gerarSlotsConsultoria({ agora, horarios: SEM_ENV });
  const de_novo = gerarSlotsConsultoria({ agora, horarios: SEM_ENV, excluir: [a.iso] });
  assert.ok(!de_novo.some((s) => s.iso === a.iso));
});

test("períodos, duração e validação aceitam o sábado", () => {
  assert.equal(periodoConsultoria(deBRT(2026, 12, 10, 13)), "almoco");
  assert.equal(periodoConsultoria(deBRT(2026, 12, 10, 17)), "fim_de_tarde");
  assert.equal(periodoConsultoria(deBRT(2026, 12, 12, 10)), "sabado");
  assert.equal(DURACAO_CONSULTORIA_MIN, 45);
  assert.ok(horarioAceitavel(deBRT(2026, 12, 12, 10).toISOString(), deBRT(2026, 12, 10, 9)), "sábado 10h");
  assert.equal(horarioAceitavel(deBRT(2026, 12, 13, 10).toISOString(), deBRT(2026, 12, 10, 9)), null, "domingo não");
});

test("lead escolhe: '13', 'às 17', 'amanhã', 'o primeiro', 'fim da tarde', 'sábado'", () => {
  const agora = deBRT(2026, 12, 10, 12, 20);
  const of = gerarSlotsConsultoria({ agora, horarios: SEM_ENV }).map((s) => s.iso); // hoje 13h, amanhã 17h
  assert.equal(escolherSlot("13", of, agora), of[0]);
  assert.equal(escolherSlot("pode ser às 17", of, agora), of[1]);
  assert.equal(escolherSlot("amanhã", of, agora), of[1]);
  assert.equal(escolherSlot("o primeiro", of, agora), of[0]);
  assert.equal(escolherSlot("Pode ser o primeiro.", of, agora), of[0]);
  assert.equal(escolherSlot("Acho que prefiro o segundo horário", of, agora), of[1]);
  assert.equal(escolherSlot("Quero saber o preço primeiro", of, agora), null);
  assert.equal(escolherSlot("fim da tarde", of, agora), of[1]);
  assert.equal(escolherSlot("13h", of, agora), of[0]);
  const sab = gerarSlotsConsultoria({ agora: deBRT(2026, 12, 11, 17, 30), horarios: SEM_ENV }).map((s) => s.iso);
  assert.equal(escolherSlot("sábado", sab, deBRT(2026, 12, 11, 17, 30)), sab[0]);
  assert.equal(escolherSlot("de manhã", sab, deBRT(2026, 12, 11, 17, 30)), sab[0]);
});

test("e-mail depois de marcar → convite (uma vez); sem consultoria marcada, ignora", () => {
  assert.equal(extrairEmail("meu email é Ana.Silva@Loja.com.br."), "ana.silva@loja.com.br");
  assert.equal(extrairEmail("sem email"), null);
  const s: SDRSession = { ...SDR_EMPTY_SESSION, status: "handoff_enviado", etapa: "ligacao_marcada", reuniao_evento_id: "ev1" };
  const o = turnoPosPassagem({ sessao: s, mensagem: "ana@loja.com", slotsLivres: [] });
  assert.equal(o.acao, "convite_email");
  assert.equal(o.email, "ana@loja.com");
  assert.equal(o.sessao.email_convite, "ana@loja.com");
  assert.equal(turnoPosPassagem({ sessao: o.sessao, mensagem: "ana@loja.com", slotsLivres: [] }).acao, "silencio", "mesmo e-mail de novo: silêncio");
  assert.equal(turnoPosPassagem({ sessao: { ...s, reuniao_evento_id: undefined }, mensagem: "ana@loja.com", slotsLivres: [] }).acao, "silencio");
});

test("textos: confirmação com link, grupo de diagnóstico, produtos + e-mail; lembrete com link; nunca 'reunião de vendas'", () => {
  const meet = "https://meet.google.com/abc-defg-hij";
  const c = R.textosConfirmacao("hoje às 13h", meet);
  assert.equal(c.length, 3, "no máximo 3 balões (o vídeo vai com legenda)");
  assert.match(c[0], /^Fechado: hoje às 13h, consultoria por vídeo 🎥\nLink pra entrar: https:\/\/meet\.google\.com\/abc-defg-hij$/);
  assert.match(c[1], /Quem vai te atender é o Pedro, fundador da Avanteza\. Ele vai falar com você por aqui mesmo/);
  assert.match(c[2], /e-mail/);
  assert.match(R.textosConfirmacao("hoje às 13h", null)[0], /O link da chamada chega aqui 1 h antes/);
  assert.equal(R.textoLembreteConsultoria("Ana", "13h", meet), `Oi, Ana! Daqui a 1 h, às 13h, é a nossa consultoria por vídeo 🎥\nLink pra entrar: ${meet}`);
  assert.match(R.textosQualificado("Ana", "hoje às 13h", "amanhã às 17h")[1], /^Tenho hoje às 13h ou amanhã às 17h\. Qual fica melhor pra você\?$/);
  assert.match(R.ROTEIRO_JULIA, /CONSULTORIA GRATUITA de 45 minutos/);
  assert.doesNotMatch(R.ROTEIRO_JULIA, /grupo de diagnóstico/);
  for (const t of [...c, ...R.textosQualificado("Ana", "a", "b"), R.textoLembreteConsultoria(null, "13h", null)]) {
    assert.ok(!/reuni[aã]o de vendas|te liga do/i.test(t), t);
    assert.ok(!R.PROIBIDO.test(t), t);
  }
});

test("Central: pedido da consultoria (Meet) com a chave; falha ou link estranho → null/sem link; sem chave não chama", async () => {
  const pedido: PedidoConsultoria = {
    ligacao_id: "ev1", lead_id: "l1", inicio: "2026-12-10T16:00:00.000Z", fim: "2026-12-10T16:45:00.000Z",
    nome: "Ana", empresa: "Loja da Ana", telefone: "+5562999999999", faturamento: null, card: "/comercial/funil?lead=l1", convidado: "ana@loja.com",
  };
  const chamadas: Array<{ url: string; init: RequestInit }> = [];
  const ok = (corpo: unknown, status = 200) => (async (url: string, init: RequestInit) => { chamadas.push({ url, init }); return new Response(JSON.stringify(corpo), { status }); }) as unknown as typeof fetch;
  const r = await consultoriaNaCentral(pedido, { baseUrl: "https://central.teste", chave: "k-teste", fetchImpl: ok({ google_evento_id: "g1", meet: "https://meet.google.com/abc-defg-hij" }) });
  assert.deepEqual(r, { google_evento_id: "g1", meet: "https://meet.google.com/abc-defg-hij" });
  assert.equal(chamadas[0].url, "https://central.teste/api/agenda/ligacoes");
  assert.equal((chamadas[0].init.headers as Record<string, string>).Authorization, "Bearer k-teste");
  const corpo = JSON.parse(String(chamadas[0].init.body));
  assert.equal(corpo.tipo, "consultoria");
  assert.equal(corpo.convidado, "ana@loja.com");
  assert.equal((await consultoriaNaCentral(pedido, { chave: "k", fetchImpl: ok({ google_evento_id: "g1", meet: "https://evil.example/x" }) }))?.meet, null);
  assert.equal(await consultoriaNaCentral(pedido, { chave: "k", fetchImpl: ok({ error: "x" }, 409) }), null);
  assert.equal(await consultoriaNaCentral(pedido, { chave: "k", fetchImpl: (async () => { throw new Error("rede"); }) as unknown as typeof fetch }), null);
  const antes = chamadas.length;
  assert.equal(await consultoriaNaCentral(pedido, { chave: null, fetchImpl: ok({}) }), null);
  assert.equal(chamadas.length, antes, "sem chave não chama");
});

test("agenda aberta até 04/01/2027: 9h–12h e 13h–18h; sem 01/01 nem domingo; depois voltam os horários normais", () => {
  const agora = deBRT(2026, 12, 26, 18);
  const porDia = new Map<string, number[]>();
  for (const s of horariosLivresConsultoria({ agora, dias: 12 })) {
    const b = new Date(s.inicio.getTime() - 3 * 3_600_000);
    const k = b.toISOString().slice(0, 10);
    porDia.set(k, [...(porDia.get(k) ?? []), b.getUTCHours()]);
  }
  const cheio = [9, 10, 11, 13, 14, 15, 16, 17];
  for (const d of ["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-04"]) assert.deepEqual(porDia.get(d), cheio, d);
  assert.deepEqual(porDia.get("2027-01-02"), [9, 10, 11, 13], "sábado");
  for (const d of ["2026-12-27", "2027-01-01", "2027-01-03"]) assert.equal(porDia.get(d), undefined, d);
  assert.deepEqual(porDia.get("2027-01-05"), [12, 13, 17], "volta ao normal");
  assert.deepEqual(gerarSlotsConsultoria({ agora }).map((s) => s.label), ["segunda (28/12) às 9h", "terça (29/12) às 15h"]);
  const terca17 = deBRT(2026, 12, 29, 17).getTime(); // já ocupado por outro lead
  assert.ok(!horariosLivresConsultoria({ agora, ocupados: [{ start: terca17, end: terca17 + 45 * 60_000 }] }).some((s) => s.inicio.getTime() === terca17));
});

test("escolha com horário de manhã: 'amanhã' não é 'de manhã' e '2 da tarde' não é a 2ª opção", () => {
  const agora = deBRT(2026, 12, 28, 8);
  const of = gerarSlotsConsultoria({ agora }).map((s) => s.iso); // hoje 9h, amanhã 15h
  assert.equal(escolherSlot("amanhã", of, agora), of[1]);
  assert.equal(escolherSlot("amanhã à tarde", of, agora), of[1]);
  assert.equal(escolherSlot("de manhã", of, agora), of[0]);
  assert.equal(escolherSlot("à tarde", of, agora), of[1]);
  assert.equal(escolherSlot("boa tarde, pode ser hoje", of, agora), of[0]);
  assert.equal(escolherSlot("3 da tarde", of, agora), of[1]);
  assert.equal(escolherSlot("2 da tarde", of, agora), null);
  assert.equal(escolherSlot("2", of, agora), of[1]);
});
