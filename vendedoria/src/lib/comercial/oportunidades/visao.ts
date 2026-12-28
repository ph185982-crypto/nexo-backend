// Tela da oportunidade (28/12/2026): tudo o que ela mostra, numa leitura só. Aceita o id da oportunidade ou o id do lead
// (no funil, quem ainda está com a IA pode não ter oportunidade aberta). A etapa de verdade é a do LEAD — a mesma do
// funil; a etapa própria da oportunidade só vale quando ela não tem lead.
import { prisma } from "@/lib/prisma/client";
import { fichaV2 } from "@/lib/crm/funil-v2-servidor";
import { COLUNAS_V2 } from "@/lib/crm/funil-v2";
import type { ProximaAcao } from "@/lib/crm/funil-v2";
import { codigoOportunidade, diasDesde } from "@/lib/comercial/funil/encerramento";
import { montarLinha, nomeLimpo, type ItemLinha, type MensagemLinha } from "./linha";

export interface EtapaVisao { chave: string; nome: string }
export interface VisaoOportunidade {
  /** id que abriu a tela (oportunidade ou lead). */
  id: string;
  oportunidadeId: string | null;
  leadId: string | null;
  codigo: string | null;
  nome: string;
  situacao: "aberta" | "ganha" | "perdida";
  motivo: string | null;
  /** "lead": move pelo funil; "oportunidade": sem lead, move pelas etapas do funil do Comercial. */
  modo: "lead" | "oportunidade";
  etapas: EtapaVisao[];
  etapa: string;
  finais: { ganho: string | null; perdido: string | null };
  valor: number;
  valorPadrao: boolean;
  cliente: {
    nome: string; telefone: string | null; email: string | null; empresa: string | null; segmento: string | null;
    cnpj: string | null; /** O número veio da conversa e ainda não está no cadastro. */ cnpjDaConversa: boolean; pessoaJuridica: boolean;
  };
  anuncio: { nome: string; url: string | null } | null;
  origem: string | null;
  chegouEm: string;
  faturamentoMensal: number | null;
  lojaFisica: string | null;
  dor: string | null;
  acao: ProximaAcao | null;
  consultoria: { inicio: string; meet: string | null } | null;
  conversaHref: string | null;
  responsavel: string | null;
  entregaId: string | null;
  edicao: { valorUnico: number; valorMensal: number; probabilidade: string | null; finalizaEm: string | null; responsavelId: string | null; tags: string[]; comProdutos: boolean } | null;
  diasParada: number;
  linha: ItemLinha[];
}

const num = (d: { toString(): string } | null | undefined) => (d ? Number(d.toString()) : 0);
const so = (t: string | null | undefined) => (t ?? "").replace(/\D/g, "");

/** Oportunidade pelo id dela ou pelo id do lead (a em andamento; senão, a mais recente). */
export async function localizar(id: string): Promise<{ oportunidadeId: string | null; leadId: string | null } | null> {
  const op = await prisma.comOportunidade.findUnique({ where: { id }, select: { id: true, leadId: true, pessoa: { select: { leadId: true } }, contato: { select: { leadId: true } } } });
  if (op) return { oportunidadeId: op.id, leadId: op.leadId ?? op.pessoa?.leadId ?? op.contato.leadId ?? null };
  const lead = await prisma.lead.findUnique({ where: { id }, select: { id: true } });
  if (!lead) return null;
  const doLead = await prisma.comOportunidade.findFirst({ where: { leadId: id }, orderBy: [{ status: "asc" }, { criadoEm: "desc" }], select: { id: true } });
  return { oportunidadeId: doLead?.id ?? null, leadId: id };
}

