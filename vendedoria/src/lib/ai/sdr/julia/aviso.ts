// Aviso da consultoria marcada ao dono. Sai em 2 mensagens no WhatsApp: 1) resumo do lead com horário, link, Receita e o
// link da conversa; 2) só a mensagem pronta, para copiar com um toque e mandar ao lead por este mesmo número (sem grupo
// desde 28/12/2026).
import { partesBRT } from "@/lib/agenda/slots";
import { SEPARADOR_AVISO } from "@/lib/whatsapp/aviso-dono-regras";
import { pareceNegocio } from "../handoff-gate";
import type { SDRSession } from "../types";
import { cnpjAtivo, lojaOuEstoque } from "./icp";
import { faturamentoInformado, formatarCnpj, negocioDaReceita, pontosDeAtencao, tempoAberta, type DadosReceita } from "./cnpj-lead";
import { nomeDaPessoa, primeiroNome } from "./motor";

export interface LeadDoAviso { phoneNumber: string; profileName: string | null; adHeadline?: string | null; adSourceId?: string | null; conversationId?: string | null }

export const linkDaConversa = (conversationId: string): string =>
  `${(process.env.CRM_PUBLIC_URL || "https://nexo-vendedoria.vercel.app").replace(/\/$/, "")}/crm/conversations?id=${conversationId}`;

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

/** Mensagem pronta para o Pedro mandar ao lead na conversa (a IA já avisou que ele fala por aqui). */
export function mensagemDoPedro(s: SDRSession, perfil: string | null, inicio: Date | null): string {
  const nome = primeiroNome(s, perfil), negocio = nomeDoNegocio(s, perfil);
  const p = inicio ? partesBRT(inicio) : null, q = inicio ? quando(inicio) : null;
  return [
    `Oi${nome ? `, ${nome}` : ""}! Agora é o Pedro mesmo 👋`,
    `${q ? `Sou eu que vou te atender ${p!.diaSemana % 6 === 0 ? "no" : "na"} ${q.dia.toLowerCase()}, ${q.data}, às ${q.hora}, por vídeo.` : "Sou eu que vou te atender na consultoria, por vídeo."} ${negocio ? `Já vi aqui sobre a ${negocio}.` : "Já vi aqui a sua conversa com o meu time."}`,
    !q ? "Qual o melhor dia e horário pra você?" : lojaOuEstoque(s) === false ? "Me conta: qual produto você quer vender primeiro?" : "Me conta: qual produto você mais vende hoje?",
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
  const fora = [loja === false && s.estoque_proprio !== "sim" ? "sem loja/estoque" : null, cnpj === false ? "sem CNPJ" : null].filter(Boolean).join(" e ");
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
    `Loja/estoque: ${loja === null ? "não informado" : loja ? s.tipo_estoque || "sim" : s.estoque_proprio === "sim" ? "sem loja, mas tem ou vai ter estoque próprio" : "não"}`,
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
    loja === null ? null : loja ? `tem ${s.tipo_estoque || "loja ou estoque próprio"}` : s.estoque_proprio === "sim" ? "não tem loja, mas tem ou vai ter estoque próprio" : "ainda não tem loja nem estoque",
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
    "Consultoria gratuita com o Pedro, da Avanteza: 45 minutos por vídeo.",
    "No fim, um plano de 3 ações para os próximos 30 dias nos marketplaces.",
    ...(negocio ? ["", `Empresa: ${negocio}`] : []),
  ].join("\n");
}

const comoMandar = (lead: LeadDoAviso) => lead.conversationId
  ? `👇 Mande ainda hoje a mensagem abaixo, nesta conversa:\n${linkDaConversa(lead.conversationId)}`
  : "👇 Mande ainda hoje a mensagem abaixo na conversa do lead.";

/** O aviso inteiro (resumo + mensagem pronta), com o separador que a entrega usa para partir. */
export function avisoDaConsultoria(lead: LeadDoAviso, s: SDRSession, inicio: Date | null, meet: string | null, o: { titulo?: string; agora?: Date } = {}): string {
  return [`${resumoDoLead(lead, s, inicio, meet, o)}\n\n${comoMandar(lead)}`, mensagemDoPedro(s, lead.profileName, inicio)].join(SEPARADOR_AVISO);
}

