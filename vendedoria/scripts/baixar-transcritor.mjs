// Baixa o modelo aberto de transcrição (NVIDIA Parakeet TDT 0.6B v3, licença CC-BY-4.0, conversão int8 do sherpa-onnx)
// para .modelos/parakeet antes do build na Vercel. Versão e conteúdo fixos (sha256). Não vai para o git.
// Se o download falhar, o build segue: os áudios caem na reserva (Gemini/OpenAI, se houver) e a IA pede para escrever.
// Local: node scripts/baixar-transcritor.mjs --forcar
import { createHash } from "node:crypto";
import { createReadStream, createWriteStream, existsSync, mkdirSync, renameSync, rmSync } from "node:fs";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

const VERSAO = "1b9656b62082e659d631466eedad15e7fa75b2e0";
const BASE = `https://huggingface.co/csukuangfj/sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8/resolve/${VERSAO}`;
const ARQUIVOS = {
  "encoder.int8.onnx": "75746d7d8c3c386eb12e4a853f97bc821c577f2635aba078777ed3466c5dfd2f",
  "decoder.int8.onnx": "0222a86147299d4dee90edf95b6d13827edb42ad8b7c9cf0b2582f030937c0b5",
  "joiner.int8.onnx": "cbd02f3696e9944970111fb439d9c3fd365a80374565f13f2b9c7007d253fc98",
  "tokens.txt": "d58544679ea4bc6ac563d1f545eb7d474bd6cfa467f0a6e2c1dc1c7d37e3c35d",
};
const PASTA = ".modelos/parakeet";

// Sem VERCEL_SUPPORT_LARGE_FUNCTIONS=1 no projeto a função passaria de 250 MB e o deploy inteiro falharia: então não baixa.
const ligado = process.env.VERCEL && process.env.VERCEL_SUPPORT_LARGE_FUNCTIONS === "1";
if (!ligado && !process.argv.includes("--forcar")) { console.log("[transcritor] desligado (falta VERCEL_SUPPORT_LARGE_FUNCTIONS=1): não baixa o modelo"); process.exit(0); }

const sha = async (p) => { const h = createHash("sha256"); await pipeline(createReadStream(p), h); return h.digest("hex"); };
mkdirSync(PASTA, { recursive: true });
const baixar = async ([nome, esperado]) => {
  const destino = `${PASTA}/${nome}`;
  if (existsSync(destino) && (await sha(destino)) === esperado) return;
  for (let i = 1; ; i++) {
    try {
      const r = await fetch(`${BASE}/${nome}`, { signal: AbortSignal.timeout(180_000) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      await pipeline(Readable.fromWeb(r.body), createWriteStream(`${destino}.parte`));
      if ((await sha(`${destino}.parte`)) !== esperado) throw new Error("conteúdo diferente do esperado");
      renameSync(`${destino}.parte`, destino);
      return;
    } catch (e) {
      if (i >= 3) throw new Error(`${nome}: ${e.message}`);
      await new Promise((ok) => setTimeout(ok, i * 3000));
    }
  }
};
const t = Date.now();
try {
  await Promise.all(Object.entries(ARQUIVOS).map(baixar));
  console.log(`[transcritor] modelo pronto em ${Math.round((Date.now() - t) / 1000)} s`);
} catch (e) {
  rmSync(PASTA, { recursive: true, force: true }); // pela metade não serve
  console.warn(`[transcritor] ⚠️ modelo NÃO baixado (${e.message}) — esta versão sai sem a transcrição própria`);
}
