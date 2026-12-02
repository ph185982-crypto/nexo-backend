// Max: "recebi …" / "paguei …" / "baixa em …" que casa com MAIS DE UMA parcela ou conta em aberto.
// Caso real (24/11/2026): "Recebi a Assessoria Shopee — parcela 2/12" era da Vulk (R$ 1.200), mas o
// modelo escolheu sozinho a Maria LADIES ("Assessoria Shopee e Mercado Livre", R$ 1.997) e baixou a errada.
// A regra agora está no código, não só no prompt: antes de dar baixa, comparamos o que o Pedro disse
// (`referencia`) com todas as pendências abertas e, se houver dúvida, devolvemos a lista para o Max perguntar.
//
// Módulo puro (sem banco): quem chama busca as pendências e passa aqui.

export type Pendencia = {
  id: string;
  descricao: string;
  /** Cliente (receita prevista). Contas a pagar não têm. */
  cliente?: string | null;
  valor: number;
  /** AAAA-MM-DD */
  data: string;
  parcela_numero?: number | null;
  parcelas_total?: number | null;
};

export type Decisao =
  | { ok: true }
  | { ok: false; motivo: "sem-referencia" | "ambigua" | "outra-escolha" | "sem-correspondencia"; mensagem: string };

const BRL = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

// Palavras do dia a dia que não identificam ninguém ("recebi", "caiu o pagamento", "parcela"…).
const SEM_VALOR = new Set([
  "recebi", "recebido", "recebida", "recebemos", "receber", "pagou", "pagaram", "paguei", "pago", "paga", "pagar",
  "pagamento", "pagto", "caiu", "entrou", "entrada", "baixa", "baixar", "dar", "deu", "parcela", "parcelas", "conta",
  "pix", "reais", "real", "hoje", "ontem", "mais", "ainda", "esse", "essa", "esta", "este", "aquela", "aquele",
  "com", "para", "pela", "pelo", "dos", "das", "uma", "uns", "que", "por", "mes", "mensal", "cliente", "valor",
]);

