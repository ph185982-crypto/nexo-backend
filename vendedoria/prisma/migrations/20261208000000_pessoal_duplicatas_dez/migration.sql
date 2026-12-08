-- Financeiro pessoal: lançamentos que o Max gravou em dobro (pedido do Pedro em 08/12: "pode corrigir").
-- 12 cópias: 11 em dezembro (R$ 2.960,37) e 1 em novembro (Igreja, R$ 20). Em cada par fica o PRIMEIRO registro e sai a
-- cópia gravada depois (minutos ou horas mais tarde, quando o Max reprocessou mensagens já registradas).
-- Segurança: cada cópia só é apagada se (1) ainda existir com a mesma descrição, valor, data e escopo pessoal e (2) o
-- registro que fica também existir — nunca apaga os dois. Idempotente (rodar de novo não faz nada). Cada exclusão grava a
-- linha inteira em max_historico_financeiro (dá para restaurar). Conta a pagar que apontava para a cópia passa a apontar
-- para o registro que fica.
DO $$
DECLARE
  par RECORD; t RECORD; antes JSONB; depois JSONB; c RECORD; apagadas INT := 0; total NUMERIC := 0;
BEGIN
  FOR par IN SELECT * FROM (VALUES
    ('e3e9b5cc-31b9-4648-a31e-8f587eb638d6', '032889ea-2a9f-4753-9b79-726afa5d3b26', 'Mercado', 20.53, DATE '2026-12-07'),
    ('32a024fd-9695-43e0-9ba2-a46fa0d4ec02', '0fa608f2-d055-49f2-b259-2ba8db49d120', 'Etanol', 100, DATE '2026-12-07'),
    ('9b48ce1d-7bf8-4452-b169-3068bbac1f14', 'fb84bcee-2e89-4199-bd82-90ab4ee14105', 'Fatura PicPay Layane', 644.31, DATE '2026-12-06'),
    ('41f26eb4-3688-4dce-947d-3c91393ce284', '47d38d20-c7ce-4ea8-b705-716224d34ba2', 'Equatorial (energia)', 327.31, DATE '2026-12-06'),
    ('84d1ed43-edb1-4aa0-8c84-2de125e446c7', '4f7aaffa-6e8e-498f-9d92-9e409cb536db', 'Cartão Bradesco', 1390.97, DATE '2026-12-05'),
    ('374f62d8-9e37-4d92-9d7a-442a3eb3b277', '07800e98-8c3c-43d7-bbd6-ddefbb322b18', 'Micro-ondas', 290, DATE '2026-12-05'),
    ('0428dce0-bc71-4aad-9829-95b432728439', '0d88e20f-08ee-4226-8f34-81590b8eef88', 'Lanche', 34, DATE '2026-12-03'),
    ('60242213-738e-4bac-bc32-add4441caa37', 'd7839353-3e01-42d5-b2f7-4f794a1c5da6', 'Árvore de Natal', 104.98, DATE '2026-12-03'),
    ('e93caf58-d3ea-42a0-8b1a-0f2594af48db', 'e635118a-efe8-4730-8e93-063d59a9a6ba', 'Etanol', 20, DATE '2026-12-02'),
    ('cafec536-c7aa-4006-ae80-d98d75aa8e87', 'baf405fd-b909-47f1-b2a9-4ab2c4ce8533', 'Feira', 14, DATE '2026-12-02'),
    ('15716327-6cdf-4656-a0ec-c4be66cfebf2', '06f7195f-2e9f-4613-8c50-d1f1d55630e3', 'Lanche', 14.27, DATE '2026-12-02'),
    ('91a43ae7-bfd9-45a7-b7a9-1ac49e34b27e', '33d024f9-9d77-42a7-9322-2a5060c5d903', 'Igreja', 20, DATE '2026-11-30')
  ) AS x(apagar, manter, descricao, valor, dia)
  LOOP
    SELECT * INTO t FROM "max_transacoes" WHERE "id" = par.apagar;
    IF NOT FOUND THEN
      RAISE NOTICE 'cópia % (% R$ %) já não existe: pulada', par.apagar, par.descricao, par.valor;
      CONTINUE;
    END IF;
    IF t."descricao" <> par.descricao OR abs(t."valor" - par.valor) >= 0.005 OR t."data_transacao" <> par.dia
       OR t."tipo" <> 'despesa' OR t."tipo_negocio" <> 'pessoal' THEN
      RAISE NOTICE 'cópia % não confere (% R$ % em %): pulada', par.apagar, t."descricao", t."valor", t."data_transacao";
      CONTINUE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM "max_transacoes" WHERE "id" = par.manter AND abs("valor" - par.valor) < 0.005 AND "tipo" = 'despesa') THEN
      RAISE NOTICE 'registro original % não existe: cópia % mantida', par.manter, par.apagar;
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
    apagadas := apagadas + 1; total := total + t."valor";
  END LOOP;
  RAISE NOTICE 'duplicatas do pessoal apagadas: % (R$ %)', apagadas, total;
END $$;
