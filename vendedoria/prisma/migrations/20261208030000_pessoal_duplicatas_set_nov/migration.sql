-- Financeiro pessoal: lotes que o Max gravou duas vezes ("faça tudo o que for necessário", Pedro, 08/12).
-- 24/09: a mesma mensagem virou dois lotes com 1 s de diferença. Saem do 2º lote as cópias de supermercado R$ 14,
--   gasolina R$ 50, remédio R$ 38 e uma sexagem R$ 200 (ficam 2 sexagens: uma de cada lote). A "Oferta Pastor Fábio"
--   R$ 500 foi gravada como receita num lote e como despesa no outro: fica a despesa (é oferta dada, como dízimo/igreja).
-- 30/11 14:34: os mesmos 5 gastos (R$ 126,87) foram gravados com data 26/11 e de novo com 28-29/11: fica o lote de 26/11.
-- Mesmas travas das migrações anteriores (confere descrição/valor/data/tipo/pessoal, exige o registro que fica,
-- idempotente, histórico com a linha inteira, conta a pagar reapontada).
DO $$
DECLARE
  par RECORD; t RECORD; antes JSONB; depois JSONB; c RECORD; apagadas INT := 0;
BEGIN
  FOR par IN SELECT * FROM (VALUES
    ('570a07a4-d0f0-4225-989b-ccefaba76219', 'despesa', '28d50119-8855-4c85-ba49-69f47b906b15', 'despesa', 'supermercado', 14, DATE '2026-09-24'),
    ('adb88d27-a22a-4599-92c9-b576c0474179', 'despesa', '7113493d-4f09-49a2-8469-b75c2c9466f7', 'despesa', 'gasolina', 50, DATE '2026-09-24'),
    ('1ada465e-312d-4e51-ab9f-948db6953541', 'despesa', 'f170cbfd-4301-42d0-bdb1-521cf4235c9c', 'despesa', 'remédio', 38, DATE '2026-09-24'),
    ('e83f8430-5321-4f25-bb63-a8257642772a', 'despesa', 'f3a9bd47-8ebc-4b8e-8a34-2841bbe6dccf', 'despesa', 'sexagem', 200, DATE '2026-09-24'),
    ('143728a7-1f68-4d48-9091-f6c12aa53a79', 'receita', '21ab8b9f-b673-4556-80de-8613e4cc6791', 'despesa', 'Oferta Pastor Fábio', 500, DATE '2026-09-24'),
    ('206b90a9-ae3d-4d40-955c-0020c991a749', 'despesa', 'fc16bf10-1cb1-47b4-a626-e561eaa02c78', 'despesa', 'Jogo futebol', 10, DATE '2026-11-29'),
    ('c276d23e-0598-42d3-a742-016fd6ef87d3', 'despesa', 'b6fe322f-67a7-40ba-a04f-5b58c0953ba9', 'despesa', 'Mercado', 68.3, DATE '2026-11-29'),
    ('0ee2bc99-2917-4ff4-b3d5-7f1be9f23835', 'despesa', '86a6265e-8b85-4ced-9f09-51253d1227e4', 'despesa', 'Fralda chá de fralda Ludmilla', 29.99, DATE '2026-11-29'),
    ('e76720f9-3596-4986-81f5-8de5dab58962', 'despesa', 'ad5fb3f4-28cf-495e-baca-477f4292d090', 'despesa', 'Lanche', 5.58, DATE '2026-11-29'),
    ('cfbcfe86-e7ce-4671-bb03-ed218508e2f3', 'despesa', '69a84aee-bf64-435e-bed4-7b43df38c03e', 'despesa', 'Lanche', 13, DATE '2026-11-28')
  ) AS x(apagar, tipo_apagar, manter, tipo_manter, descricao, valor, dia)
  LOOP
    SELECT * INTO t FROM "max_transacoes" WHERE "id" = par.apagar;
    IF NOT FOUND THEN
      RAISE NOTICE 'registro % (% R$ %) já não existe: pulado', par.apagar, par.descricao, par.valor;
      CONTINUE;
    END IF;
    IF t."descricao" <> par.descricao OR abs(t."valor" - par.valor) >= 0.005 OR t."data_transacao" <> par.dia
       OR t."tipo" <> par.tipo_apagar OR t."tipo_negocio" <> 'pessoal' THEN
      RAISE NOTICE 'registro % não confere (% R$ % em %): pulado', par.apagar, t."descricao", t."valor", t."data_transacao";
      CONTINUE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM "max_transacoes" WHERE "id" = par.manter AND abs("valor" - par.valor) < 0.005
                   AND "tipo" = par.tipo_manter AND "tipo_negocio" = 'pessoal') THEN
      RAISE NOTICE 'registro que fica % não existe: % mantido', par.manter, par.apagar;
      CONTINUE;
    END IF;
    FOR c IN SELECT * FROM "max_contas_pagar" WHERE "transacao_id" = par.apagar LOOP
      antes := to_jsonb(c);
      UPDATE "max_contas_pagar" AS k SET "transacao_id" = par.manter WHERE k."id" = c."id" RETURNING to_jsonb(k) INTO depois;
      INSERT INTO "max_historico_financeiro" ("id", "entidade", "entidade_id", "acao", "antes", "depois")
      VALUES (gen_random_uuid()::TEXT, 'ContaPagarMax', c."id", 'atualizado', antes, depois);
    END LOOP;
    INSERT INTO "max_historico_financeiro" ("id", "entidade", "entidade_id", "acao", "antes", "depois")
    VALUES (gen_random_uuid()::TEXT, 'Transacao', t."id", 'excluido', to_jsonb(t), NULL);
    DELETE FROM "max_transacoes" WHERE "id" = t."id";
    apagadas := apagadas + 1;
  END LOOP;
  RAISE NOTICE 'lotes reprocessados (24/09 e 28-29/11) limpos: % registros apagados', apagadas;
END $$;