export function normalizar(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9/ ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function palavras(texto: string): string[] {
  return normalizar(texto)
    .split(" ")
    .filter((p) => p.length >= 3 && !/^\d/.test(p) && !SEM_VALOR.has(p));
}

function mesmaPalavra(a: string, b: string): boolean {
  if (a === b) return true;
  // plural/variação: "ladies" ~ "lady", "aluguel" ~ "alugueis" — prefixo comum de 4+ letras e um contém o outro
  const [menor, maior] = a.length <= b.length ? [a, b] : [b, a];
  return menor.length >= 4 && maior.startsWith(menor);
}

/** "parcela 2/12", "2/12", "parcela 2 de 12", "parcela 2" → 2. Sem menção → null. */
export function parcelaCitada(referencia: string): number | null {
  const t = normalizar(referencia);
  const m = t.match(/parcela\s*(?:n[ouº]?\s*)?(\d{1,3})\b/) ?? t.match(/\b(\d{1,3})\s*\/\s*\d{1,3}\b/);
  return m ? Number(m[1]) : null;
}

function pontuar(ref: string[], p: Pendencia): number {
  const alvo = palavras(`${p.descricao} ${p.cliente ?? ""}`);
  return ref.filter((r) => alvo.some((a) => mesmaPalavra(r, a))).length;
}

const dataBR = (iso: string) => iso.split("-").reverse().join("/");

export function descreverPendencia(p: Pendencia, indice?: number): string {
  const parcela = p.parcela_numero ? ` — parcela ${p.parcela_numero}${p.parcelas_total ? `/${p.parcelas_total}` : ""}` : "";
  const cliente = p.cliente ? ` (${p.cliente})` : "";
  const prefixo = indice !== undefined ? `${indice + 1}) ` : "- ";
  return `${prefixo}[id:${p.id}] ${p.descricao}${cliente}${/parcela \d/.test(p.descricao) ? "" : parcela} | ${BRL.format(p.valor)} | vence ${dataBR(p.data)}`;
}

function pedirEscolha(abertura: string, opcoes: Pendencia[], verbo: string): string {
  return [
    abertura,
    `NAO ${verbo} nada ainda: mostre as opcoes ao Pedro (numeradas, com cliente, valor e vencimento) e pergunte qual e. Depois chame de novo com o id escolhido, escolha_confirmada:true e, em "referencia", o nome e o valor da opcao que ele escolheu.`,
    ...opcoes.slice(0, 8).map((o, i) => descreverPendencia(o, i)),
  ].join("\n");
}

/**
 * Decide se dá para dar baixa em `idEscolhido` com segurança.
 * @param referencia as palavras do Pedro que identificam a pendência (ex.: "Assessoria Shopee — parcela 2/12")
 * @param valor      o valor que o Pedro citou, se citou
 * @param pendencias TODAS as pendências abertas do mesmo tipo (receitas pendentes/atrasadas, ou contas pendentes)
 */
export function avaliarBaixa(
  entrada: { referencia?: unknown; valor?: unknown; idEscolhido: string; escolhaConfirmada?: boolean; verbo: string },
  pendencias: Pendencia[],
): Decisao {
  const verbo = entrada.verbo;
  // O Pedro já respondeu qual era (ou o Max só confirma o que foi listado): sem nova pergunta.
  if (entrada.escolhaConfirmada === true) return { ok: true };

  const referencia = typeof entrada.referencia === "string" ? entrada.referencia.trim() : "";
  if (referencia.length < 2) {
    return {
      ok: false,
      motivo: "sem-referencia",
      mensagem: `Faltou "referencia": repita aqui as palavras do Pedro que identificam o item (ex.: "Assessoria Shopee — parcela 2/12", "Vulk"). Nada foi alterado. Chame de novo com a referencia.`,
    };
  }

  const ref = palavras(referencia);
  const parcela = parcelaCitada(referencia);
  const valor = typeof entrada.valor === "number" && Number.isFinite(entrada.valor) ? Math.round(entrada.valor * 100) / 100 : null;

  let candidatas = pendencias.map((p) => ({ p, pontos: pontuar(ref, p) }));
  if (parcela !== null) candidatas = candidatas.filter((c) => c.p.parcela_numero === parcela);
  // Valor citado só filtra quando algum candidato bate; senão pode ser pagamento parcial/diferente.
  if (valor !== null && candidatas.some((c) => Math.round(c.p.valor * 100) === Math.round(valor * 100))) {
    candidatas = candidatas.filter((c) => Math.round(c.p.valor * 100) === Math.round(valor * 100));
  }
  // Sem nenhuma palavra em comum, a referencia nao aponta para ninguem (so vale se sobrou um unico por parcela/valor).
  const topo = Math.max(0, ...candidatas.map((c) => c.pontos));
  const melhores = topo > 0 ? candidatas.filter((c) => c.pontos === topo) : candidatas.length === 1 && (parcela !== null || valor !== null) ? candidatas : [];

  const escolhida = pendencias.find((p) => p.id === entrada.idEscolhido);

  if (melhores.length === 0) {
    const opcoes = candidatas.length ? candidatas.map((c) => c.p) : pendencias;
    return {
      ok: false,
      motivo: "sem-correspondencia",
      mensagem: pedirEscolha(`Nao achei item aberto que bata com "${referencia}"${escolhida ? ` (voce passou "${escolhida.descricao}")` : ""}.`, opcoes, verbo),
    };
  }
  if (melhores.length > 1) {
    return {
      ok: false,
      motivo: "ambigua",
      mensagem: pedirEscolha(`MAIS DE UM ITEM ABERTO combina com "${referencia}" (${melhores.length}).`, melhores.map((c) => c.p), verbo),
    };
  }
  if (melhores[0].p.id !== entrada.idEscolhido) {
    return {
      ok: false,
      motivo: "outra-escolha",
      mensagem: pedirEscolha(
        `ATENCAO: "${referencia}" aponta para outro item, nao para o id que voce passou${escolhida ? ` ("${escolhida.descricao}")` : ""}.`,
        escolhida ? [melhores[0].p, escolhida] : [melhores[0].p],
        verbo,
      ),
    };
  }
  return { ok: true };
}
