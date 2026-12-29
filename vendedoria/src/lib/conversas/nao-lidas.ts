// Conversas com mensagem do cliente que ninguém viu e que a IA não vai responder: mesma regra de naoLida (./tela.ts).
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma/client";
import { DIAS_NAO_LIDA } from "./tela";

export async function idsNaoLidas(providerIds: string[]): Promise<string[]> {
  if (!providerIds.length) return [];
  const desde = new Date(Date.now() - DIAS_NAO_LIDA * 86_400_000);
  // Uma passada só na tabela de mensagens (ela não tem índice por conversa e isto roda a cada 8 s com a tela aberta).
  const linhas = await prisma.$queryRaw<{ id: string }[]>`
    WITH alvo AS MATERIALIZED (
      SELECT c.id, c."vistoEm" FROM "WhatsappConversation" c LEFT JOIN "Lead" l ON l.id = c."leadId"
      WHERE c."whatsappProviderConfigId" IN (${Prisma.join(providerIds)}) AND c."lastMessageAt" > ${desde}
        AND (c."humanTakeover" OR l.status::text = 'ESCALATED') AND COALESCE(l.status::text, 'OPEN') NOT IN ('BLOCKED', 'CLOSED')
    ), ultima AS (
      SELECT DISTINCT ON (m."conversationId") m."conversationId" AS id, m.role::text AS quem, m."sentAt" AS em, alvo."vistoEm" AS visto
      FROM alvo JOIN "WhatsappMessage" m ON m."conversationId" = alvo.id ORDER BY m."conversationId", m."sentAt" DESC
    ) SELECT id FROM ultima WHERE quem = 'USER' AND (visto IS NULL OR em > visto)`;
  return linhas.map((x) => x.id);
}

/**
 * Abriu a conversa: vista até a última mensagem do cliente que estava na tela (`ate`). O que chegar depois volta a contar.
 * `null` marca como não lida. SQL direto para não mexer no updatedAt, que outros relatórios usam.
 */
export async function marcarVisto(id: string, ate: Date | null): Promise<void> {
  if (ate) await prisma.$executeRaw`UPDATE "WhatsappConversation" SET "vistoEm" = GREATEST(COALESCE("vistoEm", ${ate}), ${ate}) WHERE id = ${id}`;
  else await prisma.$executeRaw`UPDATE "WhatsappConversation" SET "vistoEm" = NULL WHERE id = ${id}`;
}
