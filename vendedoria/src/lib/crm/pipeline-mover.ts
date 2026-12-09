// ─── Pipeline Mover — movimentação automática de leads no funil Avanteza ─────────
//
// Funil de vendas em 5 etapas:
//   Leads → Qualificação → Proposta e Negociação → Contrato → Ganho | Perdido
//
// Todo o código continua chamando moverLeadPorTipo com os tipos antigos e mais
// granulares (MORNO, PROPOSTA, REUNIAO_AGENDADA, CONTATO_2, etc.) — o mapa
// CANONICO abaixo traduz cada um pra uma das colunas reais antes de buscar
// no banco, então nenhum call site precisou mudar.
//
// Todas as funções são fail-safe: erros são logados, nunca propagados —
// a movimentação do kanban jamais pode derrubar o fluxo de mensagens.

import { prisma } from "@/lib/prisma/client";
import { normalizeBrazilianNumber } from "@/lib/whatsapp/send";
import { ALVOS_COLUNA, normalizarNome } from "@/lib/crm/funil-config";
import { aoLeadMudarDeColunaAgendado } from "@/lib/meta-capi-hook";
import {
  aplicarMudancaDeEtapa, registrarCriacaoLead, fundirColuna, tipoEncerramento,
  type OrigemEtapa,
} from "@/lib/crm/historico-etapa";
import { motivoIdPorNome } from "@/lib/crm/motivos";
import { emitirEventoCrm, tipoEventoDaEtapa, type EmitirEvento } from "@/lib/crm-externo/eventos";

export type FunilTipo =
  | "CONTATO_1"
  | "CONTATO_2"
  | "CONTATO_3"
  | "PROPOSTA"
  | "REUNIAO_AGENDADA"
  | "CONTRATO"
  | "GANHO"
  | "LOST"
  | "DESCARTADO"
  // Funil de qualificação do SDR inbound (src/lib/ai/sdr/agent.ts)
  | "EM_QUALIFICACAO"
  | "QUALIFICADO"
  | "MORNO"
  | "ESCALATED"
  | "PROPOSTA_NEGOCIACAO"
  // Roteiro da Júlia: "Fora do ICP" é uma coluna própria (tipo JUNK), separada de "Perdido" (LOST)
  | "FORA_ICP";

/** As colunas canônicas do funil de vendas. */
export type FunilCanonico =
  | "TRIAGE"
  | "EM_QUALIFICACAO"
  | "PROPOSTA_NEGOCIACAO"
  | "CONTRATO"
  | "GANHO"
  | "LOST";

const MAPA_CANONICO: Record<FunilTipo | FunilCanonico, FunilCanonico> = {
  TRIAGE:              "TRIAGE",
  CONTATO_1:           "TRIAGE",
  CONTATO_2:           "TRIAGE",
  CONTATO_3:           "TRIAGE",
  EM_QUALIFICACAO:     "EM_QUALIFICACAO",
  MORNO:               "EM_QUALIFICACAO",
  QUALIFICADO:         "PROPOSTA_NEGOCIACAO",
  ESCALATED:           "PROPOSTA_NEGOCIACAO",
  PROPOSTA:            "PROPOSTA_NEGOCIACAO",
  REUNIAO_AGENDADA:    "PROPOSTA_NEGOCIACAO",
  PROPOSTA_NEGOCIACAO: "PROPOSTA_NEGOCIACAO",
  CONTRATO:            "CONTRATO",
  GANHO:               "GANHO",
  LOST:                "LOST",
  DESCARTADO:          "LOST",
  FORA_ICP:            "LOST",
};

export function canonicalizarTipo(tipo: string): FunilCanonico {
  return (MAPA_CANONICO as Record<string, FunilCanonico>)[tipo] ?? "TRIAGE";
}


/**
 * Acha a coluna de destino. Ordem (a primeira que existir):
 *  1. tipo canônico do destino — o comportamento original, inalterado;
 *  2. o tipo pedido, como está (ex.: ESCALATED → "Handoff enviado");
 *  3. tipos e nomes configurados em funil-config.ts — cobre o layout legado,
 *     onde "Em qualificação" e "Qualificados" são colunas CUSTOM e a busca só
 *     por tipo nunca as encontrava (os leads ficavam parados em "Novos").
 */
