// Funil v2 (10/12/2026): regras puras da tela nova — colunas, próxima ação, ordem dos cartões, barra do funil e custos.
import test from "node:test";
import assert from "node:assert/strict";
import {
  COLUNAS_V2, barraDoFunil, colunaDaEtapaV2, custosDoFunil, diasDeCalendario, haQuanto, ordenarCartoes, proximaAcao,
  quandoMarcado, resolverPeriodo, semResposta, tentativaDe, type LeadDaCoorte, type SinaisLead,
} from "@/lib/crm/funil-v2";
import { FUNIS_V2, VISTAS_V2, achadosFora, digitosDaBusca, ehVistaV2, variantesTelefone } from "@/lib/crm/funil-v2";
import { VALOR_PLANO_INICIAL, reaisInteiros, valorDaOportunidade } from "@/lib/comercial/valor";
import { CHAVES_FUNIL, ETAPAS_FUNIL } from "@/lib/crm/funil-unico";

// Quinta, 10/12/2026, 15:00 em Brasília.
const AGORA = new Date("2026-12-10T18:00:00Z");
const h = (n: number) => new Date(AGORA.getTime() + n * 3_600_000);
const base: SinaisLead = { etapa: "leads", etapaDesdeEm: h(-0.1), reuniaoEm: null, ultimaDoLead: null, ultimaNossa: null, followupEm: null, humano: false, icpQualificado: false, motivo: null };

test("colunas: cada etapa do funil único cai em exatamente uma coluna; tentativas juntas", () => {
  for (const e of CHAVES_FUNIL) assert.equal(COLUNAS_V2.filter((c) => c.etapas.includes(e)).length, 1, e);
  assert.deepEqual(COLUNAS_V2.map((c) => c.nome), ["Novos", "Em follow-up", "Qualificação", "Consultoria", "Proposta", "Contrato", "Ganho", "Perdido"]);
  assert.equal(colunaDaEtapaV2("tentativa2"), "followup");
  assert.equal(tentativaDe("tentativa3"), 3);
  assert.equal(tentativaDe("qualificacao"), null);
  for (const c of COLUNAS_V2) assert.ok(c.etapas.includes(c.destino), `${c.chave} solta numa etapa dela`);
  assert.equal(ETAPAS_FUNIL.find((e) => e.chave === "reuniao")!.nome, "Consultoria");
});

test("datas em português, horário de Brasília", () => {
  assert.equal(quandoMarcado(new Date("2026-12-10T16:00:00Z"), AGORA), "hoje às 13h");
  assert.equal(quandoMarcado(new Date("2026-12-11T20:00:00Z"), AGORA), "amanhã às 17h");
  assert.equal(quandoMarcado(new Date("2026-12-09T15:00:00Z"), AGORA), "ontem às 12h");
  assert.equal(quandoMarcado(new Date("2026-12-12T12:00:00Z"), AGORA), "sáb 12/12 às 9h");
  assert.equal(quandoMarcado(new Date("2026-12-10T16:30:00Z"), AGORA), "hoje às 13h30");
  // 23h de quinta em Brasília ainda é "hoje" (02:00 UTC de sexta).
  assert.equal(diasDeCalendario(new Date("2026-12-11T02:00:00Z"), AGORA), 0);
  assert.equal(haQuanto(h(-0.01), AGORA), "agora");
  assert.equal(haQuanto(h(-0.5), AGORA), "há 30 min");
  assert.equal(haQuanto(h(-5), AGORA), "há 5 h");
  assert.equal(haQuanto(h(-49), AGORA), "há 2 dias");
});

test("próxima ação: mensagem do lead sem resposta é a primeira coisa (parado, sua)", () => {
  const a = proximaAcao({ ...base, etapa: "qualificacao", ultimaDoLead: h(-2), ultimaNossa: h(-3) }, AGORA);
  assert.equal(a.tom, "parado");
  assert.equal(a.quem, "VOCE");
  assert.match(a.texto, /há 2 h e a IA não respondeu/);
  assert.ok(semResposta({ ultimaDoLead: h(-1), ultimaNossa: null }, AGORA));
  assert.ok(!semResposta({ ultimaDoLead: h(-0.1), ultimaNossa: null }, AGORA), "dá 15 min para a IA");
  assert.ok(!semResposta({ ultimaDoLead: h(-2), ultimaNossa: h(-1) }, AGORA));
  assert.match(proximaAcao({ ...base, etapa: "qualificacao", humano: true, ultimaDoLead: h(-1) }, AGORA).texto, /Você assumiu/);
});

