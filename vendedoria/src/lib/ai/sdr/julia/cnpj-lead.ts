// CNPJ que o lead manda antes de confirmar a consultoria (pedido do dono, 26/12/2026): ler o número da mensagem, buscar
// os dados públicos na Receita (BrasilAPI; se falhar, Minha Receita, mesmo formato) e tirar os pontos de atenção para a
// reunião. Nada aqui bloqueia a conversa: sem número, número errado ou consulta fora do ar, a consultoria é marcada igual.
import type { SDRSession } from "../types";
import { ROTULO_FAIXA } from "./icp";

export interface DadosReceita {
  cnpj: string;
  razao_social: string;
  nome_fantasia: string;
  situacao: string;
  abertura: string | null; // AAAA-MM-DD
  porte: string;
  mei: boolean;
  atividade: string;
  /** Tem atividade de comércio (CNAE 45 a 47) ou indústria (10 a 33), principal ou secundária. null = não veio. */
  vende: boolean | null;
  capital: number | null;
  cidade: string;
  socios: string[];
}

const valor = (c: string) => c.charCodeAt(0) - 48; // vale para número e para o CNPJ com letras (desde 07/2026)

export function cnpjValido(c: string): boolean {
  if (!/^[0-9A-Z]{12}\d{2}$/.test(c) || /^(.)\1+$/.test(c)) return false;
  const dv = (n: number) => {
    let s = 0;
    for (let i = n - 1, p = 2; i >= 0; i--, p = p === 9 ? 2 : p + 1) s += valor(c[i]) * p;
    const r = s % 11;
    return r < 2 ? 0 : 11 - r;
  };
  return dv(12) === valor(c[12]) && dv(13) === valor(c[13]);
}

/** CNPJ da mensagem: o número (só os 14 caracteres), "invalido" (mandou um número comprido que não é CNPJ) ou null. */
export function lerNumeroCnpj(mensagem: string): string | "invalido" | null {
  const numeros = (mensagem.match(/\d[\d.\-/\s]{9,}\d/g) ?? []).map((x) => x.replace(/\D/g, ""));
  const ok = numeros.find(cnpjValido);
  if (ok) return ok;
  const letras = (mensagem.toUpperCase().match(/(?<![0-9A-Z])[0-9A-Z]{2}\.?[0-9A-Z]{3}\.?[0-9A-Z]{3}\/?[0-9A-Z]{4}-?\d{2}(?![0-9A-Z])/g) ?? [])
    .map((x) => x.replace(/[^0-9A-Z]/g, "")).find(cnpjValido);
  if (letras) return letras;
  return numeros.some((n) => n.length >= 11 && n.length <= 16) ? "invalido" : null;
}

export const formatarCnpj = (c: string) => `${c.slice(0, 2)}.${c.slice(2, 5)}.${c.slice(5, 8)}/${c.slice(8, 12)}-${c.slice(12)}`;

const MINUSCULAS = new Set(["de", "da", "do", "das", "dos", "e"]);
const SIGLAS = new Set(["me", "epp", "sa", "s/a", "mei"]);
/** "JOAO DA SILVA" → "Joao da Silva" (só quando veio tudo em maiúsculas). */
export function emNome(t: string): string {
  const x = t.trim().replace(/\s+/g, " ");
  if (!x || x !== x.toUpperCase()) return x;
  return x.toLowerCase().split(" ").map((p, i) => (i > 0 && MINUSCULAS.has(p) ? p : i > 0 && SIGLAS.has(p) ? p.toUpperCase() : p.charAt(0).toUpperCase() + p.slice(1))).join(" ");
}

/** Razão social sem os números que o MEI carrega (começo do CNPJ na frente ou CPF no fim). */
const razaoLimpa = (t: string) => t.replace(/^\d{2}\.?\d{3}\.?\d{3}\s+/, "").replace(/\s+\d{11}$/, "").trim();

const PORTES: Record<string, string> = { "MICRO EMPRESA": "Microempresa (ME, até R$ 360 mil por ano)", "EMPRESA DE PEQUENO PORTE": "Pequeno porte (EPP, de R$ 360 mil a R$ 4,8 milhões por ano)", DEMAIS: "Médio ou grande porte" };

type Bruto = Record<string, unknown>;
const txt = (v: unknown) => (typeof v === "string" ? v.trim() : "");

