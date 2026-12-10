import { json, preflight, rotaExt, VERSAO_API } from "@/lib/extensao/http";

export const dynamic = "force-dynamic";
export const OPTIONS = preflight;
export const GET = rotaExt(async (req, u) => json(req, { usuario: { id: u.id, nome: u.nome, email: u.email }, versaoApi: VERSAO_API }));
