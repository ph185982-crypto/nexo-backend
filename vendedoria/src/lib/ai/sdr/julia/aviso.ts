// Aviso da consultoria marcada ao dono (formato pedido em 26/12/2026). Sai em 3 mensagens no WhatsApp, para copiar cada
// uma com um toque: 1) resumo do lead com horário, link e Receita; 2) só o nome do grupo; 3) só a mensagem para o grupo.
import { partesBRT } from "@/lib/agenda/slots";
import { SEPARADOR_AVISO } from "@/lib/whatsapp/aviso-dono-regras";
import { pareceNegocio } from "../handoff-gate";
import type { SDRSession } from "../types";
import { cnpjAtivo, lojaOuEstoque } from "./icp";
import { faturamentoInformado, formatarCnpj, negocioDaReceita, pontosDeAtencao, tempoAberta, type DadosReceita } from "./cnpj-lead";
import { nomeDaPessoa, primeiroNome } from "./motor";

export interface LeadDoAviso { phoneNumber: string; profileName: string | null; adHeadline?: string | null; adSourceId?: string | null }

const DIAS = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];
const dois = (n: number) => String(n).padStart(2, "0");
function quando(d: Date) {
  const p = partesBRT(d);
  return { dia: DIAS[p.diaSemana], data: `${dois(p.dia)}/${dois(p.mes)}`, hora: `${p.hora}h${p.minuto ? dois(p.minuto) : ""}` };
}

/** Nome do negócio: o que o lead disse; senão o da Receita; senão o do perfil, quando é nome de loja (frase de perfil não é). */
export function nomeDoNegocio(s: SDRSession, perfil: string | null): string | null {
  const doPerfil = pareceNegocio(perfil) ? perfil!.trim() : null;
  return s.empresa?.trim() || negocioDaReceita(s.receita) || doPerfil;
}

export function nomeDoGrupo(s: SDRSession, perfil: string | null, inicio: Date | null): string {
  const quem = [primeiroNome(s, perfil), nomeDoNegocio(s, perfil)].filter(Boolean).join(" | ").slice(0, 60).trim() || "cliente";
  const q = inicio ? quando(inicio) : null;
  return `Diagnóstico ${quem}${q ? ` - ${q.data} às ${q.hora}` : ""} Avanteza`;
}

export function mensagemDoGrupo(s: SDRSession, perfil: string | null, inicio: Date | null, meet: string | null): string {
  const nome = primeiroNome(s, perfil);
  const negocio = nomeDoNegocio(s, perfil);
  const q = inicio ? quando(inicio) : null;
  const alvo = negocio ? `a ${negocio}` : lojaOuEstoque(s) === true ? "a sua loja" : "o seu caso";
  return [
    `Oi${nome ? `, ${nome}` : ""}! Tudo bem? Aqui é o Pedro, da Avanteza 👋`,
    "",
    `Criei este grupo pra nossa consultoria gratuita.${q ? " Ficou assim:" : " Qual o melhor dia e horário pra você?"}`,
    ...(q ? ["", `📅 ${q.dia}, ${q.data}, às ${q.hora}`, "⏱️ 45 minutos, por vídeo", ...(meet ? [`🎥 ${meet}`] : [])] : []),
    "",
    `Vou olhar ${alvo} com você e te mostrar um plano de 3 ações pros próximos 30 dias nos marketplaces.`,
    "",
    "Pra render mais, manda aqui a foto dos 3 produtos principais, com o preço de venda (se já mandou, não precisa repetir).",
    ...(q ? ["", "Pode me confirmar se esse horário está certo pra você?"] : []),
  ].join("\n");
}

