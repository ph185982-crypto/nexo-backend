// Painel da extensão: tudo o que a barra lateral do WhatsApp Web mostra de um lead, numa ida e volta.
// Reusa o funil v2 (cartão, próxima ação, ficha) — a extensão vê o mesmo que o Funil da Central.
import { prisma } from "@/lib/prisma/client";
import { fichaV2, type CartaoV2 } from "@/lib/crm/funil-v2-servidor";
import { COLUNAS_V2, haQuanto, semResposta, FIM_CONSULTORIA_MIN, type ColunaV2 } from "@/lib/crm/funil-v2";
import { motivosParaPerda } from "@/lib/crm/funil-unico-servidor";
import { buscarSlotsConsultoria, ocupadosDaOrg } from "@/lib/agenda/reuniao";
import { horariosLivresConsultoria, rotuloSlot, type Slot } from "@/lib/agenda/slots";
import { loadSdrSession } from "@/lib/ai/sdr/session";
import { variantesTelefone } from "./telefone";
import { dataDaConsultoria, modeloMeta, modelosDeRetomada, primeiroNome, retomadaIndicada, type Modelo, type Valores } from "./modelos";

const BASE = "https://app.avanteza.com.br";
const DIA = 86_400_000;

export const linkDoLead = (leadId: string) => `${BASE}/comercial/funil?lead=${encodeURIComponent(leadId)}`;

/** Lead do telefone (com e sem o 9º dígito); o mais recente se houver mais de um. */
export async function leadDoTelefone(telefone: string) {
  const v = variantesTelefone(telefone);
  if (!v.length) return null;
  return prisma.lead.findFirst({ where: { phoneNumber: { in: v } }, orderBy: [{ lastActivityAt: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }], select: { id: true, organizationId: true } });
}

export interface Acao { id: string; rotulo: string; para?: ColunaV2; motivoSugerido?: string; pedeMotivo?: boolean; tipo: "mover" | "consultoria" }

const PERDIDO: Acao = { id: "perdido", rotulo: "Perdido…", para: "perdido", pedeMotivo: true, tipo: "mover" };
const MARCAR: Acao = { id: "marcar_consultoria", rotulo: "Marcar consultoria", tipo: "consultoria" };

/** Botões do painel conforme a etapa (a consultoria que já passou pede o resultado). */
export function acoesDoCartao(c: Pick<CartaoV2, "coluna" | "reuniaoEm">, agora: Date): Acao[] {
  switch (c.coluna) {
    case "leads":
    case "followup":
      return [MARCAR, { id: "qualificar", rotulo: "Respondeu → Qualificação", para: "qualificacao", tipo: "mover" }, PERDIDO];
    case "qualificacao":
      return [MARCAR, PERDIDO];
    case "reuniao": {
      const passou = !!c.reuniaoEm && agora.getTime() > new Date(c.reuniaoEm).getTime() + FIM_CONSULTORIA_MIN * 60_000;
      if (!c.reuniaoEm) return [MARCAR, PERDIDO];
      if (passou) return [
        { id: "aconteceu", rotulo: "Aconteceu → Proposta", para: "proposta", tipo: "mover" },
        { id: "nao_compareceu", rotulo: "Não compareceu", para: "perdido", motivoSugerido: "Não compareceu", pedeMotivo: true, tipo: "mover" },
        { id: "remarcar", rotulo: "Remarcar consultoria", tipo: "consultoria" },
      ];
      return [{ id: "remarcar", rotulo: "Remarcar consultoria", tipo: "consultoria" }, PERDIDO];
    }
    case "proposta":
      return [{ id: "aceitou", rotulo: "Aceitou → Contrato", para: "contrato", tipo: "mover" }, PERDIDO];
    case "contrato":
      return [{ id: "assinou", rotulo: "Assinou → Ganho", para: "ganho", tipo: "mover" }, PERDIDO];
    case "perdido":
      return [{ id: "reabrir", rotulo: "Reabrir → Qualificação", para: "qualificacao", tipo: "mover" }, MARCAR];
    default:
      return [];
  }
}

export const colunasParaMover = () => COLUNAS_V2.map((c) => ({ chave: c.chave, nome: c.nome }));

function cartaoDoPainel(c: CartaoV2, agora: Date) {
  const sinais = { ultimaDoLead: c.ultimaDoLead ? new Date(c.ultimaDoLead) : null, ultimaNossa: c.ultimaNossa ? new Date(c.ultimaNossa) : null };
  const alerta = semResposta(sinais, agora)
    ? { texto: `O lead escreveu ${haQuanto(sinais.ultimaDoLead!, agora)} e ninguém respondeu`, desde: c.ultimaDoLead! }
    : c.acao.urgente && c.acao.tom === "parado" ? { texto: c.acao.texto, desde: c.etapaDesdeEm } : null;
  return {
    coluna: c.coluna, colunaNome: COLUNAS_V2.find((x) => x.chave === c.coluna)!.nome, tentativa: c.tentativa,
    diasNaEtapa: Math.max(0, Math.floor((agora.getTime() - new Date(c.etapaDesdeEm).getTime()) / DIA)), etapaDesdeEm: c.etapaDesdeEm,
    reuniaoEm: c.reuniaoEm, meet: c.meet, acao: c.acao, alerta,
    oportunidade: c.oportunidade ? { id: c.oportunidade.id, valor: c.oportunidade.valor, link: linkDoLead(c.id) } : null,
    linkFunil: linkDoLead(c.id), motivo: c.motivo,
  };
}

