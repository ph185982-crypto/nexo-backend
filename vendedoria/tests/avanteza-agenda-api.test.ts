// Agenda integrada: GET /api/integracoes/avanteza/agenda (Bearer AVANTEZA_CRM_KEY) e o livre/ocupado do dono vindo da
// Central (ocupadosDaCentral) — fetch sempre simulado, nada sai para a rede.
import test from "node:test";
import assert from "node:assert/strict";
import { prisma } from "@/lib/prisma/client";
import { criarLeadDeTeste, garantirOrganizacao } from "./_comercial-cenario";
import { decidirAcessoApi } from "@/lib/auth/rotas-publicas";
import { lerPeriodo } from "@/lib/comercial/integracao/agenda";
import { ocupadosDaCentral } from "@/lib/integracoes/avanteza-central";
import { GET } from "@/app/api/integracoes/avanteza/agenda/route";

const CHAVE = "chave-de-teste-avanteza-agenda-0123456789";
const rq = (qs: string, chave: string | null = CHAVE) =>
  new Request(`http://x/api/integracoes/avanteza/agenda?${qs}`, { headers: chave ? { authorization: `Bearer ${chave}` } : {} });

test("autenticação: 503 sem variável, 401 sem chave ou errada; prefixo público exato", async () => {
  delete process.env.AVANTEZA_CRM_KEY;
  assert.equal((await GET(rq(""))).status, 503);
  process.env.AVANTEZA_CRM_KEY = CHAVE;
  for (const ch of [null, "errada", CHAVE + "x"]) assert.equal((await GET(rq("", ch))).status, 401);
  const h = { get: () => null };
  const passa = (p: string) => decidirAcessoApi(p, false, h) === "permitir";
  assert.ok(passa("/api/integracoes/avanteza/agenda"));
  assert.ok(!passa("/api/integracoes/avanteza/agendax"));
});

test("período: padrão ontem→+15 dias; inválido, invertido ou longo demais → 400", async () => {
  process.env.AVANTEZA_CRM_KEY = CHAVE;
  const agora = new Date("2026-12-09T15:00:00Z");
  const p = lerPeriodo(new URL("http://x/?"), agora);
  assert.equal(p.de.toISOString(), "2026-12-08T15:00:00.000Z");
  assert.equal(p.ate.toISOString(), "2026-12-24T15:00:00.000Z");
  assert.equal(lerPeriodo(new URL("http://x/?de=2026-12-07&ate=2026-12-14")).de.toISOString(), "2026-12-07T03:00:00.000Z");
  for (const qs of ["de=xx", "de=2026-12-10&ate=2026-12-09", "de=2026-01-01&ate=2026-06-01"]) assert.equal((await GET(rq(qs))).status, 400, qs);
});

test("lista as ligações do SDR (inclui canceladas), sem compromissos do Comercial; marca as que já estão no Google", async () => {
  process.env.AVANTEZA_CRM_KEY = CHAVE;
  const organizationId = await garantirOrganizacao();
  const marca = `ag${Date.now()}`;
  const { leadId, limpar } = await criarLeadDeTeste(marca);
  await prisma.lead.update({ where: { id: leadId }, data: { empresa: "Padaria Teste", faturamentoMensal: 85000 } });
  const base = new Date("2031-03-10T15:15:00Z");
  const mk = (min: number, extra: Record<string, unknown> = {}) => prisma.calendarEvent.create({ data: {
    title: `Ligação ${marca}`, startTime: new Date(base.getTime() + min * 60_000), endTime: new Date(base.getTime() + (min + 30) * 60_000), organizationId, leadId, ...extra,
  } });
  const a = await mk(0);
  const b = await mk(60 * 24, { status: "CANCELLED" });
  const c = await mk(60 * 48, { provider: "GOOGLE", externalEventId: "g-123", googleMeetLink: "https://meet.google.com/abc" });
  try {
    const r = await GET(rq("de=2031-03-09&ate=2031-03-20"));
    assert.equal(r.status, 200);
    const { ligacoes } = (await r.json()) as { ligacoes: Record<string, unknown>[] };
    const minhas = ligacoes.filter((l) => l.lead_id === leadId);
    assert.deepEqual(minhas.map((l) => l.id), [a.id, b.id, c.id]);
    assert.equal(minhas[0].nome, `Lead ${marca}`);
    assert.equal(minhas[0].empresa, "Padaria Teste");
    assert.equal(minhas[0].faturamento, 85000);
    assert.match(String(minhas[0].telefone), /^\+55\d+$/);
    assert.match(String(minhas[0].card), new RegExp(`^/comercial/funil\\?q=55\\d+&lead=${leadId}$`));
    assert.equal(minhas[1].status, "CANCELLED");
    assert.equal(minhas[0].no_google, false);
    assert.equal(minhas[2].no_google, true);
    assert.equal(minhas[2].meet, "https://meet.google.com/abc");
  } finally {
    await prisma.calendarEvent.deleteMany({ where: { id: { in: [a.id, b.id, c.id] } } });
    await limpar();
  }
});