async function resolverColuna(organizationId: string, tipo: string) {
  const colunas = await prisma.kanbanColumn.findMany({
    where: { organizationId },
    orderBy: { order: "asc" },
  });
  const porTipo = (t: string) => colunas.find((c) => c.type === t);

  // Funil único (09/12/2026): "Fora do ICP" vira Perdido com motivo "Fora do perfil" — a coluna JUNK antiga só
  // recebe o lead se a organização não tiver "Perdido" (LOST).
  if (tipo === "FORA_ICP") {
    return porTipo("LOST") ?? porTipo("JUNK") ?? colunas.find((c) => normalizarNome(c.name) === "fora do icp") ?? null;
  }

  const alvo = canonicalizarTipo(tipo);
  // Tentativas (1ª/2ª/3ª): a coluna do tipo pedido vem primeiro. O canônico delas é TRIAGE ("Novos"/"Leads"), e
  // buscar pelo canônico primeiro devolvia o lead para a entrada (diagnóstico de 30/10, funil único de 09/12).
  const direta = tipo.startsWith("CONTATO_") ? porTipo(tipo) ?? porTipo(alvo) : porTipo(alvo) ?? porTipo(tipo);
  if (direta) return direta;

  const cfg = ALVOS_COLUNA[tipo] ?? ALVOS_COLUNA[alvo];
  if (!cfg) return null;
  for (const t of cfg.tipos) {
    const c = porTipo(t);
    if (c) return c;
  }
  for (const n of cfg.nomes) {
    const c = colunas.find((x) => normalizarNome(x.name) === n);
    if (c) return c;
  }
  return null;
}

/**
 * Move um lead para a coluna do funil identificada por `tipo` — canonicalizado
 * para uma das 5 colunas reais antes da busca (ver MAPA_CANONICO acima).
 */
export async function moverLeadPorTipo(
  leadId: string,
  organizationId: string,
  tipo: FunilTipo,
  motivo?: string,
  fallback?: FunilTipo,
  /** motivoEncerramento: nome de um motivo do catálogo (ver motivos.ts), usado só em coluna de ganho/perda. */
  opcoes?: { motivoEncerramento?: string; ator?: string; origem?: OrigemEtapa; dadosCrm?: EmitirEvento["dados"] },
): Promise<boolean> {
  try {
    // CRM Avanteza: o evento segue a INTENÇÃO pedida (qualificado, escalado, perdido, ganho), não a
    // mudança de coluna — no mapa canônico ESCALATED e QUALIFICADO caem na mesma coluna, e um
    // movimento sem efeito não pode engolir o aviso. Chave por hora: repetir na hora colapsa; o
    // CRM também deduplica por conteúdo. Outbox, nunca lança.
    const tipoEvento = tipoEventoDaEtapa(tipo);
    if (tipoEvento) {
      await emitirEventoCrm({
        tipo: tipoEvento, leadId, motivo: opcoes?.motivoEncerramento ?? null, dados: opcoes?.dadosCrm,
        chave: `${tipoEvento}:${leadId}:${new Date().toISOString().slice(0, 13)}`,
      });
    }

    const alvo = canonicalizarTipo(tipo);
    let coluna = await resolverColuna(organizationId, tipo);
    if (!coluna && fallback) {
      coluna = await resolverColuna(organizationId, fallback);
    }
    if (!coluna) {
      console.warn(`[PipelineMover] Coluna ${alvo} (de ${tipo}) não existe na org ${organizationId}`);
      return false;
    }

    const lead = await prisma.lead.findUnique({
      where: { id: leadId },
      select: { kanbanColumnId: true },
    });
    if (!lead || lead.kanbanColumnId === coluna.id) return false;

    const encerramento = tipoEncerramento(coluna.type);
    const motivoEncerramentoId = encerramento && opcoes?.motivoEncerramento
      ? await motivoIdPorNome(organizationId, encerramento, opcoes.motivoEncerramento)
      : null;
    const { mudou } = await aplicarMudancaDeEtapa({
      leadId,
      coluna,
      origem: opcoes?.origem ?? "PIPELINE",
      ator: opcoes?.ator ?? "sistema",
      motivo: motivo ?? null,
      motivoEncerramentoId,
      dadosLead: { lastActivityAt: new Date() },
    });
    if (!mudou) return false;
    await prisma.leadActivity.create({
      data: {
        leadId,
        type: "STATUS_CHANGE",
        description: motivo ?? `Movido automaticamente para "${coluna.name}"`,
        createdBy: "sistema",
      },
    }).catch(() => {});

    console.log(`[PipelineMover] Lead ${leadId} → ${coluna.name} (${tipo} → ${alvo})`);

    // API de Conversões da Meta: LeadSubmitted / Purchase conforme a coluna.
    // Só envia para lead INBOUND com ctwa_clid; nunca lança nem atrasa a resposta.
    await aoLeadMudarDeColunaAgendado(leadId, { type: coluna.type, name: coluna.name });

    // Ao mover para GANHO: cria rascunho do diagnóstico se ainda não existir
    if (tipo === "GANHO") {
      prisma.clientDiagnosis.upsert({
        where: { leadId },
        create: { leadId },
        update: {},
      }).catch(() => {});
    }

    return true;
  } catch (e) {
    console.error(`[PipelineMover] Erro ao mover lead ${leadId} → ${tipo}:`, e);
    return false;
  }
}

