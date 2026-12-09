-- Funil único (09/12/2026): motivo de perda por etapa. Só estrutura (aditiva): a coluna nasce vazia, e vazio = o motivo
-- vale para todas as etapas — nada muda até o scripts/funil-unico.mjs --aplicar preencher as etapas.
ALTER TABLE "MotivoEncerramento" ADD COLUMN IF NOT EXISTS "etapas" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
