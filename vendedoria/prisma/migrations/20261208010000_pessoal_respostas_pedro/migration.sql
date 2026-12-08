-- Financeiro pessoal: respostas do Pedro em 08/12 às dúvidas da revisão.
-- 1. "Estacionamento shopping" R$ 6 de 07/12 é repetição do de 06/12 → sai a cópia de 07/12.
-- 2. "Recebimento da Arquiplam" R$ 1.200 (13/09) é o mesmo dinheiro que "ARQUIPLAM" R$ 1.200 (09/09) → sai o de 13/09.
-- 3. "empréstimo com Fernando" R$ 450 (21/10) não é receita: dinheiro emprestado não é renda. O pagamento ao Fernando
--    já está lançado como despesa ("Conta: Fernando", R$ 450, 13/11), então a "receita" de 21/10 sai (virar despesa
--    contaria a mesma dívida duas vezes).
-- Mesmas travas da migração anterior: só apaga se o registro ainda conferir (descrição, valor, data, tipo, pessoal) e se
-- o registro que fica existir; idempotente; linha inteira guardada em max_historico_financeiro; conta a pagar que apontava
-- para o apagado passa a apontar para o que fica.
DO $$
DECLARE
  par RECORD; t RECORD; antes JSONB; depois JSONB; c RECORD; apagadas INT := 0;
BEGIN
  FOR par IN SELECT * FROM (VALUES
    ('9084a914-273d-4da9-8866-e43fdf7f3d43', 'despesa', 'cb21507c-2a94-4ce4-90ba-5f807b3e3baf', 'despesa', 'Estacionamento shopping', 6, DATE '2026-12-07'),
    ('65ce4fbf-8536-4696-8f11-35583f0246b7', 'receita', '2541aaaf-2eb9-4ef3-860b-b4d57ce5885d', 'receita', 'Recebimento da Arquiplam', 1200, DATE '2026-09-13'),
    ('9faa7b05-12fa-44d1-b4a0-eb7e953df95d', 'receita', '9a5aac44-befd-4f89-9fa6-2a9e9bd4c1a4', 'despesa', 'empréstimo com Fernando', 450, DATE '2026-10-21')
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
  RAISE NOTICE 'respostas do Pedro aplicadas: % registros apagados', apagadas;
END $$;