/**
 * Garante que existe um Lead no CRM para um ProspectLead abordado.
 * Busca por telefone normalizado; cria como OUTBOUND na coluna CONTATO_1.
 * Retorna o id do Lead (ou null em falha).
 */
export async function garantirLeadDoProspect(prospect: {
  id: string;
  organizationId: string;
  nome?: string | null;
  telefone?: string | null;
}): Promise<string | null> {
  try {
    if (!prospect.telefone) return null;
    const phone = normalizeBrazilianNumber(prospect.telefone.replace(/\D/g, ""));

    const existente = await prisma.lead.findFirst({
      where: {
        organizationId: prospect.organizationId,
        OR: [{ phoneNumber: phone }, { phoneNumber: prospect.telefone }],
      },
      select: { id: true, prospectLeadId: true },
    });
    if (existente) {
      if (!existente.prospectLeadId) {
        await prisma.lead.update({
          where: { id: existente.id },
          data: { prospectLeadId: prospect.id },
        }).catch(() => {});
      }
      return existente.id;
    }

    // Tipo cru PRIMEIRO: canonicalizarTipo("CONTATO_1") devolve "TRIAGE", e a
    // busca pelo canônico achava "Novos" — os 1.000 leads de prospecção caíram
    // lá em vez de "1º Contato" (diagnóstico de 30/10).
    const colunaEntrada = await prisma.kanbanColumn.findFirst({
      where: { organizationId: prospect.organizationId, type: "CONTATO_1" },
    }) ?? await prisma.kanbanColumn.findFirst({
      where: { organizationId: prospect.organizationId, type: canonicalizarTipo("CONTATO_1") },
    }) ?? await prisma.kanbanColumn.findFirst({
      where: { organizationId: prospect.organizationId, isDefaultEntry: true },
    });
    if (!colunaEntrada) {
      console.warn(`[PipelineMover] Sem coluna de entrada na org ${prospect.organizationId}`);
      return null;
    }

    const lead = await prisma.lead.create({
      data: {
        phoneNumber:    phone,
        profileName:    prospect.nome ?? undefined,
        leadOrigin:     "OUTBOUND",
        organizationId: prospect.organizationId,
        kanbanColumnId: colunaEntrada.id,
        prospectLeadId: prospect.id,
      },
    });
    await registrarCriacaoLead({ leadId: lead.id, coluna: colunaEntrada, ator: "prospeccao" });
    console.log(`[PipelineMover] Lead criado do prospect ${prospect.id}: ${lead.id}`);
    return lead.id;
  } catch (e) {
    console.error(`[PipelineMover] Erro em garantirLeadDoProspect:`, e);
    return null;
  }
}

/**
 * Vincula um Lead inbound recém-criado a um ProspectLead da mesma org
 * pelo telefone (últimos 8 dígitos), se houver.
 */
export async function vincularProspectAoLead(
  leadId: string,
  organizationId: string,
  phone: string,
): Promise<void> {
  try {
    const digits = phone.replace(/\D/g, "");
    const sufixo = digits.slice(-8);
    if (sufixo.length < 8) return;

    const prospect = await prisma.prospectLead.findFirst({
      where: {
        organizationId,
        telefone: { contains: sufixo },
      },
      select: { id: true },
    });
    if (!prospect) return;

    await prisma.lead.update({
      where: { id: leadId },
      data: { prospectLeadId: prospect.id },
    });
    console.log(`[PipelineMover] Lead ${leadId} vinculado ao prospect ${prospect.id}`);
  } catch (e) {
    console.error(`[PipelineMover] Erro em vincularProspectAoLead:`, e);
  }
}

