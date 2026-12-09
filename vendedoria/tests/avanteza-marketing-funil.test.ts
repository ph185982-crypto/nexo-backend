// Endpoint /api/integracoes/avanteza/marketing-funil: autenticação (mesma chave das métricas), lista pública do
// middleware, regra pura do funil por anúncio e dia, e a leitura no banco (só agregados, nada pessoal).
import test from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";

const temBanco = Boolean(process.env.DATABASE_URL);

test("middleware: a rota do funil de marketing é pública (ela mesma confere a chave) e não vaza para vizinhas", async () => {
  const { rotaPublica } = await import("@/lib/auth/rotas-publicas");
  assert.equal(rotaPublica("/api/integracoes/avanteza/marketing-funil"), true);
  assert.equal(rotaPublica("/api/integracoes/avanteza/marketing-funilx"), false);
  assert.equal(rotaPublica("/api/integracoes/avanteza/marketing"), false);
});

function req(qs: string, auth?: string) {
  return new NextRequest(`http://localhost/api/integracoes/avanteza/marketing-funil${qs}`, { headers: auth ? { authorization: auth } : {} });
}

test("rota: 503 sem AVANTEZA_METRICS_KEY, 401 sem chave ou com chave errada, 400 com período inválido", async () => {
  const { GET } = await import("@/app/api/integracoes/avanteza/marketing-funil/route");
  const antes = process.env.AVANTEZA_METRICS_KEY;
  try {
    delete process.env.AVANTEZA_METRICS_KEY;
    assert.equal((await GET(req("?from=2026-01-01&to=2026-01-02", "Bearer qualquer"))).status, 503);
    process.env.AVANTEZA_METRICS_KEY = "chave-de-teste-nao-real";
    const r401 = await GET(req("?from=2026-01-01&to=2026-01-02", "Bearer errada"));
    assert.equal(r401.status, 401);
    assert.equal(r401.headers.get("cache-control"), "no-store");
    assert.equal((await GET(req("?from=2026-01-01&to=2026-01-02"))).status, 401);
    assert.equal((await GET(req("?from=2026-01-05&to=2026-01-01", "Bearer chave-de-teste-nao-real"))).status, 400);
  } finally {
    if (antes === undefined) delete process.env.AVANTEZA_METRICS_KEY; else process.env.AVANTEZA_METRICS_KEY = antes;
  }
});

test("regra pura: coorte por anúncio e dia (Brasília), etapa máxima alcançada, ganhos com receita e perdidos por motivo", async () => {
  const { agregarFunil } = await import("@/lib/integracoes/avanteza-marketing-funil");
  const col = (name: string, type: string) => ({ name, type });
  const base = { icpStatus: null, reuniaoEm: null, valorContrato: null, motivo: null, adHeadline: null, historico: [] as Array<{ toName: string; toType: string }> };
  const { linhas, titulos } = agregarFunil([
    // anúncio A, dia 02/03: só chegou
    { ...base, adSourceId: "A", chegouEm: new Date("2031-03-02T15:00:00Z"), colunaAtual: col("Novos", "TRIAGE"), adHeadline: "Loja física com estoque?" },
    // anúncio A, dia 02/03: respondeu e foi qualificado pela IA
    { ...base, adSourceId: "A", chegouEm: new Date("2031-03-02T16:00:00Z"), colunaAtual: col("Qualificados", "QUALIFICADO"), icpStatus: "QUALIFICADO" },
    // anúncio A, 23h de Brasília do dia 02/03 (02h UTC do dia 03): ganho com contrato
    { ...base, adSourceId: "A", chegouEm: new Date("2031-03-03T02:00:00Z"), colunaAtual: col("Ganho", "GANHO"), valorContrato: 2500, historico: [{ toName: "Reunião", toType: "REUNIAO_AGENDADA" }] },
    // anúncio A, dia 02/03: foi à reunião e hoje está perdido (conta reunião, qualificado e perdido)
    { ...base, adSourceId: "A", chegouEm: new Date("2031-03-02T18:00:00Z"), colunaAtual: col("Perdido", "LOST"), motivo: "Sem orçamento", historico: [{ toName: "Reunião", toType: "REUNIAO_AGENDADA" }] },
    // anúncio B, dia 03/03: fora do ICP (respondeu, não qualificou) e perdido sem motivo
    { ...base, adSourceId: "B", chegouEm: new Date("2031-03-03T15:00:00Z"), colunaAtual: col("Fora do ICP", "CUSTOM"), icpStatus: "FORA" },
    // sem anúncio: ignorado
    { ...base, adSourceId: "  ", chegouEm: new Date("2031-03-03T15:00:00Z"), colunaAtual: col("Novos", "TRIAGE") },
  ]);
  assert.equal(linhas.length, 2);
  const a = linhas.find((l) => l.adId === "A")!;
  assert.deepEqual(
    { dia: a.dia, leads: a.leads, responderam: a.responderam, qualificados: a.qualificados, reunioes: a.reunioes, ganhos: a.ganhos, receita: a.receita, perdidos: a.perdidos },
    { dia: "2031-03-02", leads: 4, responderam: 3, qualificados: 3, reunioes: 2, ganhos: 1, receita: 2500, perdidos: 1 },
  );
  assert.deepEqual(a.perdidosPorMotivo, { "Sem orçamento": 1 });
  const b = linhas.find((l) => l.adId === "B")!;
  assert.deepEqual({ dia: b.dia, leads: b.leads, responderam: b.responderam, qualificados: b.qualificados, perdidos: b.perdidos }, { dia: "2031-03-03", leads: 1, responderam: 1, qualificados: 0, perdidos: 1 });
  assert.deepEqual(b.perdidosPorMotivo, { "Sem motivo": 1 });
  assert.deepEqual(titulos, { A: "Loja física com estoque?" });
});