test("ocupadosDaCentral: lê o livre/ocupado do dono; sem chave, erro, timeout ou formato ruim → null (a Júlia segue)", async () => {
  const de = new Date("2026-12-09T12:00:00Z"); const ate = new Date("2026-12-24T12:00:00Z");
  const chamadas: { url: string; auth: string | null }[] = [];
  const ok: typeof fetch = async (url, init) => {
    chamadas.push({ url: String(url), auth: new Headers(init?.headers).get("authorization") });
    return Response.json({ ocupados: [{ inicio: "2026-12-10T15:00:00.000Z", fim: "2026-12-10T16:00:00.000Z" }, { inicio: "x", fim: "y" }] });
  };
  const r = await ocupadosDaCentral(de, ate, { baseUrl: "https://central.teste/", chave: "k-teste", fetchImpl: ok });
  assert.deepEqual(r, [{ start: Date.parse("2026-12-10T15:00:00Z"), end: Date.parse("2026-12-10T16:00:00Z") }]);
  assert.equal(chamadas[0].url, `https://central.teste/api/agenda/ocupado?de=${encodeURIComponent(de.toISOString())}&ate=${encodeURIComponent(ate.toISOString())}`);
  assert.equal(chamadas[0].auth, "Bearer k-teste");

  assert.equal(await ocupadosDaCentral(de, ate, { chave: null, fetchImpl: ok }), null);
  assert.equal(await ocupadosDaCentral(de, ate, { chave: "k", fetchImpl: async () => Response.json({ error: "x" }, { status: 503 }) }), null);
  assert.equal(await ocupadosDaCentral(de, ate, { chave: "k", fetchImpl: async () => Response.json({ outra: 1 }) }), null);
  assert.equal(await ocupadosDaCentral(de, ate, { chave: "k", fetchImpl: async () => { throw new Error("rede"); } }), null);
  const lento: typeof fetch = (_u, init) => new Promise((_, rej) => {
    const t = setTimeout(() => rej(new Error("não abortou")), 5000); // segura o processo até o timeout de 50 ms disparar
    init?.signal?.addEventListener("abort", () => { clearTimeout(t); rej(new Error("abort")); });
  });
  const t0 = Date.now();
  assert.equal(await ocupadosDaCentral(de, ate, { chave: "k", fetchImpl: lento, timeoutMs: 50 }), null);
  assert.ok(Date.now() - t0 < 2000);
});

test("horários que a Júlia oferece pulam o ocupado no Google do dono (Central) e voltam ao normal se a Central falhar", async () => {
  const { buscarSlotsLigacao } = await import("@/lib/agenda/reuniao");
  const organizationId = await garantirOrganizacao();
  const agora = new Date("2031-06-02T11:00:00Z"); // segunda 08:00 em SP, longe de qualquer dado de teste
  const salvo = { fetch: globalThis.fetch, chave: process.env.AVANTEZA_CAPTURE_KEY, url: process.env.CENTRAL_URL };
  try {
    delete process.env.AVANTEZA_CAPTURE_KEY;
    const normal = await buscarSlotsLigacao(organizationId, 2, agora);
    assert.equal(normal.length, 2);
    process.env.AVANTEZA_CAPTURE_KEY = "k-teste"; process.env.CENTRAL_URL = "https://central.teste";
    const primeiro = normal[0];
    globalThis.fetch = (async (url: string | URL | Request) => {
      if (String(url).startsWith("https://central.teste/api/agenda/ocupado")) {
        return Response.json({ ocupados: [{ inicio: primeiro.inicio.toISOString(), fim: primeiro.fim.toISOString() }] });
      }
      throw new Error(`rede bloqueada no teste: ${String(url)}`);
    }) as typeof fetch;
    const comCentral = await buscarSlotsLigacao(organizationId, 2, agora);
    assert.ok(!comCentral.some((s) => s.iso === primeiro.iso), "o horário ocupado no Google do dono sai da oferta");
    globalThis.fetch = (async () => { throw new Error("Central fora do ar"); }) as typeof fetch;
    assert.deepEqual((await buscarSlotsLigacao(organizationId, 2, agora)).map((s) => s.iso), normal.map((s) => s.iso), "fallback: igual a antes");
  } finally {
    globalThis.fetch = salvo.fetch;
    if (salvo.chave === undefined) delete process.env.AVANTEZA_CAPTURE_KEY; else process.env.AVANTEZA_CAPTURE_KEY = salvo.chave;
    if (salvo.url === undefined) delete process.env.CENTRAL_URL; else process.env.CENTRAL_URL = salvo.url;
  }
});
