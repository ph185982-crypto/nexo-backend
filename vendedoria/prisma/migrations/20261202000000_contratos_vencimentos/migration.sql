-- Vencimentos dos contratos de receita (pedido do Pedro, 02/12/2026) e contrato novo da UFFIR.
--   Nicoletti: 1º pagamento em 04/11 + 45 dias = 19/12/2026; depois todo dia 19.
--   Maria LADIES: todo dia 07, a partir de 07/12/2026.
--   Show man: todo dia 24. Vulk ("Rodrigo | Vulk"): todo dia 25. Arquiplan: dia 07.
--   UFFIR: não existia; contrato recorrente de R$ 1.200, 12 parcelas, todo dia 07, a partir de 07/12/2026.
-- Regras: só parcelas EM ABERTO (pendente/atrasada) mudam; recebidas e perdidas ficam como estão. Cada contrato é
-- conferido (cliente, valor, status ativo e o dia de vencimento antigo) antes de mexer: o que não confere ou já foi
-- corrigido é pulado. Idempotente (roda também no build das prévias, que usam o mesmo banco). Toda alteração grava o
-- antes e o depois em max_historico_financeiro, como o livro-razão do app (src/lib/finance/historico.ts).
DO $$
DECLARE
  alvo RECORD; p RECORD; c RECORD;
  antes JSONB; depois JSONB;
  i INT; n INT; nova DATE; ultima DATE; cid TEXT; pid TEXT;
BEGIN
  FOR alvo IN SELECT * FROM (VALUES
    ('64ac1cf0-60fb-4147-a6d6-7fc148e8dc97', 'nicol',     1997::DOUBLE PRECISION, 4,  19, DATE '2026-12-19'),
    ('cdec490c-b783-4f2f-9da6-f2dbb5d0e195', 'ladies',    1997,                   19, 7,  DATE '2026-12-07'),
    ('6e3136f5-70db-49a2-a176-d0c0ca538d3c', 'show',      1200,                   9,  24, DATE '2026-12-24'),
    ('490b9edb-6cfd-4787-ac2b-00e3193d3fd8', 'vulk',      1200,                   21, 25, DATE '2026-12-25'),
    ('deb540b6-b37b-4a81-ab1c-713db00bdf7a', 'arquiplan', 1200,                   6,  7,  DATE '2026-12-07')
  ) AS t(id, cliente, valor, dia_antigo, dia_novo, primeira)
  LOOP
    SELECT * INTO c FROM "max_contratos_receita" WHERE "id" = alvo.id;
    IF NOT FOUND OR c."status" <> 'ativo' OR c."dia_vencimento" <> alvo.dia_antigo
       OR abs(c."valor_parcela" - alvo.valor) > 0.005 OR lower(coalesce(c."cliente", '')) NOT LIKE '%' || alvo.cliente || '%' THEN
      RAISE NOTICE 'contrato % não confere ou já corrigido: pulado', alvo.id;
      CONTINUE;
    END IF;

    i := 0; ultima := NULL;
    FOR p IN SELECT * FROM "max_receitas_previstas"
             WHERE "contrato_id" = alvo.id AND "status" IN ('pendente', 'atrasada')
             ORDER BY "parcela_numero"
    LOOP
      nova := (alvo.primeira + make_interval(months => i))::DATE;
      i := i + 1; ultima := nova;
      CONTINUE WHEN p."data_prevista" = nova;
      antes := to_jsonb(p);
      UPDATE "max_receitas_previstas" AS r SET "data_prevista" = nova WHERE r."id" = p."id" RETURNING to_jsonb(r) INTO depois;
      INSERT INTO "max_historico_financeiro" ("id", "entidade", "entidade_id", "acao", "antes", "depois")
      VALUES (gen_random_uuid()::TEXT, 'ReceitaPrevistaMax', p."id", 'atualizado', antes, depois);
    END LOOP;

    antes := to_jsonb(c);
    UPDATE "max_contratos_receita" AS k
       SET "dia_vencimento" = alvo.dia_novo, "gerado_ate" = coalesce(ultima, k."gerado_ate")
     WHERE k."id" = alvo.id
    RETURNING to_jsonb(k) INTO depois;
    INSERT INTO "max_historico_financeiro" ("id", "entidade", "entidade_id", "acao", "antes", "depois")
    VALUES (gen_random_uuid()::TEXT, 'ContratoReceita', alvo.id, 'atualizado', antes, depois);
    RAISE NOTICE 'contrato % (%): % parcela(s) em aberto reagendadas a partir de %', alvo.id, c."cliente", i, alvo.primeira;
  END LOOP;

  -- UFFIR: cria só se ainda não houver contrato dela e só no banco de produção (onde os contratos acima existem; um banco
  -- vazio de teste/CI não ganha contrato).
  IF NOT EXISTS (SELECT 1 FROM "max_contratos_receita" WHERE "cliente" ILIKE '%uffir%')
     AND EXISTS (SELECT 1 FROM "max_contratos_receita" WHERE "id" = '64ac1cf0-60fb-4147-a6d6-7fc148e8dc97') THEN
    cid := gen_random_uuid()::TEXT;
    INSERT INTO "max_contratos_receita" ("id", "descricao", "cliente", "tipo_negocio", "modo", "valor_parcela", "valor_total",
                                         "duracao_meses", "dia_vencimento", "data_inicio", "status", "gerado_ate", "observacao")
    VALUES (cid, 'Assessoria Marketing', 'UFFIR', 'nexo', 'recorrente', 1200, NULL, 12, 7, DATE '2026-12-07', 'ativo', DATE '2027-11-07', NULL)
    RETURNING to_jsonb("max_contratos_receita") INTO depois;
    INSERT INTO "max_historico_financeiro" ("id", "entidade", "entidade_id", "acao", "antes", "depois")
    VALUES (gen_random_uuid()::TEXT, 'ContratoReceita', cid, 'criado', NULL, depois);

    FOR n IN 1..12 LOOP
      pid := gen_random_uuid()::TEXT;
      INSERT INTO "max_receitas_previstas" ("id", "descricao", "valor", "data_prevista", "tipo_negocio", "cliente", "status",
                                            "contrato_id", "parcela_numero", "parcelas_total")
      VALUES (pid, 'Assessoria Marketing — parcela ' || n || '/12', 1200, (DATE '2026-12-07' + make_interval(months => n - 1))::DATE,
              'nexo', 'UFFIR', 'pendente', cid, n, 12)
      RETURNING to_jsonb("max_receitas_previstas") INTO depois;
      INSERT INTO "max_historico_financeiro" ("id", "entidade", "entidade_id", "acao", "antes", "depois")
      VALUES (gen_random_uuid()::TEXT, 'ReceitaPrevistaMax', pid, 'criado', NULL, depois);
    END LOOP;
    RAISE NOTICE 'UFFIR: contrato % criado com 12 parcelas de R$ 1.200 (07/12/2026 a 07/11/2027)', cid;
  END IF;
END $$;
