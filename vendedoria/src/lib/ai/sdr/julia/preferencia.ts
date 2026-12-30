// Quando o lead pode (e quando não pode) fazer a consultoria. 28/12/2026: "Terça e quarta vou trabalhar" virou consultoria
// marcada na terça; "vou te procurar depois do ano novo" confirmou o horário do dia seguinte. Funções puras.
import { partesBRT } from "@/lib/agenda/slots";
import { sem } from "./roteiro";
import { dizAPartirDe, lerDisponivelApos } from "./tom";

const DIAS = ["domingo", "segunda", "terca", "quarta", "quinta", "sexta", "sabado"];

/** `evitar`/`dia`: dia da semana (0 = domingo). `data`: "MM-DD" exato ("dia 30", "amanhã"). */
export interface PreferenciaAgenda { evitar?: number[]; dia?: number; data?: string; hora?: number; periodo?: "manha" | "tarde" }

const NAO_PODE = /\b(nao|nem|trabalho|trabalhar|trabalhando|viajo|viajar|viajando|ocupad[oa]|compromisso|medico|corrid[oa]|chei[oa]|sem tempo|impossivel|plantao)\b/;
const NAO_E_RECUSA = /\bnao (tem|vejo|ha|tenho) (nenhum )?problema|\bsem problema/g;

/** Separa a mensagem em trechos e tira os que dizem que não dá ("terça não, quarta sim" → "quarta sim"). */
export function trechos(mensagem: string): { podem: string[]; naoPodem: string[] } {
  const partes = sem(mensagem).replace(NAO_E_RECUSA, " ").split(/[.,;!?\n]+| mas | porem | so (?=posso|consigo|da )/).map((t) => t.trim()).filter(Boolean);
  return { podem: partes.filter((t) => !NAO_PODE.test(t)), naoPodem: partes.filter((t) => NAO_PODE.test(t)) };
}

const diasCitados = (t: string, agora: Date): number[] => {
  const hoje = partesBRT(agora).diaSemana;
  const fora = /\bde (segunda|terca)( feira)? (a|ate) /.test(t);
  return [
    ...(fora ? [] : DIAS.flatMap((d, i) => (new RegExp(`\\b${d}`).test(t) ? [i] : []))),
    ...(/\bhoje\b/.test(t) ? [hoje] : []), ...(/\bamanha\b/.test(t) ? [(hoje + 1) % 7] : []),
  ];
};

/** Dias da semana em que ele disse que não pode. */
export const diasImpossiveis = (mensagem: string, agora: Date): number[] =>
  Array.from(new Set(trechos(mensagem).naoPodem.flatMap((t) => diasCitados(t, agora))));

const mmdd = (mes: number, dia: number) => `${String(mes).padStart(2, "0")}-${String(dia).padStart(2, "0")}`;
const ESCOLHENDO = /\b(posso|consigo|pode|da pra|prefiro|melhor|quero|marca|marcar|seria|tem|teria|so)\b/;

/** Preferência nova dita nesta mensagem (null = não falou de dia nem de período). Só depois de a IA oferecer horário. */
export function lerPreferencia(mensagem: string, agora: Date): PreferenciaAgenda | null {
  const evitar = diasImpossiveis(mensagem, agora);
  const p: PreferenciaAgenda = evitar.length ? { evitar } : {};
  for (const t of trechos(mensagem).podem) {
    if (t.split(/\s+/).length > 6 && !ESCOLHENDO.test(t)) continue; // conta uma história, não escolhe um dia
    const h = partesBRT(agora);
    const aPartir = dizAPartirDe(t); // "volto dia 8", "depois de quarta": é a partir de quando, não o dia escolhido
    const data = t.match(/\b(\d{1,2}) ?\/ ?(\d{1,2})\b/) ?? t.match(/\bdia (\d{1,2})\b/);
    if (data && !aPartir && !/\b(depois|apos|antes|ate)( d[eo])?( o)?( dia)? \d/.test(t)) {
      const dia = Number(data[1]), mes = data[2] ? Number(data[2]) : dia < h.dia ? (h.mes % 12) + 1 : h.mes;
      if (dia >= 1 && dia <= 31 && mes >= 1 && mes <= 12) p.data = mmdd(mes, dia);
    } else if (/\bhoje\b/.test(t)) p.data = mmdd(h.mes, h.dia);
    else if (/\bamanha\b/.test(t)) { const a = partesBRT(new Date(agora.getTime() + 86_400_000)); p.data = mmdd(a.mes, a.dia); }
    else if (!aPartir) { const [d] = diasCitados(t, agora); if (d !== undefined) p.dia = d; }
    const hora = t.match(/\b(\d{1,2}) ?(?:h|:|horas?\b)/) ?? t.match(/\bas (\d{1,2})\b/);
    if (hora && Number(hora[1]) <= 23) p.hora = Number(hora[1]) < 7 ? Number(hora[1]) + 12 : Number(hora[1]);
    if (/\b(de|da|pela|a|na|parte da) manha\b|^manha$/.test(t)) p.periodo = "manha";
    else if (/\btarde\b/.test(t) && !/boa tarde|mais tarde/.test(t)) p.periodo = "tarde";
  }
  return Object.keys(p).length ? p : null;
}

