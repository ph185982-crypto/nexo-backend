// Dados do cliente pela tela da oportunidade (28/12/2026): nome, e-mail, empresa e CNPJ. Com o CNPJ, o cadastro passa a
// pessoa jurídica: a empresa (EMPRESA, com o documento) vira a cliente da oportunidade e a pessoa continua ligada a ela —
// o mesmo desenho que a IA usa quando sabe a empresa. O lead e a conversa da IA recebem os mesmos dados, para o próximo
// turno não desfazer a correção. Nada é enviado ao cliente.
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma/client";
import { ErroEntrada, texto, textoOpc } from "@/lib/comercial/validar";
import { validarCnpj } from "@/lib/comercial/contratos/cnpj";
import { ErroDuplicado, normalizarEmail } from "@/lib/comercial/contatos/servico";
import { normalizarTelefone } from "@/lib/comercial/integracao/vendedor-ia";
import { comSessao } from "@/lib/comercial/integracao/agenda-editar";
import { cnpjAtivo } from "@/lib/ai/sdr/julia/icp";
import { buscarReceita, type DadosReceita } from "@/lib/ai/sdr/julia/cnpj-lead";
import { TITULO_CONSULTORIA } from "@/lib/agenda/reuniao";
import { localizar } from "./visao";
import { nomeLimpo } from "./linha";

type Tx = Prisma.TransactionClient;
export interface EdicaoCliente { nome: string; telefone?: string | null; email: string | null; empresa: string | null; segmento: string | null; cnpj: string | null }

export function lerCliente(c: Record<string, unknown>): EdicaoCliente {
  const cnpj = typeof c.cnpj === "string" ? c.cnpj.replace(/\D/g, "") : "";
  if (cnpj && !validarCnpj(cnpj)) throw new ErroEntrada("CNPJ inválido: confira os números");
  const email = textoOpc(c.email, "E-mail", 200);
  if (email && !normalizarEmail(email)) throw new ErroEntrada("E-mail inválido");
  const empresa = textoOpc(c.empresa, "Empresa", 200);
  if (cnpj && !empresa) throw new ErroEntrada("Escreva o nome da empresa");
  return {
    nome: texto(c.nome, "Nome", { min: 1, max: 120 }).replace(/\s+/g, " "), ...(c.telefone !== undefined && { telefone: textoOpc(c.telefone, "Telefone", 40) }),
    email: email ? normalizarEmail(email) : null, empresa, segmento: textoOpc(c.segmento, "Segmento", 100), cnpj: cnpj || null,
  };
}

/** Empresa que recebe os dados: a do CNPJ, se já existe; a atual, se é só deste cliente; senão, uma nova. */
async function empresaDoCliente(tx: Tx, e: EdicaoCliente, atualId: string | null, pessoaId: string | null, opId: string | null): Promise<string | null> {
  if (!e.empresa) return atualId;
  const dados = { nome: e.empresa, segmento: e.segmento, documento: e.cnpj };
  if (e.cnpj) {
    const achada = await tx.$queryRaw<Array<{ id: string }>>`select id from com_contato where tipo = 'EMPRESA' and regexp_replace(coalesce(documento, ''), '\\D', '', 'g') = ${e.cnpj} order by "criadoEm" limit 1`;
    if (achada[0]) { await tx.comContato.update({ where: { id: achada[0].id }, data: dados }); return achada[0].id; }
  }
  if (atualId) {
    const outros = await tx.comContato.count({ where: { empresaId: atualId, ...(pessoaId && { id: { not: pessoaId } }) } }) + await tx.comOportunidade.count({ where: { contatoId: atualId, ...(opId && { id: { not: opId } }), ...(pessoaId && { OR: [{ pessoaId: null }, { pessoaId: { not: pessoaId } }] }) } });
    const atual = await tx.comContato.findUniqueOrThrow({ where: { id: atualId }, select: { nome: true, documento: true, segmento: true } });
    const igual = atual.nome === dados.nome && (atual.documento ?? "").replace(/\D/g, "") === (e.cnpj ?? "") && atual.segmento === e.segmento;
    if (igual) return atualId;
    if (!outros) { await tx.comContato.update({ where: { id: atualId }, data: dados }); return atualId; }
  }
  return (await tx.comContato.create({ data: { tipo: "EMPRESA", origem: "Oportunidade", ...dados }, select: { id: true } })).id;
}

