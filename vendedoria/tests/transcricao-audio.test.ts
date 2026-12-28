// 26/12/2026: áudio do lead transcrito no próprio servidor (a conta da OpenAI ficou sem créditos em novembro).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { assinar, assinaturaValida, transcritorAtivo } from "@/lib/ai/transcritor/cliente";
import { depoisDaGuia, ehOgg, ehRespostaCurta, juntar, partirNoSilencio, pastaDoModelo, transcrever } from "@/lib/ai/transcritor/motor";
import { AUDIO_FALHOU, AUDIO_PENDENTE, audioNaoLido, textoDoLead } from "@/lib/whatsapp/audio-regras";

const temBanco = Boolean(process.env.DATABASE_URL);
const exemplo = readFileSync("recursos/audio-exemplo.ogg");

test("só o próprio app chama a rota: assinatura vale para aquele áudio, por 5 minutos", async () => {
  const c = new Uint8Array(exemplo), agora = Date.now();
  const a = assinar(c, agora, "s");
  assert.equal(assinaturaValida(a, c, agora, "s"), true);
  assert.equal(assinaturaValida(a, c, agora + 6 * 60_000, "s"), false);
  assert.equal(assinaturaValida(a, new Uint8Array([1]), agora, "s"), false);
  assert.equal(assinaturaValida(a, c, agora, "outro"), false);
  for (const x of [null, "", "x.y", `${agora}.${"0".repeat(64)}`]) assert.equal(assinaturaValida(x, c, agora, "s"), false);
  assert.equal(assinaturaValida(assinar(c, agora, ""), c, agora, ""), false, "sem segredo ninguém entra");
  const { POST } = await import("@/app/api/interno/transcrever/route");
  assert.equal((await POST(new Request("http://x", { method: "POST", body: c }))).status, 401);
});

test("sem a variável das funções grandes o transcritor próprio fica desligado (o deploy não quebra)", () => {
  const antes = { ...process.env };
  process.env.VERCEL = "1"; process.env.NEXTAUTH_SECRET = "s"; delete process.env.VERCEL_SUPPORT_LARGE_FUNCTIONS;
  assert.equal(transcritorAtivo(), false);
  process.env.VERCEL_SUPPORT_LARGE_FUNCTIONS = "1";
  assert.equal(transcritorAtivo(), true);
  for (const k of ["VERCEL", "NEXTAUTH_SECRET", "VERCEL_SUPPORT_LARGE_FUNCTIONS"]) { if (antes[k] === undefined) delete process.env[k]; else process.env[k] = antes[k]; }
});

test("áudio longo é partido no silêncio, sem perder nada; formatos: só ogg", () => {
  const a = new Float32Array(16_000 * 70).map((_, i) => (i > 16_000 * 24 && i < 16_000 * 25 ? 0 : 0.5));
  const p = partirNoSilencio(a);
  assert.equal(p.reduce((n, x) => n + x.length, 0), a.length);
  assert.ok(p.every((x) => x.length <= 16_000 * 28));
  assert.ok(p[0].length > 16_000 * 24 && p[0].length < 16_000 * 25, "cortou dentro da pausa");
  assert.ok(ehOgg(exemplo)); assert.ok(!ehOgg(Buffer.from("ID3x")));
});

test("rótulos: a fala chega ao roteiro sem o prefixo; áudio não lido é reconhecido", () => {
  assert.equal(textoDoLead("[Áudio transcrito]: o primeiro"), "o primeiro");
  assert.equal(textoDoLead("oi"), "oi");
  for (const t of [AUDIO_FALHOU, AUDIO_PENDENTE, "[Áudio recebido — erro na transcrição]"]) assert.ok(audioNaoLido(t));
  assert.ok(!audioNaoLido("[Áudio transcrito]: oi"));
});

