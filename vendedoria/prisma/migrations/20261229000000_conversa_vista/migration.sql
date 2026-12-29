-- Conversas não lidas (29/12/2026): até que mensagem do cliente alguém já viu. Só adiciona; vazio = ainda não abriu.
ALTER TABLE "WhatsappConversation" ADD COLUMN IF NOT EXISTS "vistoEm" TIMESTAMP(3);
