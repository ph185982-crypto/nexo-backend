// Token pessoal da extensão "Avanteza no WhatsApp". O texto (avz_ext_ + 48 hex) aparece uma vez na tela de
// Configurações; aqui só o hash sha256. Vale enquanto não for revogado e o usuário estiver ativo.
import { createHash, randomBytes, timingSafeEqual } from "crypto";
import { prisma } from "@/lib/prisma/client";

export const PREFIXO_TOKEN = "avz_ext_";
const FORMATO = /^avz_ext_[0-9a-f]{48}$/;

export const hashToken = (t: string) => createHash("sha256").update(t).digest("hex");

export function gerarTokenExtensao(): { token: string; prefixo: string; hash: string } {
  const token = `${PREFIXO_TOKEN}${randomBytes(24).toString("hex")}`;
  return { token, prefixo: token.slice(0, 14), hash: hashToken(token) };
}

export function tokenDoCabecalho(h: { get(n: string): string | null }): string | null {
  const a = h.get("authorization")?.trim() ?? "";
  if (!a.toLowerCase().startsWith("bearer ")) return null;
  const t = a.slice(7).trim();
  return FORMATO.test(t) ? t : null;
}

export interface UsuarioExtensao { tokenId: string; id: string; nome: string; email: string }

/** Confere o token (hash em tempo constante) e o usuário. Null = 401. */
export async function validarTokenExtensao(h: { get(n: string): string | null }): Promise<UsuarioExtensao | null> {
  const token = tokenDoCabecalho(h);
  if (!token) return null;
  const alvo = Buffer.from(hashToken(token), "hex");
  const linha = await prisma.tokenExtensao.findUnique({
    where: { hash: alvo.toString("hex") },
    select: { id: true, hash: true, revogadoEm: true, user: { select: { id: true, name: true, email: true, ativo: true } } },
  });
  if (!linha || linha.revogadoEm || !linha.user.ativo) return null;
  const buf = Buffer.from(linha.hash, "hex");
  if (buf.length !== alvo.length || !timingSafeEqual(buf, alvo)) return null;
  void prisma.tokenExtensao.update({ where: { id: linha.id }, data: { ultimoUsoEm: new Date() } }).catch(() => {});
  return { tokenId: linha.id, id: linha.user.id, nome: linha.user.name?.trim() || linha.user.email || "Usuário", email: linha.user.email ?? linha.user.id };
}

/** Tela de Configurações: cria um token para o usuário logado e devolve o texto (mostrado uma vez). */
export async function criarTokenExtensao(userId: string, nome: string) {
  const g = gerarTokenExtensao();
  const t = await prisma.tokenExtensao.create({
    data: { userId, nome: nome.trim().slice(0, 60) || "Extensão do WhatsApp", prefixo: g.prefixo, hash: g.hash },
    select: { id: true, nome: true, prefixo: true, criadoEm: true },
  });
  return { ...t, token: g.token };
}

export async function listarTokensExtensao(userId: string) {
  return prisma.tokenExtensao.findMany({
    where: { userId }, orderBy: { criadoEm: "desc" },
    select: { id: true, nome: true, prefixo: true, criadoEm: true, ultimoUsoEm: true, revogadoEm: true },
  });
}

export async function revogarTokenExtensao(userId: string, id: string): Promise<boolean> {
  const r = await prisma.tokenExtensao.updateMany({ where: { id, userId, revogadoEm: null }, data: { revogadoEm: new Date() } });
  return r.count > 0;
}
