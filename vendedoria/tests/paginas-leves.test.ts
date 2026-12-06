// Etapa 4.6: Oportunidades e Leads (SDR) paginam por coluna (20 + "Ver mais"); "Sem próxima atividade" em vermelho só
// a partir da qualificação; antes dela (leads novos) a coluna mostra um contador no topo.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { indiceQualificacao } from "@/lib/comercial/funil/qualificacao";

const ler = (p: string) => fs.readFileSync(new URL(`../src/${p}`, import.meta.url), "utf8");

test("qualificação: etapa com 'qualifica' no nome; sem ela, a segunda etapa", () => {
  assert.equal(indiceQualificacao([{ nome: "Leads" }, { nome: "Qualificação" }, { nome: "Proposta" }]), 1);
  assert.equal(indiceQualificacao([{ nome: "Entrada" }, { nome: "Contato feito" }, { nome: "Em qualificação" }]), 2);
  assert.equal(indiceQualificacao([{ nome: "Novos" }, { nome: "Reunião" }]), 1);
  assert.equal(indiceQualificacao([{ nome: "Única" }]), 0);
});

test("Oportunidades: 20 por coluna com 'Ver mais'; selo só a partir da qualificação, em vermelho; contador antes", () => {
  const p = ler("app/comercial/(app)/oportunidades/page.tsx");
  assert.match(p, /const POR_VEZ = 20;/);
  assert.match(p, /etapa\.oportunidades\.slice\(0, limite\)\.map/);
  assert.doesNotMatch(p, /etapa\.oportunidades\.map\(\(c\) => <Cartao/, "nenhuma coluna renderiza todos os cartões");
  assert.match(p, /avisarSemProxima=\{i >= indiceQualificacao\(visivel\.etapas\)\}/);
  assert.match(p, /sem próxima atividade<\/p>/);
  const c = ler("components/comercial/cartao.tsx");
  assert.match(c, /aberta && avisarSemProxima && !c\.proximaAtividade && <span[^>]*bg-destructive/);
});

test("Leads (SDR): 'Ver mais' funciona por coluna e leads novos ganham contador em vez de alerta", () => {
  const k = ler("app/crm/lead/kanban/page.tsx");
  assert.match(k, /leadsPerColumn: porColuna/);
  assert.match(k, /onClick=\{onVerMais\}/);
  assert.match(k, /avisar=\{i >= indiceQualificacao/);
  assert.match(k, /sem atividade há 2\+ dias/);
});
