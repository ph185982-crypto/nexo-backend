// Mensagem de voz gravada na conversa (dono, 29/12/2026). Nada sai para a Meta: fetch falso.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { ehVozOpus } from "@/lib/whatsapp/voz";
import { paginaPublica } from "@/lib/auth/rotas-publicas";
import { ARQUIVOS_PUBLICOS } from "@/lib/zona-comercial";

const VOZ = fs.readFileSync("recursos/audio-exemplo.ogg");

test("só ogg/opus passa como voz", () => {
  assert.equal(ehVozOpus(VOZ), true);
  assert.equal(ehVozOpus(Buffer.alloc(500)), false);
  assert.equal(ehVozOpus(Buffer.concat([Buffer.from("OggS"), Buffer.alloc(500)])), false);
});

test("o codificador servido é o do pacote e responde dentro e fora da Central", () => {
  assert.ok(fs.readFileSync("public/gravador/encoderWorker.min.js").equals(fs.readFileSync("node_modules/opus-recorder/dist/encoderWorker.min.js")), "atualizou o opus-recorder? copie dist/encoderWorker.min.js para public/gravador");
  assert.ok((ARQUIVOS_PUBLICOS as readonly string[]).includes("/gravador"));
  assert.ok(paginaPublica("/comercial/gravador/encoderWorker.min.js"));
});

test("rota: sem sessão dá 401 antes de ler o corpo", () => {
  const r = fs.readFileSync("src/app/api/conversations/[id]/audio/route.ts", "utf8");
  assert.ok(r.indexOf("status: 401") > 0 && r.indexOf("status: 401") < r.indexOf("arrayBuffer"));
});

test("envia como voz, grava na conversa e não grava quando a Meta recusa", { skip: !process.env.DATABASE_URL }, async () => {
  const { prisma } = await import("@/lib/prisma/client");
  const { enviarVoz } = await import("@/lib/whatsapp/enviar-voz");
  const m = `v${Date.now()}`;
  const org = await prisma.whatsappBusinessOrganization.create({ data: { name: m, documentId: m, documentType: "CNPJ" } });
  const cfg = await prisma.whatsappProviderConfig.create({ data: { organizationId: org.id, businessPhoneNumberId: `P${m}`, accountName: "t", displayPhoneNumber: "1", accessToken: "token-de-teste" } });
  const col = await prisma.kanbanColumn.create({ data: { name: "Novos", type: "INBOUND", color: "#000", order: 0, organizationId: org.id } });
  const lead = await prisma.lead.create({ data: { phoneNumber: `55${m}`, organizationId: org.id, kanbanColumnId: col.id, leadOrigin: "INBOUND" } });
  const conv = await prisma.whatsappConversation.create({ data: { customerWhatsappBusinessId: "5562900000009", leadOrigin: "INBOUND", leadId: lead.id, whatsappProviderConfigId: cfg.id } });
  const pedidos: Array<{ url: string; corpo: unknown }> = [];
  let recusar = false;
  const original = globalThis.fetch;
  globalThis.fetch = (async (u: string | URL | Request, i?: RequestInit) => {
    const url = String(u);
    pedidos.push({ url, corpo: i?.body });
    if (url.endsWith("/media")) return Response.json({ id: `midia${m}` });
    return recusar ? new Response("{}", { status: 400 }) : Response.json({ messages: [{ id: `wamid.${m}` }] });
  }) as typeof fetch;
  try {
    assert.equal((await enviarVoz(conv.id, VOZ)).status, 409, "a IA ainda está na conversa");
    assert.equal(pedidos.length, 0);
    await prisma.whatsappConversation.update({ where: { id: conv.id }, data: { humanTakeover: true } });
    assert.equal((await enviarVoz(conv.id, Buffer.alloc(900))).status, 400);
    recusar = true;
    assert.equal((await enviarVoz(conv.id, VOZ)).status, 502);
    assert.equal(await prisma.whatsappMessage.count({ where: { conversationId: conv.id } }), 0);
    recusar = false; pedidos.length = 0;
    assert.equal((await enviarVoz(conv.id, VOZ)).status, 200);
    const arquivo = (pedidos[0].corpo as FormData).get("file") as File;
    assert.match(arquivo.type, /^audio\/ogg; ?codecs=opus$/);
    assert.deepEqual(JSON.parse(String(pedidos[1].corpo)).audio, { id: `midia${m}`, voice: true });
    const g = await prisma.whatsappMessage.findFirstOrThrow({ where: { conversationId: conv.id } });
    assert.deepEqual([g.wamid, g.type, g.role, g.mediaUrl, g.status], [`wamid.${m}`, "AUDIO", "ASSISTANT", `midia${m}`, "SENT"]);
  } finally {
    globalThis.fetch = original;
    await prisma.whatsappMessage.deleteMany({ where: { conversationId: conv.id } });
    await prisma.whatsappConversation.delete({ where: { id: conv.id } });
    await prisma.lead.delete({ where: { id: lead.id } });
    await prisma.kanbanColumn.delete({ where: { id: col.id } });
    await prisma.whatsappProviderConfig.delete({ where: { id: cfg.id } });
    await prisma.whatsappBusinessOrganization.delete({ where: { id: org.id } });
  }
});
