// Sinais lidos da mensagem do lead, sem modelo: resposta automática, foto/mídia, troca de horário e escolha
// de um dos horários oferecidos.
import { partesBRT } from "@/lib/agenda/slots";
import { pareceNomeDePessoa } from "../handoff-gate";
import { sem } from "./roteiro";
import { trechos } from "./preferencia";

/** Normaliza para comparar: sem U+200E/U+200F/U+200B, sem acento, sem pontuação e espaços, minúsculas. */
export function normalizarMensagem(t: string): string {
  return sem(t).replace(/[‎‏​⁠﻿]/g, "").replace(/[^\p{L}\p{N}]+/gu, "");
}

const AUTOMATICA = /(agradece (o |seu )?contato|como podemos ajudar|mensagem autom[aá]tica|no momento n[aã]o (estamos|podemos)|hor[aá]rio de atendimento|obrigad[oa] por entrar em contato|em breve retornaremos)/i;

// Repetir isto é coisa de gente, não de robô: dois áudios ou duas fotos seguidas viram o mesmo rótulo na conversa, e quem
// clica de novo no anúncio manda o mesmo texto do botão (caso de 26/12: 2 áudios pausaram o lead por 24 h).
const ROTULO_DE_MIDIA = /^\s*\[[^\]]+\]/;
const BOTAO_DO_ANUNCIO = /(ja vendo|tenho (uma )?loja|estou comecando|quero (crescer|vender|saber|mais)|tenho interesse|mais informac)/;

/** Resposta automática: igual à mensagem anterior do lead, ou com cara de mensagem de ausência/saudação automática. */
export function ehRespostaAutomatica(mensagem: string, anteriorDoLead?: string | null): boolean {
  const n = normalizarMensagem(mensagem);
  if (!n) return false;
  const repetidaPorGente = ROTULO_DE_MIDIA.test(mensagem) || BOTAO_DO_ANUNCIO.test(sem(mensagem));
  if (!repetidaPorGente && anteriorDoLead && normalizarMensagem(anteriorDoLead) === n && n.length >= 12) return true;
  const limpa = mensagem.replace(/[‎‏​⁠﻿]/g, "");
  return AUTOMATICA.test(limpa) || AUTOMATICA.test(sem(limpa));
}

/** Mensagem que é só mídia (o webhook grava "[Imagem recebida]", "[Vídeo recebido]"…, com ou sem legenda). */
export function ehMidia(mensagem: string): boolean {
  return /^\s*\[(imagem|foto|v[ií]deo|documento|sticker|figurinha)[^\]]*\]/i.test(mensagem);
}

const TROCA = /(remarc|reagend|trocar? (o |de )?hor|mudar? (o |de )?hor|outro hor|outro dia|adiar|n[aã]o (vou )?(consigo|posso|d[aá])( nesse| neste| no| esse| este| nesse hor| amanh[aã]| hoje)?|n[aã]o vai dar|pode ser (outro|mais tarde|amanh)|muda(r)? pra)/i;
export function pediuTrocarHorario(mensagem: string): boolean {
  return TROCA.test(sem(mensagem)) || TROCA.test(mensagem);
}

/** Resposta ao "responde 1 pra confirmar ou 2 pra trocar". `soNumero`: depois de outra mensagem nossa, "sim" pode ser sobre ela; só o número vale. */
export function lerConfirmacao(mensagem: string, soNumero = false): "confirmou" | "trocar" | null {
  const t = sem(mensagem).replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
  if (/^1( (pra|para) confirmar)?$/.test(t)) return "confirmou";
  if (/^2( (pra|para) trocar( o horario)?)?$/.test(t)) return "trocar";
  if (pediuTrocarHorario(mensagem)) return "trocar";
  if (soNumero || t.length > 45 || mensagem.includes("?")) return null;
  if (/^(sim|confirmo|confirmad[oa]|ta confirmad[oa]|esta confirmad[oa]|ok|okay|certo|combinado|beleza|blz|perfeito|com certeza|pode confirmar|pode sim|estarei)\b/.test(t) && !/\b(nao|mas)\b/.test(t)) return "confirmou";
  if (/^nao( (vou|consigo|posso|da|vai dar)\b.*)?$/.test(t)) return "trocar";
  return null;
}