test("banco: lê só leads de anúncio do período, agrega e não devolve nada pessoal", { skip: !temBanco }, async () => {
  const { prisma } = await import("@/lib/prisma/client");
  const { GET } = await import("@/app/api/integracoes/avanteza/marketing-funil/route");
  const marca = `mf${Date.now()}${Math.floor(Math.random() * 1e4)}`;
  const NOME_SECRETO = `Fulana-${marca}`;
  const FONE = `5562${Math.floor(10000000 + Math.random() * 89999999)}`;
  const org = await prisma.whatsappBusinessOrganization.create({ data: { name: marca, documentId: "1", documentType: "CNPJ" } });
  const mkCol = (name: string, type: string, order: number) => prisma.kanbanColumn.create({ data: { name, type, order, color: "#000", organizationId: org.id } });
  const novos = await mkCol("Novos", "TRIAGE", 0);
  const ganho = await mkCol("Ganho", "GANHO", 1);
  const motivo = await prisma.motivoEncerramento.create({ data: { organizationId: org.id, tipo: "PERDA", nome: "Sem interesse" } });
  const perdido = await mkCol("Perdido", "LOST", 2);
  const ids: string[] = [];
  const lead = async (when: string, col: { id: string }, extra: Record<string, unknown> = {}) => {
    const l = await prisma.lead.create({ data: { phoneNumber: FONE, profileName: NOME_SECRETO, leadOrigin: "INBOUND", organizationId: org.id, kanbanColumnId: col.id, createdAt: new Date(when), ...extra } });
    ids.push(l.id);
  };
  const antesOrg = process.env.AVANTEZA_METRICS_ORG_ID;
  const antesKey = process.env.AVANTEZA_METRICS_KEY;
  try {
    await lead("2031-04-02T15:00:00Z", novos, { adSourceId: `ad-${marca}`, adHeadline: "Título do anúncio" });
    await lead("2031-04-02T16:00:00Z", ganho, { adSourceId: `ad-${marca}`, valorContrato: 1800, icpStatus: "QUALIFICADO", reuniaoEm: new Date("2031-04-03T15:00:00Z") });
    await lead("2031-04-03T15:00:00Z", perdido, { adSourceId: `ad-${marca}`, motivoEncerramentoId: motivo.id });
    await lead("2031-04-03T15:00:00Z", novos); // sem anúncio: fora
    await lead("2031-04-20T15:00:00Z", novos, { adSourceId: `ad-${marca}` }); // fora do período
    // referral no período, lead criado antes: vale a data do referral
    await lead("2031-03-20T15:00:00Z", novos, { adSourceId: `ad-${marca}`, adReferralAt: new Date("2031-04-04T15:00:00Z") });

    process.env.AVANTEZA_METRICS_ORG_ID = org.id;
    process.env.AVANTEZA_METRICS_KEY = "chave-de-teste-nao-real";
    const res = await GET(req("?from=2031-04-01&to=2031-04-10", "Bearer chave-de-teste-nao-real"));
    assert.equal(res.status, 200);
    const texto = await res.text();
    assert.ok(!texto.includes(NOME_SECRETO) && !texto.includes(FONE), "nada pessoal no payload");
    const corpo = JSON.parse(texto);
    const linhas = corpo.linhas as Array<{ dia: string; leads: number; ganhos: number; receita: number; reunioes: number; qualificados: number; perdidosPorMotivo: Record<string, number> }>;
    assert.deepEqual(linhas.map((l) => [l.dia, l.leads]), [["2031-04-02", 2], ["2031-04-03", 1], ["2031-04-04", 1]]);
    assert.equal(linhas[0].ganhos, 1);
    assert.equal(linhas[0].receita, 1800);
    assert.equal(linhas[0].reunioes, 1);
    assert.equal(linhas[0].qualificados, 1);
    assert.deepEqual(linhas[1].perdidosPorMotivo, { "Sem interesse": 1 });
    assert.equal(corpo.titulos[`ad-${marca}`], "Título do anúncio");
  } finally {
    if (antesOrg === undefined) delete process.env.AVANTEZA_METRICS_ORG_ID; else process.env.AVANTEZA_METRICS_ORG_ID = antesOrg;
    if (antesKey === undefined) delete process.env.AVANTEZA_METRICS_KEY; else process.env.AVANTEZA_METRICS_KEY = antesKey;
    await prisma.lead.deleteMany({ where: { id: { in: ids } } });
    await prisma.motivoEncerramento.deleteMany({ where: { organizationId: org.id } });
    await prisma.kanbanColumn.deleteMany({ where: { organizationId: org.id } });
    await prisma.whatsappBusinessOrganization.delete({ where: { id: org.id } });
  }
});
