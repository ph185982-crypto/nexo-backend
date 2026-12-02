-- Pedro, 02/12/2026: "Arquiplan é a UFFIR e a Vulk é a Vulk Jeans" (mesmo cliente com dois nomes).
-- As receitas já RECEBIDAS que sobraram com o nome antigo passam para o nome atual: Arquiplan → UFFIR, Vulk Jeans → Vulk.
-- Só o nome do cliente muda (valor, data e status ficam). Idempotente; grava antes/depois em max_historico_financeiro.
DO $$
DECLARE
  r RECORD; antes JSONB; depois JSONB; n INT := 0;
BEGIN
  FOR r IN SELECT * FROM "max_receitas_previstas" WHERE "cliente" IN ('Arquiplan', 'Vulk Jeans') LOOP
    antes := to_jsonb(r);
    UPDATE "max_receitas_previstas" AS p
       SET "cliente" = CASE r."cliente" WHEN 'Arquiplan' THEN 'UFFIR' ELSE 'Vulk' END
     WHERE p."id" = r."id" RETURNING to_jsonb(p) INTO depois;
    INSERT INTO "max_historico_financeiro" ("id", "entidade", "entidade_id", "acao", "antes", "depois")
    VALUES (gen_random_uuid()::TEXT, 'ReceitaPrevistaMax', r."id", 'atualizado', antes, depois);
    n := n + 1;
  END LOOP;
  RAISE NOTICE 'receitas renomeadas (Arquiplan → UFFIR, Vulk Jeans → Vulk): %', n;
END $$;