const DIZ_O_PRODUTO = /(?:\bvend(?:o|emos)|\btrabalh(?:o|amos) com|\bfabric(?:o|amos)|\b(?:loja|f[aá]brica|atacado|confec[cç][aã]o)(?: f[ií]sica)? de)\s+([^.,;:!?\n]{3,60})/i;
const NAO_E_PRODUTO = /^(online|on-line|pel[ao]s?|n[ao]s?|em|por|s[oó]|muito|pouco|bem|mais|tudo|j[aá]|ainda|sim|goi[aâ]nia|an[aá]polis|bairro|rua|shopping)\b/i;
/** O que o lead vende, quando ele diz com todas as letras ("tenho loja de perfumes") e o modelo não gravou. */
export function lerProduto(mensagem: string): string | null {
  const p = mensagem.match(DIZ_O_PRODUTO)?.[1]?.replace(/\s+(e )?(tenho|quero|mas|porque|aqui|no|na|em|pra|para)\b.*$/i, "").trim();
  return p && p.length >= 3 && !NAO_E_PRODUTO.test(p) ? p : null;
}

/** E-mail na mensagem (o lead manda para receber o convite da consultoria). */
export function extrairEmail(mensagem: string): string | null {
  const m = mensagem.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/);
  return m ? m[0].toLowerCase().replace(/\.$/, "") : null;
}

const DIAS = ["domingo", "segunda", "terca", "quarta", "quinta", "sexta", "sabado"];

/**
 * Qual dos horários oferecidos o lead escolheu? Aceita "12:15", "12h15", "meio-dia", "18:30", "18h30", "noite",
 * "o primeiro"/"1", "o segundo"/"2", "hoje", "amanhã", nome do dia. Devolve o ISO escolhido ou null (ambíguo/nenhum).
 */
export function escolherSlot(mensagem: string, oferecidos: string[], agora: Date = new Date()): string | null {
  if (!oferecidos.length) return null;
  // só o que ele PODE: "terça e quarta vou trabalhar" não é escolher a terça (28/12)
  const { podem, naoPodem } = trechos(mensagem.replace(/[‎‏​]/g, ""));
  let t = (naoPodem.length ? podem.join(" ") : sem(mensagem)).replace(/[‎‏​]/g, "").trim();
  if (!t) return null;
  const cands = oferecidos.map((iso) => {
    const d = new Date(iso);
    const p = partesBRT(d);
    const hoje = partesBRT(agora); const am = partesBRT(new Date(agora.getTime() + 86_400_000));
    const igual = (x: typeof p) => x.ano === p.ano && x.mes === p.mes && x.dia === p.dia;
    return { iso, hora: p.hora, minuto: p.minuto, dia: DIAS[p.diaSemana], ehHoje: igual(hoje), ehAmanha: igual(am), data: p.dia, mes: p.mes };
  });
  let filtro = cands;
  const pega = (f: (c: (typeof cands)[number]) => boolean) => { const r = filtro.filter(f); if (r.length) filtro = r; return r.length > 0; };

  // data ("30/12", "dia 30", só "30"): caso de 28/12, o lead respondeu "30/12" duas vezes e a IA repetiu a pergunta
  const data = t.match(/\b(\d{1,2}) ?\/ ?(\d{1,2})\b/) ?? t.match(/\bdia (\d{1,2})\b/) ?? (/^\d{2}$/.test(t) && !cands.some((c) => c.hora === Number(t)) ? t.match(/^(\d{2})$/) : null);
  if (data) {
    if (/\b(nao|depois|antes|apos)\b/.test(t)) return null; // "dia 30 não posso", "só depois do dia 06"
    if (!pega((c) => c.data === Number(data[1]) && (!data[2] || c.mes === Number(data[2])))) return null; // dia que não foi oferecido: não adivinha
    t = t.replace(data[0], " ").trim(); // o "12" de "30/12" não é meio-dia
    if (!/\d|manha|tarde|noite|meio ?dia|almoco/.test(t)) return filtro.length === 1 ? filtro[0].iso : null;
  }

  // posição ("o primeiro", "1", "segunda opção") — só quando a mensagem é curta
  const daTarde = t.match(/\b(\d{1,2})\s*(?:h|horas?)?\s*da tarde\b/); // "2 da tarde" é hora, não "opção 2"
  const curta = t.split(/\s+/).length <= 4 && !daTarde;
  if (curta && /^(o |a )?(1|primeir[oa]|1a|1o|opcao 1)\b/.test(t)) return cands[0].iso;
  if (curta && /^(o |a )?(2|segund[oa] opcao|segundo|2a|2o|opcao 2|o outro|a outra)\b/.test(t) && cands[1]) return cands[1].iso;

  // falando (áudio) a pessoa completa a frase: "pode ser o primeiro", "acho que prefiro o segundo horário"
  const falado = t.split(/\s+/).length <= 9 && !/\d/.test(t) && t.match(/\b(?:pode ser|quero|prefiro|fico com|vou de|melhor|marca|pra mim)\b.{0,12}\b(o primeiro|a primeira|o segundo|a segunda opcao|o outro)\b/);
  if (falado) { const c = /primeir/.test(falado[1]) ? cands[0] : cands[1]; if (c) return c.iso; }

  let algum = false;
  // hora (com a data já lida, uma hora que não foi oferecida nesse dia não vira escolha)
  const hm = t.match(/\b(\d{1,2})\s*(?:h|:|horas?)\s*(\d{2})?\b/);
  if (daTarde) {
    const h = Number(daTarde[1]);
    if (!pega((c) => c.hora === (h < 12 ? h + 12 : h))) return null; // hora que não foi oferecida: não adivinha
    algum = true;
  } else if (hm) {
    const h = Number(hm[1]); const m = hm[2] ? Number(hm[2]) : null;
    if (!pega((c) => (c.hora === h || c.hora === h + 12) && (m === null || c.minuto === m))) return null; // "quarta às 15h" não é a quarta às 9h
    algum = true;
  } else if (/(?:^|\bas\s+|\bpode ser\s+)(\d{1,2})\b(?!\s*\/)/.test(t) && Number(t.match(/(?:^|\bas\s+|\bpode ser\s+)(\d{1,2})\b/)![1]) >= 3) {
    const h = Number(t.match(/(?:^|\bas\s+|\bpode ser\s+)(\d{1,2})\b/)![1]); // "13", "às 17", "pode ser 9"
    algum = pega((c) => c.hora === h || c.hora === h + 12) || algum;
  } else if (/meio ?dia|12/.test(t)) algum = pega((c) => c.hora === 12) || algum;
  else if (/almoco|hora do almoco/.test(t)) algum = pega((c) => c.hora >= 11 && c.hora <= 13) || algum;
  else if (/(a )?noite|fim da tarde|final da tarde|tardezinha|18|seis e meia|cinco/.test(t)) algum = pega((c) => c.hora >= 17) || algum;
  else if (/\bmanha\b/.test(t)) algum = pega((c) => c.hora < 12) || algum; // "amanhã" não é "manhã"
  else if (/\btarde\b/.test(t.replace(/boa tarde/g, ""))) algum = pega((c) => c.hora >= 13) || algum;
  if (data && !algum) return null;
  // dia
  // dia que não foi oferecido: a hora igual não basta ("quarta às 9h" não é a segunda às 9h)
  if (/\bhoje\b/.test(t)) { if (!pega((c) => c.ehHoje)) return null; algum = true; }
  else if (/\bamanha\b/.test(t)) { if (!pega((c) => c.ehAmanha)) return null; algum = true; }
  else {
    const d = DIAS.find((x) => new RegExp(`\\b${x}`).test(t));
    if (d) { if (!pega((c) => c.dia === d)) return null; algum = true; }
  }
  // confirmação curta quando só há 1 opção
  if (!algum && cands.length === 1 && /^(sim|pode ser|fechado|ok|beleza|blz|combinado|perfeito|fica bom|bom|otimo|show)\b/.test(t)) return cands[0].iso;
  return algum && filtro.length === 1 ? filtro[0].iso : null;
}

