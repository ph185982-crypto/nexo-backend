-- Financeiro pessoal: salário de novembro, informado pelo Pedro em 08/12 (R$ 2.365,69; o salário varia todo mês).
-- O dia exato não foi informado: fica em 05/11 (mesmo dia do salário de dezembro). Só grava se ainda não houver
-- salário pessoal em 2026-11 (idempotente; id fixo). Registra a criação em max_historico_financeiro.
DO $$
DECLARE novo JSONB;
BEGIN
  IF EXISTS (SELECT 1 FROM "max_transacoes" WHERE "mes" = '2026-11' AND "tipo" = 'receita' AND "tipo_negocio" = 'pessoal'
             AND ("categoria" = 'Salário' OR "descricao" ILIKE '%salário%')) THEN
    RAISE NOTICE 'salário de novembro já existe: nada feito';
    RETURN;
  END IF;
  INSERT INTO "max_transacoes" AS t ("id", "tipo", "valor", "descricao", "categoria", "tipo_negocio", "empresa",
                                    "data_transacao", "mes", "confirmado")
  VALUES ('5a1a710e-2026-4110-8000-000000000011', 'receita', 2365.69, 'Salário IEL', 'Salário', 'pessoal', 'IEL',
          DATE '2026-11-05', '2026-11', true)
  RETURNING to_jsonb(t) INTO novo;
  INSERT INTO "max_historico_financeiro" ("id", "entidade", "entidade_id", "acao", "antes", "depois")
  VALUES (gen_random_uuid()::TEXT, 'Transacao', novo->>'id', 'criado', NULL, novo);
  RAISE NOTICE 'salário de novembro lançado: R$ 2365.69';
END $$;
