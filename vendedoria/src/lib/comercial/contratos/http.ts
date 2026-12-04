// Resposta padrão das rotas de contratos: ErroContrato vira o status dele; o resto, 500 sem detalhe interno.
import { ErroContrato } from "./servico";
import { registrarErro } from "@/lib/erros/amigavel";

export async function responder(f: () => Promise<Response>): Promise<Response> {
  try {
    return await f();
  } catch (e) {
    // Erro de serviço externo (ClickSign etc.) vira mensagem em português; o detalhe técnico fica no log.
    if (e instanceof ErroContrato) return Response.json({ erro: e.status >= 500 ? registrarErro("contratos", e) : e.message }, { status: e.status });
    return Response.json({ erro: registrarErro("contratos", e) }, { status: 500 });
  }
}
