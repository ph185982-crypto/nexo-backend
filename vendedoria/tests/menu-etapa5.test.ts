// Etapa 5 (Comercial): um calendário só no menu e a diferença entre Leads e Oportunidades dita na própria tela.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gruposMenu } from "../src/components/layout/Sidebar";

const ler = (f: string) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");

test("menu: um calendário só (Comercial → Calendário); a tela antiga do SDR sai do menu mas continua existindo", () => {
  const itens = gruposMenu.flatMap((g) => g.itens);
  const cal = itens.filter((i) => /calend|agenda/i.test(i.label) || /calendar|agenda/.test(i.href));
  assert.deepEqual(cal.map((i) => `${i.label}=${i.href}`), ["Calendário=/comercial/agenda"]);
  assert.ok(ler("src/app/crm/calendar/page.tsx").length > 0, "rota antiga mantida");
  const pag = ler("src/app/comercial/(app)/agenda/page.tsx");
  assert.match(pag, />Calendário<\/h1>/);
  assert.match(pag, /Reuniões marcadas pelo SDR/);
  assert.match(pag, /hrefNaZona\("\/crm\/calendar"\)/, "link para a Google Agenda e os horários do SDR");
  const lib = ler("src/lib/comercial/atividades/compromissos.ts");
  assert.match(lib, /incluirSdr = false/);
  assert.match(ler("src/app/api/comercial/compromissos/route.ts"), /u\.get\("sdr"\) === "1"/);
});

test("Leads e Oportunidades: título igual ao menu e uma frase que diz a diferença", () => {
  const leads = ler("src/app/crm/lead/kanban/page.tsx");
  assert.match(leads, />Leads \(SDR\)<\/h1>/);
  assert.match(leads, /Quando qualifica, vira uma oportunidade/);
  const ops = ler("src/app/comercial/(app)/oportunidades/page.tsx");
  assert.match(ops, /Nascem de leads qualificados/);
});
