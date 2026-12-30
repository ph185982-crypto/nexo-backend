// 30/12/2026: o iPhone seguia com o topo antigo dias depois da troca, e copiar uma mensagem abria a janela do navegador.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { centralAntiga, deveAtualizar, emUso } from "../src/lib/app-vivo";
import { textoParaCopiar, trechosUteis } from "../src/lib/conversas/copiar";

const ler = (p: string) => readFileSync(p, "utf8");
const doc = (o: { campos?: Array<{ tagName: string; value: string }>; ativo?: number; janela?: boolean; tocando?: boolean; app?: boolean } = {}) => ({
  activeElement: o.campos?.[o.ativo ?? -1] ?? null,
  querySelectorAll: (q: string) => (/textarea/.test(q) ? o.campos ?? [] : o.tocando === undefined ? [] : [{ paused: !o.tocando }]),
  querySelector: () => (o.janela ? {} : null),
  documentElement: { hasAttribute: () => !!o.app },
}) as unknown as Document;

test("só atualiza quando há versão nova e ninguém perde nada; a mesma versão não é tentada duas vezes", () => {
  const base = { minha: "a", publicada: "b", jaTentei: null, emUso: false };
  assert.equal(deveAtualizar(base), true);
  for (const x of [{ publicada: "a" }, { publicada: null }, { publicada: "" }, { minha: "" }, { jaTentei: "b" }, { emUso: true }]) assert.equal(deveAtualizar({ ...base, ...x }), false, JSON.stringify(x));
});

test("em uso: texto por enviar, campo sendo preenchido, janela aberta, gravação ou áudio tocando", () => {
  assert.equal(emUso(doc()), false);
  assert.equal(emUso(doc({ campos: [{ tagName: "TEXTAREA", value: "oi" }] })), true);
  assert.equal(emUso(doc({ campos: [{ tagName: "INPUT", value: "busca" }] })), false, "busca antiga parada não prende");
  assert.equal(emUso(doc({ campos: [{ tagName: "INPUT", value: "busca" }], ativo: 0 })), true);
  assert.equal(emUso(doc({ janela: true })), true);
  assert.equal(emUso(doc({ tocando: true })), true); assert.equal(emUso(doc({ tocando: false })), false);
  assert.match(ler("src/components/conversas/Gravador.tsx"), /data-gravando/);
});

test("Central de antes da mudança é recarregada pelo quadro, no máximo uma vez a cada 10 minutos", () => {
  assert.equal(centralAntiga(doc(), 0, 1e12), true);
  assert.equal(centralAntiga(doc({ app: true }), 0, 1e12), false);
  assert.equal(centralAntiga(doc(), 1e12 - 60_000, 1e12), false);
  assert.equal(centralAntiga(doc({ janela: true }), 0, 1e12), false);
});

test("copiar: texto como a pessoa lê, inclusive o que foi falado no áudio", () => {
  const t = (type: string, content: string) => textoParaCopiar({ type, content });
  assert.equal(t("TEXT", " Oi, tudo bem? "), "Oi, tudo bem?");
  assert.equal(t("AUDIO", "[Áudio transcrito]: pode ser à tarde"), "pode ser à tarde");
  assert.equal(t("AUDIO", "[Áudio]"), null); assert.equal(t("IMAGE", "[Imagem]"), null);
  assert.equal(t("LOCATION", "[Localização] lat:-16.1 lng:-49.2"), "https://www.google.com/maps?q=-16.1,-49.2");
  assert.equal(t("TEXT", '[CONTATO_CARD] nome="Ana" phones="62900000000"'), "62900000000");
});

test("copiar só o CNPJ, o e-mail, o telefone ou o link", () => {
  assert.deepEqual(trechosUteis("Meu CNPJ é 11.222.333/0001-81 e o e-mail loja@exemplo.com.br"), [{ rotulo: "e-mail", valor: "loja@exemplo.com.br" }, { rotulo: "CNPJ", valor: "11.222.333/0001-81" }]);
  assert.deepEqual(trechosUteis("me chama no 62 99000-1234."), [{ rotulo: "telefone", valor: "(62) 99000-1234" }]);
  assert.deepEqual(trechosUteis("Entre aqui: https://exemplo.com/a?b=1."), [{ rotulo: "link", valor: "https://exemplo.com/a?b=1" }]);
  assert.deepEqual(trechosUteis("11222333000181"), [], "a mensagem inteira já é o CNPJ");
  assert.deepEqual(trechosUteis("amanhã (quinta, 31/12) às 14h, uns 60 mil"), []);
});

test("app: sem links automáticos do iPhone e a conversa aberta entra no histórico (gesto de voltar)", () => {
  assert.match(ler("src/app/layout.tsx"), /formatDetection: \{ telephone: false, date: false, address: false, email: false \}/);
  const tela = ler("src/app/crm/conversations/page.tsx");
  assert.match(tela, /history\.pushState\(\{ conversaAberta: true \}/); assert.match(tela, /history\.back\(\)/);
  assert.match(ler("src/app/globals.css"), /-webkit-touch-callout: none/);
});