export function blocoReceita(s: SDRSession, agora: Date = new Date()): string[] {
  const d: DadosReceita | null | undefined = s.receita;
  if (!s.cnpj_numero) return [`🏢 *CNPJ:* ${cnpjAtivo(s) === false ? "não tem" : cnpjAtivo(s) ? "tem, mas não mandou o número" : "não informado"}`];
  if (!d) return [`🏢 *CNPJ:* ${formatarCnpj(s.cnpj_numero)}`, "A Receita não respondeu agora. Vale conferir antes da reunião."];
  const pontos = pontosDeAtencao(s, d, agora);
  return [
    "🏢 *RECEITA FEDERAL*",
    `*${d.nome_fantasia || d.razao_social}*`,
    ...(d.nome_fantasia && d.nome_fantasia !== d.razao_social ? [`Razão social: ${d.razao_social}`] : []),
    `CNPJ: ${formatarCnpj(d.cnpj)}${d.situacao ? ` (${d.situacao.toLowerCase()})` : ""}`,
    [d.porte, d.abertura ? `aberta há ${tempoAberta(d.abertura, agora)}` : null, d.cidade].filter(Boolean).join(" · "),
    ...(d.atividade ? [`Atividade: ${d.atividade}`] : []),
    ...(d.capital ? [`Capital social: ${d.capital.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 })}`] : []),
    ...(d.socios.length ? [`Sócios: ${d.socios.join(", ")}`] : []),
    ...(pontos.length ? ["", "⚠️ *PARA A REUNIÃO*", ...pontos.map((p) => `• ${p}`)] : []),
  ];
}

export function resumoDoLead(lead: LeadDoAviso, s: SDRSession, inicio: Date | null, meet: string | null, o: { titulo?: string; agora?: Date } = {}): string {
  const pessoa = nomeDaPessoa(s, lead.profileName);
  const negocio = nomeDoNegocio(s, lead.profileName);
  const nome = pessoa ?? negocio ?? "Nome não informado";
  const perfil = lead.profileName?.trim();
  const q = inicio ? quando(inicio) : null;
  const loja = lojaOuEstoque(s), cnpj = cnpjAtivo(s);
  const fora = [loja === false ? "sem loja/estoque" : null, cnpj === false ? "sem CNPJ" : null].filter(Boolean).join(" e ");
  const frase = (s.frase_chave || s.problema_principal || "").trim();
  return [
    o.titulo ?? (q ? `${fora ? "📅" : "🔥"} *CONSULTORIA MARCADA*` : "🔥 *LEAD PRONTO: COMBINE O HORÁRIO*"),
    ...(q ? [`*${q.dia}, ${q.data}, às ${q.hora}*`] : []),
    "",
    `👤 *${nome}*${negocio && negocio !== nome ? ` | ${negocio}` : ""}`,
    ...(!pessoa && perfil && perfil !== negocio ? [`(perfil do WhatsApp: "${perfil}")`] : []),
    `📱 +${lead.phoneNumber}`,
    ...(q ? [`🎥 ${meet ?? "Sem link ainda: confira o Google Agenda"}`] : []),
    "",
    "📋 *PASSAGEM DO SDR*",
    passagem(lead, s),
    "",
    `💰 *Faturamento: ${faturamentoInformado(s.faixa_faturamento) ?? "não informado"}*`,
    `Vende: ${s.segmento?.trim() || "não informado"}`,
    `Loja/estoque: ${loja === null ? "não informado" : loja ? s.tipo_estoque || "sim" : "não"}`,
    `Marketplaces hoje: ${s.marketplace_atual?.length ? s.marketplace_atual.join(", ") : "nenhum informado"}`,
    ...(frase ? [`"${frase}"`] : []),
    ...(lead.adHeadline?.trim() || lead.adSourceId ? [`Anúncio: ${lead.adHeadline?.trim() || lead.adSourceId}`] : []),
    "",
    ...blocoReceita(s, o.agora),
  ].join("\n");
}

