-- Maria LADIES: a parcela 2 NÃO foi recebida (Pedro, 02/12). Em 24/11 o Max baixou por engano a parcela 2 da Maria LADIES
-- ("Assessoria Shopee e Mercado Livre", R$ 1.997) quando o Pedro escreveu "Recebi a Assessoria Shopee — parcela 2/12",
-- que era da Vulk (baixada certo 1 minuto depois). Correção:
--   1. apaga a receita fantasma de R$ 1.997 em 24/11 (Transacao dbbd1f8d);
--   2. a parcela 2 volta a pendente, vencendo em 07/12/2026;
--   3. as parcelas 3 a 12 andam um mês: 07/01/2027 … 07/10/2027 (contrato segue todo dia 07).
-- Cada registro é conferido antes de mexer (idempotente); toda alteração grava antes/depois em max_historico_financeiro.
DO $$
DECLARE
  t RECORD; p RECORD; c RECORD; antes JSONB; depois JSONB; nova DATE; ultima DATE;
BEGIN
  -- 1. receita fantasma
  SELECT * INTO t FROM "max_transacoes" WHERE "id" = 'dbbd1f8d-a6d0-4b15-88b8-766f457abd10';
  IF FOUND AND t."tipo" = 'receita' AND abs(t."valor" - 1997) < 0.005 AND t."data_transacao" = DATE '2026-11-24'
     AND t."descricao" = 'Assessoria Shopee e Mercado Livre — parcela 2/12' THEN
    INSERT INTO "max_historico_financeiro" ("id", "entidade", "entidade_id", "acao", "antes", "depois")
    VALUES (gen_random_uuid()::TEXT, 'Transacao', t."id", 'excluido', to_jsonb(t), NULL);
    DELETE FROM "max_transacoes" WHERE "id" = t."id";
    RAISE NOTICE 'receita fantasma de R$ 1.997 (24/11) apagada';
  ELSE
    RAISE NOTICE 'receita fantasma não confere ou já apagada: pulada';
  END IF;

  -- 2. parcela 2 volta a pendente em 07/12/2026
  SELECT * INTO p FROM "max_receitas_previstas" WHERE "id" = 'e856406c-22c9-4c55-879d-8abcbc17eedf';
  IF FOUND AND p."contrato_id" = 'cdec490c-b783-4f2f-9da6-f2dbb5d0e195' AND p."parcela_numero" = 2 AND p."status" = 'recebida' THEN
    antes := to_jsonb(p);
    UPDATE "max_receitas_previstas" AS r SET "status" = 'pendente', "data_recebimento" = NULL, "data_prevista" = DATE '2026-12-07'
     WHERE r."id" = p."id" RETURNING to_jsonb(r) INTO depois;
    INSERT INTO "max_historico_financeiro" ("id", "entidade", "entidade_id", "acao", "antes", "depois")
    VALUES (gen_random_uuid()::TEXT, 'ReceitaPrevistaMax', p."id", 'atualizado', antes, depois);
    RAISE NOTICE 'parcela 2 da Maria LADIES: recebida → pendente (07/12/2026)';

    -- 3. parcelas 3..12 andam um mês (só as em aberto; só roda junto com o passo 2, então não anda duas vezes)
    ultima := NULL;
    FOR p IN SELECT * FROM "max_receitas_previstas"
             WHERE "contrato_id" = 'cdec490c-b783-4f2f-9da6-f2dbb5d0e195' AND "parcela_numero" >= 3 AND "status" IN ('pendente', 'atrasada')
             ORDER BY "parcela_numero"
    LOOP
      nova := (DATE '2026-12-07' + make_interval(months => p."parcela_numero" - 2))::DATE;
      ultima := nova;
      CONTINUE WHEN p."data_prevista" = nova;
      antes := to_jsonb(p);
      UPDATE "max_receitas_previstas" AS r SET "data_prevista" = nova WHERE r."id" = p."id" RETURNING to_jsonb(r) INTO depois;
      INSERT INTO "max_historico_financeiro" ("id", "entidade", "entidade_id", "acao", "antes", "depois")
      VALUES (gen_random_uuid()::TEXT, 'ReceitaPrevistaMax', p."id", 'atualizado', antes, depois);
    END LOOP;

    SELECT * INTO c FROM "max_contratos_receita" WHERE "id" = 'cdec490c-b783-4f2f-9da6-f2dbb5d0e195';
    IF FOUND AND ultima IS NOT NULL AND c."gerado_ate" IS DISTINCT FROM ultima THEN
      antes := to_jsonb(c);
      UPDATE "max_contratos_receita" AS k SET "gerado_ate" = ultima WHERE k."id" = c."id" RETURNING to_jsonb(k) INTO depois;
      INSERT INTO "max_historico_financeiro" ("id", "entidade", "entidade_id", "acao", "antes", "depois")
      VALUES (gen_random_uuid()::TEXT, 'ContratoReceita', c."id", 'atualizado', antes, depois);
    END IF;
    RAISE NOTICE 'parcelas 3 a 12 da Maria LADIES: 07/01/2027 a 07/10/2027';
  ELSE
    RAISE NOTICE 'parcela 2 da Maria LADIES não confere ou já corrigida: pulada';
  END IF;
END $$;
