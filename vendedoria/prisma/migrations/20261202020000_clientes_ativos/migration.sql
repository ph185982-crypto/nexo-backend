-- Clientes ativos (Pedro, 02/12/2026): os únicos clientes ativos são Nicoletti, Ladies, Vulk, Show Man e UFFIR.
--   1. Nomes corrigidos nos contratos e nas receitas previstas: "Nicollet" → "Nicoletti", "Maria LADIES" → "Ladies",
--      "Rodrigo | Vulk" → "Vulk", "Show man" → "Show Man". (Só o nome do cliente; valores, datas e status não mudam.)
--   2. Os demais saem: contratos de Rei Doces, Arquiplan, Claudia e Vulk Jeans (antiga) são apagados, junto com as receitas
--      previstas em aberto ou perdidas desses clientes e de Ivone, CRISTIANE (Empório Goyas), WALDIRON e RODRIGO (Lumiere),
--      que eram cobranças antigas de setembro nunca recebidas.
--   3. RECEBIDAS ficam (é dinheiro que entrou): só soltam o vínculo com o contrato apagado (contrato_id = NULL).
--   4. "Salario IEL" (IEL) não é cliente e não é tocado aqui.
-- Idempotente: só mexe no que ainda confere; toda alteração e exclusão grava antes/depois em max_historico_financeiro.
DO $$
DECLARE
  r RECORD; antes JSONB; depois JSONB; n INT;
  renomes TEXT[][] := ARRAY[['Nicollet','Nicoletti'],['Maria LADIES','Ladies'],['Rodrigo | Vulk','Vulk'],['Show man','Show Man']];
  i INT;
BEGIN
  -- 1. nomes
  FOR i IN 1 .. array_length(renomes, 1) LOOP
    n := 0;
    FOR r IN SELECT * FROM "max_contratos_receita" WHERE "cliente" = renomes[i][1] LOOP
      antes := to_jsonb(r);
      UPDATE "max_contratos_receita" AS k SET "cliente" = renomes[i][2] WHERE k."id" = r."id" RETURNING to_jsonb(k) INTO depois;
      INSERT INTO "max_historico_financeiro" ("id", "entidade", "entidade_id", "acao", "antes", "depois")
      VALUES (gen_random_uuid()::TEXT, 'ContratoReceita', r."id", 'atualizado', antes, depois);
      n := n + 1;
    END LOOP;
    FOR r IN SELECT * FROM "max_receitas_previstas" WHERE "cliente" = renomes[i][1] LOOP
      antes := to_jsonb(r);
      UPDATE "max_receitas_previstas" AS p SET "cliente" = renomes[i][2] WHERE p."id" = r."id" RETURNING to_jsonb(p) INTO depois;
      INSERT INTO "max_historico_financeiro" ("id", "entidade", "entidade_id", "acao", "antes", "depois")
      VALUES (gen_random_uuid()::TEXT, 'ReceitaPrevistaMax', r."id", 'atualizado', antes, depois);
      n := n + 1;
    END LOOP;
    RAISE NOTICE 'cliente "%" → "%": % linha(s)', renomes[i][1], renomes[i][2], n;
  END LOOP;

  -- 2. receitas previstas em aberto ou perdidas dos clientes que saem (recebidas ficam)
  n := 0;
  FOR r IN SELECT * FROM "max_receitas_previstas"
           WHERE "cliente" IN ('Rei Doces','Arquiplan','Claudia','Vulk Jeans','Ivone','CRISTIANE','WALDIRON','RODRIGO')
             AND "status" IN ('pendente','atrasada','perdida')
  LOOP
    INSERT INTO "max_historico_financeiro" ("id", "entidade", "entidade_id", "acao", "antes", "depois")
    VALUES (gen_random_uuid()::TEXT, 'ReceitaPrevistaMax', r."id", 'excluido', to_jsonb(r), NULL);
    DELETE FROM "max_receitas_previstas" WHERE "id" = r."id";
    n := n + 1;
  END LOOP;
  RAISE NOTICE 'receitas previstas apagadas (em aberto/perdidas dos clientes que saem): %', n;

  -- 3. recebidas dos contratos que serão apagados soltam o vínculo
  n := 0;
  FOR r IN SELECT p.* FROM "max_receitas_previstas" p JOIN "max_contratos_receita" k ON k."id" = p."contrato_id"
           WHERE k."cliente" IN ('Rei Doces','Arquiplan','Claudia','Vulk Jeans')
  LOOP
    antes := to_jsonb(r);
    UPDATE "max_receitas_previstas" AS p SET "contrato_id" = NULL WHERE p."id" = r."id" RETURNING to_jsonb(p) INTO depois;
    INSERT INTO "max_historico_financeiro" ("id", "entidade", "entidade_id", "acao", "antes", "depois")
    VALUES (gen_random_uuid()::TEXT, 'ReceitaPrevistaMax', r."id", 'atualizado', antes, depois);
    n := n + 1;
  END LOOP;
  RAISE NOTICE 'recebidas desvinculadas do contrato apagado: %', n;

  -- 4. contratos dos clientes que saem
  n := 0;
  FOR r IN SELECT * FROM "max_contratos_receita" WHERE "cliente" IN ('Rei Doces','Arquiplan','Claudia','Vulk Jeans') LOOP
    INSERT INTO "max_historico_financeiro" ("id", "entidade", "entidade_id", "acao", "antes", "depois")
    VALUES (gen_random_uuid()::TEXT, 'ContratoReceita', r."id", 'excluido', to_jsonb(r), NULL);
    DELETE FROM "max_contratos_receita" WHERE "id" = r."id";
    n := n + 1;
  END LOOP;
  RAISE NOTICE 'contratos apagados: %', n;
END $$;