/** Horários de consultoria: os 2 que a Júlia ofereceria + até `extras` livres. Sem resposta da agenda em 3 s, vazio. */
export async function horariosDeConsultoria(organizationId: string, agora: Date, extras = 4): Promise<Slot[]> {
  const comPrazo = <T>(p: Promise<T>, padrao: T) => Promise.race([p.catch(() => padrao), new Promise<T>((r) => setTimeout(() => r(padrao), 3000))]);
  const ocupados = await comPrazo(ocupadosDaOrg(organizationId, agora), null);
  if (!ocupados) return [];
  const doisDaJulia = await comPrazo(buscarSlotsConsultoria(organizationId, agora), [] as Slot[]);
  const mais = horariosLivresConsultoria({ agora, ocupados }).filter((s) => !doisDaJulia.some((d) => d.iso === s.iso)).slice(0, extras);
  return [...doisDaJulia, ...mais];
}

/** Valores dos {campos} dos modelos para este lead. */
async function valoresDoLead(c: CartaoV2, empresaDaSessao: string | null, organizationId: string, agora: Date): Promise<Valores> {
  const slots = await horariosDeConsultoria(organizationId, agora, 0);
  return {
    nome: primeiroNome(c.nome), empresa: c.empresa?.trim() || empresaDaSessao?.trim() || null,
    horario_1: slots[0]?.label ?? null, horario_2: slots[1]?.label ?? null,
    data_consultoria: c.reuniaoEm ? dataDaConsultoria(new Date(c.reuniaoEm), agora) : null,
  };
}

export async function modelosDoLead(c: CartaoV2, empresaDaSessao: string | null, organizationId: string, agora: Date): Promise<Modelo[]> {
  const [v, metas] = await Promise.all([
    valoresDoLead(c, empresaDaSessao, organizationId, agora),
    prisma.templateProspeccao.findMany({ where: { organizationId, ativo: true, corpoTexto: { not: null } }, orderBy: { updatedAt: "desc" }, take: 20, select: { id: true, nomeTemplateMeta: true, corpoTexto: true, variaveis: true } }).catch(() => []),
  ]);
  const indicado = retomadaIndicada({
    coluna: c.coluna, etapaDesdeEm: new Date(c.etapaDesdeEm), reuniaoEm: c.reuniaoEm ? new Date(c.reuniaoEm) : null,
    ultimaDoLead: c.ultimaDoLead ? new Date(c.ultimaDoLead) : null, ultimaNossa: c.ultimaNossa ? new Date(c.ultimaNossa) : null, motivo: c.motivo,
  }, agora);
  return [
    ...modelosDeRetomada(v, indicado),
    ...metas.map((t) => modeloMeta({ id: t.id, nome: t.nomeTemplateMeta, corpo: t.corpoTexto!, variaveis: t.variaveis }, v)),
  ];
}

const inicioDoDiaBRT = (agora: Date) => { const b = new Date(agora.getTime() - 3 * 3_600_000); return new Date(Date.UTC(b.getUTCFullYear(), b.getUTCMonth(), b.getUTCDate(), 3)); };

const SELECT_TAREFA = { id: true, titulo: true, prazoEm: true, status: true, concluidaEm: true } as const;
export const tarefaJson = (t: { id: string; titulo: string; prazoEm: Date | null; status: string; concluidaEm: Date | null }, agora = new Date()) => ({
  id: t.id, titulo: t.titulo, prazoEm: t.prazoEm?.toISOString() ?? null, status: t.status as "ABERTA" | "CONCLUIDA",
  concluidaEm: t.concluidaEm?.toISOString() ?? null, atrasada: t.status === "ABERTA" && !!t.prazoEm && t.prazoEm < agora,
});

export const filtroTarefasDoLead = (leadId: string) => ({ OR: [{ contato: { leadId } }, { oportunidade: { leadId } }] });

