// Toda consulta GraphQL escrita nas telas precisa valer contra o schema. Uma consulta inválida (ex.: campo que o schema
// não expõe) é recusada INTEIRA pelo servidor, e a tela mostra estado vazio em silêncio — foi assim que Configurações
// passou a dizer "Crie uma organização primeiro" com a organização existindo (04/12: campo wabaId fora do schema).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { buildASTSchema, parse, validate } from "graphql";
import { typeDefs } from "@/graphql/schema/typeDefs";

const schema = buildASTSchema(typeof typeDefs === "string" ? parse(typeDefs) : (typeDefs as never));
const arquivos = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
  const p = path.join(dir, e.name);
  return e.isDirectory() ? arquivos(p) : /\.(ts|tsx)$/.test(e.name) ? [p] : [];
});

test("todas as consultas gql` das telas valem contra o schema", () => {
  const erros: string[] = [];
  let n = 0;
  for (const arq of arquivos(path.join(process.cwd(), "src"))) {
    if (arq.includes(`${path.sep}graphql${path.sep}schema${path.sep}`)) continue;
    const fonte = fs.readFileSync(arq, "utf8");
    for (const m of fonte.matchAll(/gql`([\s\S]*?)`/g)) {
      if (m[1].includes("${")) continue; // documento montado com fragmento interpolado: fora desta checagem
      n++;
      try {
        for (const e of validate(schema, parse(m[1]))) erros.push(`${path.relative(process.cwd(), arq)}: ${e.message}`);
      } catch (e) {
        erros.push(`${path.relative(process.cwd(), arq)}: ${(e as Error).message}`);
      }
    }
  }
  assert.ok(n > 20, `poucas consultas encontradas (${n})`);
  assert.deepEqual(erros, []);
});
