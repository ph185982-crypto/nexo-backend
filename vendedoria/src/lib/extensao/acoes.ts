// Escritas da extensão (sempre por clique da pessoa). Mover passa pelo caminho único do funil (moverNoFunil);
// tarefas são as do Comercial (ComTarefa); notas e registros ficam em LeadActivity com origem "extensao".
import { prisma } from "@/lib/prisma/client";
import { colunaDaEtapa } from "@/lib/crm/funil-unico";
import { moverNoFunil } from "@/lib/crm/funil-unico-servidor";
import { fichaV2 } from "@/lib/crm/funil-v2-servidor";
import { CHAVES_COLUNA_V2, defColunaV2, type ColunaV2 } from "@/lib/crm/funil-v2";
import { registrarCriacaoLead } from "@/lib/crm/historico-etapa";
import { criarTarefa, concluirTarefa } from "@/lib/comercial/atividades/tarefas";
import { marcarReuniao, remarcarConsultoria, slotLivre } from "@/lib/agenda/reuniao";
import { horarioAceitavel, rotuloSlot } from "@/lib/agenda/slots";
import { callLLM } from "@/lib/ai/llm-client";
import { ErroExt } from "./http";
import { normalizarTelefoneExt } from "./telefone";
import { leadDoTelefone, motivosDoLead, tarefaJson } from "./painel";
import type { UsuarioExtensao } from "./token";

export const ORIGEM = "extensao";
type TipoAtividade = "NOTE" | "STATUS_CHANGE" | "MEETING";

export async function registrar(leadId: string, type: TipoAtividade, description: string, u: UsuarioExtensao) {
  return prisma.leadActivity.create({
    data: { leadId, type, description: description.slice(0, 4000), createdBy: u.email, origem: ORIGEM },
    select: { id: true, description: true, createdBy: true, createdAt: true, origem: true },
  });
}
const notaJson = (n: { id: string; description: string; createdBy: string | null; createdAt: Date; origem: string | null }) =>
  ({ id: n.id, texto: n.description, autor: n.createdBy, em: n.createdAt.toISOString(), origem: n.origem });

async function exigirLead(leadId: unknown) {
  if (typeof leadId !== "string" || !leadId.trim()) throw new ErroExt(400, "Informe o leadId");
  const l = await prisma.lead.findUnique({ where: { id: leadId }, select: { id: true, organizationId: true, phoneNumber: true, profileName: true, empresa: true, email: true } });
  if (!l) throw new ErroExt(404, "Lead não encontrado");
  return l;
}

// ─── Lead novo ───────────────────────────────────────────────────────────────────────────────────

/** Cria o lead em "Novos" (ou devolve o que já existe com esse telefone). */
export async function criarLead(p: { telefone: unknown; nome: unknown; empresa?: unknown }, u: UsuarioExtensao): Promise<{ leadId: string; existente: boolean }> {
  const telefone = normalizarTelefoneExt(typeof p.telefone === "string" ? p.telefone : null);
  if (!telefone) throw new ErroExt(400, "Telefone inválido");
  const ja = await leadDoTelefone(telefone);
  if (ja) return { leadId: ja.id, existente: true };
  const nome = typeof p.nome === "string" ? p.nome.trim().slice(0, 120) : "";
  const empresa = typeof p.empresa === "string" ? p.empresa.trim().slice(0, 120) : "";

  // Uma organização só (Avanteza): a do lead mais recente; sem leads, a primeira.
  const org = (await prisma.lead.findFirst({ orderBy: { createdAt: "desc" }, select: { organizationId: true } }))?.organizationId
    ?? (await prisma.whatsappBusinessOrganization.findFirst({ orderBy: { createdAt: "asc" }, select: { id: true } }))?.id;
  if (!org) throw new ErroExt(409, "Nenhuma organização configurada");
  const colunas = await prisma.kanbanColumn.findMany({ where: { organizationId: org }, orderBy: { order: "asc" }, select: { id: true, name: true, type: true } });
  const coluna = colunaDaEtapa(colunas, "leads");
  if (!coluna) throw new ErroExt(409, "Não existe a coluna de entrada (Novos) no funil");

  const lead = await prisma.lead.create({
    data: { phoneNumber: telefone, profileName: nome || null, empresa: empresa || null, leadOrigin: "INBOUND", organizationId: org, kanbanColumnId: coluna.id, lastActivityAt: new Date() },
    select: { id: true },
  });
  await registrarCriacaoLead({ leadId: lead.id, coluna, ator: u.email });
  await registrar(lead.id, "STATUS_CHANGE", `Lead criado pela extensão do WhatsApp por ${u.nome}`, u);
  return { leadId: lead.id, existente: false };
}

// ─── Mover ───────────────────────────────────────────────────────────────────────────────────────

