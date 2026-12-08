// Max: lançamento repetido (08/12/2026). O Max às vezes reprocessa mensagens já registradas — minutos ou horas depois, às
// vezes com a data do dia seguinte — e gravava tudo de novo (dezembro teve R$ 2.960 em cópias). A guarda antiga só pegava
// o mesmo texto nos últimos 3 minutos. Regra nova (pura, testada): é "possível repetido" quando já existe lançamento do
// mesmo tipo, escopo e valor, com descrição parecida, e
//   - no MESMO dia (qualquer hora), ou
//   - em dia vizinho (±1) e gravado nas últimas 36 horas (o reprocessamento da manhã seguinte).
// Aí o Max não grava e pergunta; se o Pedro confirmar que é um gasto novo, grava com confirmar_repetido=true.

export interface LancamentoComparavel {
  tipo: string;
  valor: number;
  descricao: string;
  tipo_negocio: string;
  data_transacao: Date; // meia-noite UTC do dia (coluna @db.Date)
  criado_em?: Date;
}

const sem = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const PALAVRAS_VAZIAS = new Set(["conta", "pagamento", "compra", "despesa", "receita", "para", "pela", "pelo", "com", "parcela"]);
const palavras = (s: string) => sem(s).split(/[^a-z0-9]+/).filter((p) => p.length >= 4 && !PALAVRAS_VAZIAS.has(p));

/** Descrições que falam da mesma coisa: iguais sem acento/pontuação, ou com uma palavra importante em comum. */
export function descricaoParecida(a: string, b: string): boolean {
  const ca = sem(a).replace(/[^a-z0-9]/g, ""), cb = sem(b).replace(/[^a-z0-9]/g, "");
  if (ca && ca === cb) return true;
  const pb = new Set(palavras(b));
  return palavras(a).some((p) => pb.has(p));
}

const DIA = 86_400_000;

export function ehPossivelRepetido(novo: LancamentoComparavel, existente: LancamentoComparavel, agora: Date = new Date()): boolean {
  if (novo.tipo !== existente.tipo || novo.tipo_negocio !== existente.tipo_negocio) return false;
  if (Math.abs(novo.valor - existente.valor) >= 0.005) return false;
  if (!descricaoParecida(novo.descricao, existente.descricao)) return false;
  const dias = Math.round(Math.abs(novo.data_transacao.getTime() - existente.data_transacao.getTime()) / DIA);
  if (dias === 0) return true;
  if (dias === 1 && existente.criado_em) return agora.getTime() - existente.criado_em.getTime() <= 36 * 3_600_000;
  return false;
}

/** Janela de busca no banco: dia anterior até o dia seguinte. */
export function janelaDeBusca(dia: Date): { gte: Date; lte: Date } {
  return { gte: new Date(dia.getTime() - DIA), lte: new Date(dia.getTime() + DIA) };
}