const APRESENTOU = /(?:meu nome (?:é|e|eh)|me chamo|(?:pode )?me chama(?:r)? de)\s+(.+)/iu;
const APRESENTOU_CURTO = /^(?:aqui (?:é|e|eh)|(?:quem )?fala(?:ndo)? (?:é|e|eh)?|sou|é|eh)\s+(.+)/iu;

/** Nome da PESSOA na mensagem: "meu nome é X" sempre; "X", "sou X", "aqui é o X" só quando a IA acabou de perguntar o nome. */
export function lerNome(mensagem: string, perguntouNome = false): string | null {
  const t = mensagem.trim().replace(/^((oi|olá|ola|opa|bom dia|boa tarde|boa noite|prazer|claro|sim)[\s,!.]+)+/iu, "");
  const bruto = APRESENTOU.exec(t)?.[1] ?? (perguntouNome && !t.includes("?") ? APRESENTOU_CURTO.exec(t)?.[1] ?? t : null);
  if (!bruto || /[\d[\]@]|https?:/.test(bruto)) return null;
  const nome = bruto.replace(/^(o|a)\s+/iu, "").split(/[\n,.;:!?()]|\s+(?:e|mas|da loja|do|aqui|tenho|vendo|sou)\s+/iu)[0].replace(/[^\p{L}\s'’-]/gu, "").replace(/\s+/g, " ").trim();
  if (!pareceNomeDePessoa(nome)) return null;
  return nome.split(" ").map((p) => /^(d[aeo]s?|e)$/i.test(p) ? p.toLowerCase() : p === p.toLowerCase() || (p.length > 2 && p === p.toUpperCase()) ? p.charAt(0).toUpperCase() + p.slice(1).toLowerCase() : p).join(" ");
}
