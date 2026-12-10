import { json, preflight, rotaExt, ErroExt } from "@/lib/extensao/http";
import { normalizarTelefoneExt } from "@/lib/extensao/telefone";
import { leadDoTelefone } from "@/lib/extensao/painel";
import { prisma } from "@/lib/prisma/client";

export const dynamic = "force-dynamic";
export const OPTIONS = preflight;
export const GET = rotaExt(async (req) => {
  const telefone = normalizarTelefoneExt(new URL(req.url).searchParams.get("telefone"));
  if (!telefone) throw new ErroExt(400, "Telefone inválido");
  const achado = await leadDoTelefone(telefone);
  if (!achado) return json(req, { encontrado: false, telefone });
  const l = await prisma.lead.findUnique({ where: { id: achado.id }, select: { id: true, profileName: true, phoneNumber: true, empresa: true, email: true, faturamentoMensal: true, icpStatus: true, adHeadline: true } });
  return json(req, {
    encontrado: true, telefone,
    lead: { id: l!.id, nome: l!.profileName?.trim() || "Sem nome", telefone: l!.phoneNumber, empresa: l!.empresa, email: l!.email, faturamentoMensal: l!.faturamentoMensal, icpQualificado: l!.icpStatus === "QUALIFICADO", anuncio: l!.adHeadline },
  });
});
