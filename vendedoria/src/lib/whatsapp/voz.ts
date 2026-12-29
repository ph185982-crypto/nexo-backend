// Regras do áudio de voz enviado pela tela (sem banco: também usado no navegador).
/** Até 512 KB o WhatsApp mostra o botão de tocar; acima disso vira arquivo para baixar. A 16 kbps dá uns 4 minutos. */
export const MAX_SEGUNDOS_VOZ = 240;
export const MAX_BYTES_VOZ = 4_000_000;
export const VOZ_ENVIADA = "[Áudio enviado]";

/** Só ogg com opus dentro: qualquer outra coisa o WhatsApp recusa como voz. */
export function ehVozOpus(b: Uint8Array): boolean {
  const t = (i: number, s: string) => [...s].every((c, k) => b[i + k] === c.charCodeAt(0));
  return b.length > 200 && t(0, "OggS") && t(28, "OpusHead");
}