test("próxima ação: novos, follow-up e qualificação", () => {
  assert.equal(proximaAcao(base, AGORA).quem, "IA");
  const esquecido = proximaAcao({ ...base, etapaDesdeEm: h(-24 * 35) }, AGORA);
  assert.equal(esquecido.tom, "parado");
  assert.match(esquecido.texto, /ninguém respondeu/);
  assert.match(proximaAcao({ ...base, etapa: "tentativa1", ultimaNossa: h(-3), followupEm: new Date("2026-12-11T13:00:00Z") }, AGORA).texto, /IA manda o 1º follow-up amanhã às 10h/);
  assert.match(proximaAcao({ ...base, etapa: "tentativa3", ultimaNossa: h(-3), followupEm: h(20) }, AGORA).texto, /vai para Perdido amanhã/);
  assert.equal(proximaAcao({ ...base, etapa: "tentativa2", ultimaNossa: h(-30), followupEm: h(-5) }, AGORA).tom, "atencao");
  assert.equal(proximaAcao({ ...base, etapa: "qualificacao", etapaDesdeEm: h(-2), ultimaNossa: h(-2) }, AGORA).tom, "neutro");
  assert.equal(proximaAcao({ ...base, etapa: "qualificacao", etapaDesdeEm: h(-24 * 4), ultimaNossa: h(-24 * 4) }, AGORA).tom, "atencao");
  const parado = proximaAcao({ ...base, etapa: "qualificacao", etapaDesdeEm: h(-24 * 20), ultimaNossa: h(-24 * 20) }, AGORA);
  assert.equal(parado.tom, "parado");
  assert.match(parado.texto, /Parado há 20 dias/);
});

test("próxima ação: consultoria (hoje, agora, depois — pede o resultado)", () => {
  const c = { ...base, etapa: "reuniao" as const, ultimaNossa: h(-5) };
  const hoje = proximaAcao({ ...c, reuniaoEm: h(2) }, AGORA);
  assert.equal(hoje.tom, "quente");
  assert.equal(hoje.texto, "Consultoria hoje às 17h");
  assert.equal(proximaAcao({ ...c, reuniaoEm: h(26) }, AGORA).tom, "ok");
  assert.match(proximaAcao({ ...c, reuniaoEm: h(-0.3) }, AGORA).texto, /acontecendo agora/);
  const depois = proximaAcao({ ...c, reuniaoEm: h(-1) }, AGORA);
  assert.equal(depois.tom, "parado");
  assert.match(depois.texto, /Registre o resultado/);
  assert.equal(proximaAcao({ ...c, reuniaoEm: null }, AGORA).texto, "Marcar a consultoria");
});

test("próxima ação: proposta, contrato, ganho e perdido", () => {
  assert.equal(proximaAcao({ ...base, etapa: "proposta", etapaDesdeEm: h(-24 * 8) }, AGORA).tom, "parado");
  assert.equal(proximaAcao({ ...base, etapa: "contrato", etapaDesdeEm: h(-24 * 3) }, AGORA).tom, "atencao");
  assert.equal(proximaAcao({ ...base, etapa: "proposta", etapaDesdeEm: h(-1) }, AGORA).texto, "Proposta enviada hoje");
  assert.equal(proximaAcao({ ...base, etapa: "ganho" }, AGORA).quem, "FIM");
  assert.equal(proximaAcao({ ...base, etapa: "perdido", motivo: "Preço" }, AGORA).texto, "Perdido: Preço");
});

