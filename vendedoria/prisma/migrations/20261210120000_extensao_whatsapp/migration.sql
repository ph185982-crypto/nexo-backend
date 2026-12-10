-- Extensão "Avanteza no WhatsApp" (10/12/2026). Só adiciona: nenhuma linha existente muda.
ALTER TABLE "LeadActivity" ADD COLUMN IF NOT EXISTS "origem" TEXT;

CREATE TABLE IF NOT EXISTS "TokenExtensao" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "nome" TEXT NOT NULL,
    "prefixo" TEXT NOT NULL,
    "hash" TEXT NOT NULL,
    "ultimoUsoEm" TIMESTAMP(3),
    "revogadoEm" TIMESTAMP(3),
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "TokenExtensao_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "TokenExtensao_hash_key" ON "TokenExtensao"("hash");
CREATE INDEX IF NOT EXISTS "TokenExtensao_userId_idx" ON "TokenExtensao"("userId");
DO $$ BEGIN
  ALTER TABLE "TokenExtensao" ADD CONSTRAINT "TokenExtensao_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