test("áudio curto: descarta a frase-guia; só pontuação é vazio; sozinho só vale resposta curta em português", () => {
  const r = { text: "", tokens: ["\u2581foi", "\u2581justo", ".", "\u2581Pode", "\u2581ser"], timestamps: [5, 6, 6.4, 7.6, 7.9] };
  assert.equal(depoisDaGuia(r, 7.3), "Pode ser");
  assert.equal(depoisDaGuia({ text: "", tokens: ["\u2581a", "."], timestamps: [1, 7.5] }, 7.3), "");
  for (const t of ["Sim.", "Não", "Bom dia!", "Tá bom", "Pode ser."]) assert.ok(ehRespostaCurta(t), t);
  for (const t of ["What", "Okay.", "I'll do it.", "Open the one special.", ""]) assert.ok(!ehRespostaCurta(t), t);
  assert.deepEqual([...juntar(new Float32Array([1]), new Float32Array([2, 3]))], [1, 2, 3]);
});

test("transcreve de verdade (só onde o modelo foi baixado)", { skip: !pastaDoModelo(), timeout: 60_000 }, async () => {
  const r = await transcrever(new Uint8Array(exemplo));
  if (process.env.JULIA_MOSTRAR) console.log(r);
  assert.ok(r.texto.split(" ").length > 4 && r.segundos > 2, r.texto);
});

