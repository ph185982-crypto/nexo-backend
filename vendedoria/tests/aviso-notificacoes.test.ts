// Aviso "Notificações de vendas": no máximo uma vez por navegador; recusado, só em Configurações (etapa 1.6, 04/12).
import test from "node:test";
import assert from "node:assert/strict";
import { deveMostrarAviso, registrarAviso, CHAVE_AVISO_NOTIFICACOES } from "@/lib/aviso-notificacoes";

const armazem = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), m }; };

test("aparece uma vez: visto (mesmo ignorado) ou recusado não volta", () => {
  const a = armazem();
  assert.equal(deveMostrarAviso(a), true);
  registrarAviso(a, "mostrado");
  assert.equal(deveMostrarAviso(a), false, "visto e ignorado: não volta a cada página");
  const b = armazem(); registrarAviso(b, "recusado");
  assert.equal(deveMostrarAviso(b), false);
  assert.equal(b.m.get(CHAVE_AVISO_NOTIFICACOES), "recusado");
});

test("sem armazenamento (navegador privado/erro): não insiste", () => {
  assert.equal(deveMostrarAviso(null), false);
  assert.equal(deveMostrarAviso({ getItem: () => { throw new Error("bloqueado"); }, setItem: () => {} }), false);
  assert.doesNotThrow(() => registrarAviso({ getItem: () => null, setItem: () => { throw new Error("cheio"); } }, "recusado"));
});