/** Só http(s) vira link. A prévia de status do WhatsApp não abre no computador: não serve como link do anúncio. */
export function linkDeAnuncio(url: string | null | undefined): string | null {
  if (!url || !/^https?:\/\//i.test(url) || /^https?:\/\/wa\.me\/wamo\//i.test(url)) return null;
  return url;
}
async function anuncioDoLead(l: { adHeadline: string | null; adSourceId: string | null; adSourceUrl: string | null }): Promise<VisaoOportunidade["anuncio"]> {
  if (!l.adSourceId && !l.adHeadline) return null;
  let nome = l.adHeadline;
  let url = linkDeAnuncio(l.adSourceUrl);
  if (!url && l.adSourceId) {
    // Outro lead do mesmo anúncio veio pelo feed ou pelo Instagram: o link dele abre o mesmo anúncio.
    const outro = await prisma.lead.findFirst({
      where: { adSourceId: l.adSourceId, adSourceUrl: { not: null }, NOT: { adSourceUrl: { contains: "wa.me/wamo" } } },
      orderBy: { createdAt: "desc" }, select: { adSourceUrl: true, adHeadline: true },
    });
    url = linkDeAnuncio(outro?.adSourceUrl);
    if (outro?.adHeadline) nome = outro.adHeadline;
  }
  return { nome: nome ?? `Anúncio ${l.adSourceId}`, url };
}

const CONTATO = { select: { id: true, tipo: true, nome: true, telefone: true, email: true, documento: true, segmento: true, empresa: { select: { id: true, nome: true, documento: true, segmento: true, email: true } } } } as const;

export async function visaoDaOportunidade(id: string, agora: Date = new Date()): Promise<VisaoOportunidade | null> {
  const achado = await localizar(id);
  if (!achado) return null;
  const { oportunidadeId, leadId } = achado;
  const [op, ficha, lead, pessoaDoLead, conversa] = await Promise.all([
    oportunidadeId ? prisma.comOportunidade.findUnique({
      where: { id: oportunidadeId },
      include: {
        contato: CONTATO, pessoa: CONTATO, etapa: { select: { id: true, nome: true, tipo: true } }, motivo: { select: { nome: true } }, responsavel: { select: { name: true } },
        funil: { select: { etapas: { orderBy: { ordem: "asc" }, select: { id: true, nome: true, tipo: true } } } }, entrega: { select: { id: true } }, _count: { select: { produtos: true } },
        feedbacks: { orderBy: { criadoEm: "desc" }, take: 200 },
      },
    }) : null,
    leadId ? fichaV2(leadId, agora, 400) : null,
    leadId ? prisma.lead.findUnique({ where: { id: leadId }, select: { adHeadline: true, adSourceId: true, adSourceUrl: true, notes: { orderBy: { createdAt: "desc" }, take: 100 } } }) : null,
    leadId ? prisma.comContato.findUnique({ where: { leadId }, ...CONTATO }) : null,
    leadId ? prisma.whatsappConversation.findFirst({ where: { leadId }, orderBy: { lastMessageAt: { sort: "desc", nulls: "last" } }, select: { sessaoProspeccao: true } }) : null,
  ]);
  if (!op && !ficha) return null;

  const cartao = ficha?.cartao ?? null;
  const empresa = op?.contato.tipo === "EMPRESA" ? op.contato : op?.pessoa?.empresa ?? op?.contato.empresa ?? pessoaDoLead?.empresa ?? null;
  const pessoa = op?.pessoa ?? (op?.contato.tipo === "PESSOA" ? op.contato : null) ?? pessoaDoLead;
  const sdr = (conversa?.sessaoProspeccao as { sdr?: { cnpj_numero?: string } } | null)?.sdr;
  const doCadastro = [empresa?.documento, pessoa?.documento].map(so).find((d) => d.length === 14) ?? null;
  const daConversa = so(sdr?.cnpj_numero).length === 14 ? so(sdr?.cnpj_numero) : null;

  const mensagens: MensagemLinha[] = ficha?.mensagens ?? [];
  const importadas = op ? await prisma.comMensagem.findMany({
    where: { contatoId: { in: [op.contatoId, ...(op.pessoaId ? [op.pessoaId] : [])] }, ...(mensagens.length ? { origem: { not: "VENDEDOR_IA" } } : {}) },
    orderBy: { enviadaEm: "desc" }, take: 300, select: { id: true, deMim: true, texto: true, enviadaEm: true },
  }) : [];
  const etapasDaOp = op && !cartao ? await prisma.comHistoricoEtapa.findMany({ where: { oportunidadeId: op.id }, orderBy: { entrouEm: "desc" }, take: 40, select: { paraEtapaNome: true, entrouEm: true, origem: true, motivo: true } }) : [];
  // "Júlia"/usuário: as notas do lead guardam quem escreveu pelo id.
  const autores = [...new Set((lead?.notes ?? []).map((n) => n.createdBy).filter((x): x is string => !!x))];
  const nomes = new Map((autores.length ? await prisma.user.findMany({ where: { id: { in: autores } }, select: { id: true, name: true } }) : []).map((u) => [u.id, u.name]));

  const linha = montarLinha({
    feedbacks: op?.feedbacks ?? [],
    notas: (lead?.notes ?? []).map((n) => ({ id: n.id, content: n.content, createdAt: n.createdAt, autorNome: n.createdBy ? nomes.get(n.createdBy) ?? null : null })),
    etapas: ficha ? ficha.historico : etapasDaOp.map((h) => ({ etapa: h.paraEtapaNome, entrou: h.entrouEm.toISOString(), origem: h.origem === "IMPORTACAO" ? "BACKFILL" : h.origem, motivo: h.motivo })),
    mensagens: [...mensagens, ...importadas.map((m) => ({ id: m.id, deles: !m.deMim, texto: m.texto, em: m.enviadaEm.toISOString() }))],
  });

  const tipo = cartao ? (cartao.etapa === "ganho" ? "ganha" : cartao.etapa === "perdido" ? "perdida" : "aberta") : op!.status === "GANHA" ? "ganha" : op!.status === "PERDIDA" ? "perdida" : "aberta";
  const etapasOp = op?.funil.etapas ?? [];
  const nomeCliente = (cartao && cartao.nome !== "Sem nome" ? cartao.nome : null) ?? pessoa?.nome ?? op?.contato.nome ?? "Sem nome";
  const futura = ficha?.consultorias.find((k) => k.status !== "CANCELLED") ?? null;

  return {
    id, oportunidadeId, leadId,
    codigo: op ? codigoOportunidade(op.numero, op.criadoEm) : null,
    nome: op ? nomeLimpo(op.nome) : cartao!.empresa ?? nomeCliente,
    situacao: tipo, motivo: cartao?.motivo ?? op?.motivo?.nome ?? null,
    modo: cartao ? "lead" : "oportunidade",
    etapas: cartao ? COLUNAS_V2.filter((c) => c.quem !== "FIM").map((c) => ({ chave: c.chave, nome: c.chave === "followup" ? "Follow-up" : c.nome })) : etapasOp.filter((e) => e.tipo === "ABERTA").map((e) => ({ chave: e.id, nome: e.nome })),
    etapa: cartao?.coluna ?? op!.etapaId,
    finais: cartao ? { ganho: "ganho", perdido: "perdido" } : { ganho: etapasOp.find((e) => e.tipo === "GANHA")?.id ?? null, perdido: etapasOp.find((e) => e.tipo === "PERDIDA")?.id ?? null },
    valor: cartao?.valor ?? num(op!.valorUnico) + num(op!.valorMensal), valorPadrao: cartao?.valorPadrao ?? false,
    cliente: {
      nome: nomeCliente, telefone: cartao?.telefone ?? pessoa?.telefone ?? op?.contato.telefone ?? null,
      email: ficha?.dados.email ?? pessoa?.email ?? op?.contato.email ?? null,
      empresa: empresa?.nome ?? cartao?.empresa ?? null, segmento: empresa?.segmento ?? ficha?.dados.segmento ?? pessoa?.segmento ?? null,
      cnpj: doCadastro ?? daConversa, cnpjDaConversa: !doCadastro && !!daConversa, pessoaJuridica: !!doCadastro,
    },
    anuncio: lead ? await anuncioDoLead(lead) : null,
    origem: op?.origem ?? null, chegouEm: cartao?.criadoEm ?? op!.criadoEm.toISOString(),
    faturamentoMensal: cartao?.faturamentoMensal ?? null, lojaFisica: ficha?.dados.lojaFisica ?? null, dor: ficha?.dados.dor ?? null,
    acao: cartao?.acao ?? null,
    consultoria: futura ? { inicio: futura.inicio, meet: futura.meet } : cartao?.reuniaoEm ? { inicio: cartao.reuniaoEm, meet: cartao.meet } : null,
    conversaHref: cartao?.conversaId ? `/crm/conversations?id=${cartao.conversaId}` : null,
    responsavel: op?.responsavel?.name ?? null, entregaId: op?.entrega?.id ?? null,
    edicao: op ? { valorUnico: num(op.valorUnico), valorMensal: num(op.valorMensal), probabilidade: op.probabilidade, finalizaEm: op.finalizaEm?.toISOString() ?? null, responsavelId: op.responsavelId, tags: op.tags, comProdutos: op._count.produtos > 0 } : null,
    diasParada: op && tipo === "aberta" ? diasDesde(op.ultimaAtividadeEm) : 0,
    linha,
  };
}