/** O resumo que um SDR passaria ao consultor, só com o que o lead contou. */
function passagem(lead: LeadDoAviso, s: SDRSession): string {
  const nome = primeiroNome(s, lead.profileName), negocio = nomeDoNegocio(s, lead.profileName);
  const loja = lojaOuEstoque(s), fat = faturamentoInformado(s.faixa_faturamento);
  const quem = nome && negocio ? `${nome}, da ${negocio}` : nome ?? negocio ?? "este lead";
  const fatos = [
    s.segmento?.trim() ? `vende ${s.segmento.trim()}` : null,
    loja === null ? null : loja ? `tem ${s.tipo_estoque || "loja ou estoque próprio"}` : "ainda não tem loja nem estoque",
    fat ? `fatura ${fat}` : null,
    s.marketplace_atual?.length ? `já vende em ${s.marketplace_atual.join(", ")}` : null,
  ].filter(Boolean) as string[];
  const lista = fatos.length > 1 ? `${fatos.slice(0, -1).join(", ")} e ${fatos.at(-1)}` : fatos[0];
  return `Pedro, passando pra você: ${quem}.${lista ? ` ${lista.charAt(0).toUpperCase()}${lista.slice(1)}.` : ""}`;
}

/** Descrição do evento no Google Agenda. O lead convidado por e-mail vê este texto: nada de faturamento, Receita ou avaliação. */
export function descricaoDaAgenda(lead: LeadDoAviso, s: SDRSession): string {
  const negocio = nomeDoNegocio(s, lead.profileName);
  return [
    "Consultoria gratuita com um consultor da Avanteza: 45 minutos por vídeo.",
    "No fim, um plano de 3 ações para os próximos 30 dias nos marketplaces.",
    ...(negocio ? ["", `Empresa: ${negocio}`] : []),
  ].join("\n");
}

/** O aviso inteiro (resumo + nome do grupo + mensagem pronta), com o separador que a entrega usa para partir. */
export function avisoDaConsultoria(lead: LeadDoAviso, s: SDRSession, inicio: Date | null, meet: string | null, o: { titulo?: string; agora?: Date } = {}): string {
  return [
    `${resumoDoLead(lead, s, inicio, meet, o)}\n\n👇 Abaixo: o nome do grupo e a mensagem, é só copiar.`,
    nomeDoGrupo(s, lead.profileName, inicio),
    mensagemDoGrupo(s, lead.profileName, inicio, meet),
  ].join(SEPARADOR_AVISO);
}

/** O lead disse o nome depois de a consultoria já estar marcada: nome do grupo e mensagem pronta de novo, corrigidos. */
export function avisoNomeDepois(lead: LeadDoAviso, s: SDRSession, meet: string | null): string {
  const inicio = s.horario_reuniao ? new Date(s.horario_reuniao) : null;
  const q = inicio ? quando(inicio) : null;
  return [
    [`👤 *CHEGOU O NOME: ${nomeDaPessoa(s, null) ?? "não informado"}*`, `📱 +${lead.phoneNumber}`, ...(q ? [`Consultoria: ${q.dia}, ${q.data}, às ${q.hora}`] : []), "", "👇 Nome do grupo e mensagem corrigidos, use estes:"].join("\n"),
    nomeDoGrupo(s, lead.profileName, inicio),
    mensagemDoGrupo(s, lead.profileName, inicio, meet),
  ].join(SEPARADOR_AVISO);
}

/** O lead mandou o CNPJ depois de a consultoria já estar marcada. */
export function avisoCnpjDepois(lead: LeadDoAviso, s: SDRSession): string {
  const inicio = s.horario_reuniao ? new Date(s.horario_reuniao) : null;
  return [
    [`🏢 *CHEGOU O CNPJ* de ${(primeiroNome(s, lead.profileName) ?? lead.profileName ?? `+${lead.phoneNumber}`).trim()}`, `📱 +${lead.phoneNumber}`, "", ...blocoReceita(s), "", "👇 Nome do grupo com a empresa:"].join("\n"),
    nomeDoGrupo(s, lead.profileName, inicio),
  ].join(SEPARADOR_AVISO);
}
