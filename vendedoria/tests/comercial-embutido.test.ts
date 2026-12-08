// Comercial dentro da Central: quando a Central (mesma origem) põe estas telas num quadro, o app esconde o próprio menu.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { EMBED_INIT_SCRIPT } from "../src/lib/theme/tema";

test("script do quadro: só marca data-embutido quando emoldurado pela mesma origem", () => {
  assert.match(EMBED_INIT_SCRIPT, /window\.self!==window\.top/);
  assert.match(EMBED_INIT_SCRIPT, /window\.top\.location\.origin===location\.origin/);
  assert.match(EMBED_INIT_SCRIPT, /setAttribute\("data-embutido","1"\)/);
  const layout = readFileSync(new URL("../src/app/layout.tsx", import.meta.url), "utf8");
  assert.match(layout, /SIDEBAR_INIT_SCRIPT \+ EMBED_INIT_SCRIPT/);
});

test("embutido: some o menu lateral, a barra superior e a do celular; a tela ocupa tudo", () => {
  const css = readFileSync(new URL("../src/app/globals.css", import.meta.url), "utf8");
  for (const seletor of [".sidebar", ".shell-body > header", ".mobile-tab-bar"]) {
    assert.ok(css.includes(`:root[data-embutido] ${seletor}`), seletor);
  }
  assert.match(css, /:root\[data-embutido\] \.shell-body \{ margin-left: 0 !important; \}/);
});
