// Transcrição de áudio dentro do próprio servidor, sem chave e sem assinatura: Parakeet v3 (aberto, CC-BY-4.0) no
// sherpa-onnx. Só a rota /api/interno/transcrever importa este arquivo (o modelo tem ~670 MB e ~1,2 GB de memória).
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";

const TAXA = 16_000;
export const MAX_SEGUNDOS = 600;

interface Resultado { text: string; tokens?: string[]; timestamps?: number[] }
interface Fluxo { acceptWaveform(a: { sampleRate: number; samples: Float32Array }): void }
interface Reconhecedor { createStream(): Fluxo; decodeAsync(s: Fluxo): Promise<Resultado> }
const G = globalThis as unknown as { __transcritor?: Promise<Reconhecedor>; __filaTranscritor?: Promise<unknown>; __fraseGuia?: Promise<Float32Array> };

export function pastaDoModelo(): string | null {
  const candidatas = [process.env.TRANSCRITOR_PASTA, path.join(process.cwd(), ".modelos/parakeet"), path.join(process.cwd(), "vendedoria/.modelos/parakeet")];
  return candidatas.find((p) => p && existsSync(path.join(p, "encoder.int8.onnx"))) ?? null;
}

async function reconhecedor(): Promise<Reconhecedor> {
  G.__transcritor ??= (async () => {
    const pasta = pastaDoModelo();
    if (!pasta) throw new Error("modelo de transcrição ausente nesta versão");
    const m = (await import("sherpa-onnx-node")) as unknown as { default?: unknown };
    const { OfflineRecognizer } = (m.default ?? m) as { OfflineRecognizer: new (c: unknown) => Reconhecedor };
    const f = (n: string) => path.join(pasta, n);
    return new OfflineRecognizer({
      featConfig: { sampleRate: TAXA, featureDim: 80 },
      modelConfig: {
        transducer: { encoder: f("encoder.int8.onnx"), decoder: f("decoder.int8.onnx"), joiner: f("joiner.int8.onnx") },
        tokens: f("tokens.txt"), modelType: "nemo_transducer", numThreads: 1, provider: "cpu", debug: 0,
      },
    });
  })();
  G.__transcritor.catch(() => { G.__transcritor = undefined; });
  return G.__transcritor;
}

/** Parte o áudio em trechos de até 28 s, cortando no ponto mais silencioso (para não cortar palavra no meio). */
export function partirNoSilencio(a: Float32Array, max = 28 * TAXA, min = 18 * TAXA, janela = 0.2 * TAXA): Float32Array[] {
  const partes: Float32Array[] = [];
  let i = 0;
  while (a.length - i > max) {
    let corte = i + max, menor = Infinity;
    for (let j = i + min; j + janela <= i + max; j += janela / 2) {
      let e = 0;
      for (let k = j; k < j + janela; k += 4) e += a[k] * a[k];
      if (e < menor) { menor = e; corte = j + janela / 2; }
    }
    partes.push(a.slice(i, corte));
    i = corte;
  }
  if (a.length - i > 0.1 * TAXA) partes.push(a.slice(i));
  return partes;
}

async function abrirOgg(audio: Uint8Array): Promise<Float32Array> {
  const { OggOpusDecoder } = await import("ogg-opus-decoder");
  const d = new OggOpusDecoder({ sampleRate: TAXA } as object);
  try {
    await d.ready;
    const o = await d.decodeFile(audio);
    if (Number(o.sampleRate) !== TAXA) throw new Error(`taxa inesperada: ${o.sampleRate}`);
    const [e, r] = o.channelData;
    return r ? e.map((v, i) => (v + r[i]) / 2) : Float32Array.from(e);
  } finally { d.free(); }
}

export const ehOgg = (a: Uint8Array) => a.length > 4 && a[0] === 0x4f && a[1] === 0x67 && a[2] === 0x67 && a[3] === 0x53; // "OggS"

/** Até aqui o áudio é "curto": o modelo adivinha o idioma pelo contexto e, sem ele, ouvia inglês ("What", "Okay"). */
const CURTO = 8 * TAXA;
const PAUSA = 0.6;
const RESPOSTAS_CURTAS = /^(?:sim|nao|oi|ola|opa|alo|isso|isso mesmo|quero|quero sim|pode|pode ser|pode sim|ta|ta bom|beleza|certo|claro|bom dia|boa tarde|boa noite|tudo bem|tudo bom|obrigad[oa]|perfeito|combinado|fechado)$/;
const limpo = (t: string) => t.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N} ]/gu, "").trim();
export const ehRespostaCurta = (t: string) => RESPOSTAS_CURTAS.test(limpo(t));
/** Só o que foi dito depois da frase-guia. */
export function depoisDaGuia(r: Resultado, inicio: number): string {
  const t = (r.tokens ?? []).filter((_, i) => (r.timestamps?.[i] ?? 0) >= inicio).join("").replace(/\u2581/g, " ").trim().replace(/^[.,!?…\s]+/, "");
  return /[\p{L}\p{N}]/u.test(t) ? t : "";
}
export function juntar(...p: Float32Array[]): Float32Array {
  const o = new Float32Array(p.reduce((n, x) => n + x.length, 0));
  let i = 0;
  for (const x of p) { o.set(x, i); i += x.length; }
  return o;
}
const silencio = (s: number) => new Float32Array(Math.round(s * TAXA));

async function ouvir(r: Reconhecedor, samples: Float32Array): Promise<Resultado> {
  const s = r.createStream();
  s.acceptWaveform({ sampleRate: TAXA, samples });
  return r.decodeAsync(s);
}

/** Áudio curto: ouve depois de uma frase em português (que dá o idioma) e descarta o texto dela. Dúvida = "" (a IA pede por escrito). */
async function ouvirCurto(r: Reconhecedor, a: Float32Array): Promise<string> {
  G.__fraseGuia ??= (async () => abrirOgg(new Uint8Array(await readFile(path.join(process.cwd(), "recursos/audio-exemplo.ogg")))))();
  G.__fraseGuia.catch(() => { G.__fraseGuia = undefined; });
  const guia = await G.__fraseGuia;
  const texto = depoisDaGuia(await ouvir(r, juntar(guia, silencio(PAUSA), a, silencio(0.3))), guia.length / TAXA + PAUSA / 2);
  if (texto) return texto;
  const sozinho = (await ouvir(r, juntar(silencio(0.5), a, silencio(1)))).text.trim();
  return ehRespostaCurta(sozinho) ? sozinho : "";
}

/** Transcreve um áudio de voz do WhatsApp (ogg/opus). "" = sem fala. Um por vez em cada instância (memória). */
export function transcrever(audio: Uint8Array): Promise<{ texto: string; segundos: number }> {
  const trabalho = async () => {
    if (!ehOgg(audio)) throw new Error("formato não suportado (só ogg/opus)");
    const pcm = (await abrirOgg(audio)).subarray(0, MAX_SEGUNDOS * TAXA);
    const r = await reconhecedor();
    const textos: string[] = [];
    if (pcm.length <= CURTO) textos.push(await ouvirCurto(r, pcm));
    else for (const samples of partirNoSilencio(pcm)) textos.push((await ouvir(r, samples)).text.trim());
    return { texto: textos.filter(Boolean).join(" ").trim(), segundos: Math.round(pcm.length / TAXA) };
  };
  const p = (G.__filaTranscritor ?? Promise.resolve()).then(trabalho, trabalho);
  G.__filaTranscritor = p.catch(() => {});
  return p;
}