/** A preferência que vale na conversa: a nova troca o dia escolhido antes e soma os dias que não dão. */
export function juntarPreferencia(antes: PreferenciaAgenda | undefined, nova: PreferenciaAgenda | null): PreferenciaAgenda | undefined {
  if (!nova) return antes;
  const evitar = Array.from(new Set([...(antes?.evitar ?? []), ...(nova.evitar ?? [])])).filter((d) => d !== nova.dia || nova.evitar?.includes(d));
  const trocouDia = nova.dia !== undefined || nova.data !== undefined;
  const hora = nova.hora;
  return {
    ...(evitar.length ? { evitar } : {}),
    ...(trocouDia ? { dia: nova.dia, data: nova.data } : nova.evitar ? {} : { dia: antes?.dia, data: antes?.data }),
    ...(hora !== undefined ? { hora } : {}),
    periodo: nova.periodo ?? (trocouDia ? undefined : antes?.periodo),
  };
}

/** O horário (ISO) serve para essa preferência? */
export function serve(iso: string, p: PreferenciaAgenda | undefined): boolean {
  if (!p) return true;
  const d = partesBRT(new Date(iso));
  if (p.data && p.data !== mmdd(d.mes, d.dia)) return false;
  if (p.dia !== undefined && p.dia !== d.diaSemana) return false;
  if (p.evitar?.includes(d.diaSemana) && !p.data) return false;
  if (p.hora !== undefined && p.hora !== d.hora) return false;
  return !p.periodo || (p.periodo === "manha" ? d.hora < 12 : d.hora >= 12);
}

/** Também servem para o CNPJ ou o nome ("não tenho aqui, depois te falo"): só valem quando a pergunta foi o horário. */
const ADIA_LEVE = /\bdepois (eu )?(te|lhe) (falo|digo|respondo|confirmo)\b|\bte (falo|digo|confirmo) (depois|mais tarde|amanha|outro dia)\b|\b(agora|no momento|esses dias) (eu )?nao (posso|consigo|da|vai dar|tenho como|tenho tempo)\b/;
const ADIA = new RegExp([
  /\b(vou|irei|eu|depois|ai) (entr\w*|volt\w*|retorn\w*) (em|a entrar em|o) conta(c)?to\b/, /\bentrarei em conta(c)?to\b/, /\b(eu )?volto (a )?(te |lhe )?(falar|chamar|entrar|procurar)\b/, /\b(assim que|quando) (eu )?(chegar|voltar|retornar|puder)\b/, /\bte dou (um |uma )?(retorno|posicao|resposta)\b/,
  /\b(e|depois|ai) (eu )?falo com (voces?|vcs?)\b/,
  /\bvou (te|lhe|voltar a te) (procura\w*|chama\w*|avisa\w*|retorna\w*|liga\w*)\b/, /\bte (procuro|chamo|aviso|retorno)\b/,
  /\b(melhor )?deixa(r)? (pra|para) (depois|la|outr)/, /\bdeixa(r)? passa(r)?\b/, /\bvou (pensar|ver direitinho|me organizar)\b/,
  /\bvou (ver|falar|conversar|combinar) com (a |o )?(minha|meu)\b(?! contador)/,
].map((r) => r.source).join("|"));

/** Ainda não quer marcar ("eu te procuro", "vou ver com a minha esposa", "depois das festas"). */
export const querAdiar = (mensagem: string, agora: Date, perguntouHorario = true): boolean => {
  const t = sem(mensagem).replace(/\s+/g, " ");
  return !/\bcnpj\b/.test(t) && (ADIA.test(t) || (perguntouHorario && ADIA_LEVE.test(t)) || lerDisponivelApos(mensagem, agora) !== null);
};
