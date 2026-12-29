import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { ehOgg, oggParaWav, wav } from "@/lib/whatsapp/ouvir";

test("áudio do WhatsApp (ogg/opus) vira WAV mono de 16 kHz com som", async () => {
  const ogg = new Uint8Array(fs.readFileSync("recursos/audio-exemplo.ogg"));
  assert.ok(ehOgg(ogg));
  const b = Buffer.from(await oggParaWav(ogg));
  assert.equal(b.toString("latin1", 0, 4), "RIFF"); assert.equal(b.toString("latin1", 8, 12), "WAVE");
  assert.equal(b.readUInt16LE(22), 1); assert.equal(b.readUInt32LE(24), 16_000);
  assert.equal(b.readUInt32LE(40), b.length - 44);
  let pico = 0;
  for (let i = 44; i < b.length; i += 2) pico = Math.max(pico, Math.abs(b.readInt16LE(i)));
  assert.ok(pico > 1000, "não é silêncio"); assert.ok((b.length - 44) / 32_000 > 1, "mais de 1 s");
});

test("WAV não estoura com amostra acima do limite", () => {
  const b = Buffer.from(wav(new Float32Array([2, -2, 0])));
  assert.deepEqual([b.readInt16LE(44), b.readInt16LE(46), b.readInt16LE(48)], [32767, -32767, 0]);
});