test("conversa: áudio transcrito escolhe o horário; não lido pede por escrito uma vez; espera o áudio pendente", { skip: !temBanco, timeout: 60_000 }, async () => {
  process.env.SDR_DEBOUNCE_MS = "0"; process.env.OPENAI_API_KEY = "fake";
  delete process.env.DEEPSEEK_API_KEY; delete process.env.GOOGLE_AI_API_KEY; delete process.env.VERCEL;
  const enviados: string[] = [];
  let audio: "ok" | "falha" = "ok";
  const original = globalThis.fetch;
  globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
    const u = String(url);
    if (u.includes("audio/transcriptions")) return audio === "ok" ? new Response("Pode ser o primeiro") : new Response("sem créditos", { status: 429 });
    if (u.includes("api.openai.com")) return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ messages: [], updateSession: {}, action: "continue" }) } }] }));
    if (/graph\.facebook\.com\/v[\d.]+\/MID/.test(u)) return new Response(JSON.stringify({ url: "https://midia.teste/a" }));
    if (u.includes("midia.teste")) return new Response(new Uint8Array(exemplo));
    if (u.includes("graph.facebook.com")) {
      const c = typeof init?.body === "string" ? JSON.parse(init.body) as { text?: { body?: string } } : {};
      if (c.text?.body) enviados.push(c.text.body);
      return new Response(JSON.stringify({ messages: [{ id: `wamid.A${Math.random()}` }] }));
    }
    return new Response("{}", { status: 401 });
  }) as typeof fetch;
  const { prisma } = await import("@/lib/prisma/client");
  const { processSdrResponse } = await import("@/lib/ai/sdr/agent");
  const { transcreverMensagem, recuperarAudios, esperarAudios } = await import("@/lib/whatsapp/audio");
  const { saveSdrSession, loadSdrSession } = await import("@/lib/ai/sdr/session");
  const { SDR_EMPTY_SESSION } = await import("@/lib/ai/sdr/types");
  const { buscarSlotsConsultoria } = await import("@/lib/agenda/reuniao");
  const org = await prisma.whatsappBusinessOrganization.create({ data: { name: `au${Date.now()}`, documentId: "1", documentType: "CNPJ", tipo: "PROSPECCAO" } });
  const col = await prisma.kanbanColumn.create({ data: { name: "Novos", order: 0, type: "TRIAGE", color: "#000", organizationId: org.id, isDefaultEntry: true } });
  const cfg = await prisma.whatsappProviderConfig.create({ data: { organizationId: org.id, businessPhoneNumberId: `PA${Date.now()}`, accountName: "t", displayPhoneNumber: "1", accessToken: "fake" } });
  const lead = await prisma.lead.create({ data: { phoneNumber: "5562900003333", profileName: "Marcos Teste", leadOrigin: "INBOUND", organizationId: org.id, kanbanColumnId: col.id } });
  const conv = await prisma.whatsappConversation.create({ data: { customerWhatsappBusinessId: "5562900003333", leadOrigin: "INBOUND", leadId: lead.id, whatsappProviderConfigId: cfg.id } });
  let n = 0;
  const chega = async (sentAt = new Date(Date.now() + ++n * 1000)) =>
    (await prisma.whatsappMessage.create({ data: { id: `wamid.AU${Date.now()}${n++}`, content: AUDIO_PENDENTE, type: "AUDIO", role: "USER", sentAt, conversationId: conv.id, mediaUrl: "MID1" } })).id;
  const agente = { id: "a", aiProvider: "OPENAI", aiModel: "gpt-4o" };
  try {
    const [a, b] = await buscarSlotsConsultoria(org.id);
    await saveSdrSession(conv.id, { ...SDR_EMPTY_SESSION, mode: "SDR", nome: "Marcos Teste", loja_fisica: "sim", tem_loja_fisica: true, cnpj: "tem", faixa_faturamento: 2, faturamento_perguntado: true, slots_oferecidos: [a.iso, b.iso], ultima_pergunta: "horario", status: "qualificado", etapa: "qualificacao" });
    await prisma.whatsappMessage.create({ data: { content: "Qual fica melhor pra você?", type: "TEXT", role: "ASSISTANT", sentAt: new Date(Date.now() - 60_000), conversationId: conv.id } });

    // não deu para ouvir: pede por escrito, uma vez, e o roteiro fica onde estava
    audio = "falha";
    for (let i = 0; i < 2; i++) { const id = await chega(); await processSdrResponse(conv.id, await transcreverMensagem(id, "MID1", "audio/ogg", "t"), agente, id); }
    assert.deepEqual(enviados, ["Não consegui ouvir seu áudio aqui. Pode me mandar por escrito?"]);
    assert.equal((await loadSdrSession(conv.id)).ultima_pergunta, "horario");

    // ouviu: "pode ser o primeiro" vale como resposta digitada
    audio = "ok";
    const id = await chega();
    const texto = await transcreverMensagem(id, "MID1", "audio/ogg", "t");
    assert.equal(texto, "[Áudio transcrito]: Pode ser o primeiro");
    assert.equal((await prisma.whatsappMessage.findUnique({ where: { id } }))?.content, texto, "o texto aparece no CRM");
    await processSdrResponse(conv.id, texto, agente, id);
    assert.equal((await loadSdrSession(conv.id)).horario_escolhido, a.iso);

    // áudio ainda sendo transcrito: a resposta espera
    const pend = await chega(new Date());
    setTimeout(() => void transcreverMensagem(pend, "MID1", "audio/ogg", "t"), 300);
    const t = Date.now(); await esperarAudios(conv.id, 5_000, 100);
    assert.ok(Date.now() - t >= 250 && Date.now() - t < 4_000);

    // áudio antigo sem texto: preenche uma vez, sem escrever ao lead
    const velho = await chega(new Date(Date.now() - 3_600_000));
    const antes = enviados.length;
    assert.ok((await recuperarAudios()) >= 1);
    assert.match((await prisma.whatsappMessage.findUnique({ where: { id: velho } }))!.content, /transcrito/);
    assert.equal(enviados.length, antes);
  } finally {
    globalThis.fetch = original;
    await prisma.conversationFollowUp.deleteMany({ where: { conversationId: conv.id } });
    await prisma.whatsappMessage.deleteMany({ where: { conversationId: conv.id } });
    await prisma.whatsappConversation.delete({ where: { id: conv.id } });
    await prisma.leadActivity.deleteMany({ where: { leadId: lead.id } });
    await prisma.metaConversionEvent.deleteMany({ where: { leadId: lead.id } });
    await prisma.ownerNotification.deleteMany({ where: { organizationId: org.id } });
    await prisma.lead.delete({ where: { id: lead.id } });
    await prisma.whatsappProviderConfig.delete({ where: { id: cfg.id } });
    await prisma.kanbanColumn.deleteMany({ where: { organizationId: org.id } });
    await prisma.whatsappBusinessOrganization.delete({ where: { id: org.id } });
    await prisma.$disconnect();
  }
});
