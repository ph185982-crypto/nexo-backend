-- Financeiro pessoal: manutenção do carro de 16/11 (R$ 438 em 2x de R$ 219 no cartão) estava contada três vezes:
-- "Manutenção do carro 2x cartão" R$ 438 + "Manutenção do carro (parcela 1/2 no cartão)" R$ 219, ambas em 16/11, e
-- ainda as duas parcelas em contas a pagar ("Manutenção carro 1/2" 01/12 e "2/2" 01/01, R$ 219 cada).
-- Decisão (Pedro, 08/12, "faça os ajustes dos pendentes"): saem os dois lançamentos de 16/11; a despesa entra quando
-- cada parcela for paga. Só apaga se as duas parcelas existirem em contas a pagar (nunca some a despesa) e se cada
-- lançamento ainda conferir. Idempotente; linha inteira guardada em max_historico_financeiro.
DO $$
DECLARE
  par RECORD; t RECORD; c RECORD; antes JSONB; depois JSONB; apagadas INT := 0;
BEGIN
  IF (SELECT count(*) FROM "max_contas_pagar" WHERE "id" IN ('4f708e4b-f16a-4174-9769-036b3a073ec6', '70a8964b-b9e0-4490-b95d-c624802d2fc1')
        AND abs("valor" - 219) < 0.005 AND "tipo_negocio" = 'pessoal') <> 2 THEN
    RAISE NOTICE 'parcelas da manutenção não estão nas contas a pagar: nada apagado';
    RETURN;
  END IF;
  FOR par IN SELECT * FROM (VALUES
    ('ecf76dfd-24ef-4e93-ae3d-5eefc834e07b', 'Manutenção do carro 2x cartão', 438),
    ('2ffea8b8-fa96-4d8f-b981-dcd6351e71a5', 'Manutenção do carro (parcela 1/2 no cartão)', 219)
  ) AS x(apagar, descricao, valor)
  LOOP
    SELECT * INTO t FROM "max_transacoes" WHERE "id" = par.apagar;
    IF NOT FOUND THEN
      RAISE NOTICE 'registro % já não existe: pulado', par.apagar;
      CONTINUE;
    END IF;
    IF t."descricao" <> par.descricao OR abs(t."valor" - par.valor) >= 0.005 OR t."data_transacao" <> DATE '2026-11-16'
       OR t."tipo" <> 'despesa' OR t."tipo_negocio" <> 'pessoal' THEN
      RAISE NOTICE 'registro % não confere (% R$ %): pulado', par.apagar, t."descricao", t."valor";
      CONTINUE;
    END IF;
    FOR c IN SELECT * FROM "max_contas_pagar" WHERE "transacao_id" = par.apagar LOOP
      antes := to_jsonb(c);
      UPDATE "max_contas_pagar" AS k SET "transacao_id" = NULL WHERE k."id" = c."id" RETURNING to_jsonb(k) INTO depois;
      INSERT INTO "max_historico_financeiro" ("id", "entidade", "entidade_id", "acao", "antes", "depois")
      VALUES (gen_random_uuid()::TEXT, 'ContaPagarMax', c."id", 'atualizado', antes, depois);
    END LOOP;
    INSERT INTO "max_historico_financeiro" ("id", "entidade", "entidade_id", "acao", "antes", "depois")
    VALUES (gen_random_uuid()::TEXT, 'Transacao', t."id", 'excluido', to_jsonb(t), NULL);
    DELETE FROM "max_transacoes" WHERE "id" = t."id";
    apagadas := apagadas + 1;
  END LOOP;
  RAISE NOTICE 'manutenção do carro: % lançamentos de 16/11 apagados (as parcelas seguem nas contas a pagar)', apagadas;
END $$;