/** Mapeia número da tentativa de contato → tipo de coluna. */
export function colunaPorTentativa(tentativa: number): FunilTipo {
  if (tentativa <= 1) return "CONTATO_1";
  if (tentativa === 2) return "CONTATO_2";
  return "CONTATO_3";
}

const COLUNAS_CANONICAS: Array<{ type: FunilCanonico; name: string; order: number; color: string; isDefaultEntry?: boolean }> = [
  { type: "TRIAGE",              name: "Leads",                  order: 0, color: "#8a94a6", isDefaultEntry: true },
  { type: "EM_QUALIFICACAO",     name: "Qualificação",           order: 1, color: "#55637a" },
  { type: "PROPOSTA_NEGOCIACAO", name: "Proposta e Negociação",  order: 2, color: "#c9a77a" },
  { type: "CONTRATO",            name: "Contrato",               order: 3, color: "#2f4a73" },
  { type: "GANHO",               name: "Ganho",                  order: 4, color: "#ff6a1f" },
  { type: "LOST",                name: "Perdido",                order: 5, color: "#8c5a4a" },
];

/**
 * Garante que a org tenha exatamente as 5 colunas do funil unificado, e funde
 * qualquer coluna legada (dos 14 tipos antigos, ou CUSTOM com nome legado de
 * uma versão ainda mais antiga do bootstrap) na canônica correspondente antes
 * de apagá-la — sem perder nenhum lead que estava nela.
 *
 * Idempotente e fail-safe: seguro chamar em toda execução do bootstrap.
 */
export async function consolidarColunasEm5Etapas(organizationId: string): Promise<void> {
  try {
    // 1) Garante que as 5 colunas canônicas existem.
    const existentes = await prisma.kanbanColumn.findMany({ where: { organizationId } });
    const porTipo = new Map(existentes.map((c) => [c.type, c]));

    const faltando = COLUNAS_CANONICAS.filter((c) => !porTipo.has(c.type));
    if (faltando.length > 0) {
      await prisma.kanbanColumn.createMany({
        data: faltando.map((c) => ({ ...c, organizationId, isSystemDefault: true })),
      });
      console.log(`[PipelineMover] Colunas canônicas criadas: ${faltando.map((c) => c.type).join(", ")}`);
      // Recarrega para ter os ids das recém-criadas.
      existentes.push(
        ...(await prisma.kanbanColumn.findMany({
          where: { organizationId, type: { in: faltando.map((c) => c.type) } },
        })),
      );
      for (const c of existentes) porTipo.set(c.type, c);
    }

    // 2) Repara colunas CUSTOM de versões antigas do bootstrap, identificadas
    //    por nome (o type não distinguia qual coluna era qual).
    const legacyRenamePorNome: Record<string, FunilTipo> = {
      "Em qualificação": "EM_QUALIFICACAO",
      "Qualificados":    "PROPOSTA_NEGOCIACAO",
      "Qualificado":     "PROPOSTA_NEGOCIACAO",
      "Mornos":          "MORNO",
    };
    const customLegado = existentes.filter(
      (c) => c.type === "CUSTOM" && legacyRenamePorNome[c.name],
    );
    for (const col of customLegado) {
      col.type = legacyRenamePorNome[col.name];
    }

    // 3) Funde toda coluna cujo tipo não seja uma das 5 canônicas: move os
    //    leads pra coluna canônica correspondente e apaga a coluna antiga.
    const tiposCanonicos = new Set(COLUNAS_CANONICAS.map((c) => c.type as string));
    for (const legada of existentes) {
      if (tiposCanonicos.has(legada.type)) continue; // já é uma das 5 — mantém

      const alvoTipo = canonicalizarTipo(legada.type);
      const colunaDestino = porTipo.get(alvoTipo);
      if (!colunaDestino) continue; // não deveria acontecer após o passo 1

      const count = await fundirColuna(legada.id, colunaDestino);
      await prisma.kanbanColumn.delete({ where: { id: legada.id } }).catch((e) =>
        console.error(`[PipelineMover] Falha ao remover coluna legada ${legada.name}:`, e),
      );
      console.log(`[PipelineMover] Coluna legada "${legada.name}" (${legada.type}) fundida em "${colunaDestino.name}" — ${count} lead(s) movido(s)`);
    }
  } catch (e) {
    console.error(`[PipelineMover] Erro ao consolidar colunas da org ${organizationId}:`, e);
  }
}