export async function tarefasDoLead(leadId: string, agora: Date = new Date()) {
  const [abertas, feitas] = await Promise.all([
    prisma.comTarefa.findMany({ where: { ...filtroTarefasDoLead(leadId), status: "ABERTA" }, orderBy: [{ prazoEm: { sort: "asc", nulls: "last" } }, { criadoEm: "asc" }], take: 20, select: SELECT_TAREFA }),
    prisma.comTarefa.findMany({ where: { ...filtroTarefasDoLead(leadId), status: "CONCLUIDA", concluidaEm: { gte: inicioDoDiaBRT(agora) } }, orderBy: { concluidaEm: "desc" }, take: 20, select: SELECT_TAREFA }),
  ]);
  return { abertas: abertas.map((t) => tarefaJson(t, agora)), concluidasHoje: feitas.map((t) => tarefaJson(t, agora)) };
}

export async function notasDoLead(leadId: string) {
  const n = await prisma.leadActivity.findMany({ where: { leadId, type: "NOTE" }, orderBy: { createdAt: "desc" }, take: 10, select: { id: true, description: true, createdBy: true, createdAt: true, origem: true } });
  return n.map((x) => ({ id: x.id, texto: x.description, autor: x.createdBy, em: x.createdAt.toISOString(), origem: x.origem }));
}

/** O que a Júlia coletou (sessão da conversa) com o que está gravado no lead por cima. */
export async function qualificacaoDoLead(leadId: string, conversaId: string | null) {
  const [l, s] = await Promise.all([
    prisma.lead.findUnique({ where: { id: leadId }, select: { lojaFisica: true, cnpjStatus: true, segmento: true, faturamentoMensal: true, dorPrincipal: true } }),
    conversaId ? loadSdrSession(conversaId).catch(() => null) : Promise.resolve(null),
  ]);
  const vazio = (x: string | null | undefined) => (x && x.trim() ? x.trim() : null);
  const loja = vazio(l?.lojaFisica) ?? (s?.loja_fisica === "sim" ? "Sim" : s?.loja_fisica === "nao" ? "Não" : null);
  const fat = l?.faturamentoMensal != null ? `R$ ${l.faturamentoMensal.toLocaleString("pt-BR")}/mês` : vazio(s?.faturamento_total);
  const canais = [...new Set([...(s?.canais_atuais ?? []), ...(s?.marketplace_atual ?? [])].filter(Boolean))];
  return {
    empresa: vazio(s?.empresa),
    qualificacao: {
      lojaFisica: loja, cnpj: vazio(l?.cnpjStatus) ?? vazio(s?.cnpj), segmento: vazio(l?.segmento) ?? vazio(s?.segmento), faturamento: fat,
      canais, jaVendeMarketplace: s ? (s.ja_vende_marketplace || (s.marketplace_atual?.length ?? 0) > 0 ? true : s.status === "novo" ? null : false) : null,
      produtoIndicado: vazio(s?.produto_indicado), dor: vazio(l?.dorPrincipal) ?? vazio(s?.problema_principal), tipoEstoque: vazio(s?.tipo_estoque),
    },
  };
}

export async function montarPainel(leadId: string, agora: Date = new Date()) {
  const f = await fichaV2(leadId, agora);
  if (!f) return null;
  const lead = await prisma.lead.findUnique({ where: { id: leadId }, select: { organizationId: true, adSourceId: true } });
  const c = f.cartao;
  const [q, tarefas, notas, eventos] = await Promise.all([
    qualificacaoDoLead(leadId, c.conversaId),
    tarefasDoLead(leadId, agora),
    notasDoLead(leadId),
    prisma.calendarEvent.findMany({ where: { leadId, title: { startsWith: "Consultoria Avanteza" } }, orderBy: { startTime: "desc" }, take: 5, select: { id: true, startTime: true, googleMeetLink: true, status: true } }),
  ]);
  const modelos = await modelosDoLead(c, q.empresa, lead!.organizationId, agora);
  return {
    encontrado: true as const,
    lead: { id: c.id, nome: c.nome, telefone: c.telefone, empresa: c.empresa ?? q.empresa, email: f.dados.email, faturamentoMensal: c.faturamentoMensal, icpQualificado: c.icpQualificado, anuncio: c.anuncio },
    cartao: cartaoDoPainel(c, agora),
    acoes: acoesDoCartao(c, agora),
    colunas: colunasParaMover(),
    qualificacao: q.qualificacao,
    consultorias: eventos.map((e) => ({ id: e.id, inicio: e.startTime.toISOString(), meet: e.googleMeetLink, status: e.status as "SCHEDULED" | "COMPLETED" | "CANCELLED" })),
    tarefas,
    notas,
    modelos,
  };
}

export async function cartaoEAcoes(leadId: string, agora: Date = new Date()) {
  const f = await fichaV2(leadId, agora);
  if (!f) return null;
  return { cartao: cartaoDoPainel(f.cartao, agora), acoes: acoesDoCartao(f.cartao, agora), colunas: colunasParaMover() };
}

export async function motivosDoLead(leadId: string) {
  const m = await motivosParaPerda(leadId);
  return m ? m.motivos : null;
}

export { rotuloSlot };
