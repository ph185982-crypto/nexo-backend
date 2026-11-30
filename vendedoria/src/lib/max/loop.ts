import { prisma } from "@/lib/prisma/client";
import { chatCompletion } from "./openai";
import { buildMaxSystemPrompt } from "./prompt";
import { MAX_TOOLS } from "./tools/definitions";
import { executeMaxTool } from "./tools/executors";
import { MAX_CHAT_MODEL, MAX_TOOL_ITERATIONS, MAX_OWNER_NUMBER } from "./config";
import { deepseekAtivo } from "@/lib/ai/deepseek";
import { imagensParaTexto } from "./media";
import {
  AVISO_NAO_GRAVOU, FERRAMENTAS_QUE_GRAVAM, NUDGE_SEM_FERRAMENTA, limparDataCopiada, pareceLancamento, respostaAfirmaRegistro,
} from "./lancamento";

export async function runMaxAgent(
  conteudoRecebido: string | Array<{ type: string; [k: string]: unknown }>,
): Promise<string> {
  // DeepSeek não lê imagem: o Gemini lê e a imagem entra como texto. Com a OpenAI segue como estava.
  const userContent = deepseekAtivo() ? await imagensParaTexto(conteudoRecebido) : conteudoRecebido;
  const systemPrompt = await buildMaxSystemPrompt();

  // Load recent conversation history (8 messages max to stay within token limits)
  const history = await prisma.conversaMax.findMany({
    where: { numero: MAX_OWNER_NUMBER },
    orderBy: { criado_em: "desc" },
    take: 8,
    select: { role: true, content: true },
  });

  const messages: Array<{ role: string; content: unknown }> = [
    { role: "system", content: systemPrompt },
  ];

  // Add history in chronological order, truncating large entries
  for (const h of history.reverse()) {
    const content = h.content.length > 2000 ? h.content.slice(0, 2000) + "…[truncado]" : h.content;
    messages.push({ role: h.role, content });
  }

  // Add current user message
  messages.push({ role: "user", content: userContent });

  // Persist user message — for media, store a text placeholder (not raw base64)
  const userText = typeof userContent === "string"
    ? userContent
    : Array.isArray(userContent)
      ? userContent.filter((p) => (p as { type: string }).type === "text").map((p) => (p as unknown as { text: string }).text).join(" ") || "[mídia recebida]"
      : "[mídia recebida]";
  await prisma.conversaMax.create({
    data: { numero: MAX_OWNER_NUMBER, role: "user", content: userText },
  });

  const executadas: string[] = [];

  // Uma rodada: o modelo chama ferramentas até devolver o texto final.
  async function rodar(toolChoiceInicial?: string): Promise<string> {
    let resposta = "";
    for (let i = 0; i < MAX_TOOL_ITERATIONS; i++) {
      const result = await chatCompletion({
        model: MAX_CHAT_MODEL,
        messages,
        tools: MAX_TOOLS,
        ...(i === 0 && toolChoiceInicial ? { tool_choice: toolChoiceInicial } : {}),
      });

      const choice = result.choices[0]?.message;
      if (!choice) break;

      // If model returns text content (no tool calls), we're done
      if (!choice.tool_calls?.length) {
        resposta = choice.content ?? "";
        break;
      }

      // Model wants to call tools
      messages.push({
        role: "assistant",
        content: choice.content,
        ...({ tool_calls: choice.tool_calls } as Record<string, unknown>),
      });

      // Execute each tool call
      for (const tc of choice.tool_calls) {
        let args: Record<string, unknown> = {};
        try {
          args = JSON.parse(tc.function.arguments);
        } catch { /* empty args */ }
        // Data copiada de mensagens antigas (o histórico não guarda as ferramentas): vale hoje.
        args = limparDataCopiada(tc.function.name, args, userText);

        console.log(`[Max] Tool call: ${tc.function.name}(${JSON.stringify(args).slice(0, 200)})`);
        const toolResult = await executeMaxTool(tc.function.name, args);
        executadas.push(tc.function.name);

        messages.push({
          role: "tool",
          content: toolResult,
          ...({ tool_call_id: tc.id } as Record<string, unknown>),
        });
      }

      // If content was provided alongside tool_calls, capture it
      if (choice.content) resposta = choice.content;
    }
    return resposta;
  }

  let finalResponse = await rodar();

  // Confirmação sem gravação: o modelo escreveu "✓ registrado" sem chamar nenhuma ferramenta que grava.
  // Obriga a chamar (tool_choice=required); se ainda assim nada for gravado, diz a verdade ao dono.
  const gravou = () => executadas.some((n) => FERRAMENTAS_QUE_GRAVAM.has(n));
  if (!gravou() && pareceLancamento(userText) && respostaAfirmaRegistro(finalResponse)) {
    console.error(`[Max] Confirmação sem gravação detectada — forçando ferramenta | msg="${userText.slice(0, 80)}"`);
    messages.push({ role: "assistant", content: finalResponse });
    messages.push({ role: "user", content: NUDGE_SEM_FERRAMENTA });
    finalResponse = await rodar("required");
    if (!gravou()) finalResponse = AVISO_NAO_GRAVOU;
  }

  // If we exhausted iterations without a final text response, do one more call without tools
  if (!finalResponse) {
    const summaryResult = await chatCompletion({
      model: MAX_CHAT_MODEL,
      messages: [...messages, { role: "user", content: "Resuma o que foi feito." }],
    });
    finalResponse = summaryResult.choices[0]?.message?.content ?? "Pronto, tudo feito!";
  }

  // Persist assistant response
  await prisma.conversaMax.create({
    data: { numero: MAX_OWNER_NUMBER, role: "assistant", content: finalResponse },
  });

  return finalResponse;
}