export function lerReceita(cnpj: string, d: Bruto): DadosReceita | null {
  const razao = razaoLimpa(txt(d.razao_social));
  if (!razao) return null;
  const divisoes = [d.cnae_fiscal, ...(Array.isArray(d.cnaes_secundarios) ? (d.cnaes_secundarios as Bruto[]).map((c) => c?.codigo) : [])]
    .map(Number).filter((n) => Number.isFinite(n) && n > 0).map((n) => Math.floor(n / 100_000));
  const porte = txt(d.porte).toUpperCase();
  const mei = d.opcao_pelo_mei === true;
  return {
    cnpj, razao_social: emNome(razao), nome_fantasia: emNome(txt(d.nome_fantasia)), situacao: txt(d.descricao_situacao_cadastral).toUpperCase(),
    abertura: /^\d{4}-\d{2}-\d{2}$/.test(txt(d.data_inicio_atividade)) ? txt(d.data_inicio_atividade) : null,
    porte: mei ? "MEI" : PORTES[porte] ?? emNome(porte), mei, atividade: txt(d.cnae_fiscal_descricao),
    vende: divisoes.length ? divisoes.some((x) => (x >= 45 && x <= 47) || (x >= 10 && x <= 33)) : null,
    capital: typeof d.capital_social === "number" && d.capital_social > 0 ? d.capital_social : null,
    cidade: [emNome(txt(d.municipio)), txt(d.uf)].filter(Boolean).join("/"),
    socios: (Array.isArray(d.qsa) ? (d.qsa as Bruto[]) : []).map((s) => emNome(txt(s?.nome_socio))).filter(Boolean).slice(0, 3),
  };
}

/** Dados públicos do CNPJ. null = não achou ou as duas consultas falharam. */
export async function buscarReceita(cnpj: string, f: typeof fetch = fetch): Promise<DadosReceita | null> {
  for (const url of [`https://brasilapi.com.br/api/cnpj/v1/${cnpj}`, `https://minhareceita.org/${cnpj}`]) {
    try {
      const r = await f(url, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(5_000), cache: "no-store" });
      if (!r.ok) continue;
      const d = lerReceita(cnpj, (await r.json()) as Bruto);
      if (d) return d;
    } catch { /* tenta a próxima */ }
  }
  return null;
}

/** Nome do negócio pela Receita: fantasia; senão a razão social, menos no MEI (lá ela é o nome da pessoa). */
export function negocioDaReceita(d: DadosReceita | null | undefined): string | null {
  if (!d) return null;
  if (d.nome_fantasia) return d.nome_fantasia;
  return d.mei ? null : d.razao_social.replace(/\s+(ltda|eireli|me|epp|s\/?a|slu)\.?$/i, "").trim() || null;
}

const meses = (de: string, agora: Date) => Math.max(0, Math.floor((agora.getTime() - new Date(`${de}T12:00:00Z`).getTime()) / (30.44 * 86_400_000)));
export function tempoAberta(abertura: string, agora: Date = new Date()): string {
  const m = meses(abertura, agora);
  if (m < 1) return "menos de 1 mês";
  if (m < 12) return `${m} ${m === 1 ? "mês" : "meses"}`;
  const a = Math.floor(m / 12);
  return `${a} ${a === 1 ? "ano" : "anos"}`;
}

// Faturamento mensal informado (faixa do roteiro) → por ano. A Receita não publica faturamento: o que existe é o que o
// lead disse e o limite do porte da empresa.
const POR_ANO: Record<number, string> = { 1: "até 240 mil por ano", 2: "240 a 600 mil por ano", 3: "600 mil a 1,2 milhão por ano", 4: "mais de 1,2 milhão por ano" };
export function faturamentoInformado(faixa: number | undefined): string | null {
  return faixa && POR_ANO[faixa] ? `${ROTULO_FAIXA[faixa as 1 | 2 | 3 | 4]} por mês (${POR_ANO[faixa]})` : null;
}

/** O que vale olhar antes da reunião. Só o que dá para afirmar com os dados. */
export function pontosDeAtencao(s: Pick<SDRSession, "faixa_faturamento">, d: DadosReceita, agora: Date = new Date()): string[] {
  const p: string[] = [];
  if (d.situacao && d.situacao !== "ATIVA") p.push(`Situação na Receita: ${d.situacao.toLowerCase()}. Precisa regularizar antes de abrir as contas`);
  if (d.vende === false) p.push("Nenhuma atividade de comércio ou indústria no CNPJ: ver com o contador se precisa incluir");
  // 2 = 20 a 50 mil/mês: mais de 240 mil por ano, acima do teto do MEI em qualquer das regras em discussão
  const fat = faturamentoInformado(s.faixa_faturamento);
  if (d.mei && (s.faixa_faturamento ?? 0) >= 2) p.push(`É MEI e informou faturar ${fat}, acima do teto anual do MEI: ver a mudança para ME com o contador`);
  // 3 = a partir de 600 mil por ano, acima do limite de microempresa (360 mil)
  else if (/^Microempresa/.test(d.porte) && (s.faixa_faturamento ?? 0) >= 3) p.push(`Está como ME (até R$ 360 mil por ano) e informou faturar ${fat}: conferir o enquadramento com o contador`);
  if (d.abertura && meses(d.abertura, agora) < 6) p.push(`Empresa nova: aberta há ${tempoAberta(d.abertura, agora)}`);
  return p;
}