export async function moverEtapa(leadId: string, p: { para: unknown; motivoId?: unknown; motivoDetalhe?: unknown }, u: UsuarioExtensao) {
  await exigirLead(leadId);
  if (typeof p.para !== "string" || !(CHAVES_COLUNA_V2 as readonly string[]).includes(p.para)) throw new ErroExt(400, "Etapa inválida");
  const col = defColunaV2(p.para as ColunaV2);
  const motivoId = typeof p.motivoId === "string" && p.motivoId ? p.motivoId : null;
  const motivoDetalhe = typeof p.motivoDetalhe === "string" ? p.motivoDetalhe.trim().slice(0, 500) || null : null;
  let motivoNome: string | null = null;
  if (col.chave === "perdido") {
    if (!motivoId) throw new ErroExt(400, "Escolha o motivo da perda");
    const lista = (await motivosDoLead(leadId)) ?? [];
    const m = lista.find((x) => x.id === motivoId);
    if (!m) throw new ErroExt(400, "Motivo inválido para esta etapa");
    motivoNome = m.nome;
  }
  const r = await moverNoFunil({ leadId, para: col.destino, ator: u.email, motivoId: col.chave === "perdido" ? motivoId : null, motivoDetalhe });
  if (!r.ok) throw new ErroExt(409, r.erro);
  if (r.mudou) await registrar(leadId, "STATUS_CHANGE", `Movido para ${col.nome}${motivoNome ? ` (${motivoNome}${motivoDetalhe ? `: ${motivoDetalhe}` : ""})` : ""} pela extensão`, u);
  return { ok: true as const, mudou: r.mudou };
}

// ─── Tarefas ─────────────────────────────────────────────────────────────────────────────────────

/** Contato do Comercial do lead (pela ponte leadId; senão pelo telefone; senão cria). */
async function contatoDoLead(l: { id: string; phoneNumber: string; profileName: string | null; email: string | null }): Promise<string> {
  const porLead = await prisma.comContato.findUnique({ where: { leadId: l.id }, select: { id: true } });
  if (porLead) return porLead.id;
  const porTel = await prisma.comContato.findFirst({ where: { telefone: l.phoneNumber, tipo: "PESSOA", leadId: null }, select: { id: true } });
  if (porTel) return (await prisma.comContato.update({ where: { id: porTel.id }, data: { leadId: l.id }, select: { id: true } })).id;
  return (await prisma.comContato.create({
    data: { tipo: "PESSOA", nome: l.profileName?.trim() || `Lead ${l.phoneNumber.slice(-4)}`, telefone: l.phoneNumber, email: l.email, origem: "Extensão do WhatsApp", leadId: l.id },
    select: { id: true },
  })).id;
}

export async function criarTarefaDoLead(p: { leadId: unknown; titulo: unknown; prazoEm?: unknown }, u: UsuarioExtensao) {
  const l = await exigirLead(p.leadId);
  const titulo = typeof p.titulo === "string" ? p.titulo.trim().slice(0, 200) : "";
  if (!titulo) throw new ErroExt(400, "Escreva o título da tarefa");
  let prazoEm: Date | null = null;
  if (p.prazoEm != null && p.prazoEm !== "") {
    prazoEm = typeof p.prazoEm === "string" ? new Date(p.prazoEm) : null;
    if (!prazoEm || Number.isNaN(prazoEm.getTime())) throw new ErroExt(400, "Prazo inválido");
  }
  const contatoId = await contatoDoLead(l);
  const op = await prisma.comOportunidade.findFirst({ where: { leadId: l.id, status: "EM_ANDAMENTO" }, orderBy: { criadoEm: "desc" }, select: { id: true } });
  const t = await criarTarefa({ titulo, prazoEm, contatoId, oportunidadeId: op?.id ?? null, responsavelId: u.id, origem: "MANUAL" });
  await registrar(l.id, "NOTE", `Tarefa criada: ${titulo}${prazoEm ? ` (prazo ${rotuloSlot(prazoEm)})` : ""}`, u);
  return tarefaJson(t);
}

export async function mudarTarefa(id: string, p: { status: unknown }, u: UsuarioExtensao) {
  if (p.status !== "CONCLUIDA" && p.status !== "ABERTA") throw new ErroExt(400, "Status deve ser CONCLUIDA ou ABERTA");
  const t = await prisma.comTarefa.findUnique({ where: { id }, select: { id: true, titulo: true, status: true, contato: { select: { leadId: true } }, oportunidade: { select: { leadId: true } } } });
  const leadId = t?.contato?.leadId ?? t?.oportunidade?.leadId ?? null;
  if (!t || !leadId) throw new ErroExt(404, "Tarefa não encontrada");
  let final;
  if (p.status === "CONCLUIDA") {
    final = t.status === "CONCLUIDA" ? await prisma.comTarefa.findUniqueOrThrow({ where: { id } }) : (await concluirTarefa(id)).tarefa;
  } else {
    final = await prisma.comTarefa.update({ where: { id }, data: { status: "ABERTA", concluidaEm: null } });
  }
  if (t.status !== p.status) await registrar(leadId, "NOTE", `Tarefa ${p.status === "CONCLUIDA" ? "concluída" : "reaberta"}: ${t.titulo}`, u);
  return tarefaJson(final);
}

