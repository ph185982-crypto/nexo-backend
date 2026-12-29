// Conversas em que o cliente espera uma resposta sua: mesma regra de esperandoVoce (./tela.ts).
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma/client";
import { DIAS_ESPERANDO } from "./tela";

export async function idsEsperando(providerIds: string[]): Promise<string[]> {
  if (!providerIds.length) return [];
  const desde = new Date(Date.now() - DIAS_ESPERANDO * 86_400_000);
  // Uma passada só na tabela de mensagens (ela não tem índice por conversa e isto roda a cada 8 s com a tela aberta).
  const linhas = await prisma.$queryRaw<{ id: string }[]>`
    WITH alvo AS MATERIALIZED (
      SELECT c.id FROM "WhatsappConversation" c LEFT JOIN "Lead" l ON l.id = c."leadId"
      WHERE c."whatsappProviderConfigId" IN (${Prisma.join(providerIds)}) AND c."lastMessageAt" > ${desde}
        AND (c."humanTakeover" OR l.status::text = 'ESCALATED') AND COALESCE(l.status::text, 'OPEN') NOT IN ('BLOCKED', 'CLOSED')
    ), ultima AS (
      SELECT DISTINCT ON (m."conversationId") m."conversationId" AS id, m.role::text AS quem
      FROM alvo JOIN "WhatsappMessage" m ON m."conversationId" = alvo.id ORDER BY m."conversationId", m."sentAt" DESC
    ) SELECT id FROM ultima WHERE quem = 'USER'`;
  return linhas.map((x) => x.id);
}