test("ordem dos cartões: parado primeiro, depois hoje, consultoria mais próxima antes", () => {
  const c = (id: string, tom: "parado" | "quente" | "ok" | "neutro", reuniaoEm: string | null, desde: string) => ({ id, acao: { texto: "", curto: "", tom, quem: "VOCE" as const, urgente: false }, reuniaoEm, etapaDesdeEm: desde });
  const r = ordenarCartoes([
    c("ok-depois", "ok", "2026-12-12T12:00:00Z", "2026-12-01T00:00:00Z"),
    c("neutro", "neutro", null, "2026-12-10T00:00:00Z"),
    c("ok-antes", "ok", "2026-12-11T12:00:00Z", "2026-12-01T00:00:00Z"),
    c("parado", "parado", null, "2026-11-01T00:00:00Z"),
    c("quente", "quente", "2026-12-10T20:00:00Z", "2026-12-01T00:00:00Z"),
  ]);
  assert.deepEqual(r.map((x) => x.id), ["parado", "quente", "ok-antes", "ok-depois", "neutro"]);
});

test("barra do funil: coorte, taxas, consultoria feita e custos", () => {
  const l = (o: Partial<LeadDaCoorte>): LeadDaCoorte => ({ etapa: "leads", historico: [], chegouEm: h(-100), respondeu: false, icpQualificado: false, reuniaoEm: null, motivo: null, valorContrato: null, ...o });
  const leads = [
    l({}), // só chegou
    l({ etapa: "tentativa2" }), // não respondeu
    l({ etapa: "qualificacao", respondeu: true }),
    l({ etapa: "perdido", respondeu: true, historico: [{ name: "Em qualificação", type: "CUSTOM" }], motivo: "Fora do perfil (ICP)" }),
    // marcou e não compareceu → não conta como feita
    l({ etapa: "perdido", respondeu: true, icpQualificado: true, reuniaoEm: h(-30), motivo: "Não compareceu", historico: [{ name: "Ligação marcada", type: "ESCALATED", em: h(-90) }] }),
    // consultoria passada, ainda em Consultoria → feita
    l({ etapa: "reuniao", respondeu: true, icpQualificado: true, reuniaoEm: h(-5), historico: [{ name: "Ligação marcada", type: "ESCALATED", em: h(-80) }] }),
    // ganho
    l({ etapa: "ganho", respondeu: true, icpQualificado: true, reuniaoEm: h(-60), valorContrato: 2500, historico: [{ name: "Ligação marcada", type: "ESCALATED", em: h(-70) }, { name: "Proposta", type: "PROPOSTA" }] }),
    // marcada no futuro
    l({ etapa: "reuniao", respondeu: true, icpQualificado: true, reuniaoEm: h(20), historico: [{ name: "Reunião Agendada", type: "REUNIAO_AGENDADA", em: h(-60) }] }),
  ];
  const b = barraDoFunil(leads, AGORA);
  const v = Object.fromEntries(b.etapas.map((e) => [e.chave, e.valor]));
  assert.deepEqual(v, { leads: 8, responderam: 6, qualificados: 4, marcadas: 4, feitas: 2, propostas: 1, ganhos: 1 });
  assert.equal(b.etapas[1].taxa, 75);
  assert.equal(b.etapas[3].doTotal, 50);
  assert.equal(b.etapas[0].taxa, null);
  assert.equal(b.receita, 2500);
  assert.equal(b.perdidos, 2);
  // horas até marcar: (100-90) + (100-80) + (100-70) + (100-60) = 10,20,30,40 → 25
  assert.equal(b.horasAteMarcar, 25);
  const c = custosDoFunil(400, b);
  assert.deepEqual(c, { porLead: 50, porQualificado: 100, porConsultoria: 100, porGanho: 400 });
  assert.deepEqual(custosDoFunil(null, b), { porLead: null, porQualificado: null, porConsultoria: null, porGanho: null });
  assert.equal(barraDoFunil([], AGORA).etapas[1].taxa, null, "sem divisão por zero");
});

