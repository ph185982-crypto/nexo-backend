// Textos (etapa 7, igual à Central): estados em português (sem "APPROVED", "PENDING", "ENVIADA" crus), nome de variável
// de ambiente fora da tela e notificações paradas há 7 dias ou mais no topo do sino, com a idade escrita.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { rotuloEstado } from "../src/lib/rotulos-estado";
import { DIAS_PARADA, estaParada, idadeTexto, ordenarNotificacoes } from "../src/lib/notificacoes-idade";

const ler = (f: string) => fs.readFileSync(f, "utf8");

test("estados em português; desconhecido vira texto legível", () => {
  assert.equal(rotuloEstado("APPROVED"), "Aprovado");
  assert.equal(rotuloEstado("REJECTED"), "Rejeitado");
  assert.equal(rotuloEstado("PENDING"), "Em análise");
  assert.equal(rotuloEstado("ENVIADA"), "Enviada");
  assert.equal(rotuloEstado("FALHA"), "Falhou");
  assert.equal(rotuloEstado("RESOLVED"), "Resolvida");
  assert.equal(rotuloEstado("SOME_NEW_STATE"), "Some new state");
  assert.equal(rotuloEstado(null), "—");
});

test("telas não mostram o estado cru", () => {
  assert.match(ler("src/app/crm/ofertas/page.tsx"), /rotuloEstado\(oferta\.status\)/);
  assert.doesNotMatch(ler("src/app/crm/ofertas/page.tsx"), />\{oferta\.status\}</);
  assert.match(ler("src/components/crm/LeadDetailModal.tsx"), /rotuloEstado\(esc\.status\)/);
  const disparo = ler("src/components/prospeccao/Disparo.tsx");
  assert.doesNotMatch(disparo, /`status: \$\{sm\.status\}/);
  assert.match(disparo, /rotuloEstado\(sm\.status\)/);
  for (const f of ["src/app/crm/campaigns/page.tsx", "src/app/crm/campaign/view/[campaignId]/page.tsx", "src/app/crm/settings/page.tsx"]) {
    assert.doesNotMatch(ler(f), /\{ label: (campaign\.status|r\.status|status),/, f);
  }
});

test("nome de variável de ambiente fora do texto da tela", () => {
  assert.doesNotMatch(ler("src/app/crm/settings/page.tsx"), /<code[^>]*>SANDBOX_TEST_NUMBER<\/code>/);
});

test("notificações: idade escrita e paradas no topo", () => {
  const agora = Date.parse("2026-12-07T12:00:00Z");
  const d = (dias: number) => new Date(agora - dias * 86_400_000).toISOString();
  assert.equal(DIAS_PARADA, 7);
  assert.equal(idadeTexto(d(15), agora), "há 15 dias");
  assert.equal(idadeTexto(d(1), agora), "há 1 dia");
  const itens = [
    { id: "nova", read: false, createdAt: d(0.1) },
    { id: "parada-8", read: false, createdAt: d(8) },
    { id: "lida-velha", read: true, createdAt: d(30) },
    { id: "parada-15", read: false, createdAt: d(15) },
  ];
  assert.deepEqual(ordenarNotificacoes(itens, agora).map((n) => n.id), ["parada-15", "parada-8", "nova", "lida-velha"]);
  assert.equal(estaParada({ read: false, createdAt: d(6.9) }, agora), false);
  const header = ler("src/components/layout/Header.tsx");
  assert.match(header, /ordenarNotificacoes\(notifications\)/);
  assert.match(header, /Sem ação \{idadeTexto/);
  assert.match(ler("src/app/api/notifications/route.ts"), /DIAS_PARADA/);
});

test("raiz: quem já entrou vai para o sistema (redirect fora do try/catch)", () => {
  const s = ler("src/app/page.tsx");
  const tryBloco = s.slice(s.indexOf("try {"), s.indexOf("} catch"));
  assert.doesNotMatch(tryBloco, /redirect\(/);
  assert.match(s, /redirect\(logado \? "\/crm" : "\/login"\)/);
});

test("sem comandos de terminal na tela e Oportunidades com a ação principal", () => {
  for (const f of ["src/app/crm/settings/page.tsx", "src/app/crm/prospeccao/page.tsx", "src/app/comercial/(app)/oportunidades/page.tsx"]) {
    assert.doesNotMatch(ler(f), /npm run|npx tsx|db:seed/, f);
  }
  const op = ler("src/app/comercial/(app)/oportunidades/page.tsx");
  assert.match(op, /variant="destaque"[^>]*>.*Nova oportunidade/);
  assert.doesNotMatch(op, /aria-hidden>\[<\/span>/);
});