/** Consultoria remarcada: só o resumo (a apresentação do Pedro já foi). */
export function avisoRemarcada(lead: LeadDoAviso, s: SDRSession, inicio: Date, meet: string | null): string {
  return [resumoDoLead(lead, s, inicio, meet, { titulo: "🔁 *CONSULTORIA REMARCADA*" }), ...(lead.conversationId ? [`💬 ${linkDaConversa(lead.conversationId)}`] : [])].join("\n\n");
}

const quemEQuando = (lead: LeadDoAviso, s: SDRSession): string[] => {
  const q = s.horario_reuniao ? quando(new Date(s.horario_reuniao)) : null;
  return [`📱 +${lead.phoneNumber}`, ...(q ? [`Consultoria: ${q.dia}, ${q.data}, às ${q.hora}`] : [])];
};
const quemE = (lead: LeadDoAviso, s: SDRSession) => nomeDaPessoa(s, lead.profileName) ?? nomeDoNegocio(s, lead.profileName) ?? `+${lead.phoneNumber}`;

/** O lead disse o nome depois de a consultoria já estar marcada: a mensagem pronta de novo, com o nome. */
export function avisoNomeDepois(lead: LeadDoAviso, s: SDRSession): string {
  return [
    [`👤 *CHEGOU O NOME: ${nomeDaPessoa(s, null) ?? "não informado"}*`, ...quemEQuando(lead, s), "", "👇 Se ainda não mandou a mensagem, use esta, já com o nome:"].join("\n"),
    mensagemDoPedro(s, lead.profileName, s.horario_reuniao ? new Date(s.horario_reuniao) : null),
  ].join(SEPARADOR_AVISO);
}

/** O lead mandou o CNPJ depois de a consultoria já estar marcada. */
export function avisoCnpjDepois(lead: LeadDoAviso, s: SDRSession): string {
  return [`🏢 *CHEGOU O CNPJ* de ${(primeiroNome(s, lead.profileName) ?? lead.profileName ?? `+${lead.phoneNumber}`).trim()}`, `📱 +${lead.phoneNumber}`, "", ...blocoReceita(s)].join("\n");
}

/** Resposta ao pedido de confirmação: confirmou, ou quer trocar (com ou sem horário livre para oferecer). */
export function avisoConfirmacao(lead: LeadDoAviso, s: SDRSession, tipo: "confirmou" | "ofereci" | "sem_horario" | "com_voce"): string {
  return [
    tipo === "confirmou" ? `✅ *${quemE(lead, s)} CONFIRMOU A CONSULTORIA*` : `🔁 *${quemE(lead, s)} QUER TROCAR O HORÁRIO*`,
    ...quemEQuando(lead, s),
    ...(tipo === "ofereci" ? ["Já ofereci outros horários. Aviso quando a pessoa escolher."] : tipo === "sem_horario" ? ["⚠️ Não achei horário livre na agenda. Perguntei o melhor dia: combine você na conversa."] : tipo === "com_voce" ? ["Você está nessa conversa, então a IA não respondeu. Combine o novo horário por lá."] : []),
    ...(lead.conversationId ? [`💬 ${linkDaConversa(lead.conversationId)}`] : []),
  ].join("\n");
}

/** Só depois de marcar o lead disse que quer vender sem estoque: não é o perfil; quem decide se cancela é o Pedro. */
export function avisoSemEstoque(lead: LeadDoAviso, s: SDRSession, frase: string): string {
  return [
    `⚠️ *${quemE(lead, s)} QUER VENDER SEM ESTOQUE*`,
    ...quemEQuando(lead, s),
    `"${frase.trim().slice(0, 160)}"`,
    "Fora do perfil. A consultoria continua marcada: se não quiser fazer, exclua na Agenda e avise a pessoa.",
    ...(lead.conversationId ? [`💬 ${linkDaConversa(lead.conversationId)}`] : []),
  ].join("\n");
}