export async function salvarCliente(id: string, e: EdicaoCliente, ator: { id: string; nome: string | null }, receitaDe: (cnpj: string) => Promise<DadosReceita | null> = buscarReceita): Promise<boolean> {
  const achado = await localizar(id);
  if (!achado) return false;
  const { oportunidadeId, leadId } = achado;
  const receita = leadId && e.cnpj ? await receitaDe(e.cnpj).catch(() => null) : null;

  const gravar = () => prisma.$transaction(async (tx) => {
    const op = oportunidadeId ? await tx.comOportunidade.findUnique({ where: { id: oportunidadeId }, select: { nome: true, contatoId: true, contato: { select: { id: true, tipo: true, nome: true, documento: true } }, pessoaId: true } }) : null;
    const lead = leadId ? await tx.lead.findUnique({ where: { id: leadId }, select: { profileName: true, phoneNumber: true, empresa: true, email: true } }) : null;
    let pessoa = (op?.pessoaId ? await tx.comContato.findUnique({ where: { id: op.pessoaId } }) : null)
      ?? (op?.contato.tipo === "PESSOA" ? await tx.comContato.findUnique({ where: { id: op.contato.id } }) : null)
      ?? (leadId ? await tx.comContato.findUnique({ where: { leadId } }) : null);
    const nomeAntigo = lead?.profileName?.trim() || pessoa?.nome || op?.contato.nome || "";

    // Telefone: o do lead é o próprio WhatsApp e não muda aqui.
    const telefone = lead ? normalizarTelefone(lead.phoneNumber) : e.telefone === undefined ? undefined : e.telefone ? normalizarTelefone(e.telefone) : null;
    if (!lead && e.telefone && !telefone) throw new ErroEntrada("Telefone inválido (use DDD + número)");
    if (!lead && telefone && telefone !== pessoa?.telefone) {
      const dup = await tx.comContato.findFirst({ where: { telefone, ...(pessoa && { id: { not: pessoa.id } }) }, select: { id: true } });
      if (dup) throw new ErroDuplicado(dup.id, "Já existe outro contato com este telefone");
    }
    if (!pessoa && lead && telefone) {
      pessoa = await tx.comContato.findFirst({ where: { telefone, tipo: "PESSOA", leadId: null } });
      if (pessoa) pessoa = await tx.comContato.update({ where: { id: pessoa.id }, data: { leadId } });
    }
    const daPessoa = { nome: e.nome, email: e.email, ...(telefone !== undefined && { telefone }) };
    if (pessoa) pessoa = await tx.comContato.update({ where: { id: pessoa.id }, data: daPessoa });
    else pessoa = await tx.comContato.create({ data: { tipo: "PESSOA", origem: "Oportunidade", leadId, ...daPessoa } });

    const empresaAtual = op?.contato.tipo === "EMPRESA" ? op.contato.id : pessoa.empresaId;
    const antes = empresaAtual ? await tx.comContato.findUnique({ where: { id: empresaAtual }, select: { nome: true, documento: true } }) : null;
    const empresaId = await empresaDoCliente(tx, e, empresaAtual, pessoa.id, oportunidadeId);
    if (empresaId && pessoa.empresaId !== empresaId) await tx.comContato.update({ where: { id: pessoa.id }, data: { empresaId } });

    if (op && oportunidadeId) {
      const linhas = [
        nomeAntigo !== e.nome && `Nome: ${nomeAntigo || "—"} → ${e.nome}`,
        e.empresa && (antes?.nome ?? null) !== e.empresa && `Empresa: ${antes?.nome ?? "—"} → ${e.empresa}`,
        e.cnpj && (antes?.documento ?? "").replace(/\D/g, "") !== e.cnpj && "CNPJ no cadastro: agora é pessoa jurídica",
      ].filter((x): x is string => !!x);
      // O nome da oportunidade acompanha quando era só o nome do cliente ou da empresa.
      const nomeOp = nomeLimpo(op.nome);
      const segue = nomeOp === nomeAntigo ? (e.empresa ?? e.nome) : e.empresa && [antes?.nome, lead?.empresa].includes(nomeOp) ? e.empresa : null;
      await tx.comOportunidade.update({ where: { id: oportunidadeId }, data: { pessoaId: pessoa.id, ...(empresaId && { contatoId: empresaId }), ...(segue && { nome: segue }) } });
      if (linhas.length) await tx.comFeedback.create({ data: { oportunidadeId, tipo: "SISTEMA", texto: `Editou o cliente\n${linhas.join("\n")}`, autor: ator.id, autorNome: ator.nome } });
    }
    if (leadId) {
      await tx.lead.update({ where: { id: leadId }, data: { profileName: e.nome, email: e.email, empresa: e.empresa, segmento: e.segmento, ...(e.cnpj && { cnpjStatus: "TEM" }) } });
      if (nomeAntigo !== e.nome) {
        const futuros = await tx.calendarEvent.findMany({ where: { leadId, status: { not: "CANCELLED" }, startTime: { gte: new Date() }, title: { startsWith: TITULO_CONSULTORIA } }, select: { id: true, title: true } });
        for (const ev of futuros) await tx.calendarEvent.update({ where: { id: ev.id }, data: { title: `${ev.title.split(" – ")[0]} – ${e.nome}` } });
      }
    }
    return nomeAntigo !== e.nome;
  });

  if (!leadId) { await gravar(); return true; }
  await comSessao(leadId, async (sessao) => {
    const mudouNome = await gravar();
    if (!sessao) return;
    const s = sessao.atual;
    await sessao.salvar({
      ...s, ...(mudouNome && { nome: e.nome, pedir_nome_depois: undefined }), empresa: e.empresa ?? undefined, segmento: e.segmento ?? undefined,
      ...(e.cnpj && { cnpj_numero: e.cnpj, receita: receita ?? (s.cnpj_numero === e.cnpj ? s.receita : undefined), ...(cnpjAtivo(s) !== true && { cnpj: "sim" }) }),
    });
  });
  return true;
}
