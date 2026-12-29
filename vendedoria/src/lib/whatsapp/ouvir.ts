// Áudio do WhatsApp (ogg/opus) em WAV, para tocar em iPhone/Safari que não abre ogg. Mono, 16 kHz: voz nítida e arquivo leve.
const TAXA = 16_000;

export const ehOgg = (a: Uint8Array) => a.length > 4 && a[0] === 0x4f && a[1] === 0x67 && a[2] === 0x67 && a[3] === 0x53; // "OggS"

export function wav(amostras: Float32Array, taxa = TAXA): Uint8Array {
  const b = Buffer.alloc(44 + amostras.length * 2);
  b.write("RIFF", 0); b.writeUInt32LE(b.length - 8, 4); b.write("WAVEfmt ", 8);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(taxa, 24); b.writeUInt32LE(taxa * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34);
  b.write("data", 36); b.writeUInt32LE(amostras.length * 2, 40);
  for (let i = 0; i < amostras.length; i++) b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, amostras[i])) * 32767), 44 + i * 2);
  return b;
}

export async function oggParaWav(ogg: Uint8Array): Promise<Uint8Array> {
  const { OggOpusDecoder } = await import("ogg-opus-decoder");
  const d = new OggOpusDecoder({ sampleRate: TAXA } as object);
  await d.ready;
  try {
    const r = await d.decodeFile(ogg);
    const [a, b] = r.channelData;
    if (!a?.length) throw new Error("áudio vazio");
    return wav(b ? a.map((x, i) => (x + b[i]) / 2) : a, r.sampleRate);
  } finally {
    d.free();
  }
}