test("período: 7/30/90 dias a partir da meia-noite de Brasília, mês corrente e tudo", () => {
  const p7 = resolverPeriodo("7", AGORA);
  assert.equal(p7.deDia, "2026-12-04");
  assert.equal(p7.de!.toISOString(), "2026-12-04T03:00:00.000Z");
  assert.equal(p7.ateDia, "2026-12-10");
  assert.equal(resolverPeriodo("mes", AGORA).deDia, "2026-12-01");
  assert.equal(resolverPeriodo("tudo", AGORA).de, null);
  assert.equal(resolverPeriodo("lixo", AGORA).id, "30");
});

test("dois funis: toda coluna aparece numa vista e nenhuma nas duas; Perdido é só filtro", () => {
  const nos = [...FUNIS_V2.qualificacao.colunas, ...FUNIS_V2.vendas.colunas];
  assert.equal(new Set(nos).size, nos.length);
  assert.deepEqual(new Set([...nos, ...VISTAS_V2.perdidos.colunas]), new Set(COLUNAS_V2.map((c) => c.chave)));
  assert.ok(!nos.includes("perdido"));
  assert.ok(ehVistaV2("vendas") && ehVistaV2("perdidos") && !ehVistaV2("toString") && !ehVistaV2(null));
});

test("busca que cai no outro funil avisa onde achou", () => {
  assert.deepEqual(achadosFora("qualificacao", { leads: 0, reuniao: 1, ganho: 1, perdido: 3 }), [{ vista: "vendas", total: 2 }, { vista: "perdidos", total: 3 }]);
  assert.deepEqual(achadosFora("ganhos", { ganho: 2 }), [], "o que já está na tela não conta como achado fora");
  assert.deepEqual(achadosFora("vendas", { reuniao: 5 }), []);
});

test("busca por número: telefone e CNPJ com ou sem máscara; nome com número não vira telefone", () => {
  assert.equal(digitosDaBusca("(62) 99999-0001"), "62999990001");
  assert.equal(digitosDaBusca("11.222.333/0001-81"), "11222333000181");
  assert.equal(digitosDaBusca("Loja 2024"), null);
  assert.equal(digitosDaBusca("123"), null);
  assert.ok(variantesTelefone("62999990001").includes("6299990001"), "sem o nono dígito");
  assert.ok(variantesTelefone("6299990001").includes("62999990001"), "com o nono dígito");
  assert.ok(variantesTelefone("5562999990001").includes("6299990001"), "com o 55");
});

test("valor da oportunidade: confirmado no ganho > oportunidade > plano inicial de R$ 1.897", () => {
  assert.equal(VALOR_PLANO_INICIAL, 1897);
  assert.deepEqual(valorDaOportunidade({}), { valor: 1897, padrao: true });
  assert.deepEqual(valorDaOportunidade({ fechado: 0, oportunidade: 0 }), { valor: 1897, padrao: true });
  assert.deepEqual(valorDaOportunidade({ oportunidade: 900 }), { valor: 900, padrao: false });
  assert.deepEqual(valorDaOportunidade({ fechado: 2500, oportunidade: 900 }), { valor: 2500, padrao: false });
  assert.equal(reaisInteiros(1897), "R$ 1.897");
  assert.equal(reaisInteiros(1897.5), "R$ 1.897,50");
});

test("situação do cartão cabe em uma linha curta", () => {
  const casos = [
    { ...base }, { ...base, etapaDesdeEm: h(-24 * 58) }, { ...base, etapa: "qualificacao" as const, ultimaDoLead: h(-24 * 58) },
    { ...base, etapa: "qualificacao" as const, etapaDesdeEm: h(-24 * 19), ultimaNossa: h(-24 * 19) }, { ...base, etapa: "tentativa2" as const, followupEm: h(20) },
    { ...base, etapa: "reuniao" as const, reuniaoEm: h(-30) }, { ...base, etapa: "contrato" as const, etapaDesdeEm: h(-24 * 9) }, { ...base, etapa: "ganho" as const }, { ...base, etapa: "perdido" as const },
  ];
  for (const c of casos) { const a = proximaAcao(c, AGORA); assert.ok(a.curto.length > 0 && a.curto.length <= 46, `${a.curto} (${a.curto.length})`); }
});
