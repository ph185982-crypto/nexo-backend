// Respostas da API da extensão: CORS só para a extensão (ID fixo pela "key" do manifest), JSON, 401 sem token.
import { NextResponse } from "next/server";
import { validarTokenExtensao, type UsuarioExtensao } from "./token";

export const ID_EXTENSAO = "bkoocmelfjpdpjdhmnhcjgfdmcdpkcjh";
export const ORIGEM_EXTENSAO = `chrome-extension://${ID_EXTENSAO}`;
export const VERSAO_API = 1;

function cors(req: Request): Record<string, string> {
  const o = req.headers.get("origin");
  const h: Record<string, string> = { "Cache-Control": "no-store", Vary: "Origin" };
  if (o === ORIGEM_EXTENSAO) {
    h["Access-Control-Allow-Origin"] = o;
    h["Access-Control-Allow-Methods"] = "GET, POST, PATCH, OPTIONS";
    h["Access-Control-Allow-Headers"] = "authorization, content-type";
    h["Access-Control-Max-Age"] = "600";
  }
  return h;
}

export const json = (req: Request, corpo: unknown, status = 200) => NextResponse.json(corpo, { status, headers: cors(req) });
export const erro = (req: Request, status: number, mensagem: string) => json(req, { erro: mensagem }, status);
export const preflight = (req: Request) => new NextResponse(null, { status: 204, headers: cors(req) });

export class ErroExt extends Error {
  constructor(public status: number, mensagem: string) { super(mensagem); }
}

type Ctx<P> = { params: Promise<P> };

/** Envolve a rota: confere o token, trata erros esperados (ErroExt) e não vaza detalhe de erro interno. */
export function rotaExt<P extends Record<string, string> = Record<string, string>>(fn: (req: Request, u: UsuarioExtensao, params: P) => Promise<Response>) {
  return async (req: Request, ctx: Ctx<P>): Promise<Response> => {
    try {
      const u = await validarTokenExtensao(req.headers);
      if (!u) return erro(req, 401, "Token inválido ou revogado. Gere outro em Comercial → Configurações → Extensão do WhatsApp.");
      return await fn(req, u, (await ctx?.params) ?? ({} as P));
    } catch (e) {
      if (e instanceof ErroExt) return erro(req, e.status, e.message);
      console.error("[ext] erro:", e);
      return erro(req, 500, "Erro interno. Tente de novo.");
    }
  };
}

export async function corpoJson(req: Request): Promise<Record<string, unknown>> {
  try {
    const c = await req.json();
    if (c && typeof c === "object" && !Array.isArray(c)) return c as Record<string, unknown>;
  } catch { /* corpo vazio ou inválido */ }
  throw new ErroExt(400, "Corpo JSON inválido");
}

export const texto = (v: unknown, max: number): string | null => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