// ─── Notas ───────────────────────────────────────────────────────────────────────────────────────

export async function criarNota(p: { leadId: unknown; texto: unknown }, u: UsuarioExtensao) {
  const l = await exigirLead(p.leadId);
  const texto = typeof p.texto === "string" ? p.texto.trim().slice(0, 4000) : "";
  if (!texto) throw new ErroExt(400, "Escreva a nota");
  return notaJson(await registrar(l.id, "NOTE", texto, u));
}

const PROMPT_RESUMO = `Você resume conversas de WhatsApp entre a Avanteza (consultoria que coloca lojas para vender no Mercado Livre e na Shopee) e um lead.
Escreva em português, para o vendedor ler em 20 segundos, no máximo 6 linhas curtas, sem inventar nada que não esteja na conversa:
- Quem é e o que vende (empresa, segmento, loja física, CNPJ, faturamento, se já vende em marketplace), só o que foi dito.
- O que ele quer ou o que travou.
- Objeções ou dúvidas.
- Combinados e próximo passo.
Sem saudação e sem markdown de título.`;

export async function resumirConversa(p: { leadId: unknown }, u: UsuarioExtensao) {
  const l = await exigirLead(p.leadId);
  const f = await fichaV2(l.id);
  const msgs = (f?.mensagens ?? []).filter((m) => m.texto.trim());
  if (!msgs.length) throw new ErroExt(400, "Não há mensagens deste lead no Vendedor IA para resumir");
  const conversa = msgs.slice(-60).map((m) => `${m.deles ? "Lead" : "Avanteza"}: ${m.texto.replace(/\s+/g, " ").slice(0, 600)}`).join("\n");
  const r = await callLLM(PROMPT_RESUMO, [], `Conversa com ${l.profileName?.trim() || "o lead"}${l.empresa ? ` (${l.empresa})` : ""}:\n\n${conversa}`, null, null, { maxTokens: 400, temperature: 0.2 });
  if (!r?.trim()) throw new ErroExt(503, "A IA não está disponível agora");
  return notaJson(await registrar(l.id, "NOTE", `Resumo da conversa (IA):\n${r.trim()}`, u));
}

// ─── Consultoria ─────────────────────────────────────────────────────────────────────────────────

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** Marca (ou remarca) a consultoria gratuita: Meet pela Central, lead em Consultoria, lembrete de 1 h automático. */
export async function marcarConsultoria(p: { leadId: unknown; inicio: unknown; email?: unknown }, u: UsuarioExtensao, agora: Date = new Date()) {
  const l = await exigirLead(p.leadId);
  const inicio = typeof p.inicio === "string" ? horarioAceitavel(p.inicio, agora) : null;
  if (!inicio) throw new ErroExt(400, "Horário inválido ou no passado");
  const email = typeof p.email === "string" && EMAIL.test(p.email.trim()) ? p.email.trim().toLowerCase() : null;
  if (typeof p.email === "string" && p.email.trim() && !email) throw new ErroExt(400, "E-mail inválido");

  const anterior = await prisma.calendarEvent.findFirst({
    where: { leadId: l.id, status: "SCHEDULED", title: { startsWith: "Consultoria Avanteza" }, startTime: { gte: new Date(agora.getTime() - 3_600_000) } },
    orderBy: { startTime: "asc" }, select: { id: true, startTime: true },
  });
  if (anterior && anterior.startTime.getTime() === inicio.getTime()) throw new ErroExt(409, "A consultoria já está marcada nesse horário");
  if (!(await slotLivre(l.organizationId, inicio, anterior?.id))) throw new ErroExt(409, "Esse horário acabou de ser ocupado. Escolha outro.");

  if (email && !l.email) await prisma.lead.update({ where: { id: l.id }, data: { email } }).catch(() => {});
  const nome = (l.profileName || l.phoneNumber).trim();
  const dados = {
    organizationId: l.organizationId, leadId: l.id, inicio, nome, empresa: l.empresa, telefone: l.phoneNumber,
    resumo: `Consultoria marcada pela extensão do WhatsApp por ${u.nome}.`, consultoria: true, email: email ?? l.email,
  };
  const r = anterior ? await remarcarConsultoria({ ...dados, eventoAnteriorId: anterior.id }) : await marcarReuniao(dados);
  await prisma.lead.update({ where: { id: l.id }, data: { reuniaoEm: inicio, lastActivityAt: agora } });
  const mv = await moverNoFunil({ leadId: l.id, para: "reuniao", ator: u.email });
  if (!mv.ok) console.error("[ext] consultoria marcada, mas o lead não foi para Consultoria:", mv.erro);
  const rotulo = rotuloSlot(inicio, agora);
  await registrar(l.id, "MEETING", `Consultoria gratuita ${anterior ? "remarcada" : "marcada"} pela extensão: ${rotulo}${r.meetLink ? ` (${r.meetLink})` : ""}`, u);
  return { id: r.eventoId, inicio: inicio.toISOString(), meet: r.meetLink ?? null, rotulo };
}
