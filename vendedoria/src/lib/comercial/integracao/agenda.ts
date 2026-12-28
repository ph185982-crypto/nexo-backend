// Agenda integrada da Central (09/12/2026): as ligações que a IA (Júlia) marcou com os leads, para a Central mostrar na
// semana e copiar para o Google Agenda do dono. Editar e excluir: ./agenda-editar.ts. Ligação do SDR = CalendarEvent com lead e sem oportunidade.
// Canceladas também vêm (a Central apaga a cópia no Google). no_google: o próprio Vendedor IA já pôs no Google (não duplicar).
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma/client";
import { TITULO_CONSULTORIA } from "@/lib/agenda/reuniao";
import { ErroEntrada } from "@/lib/comercial/validar";

export interface LigacaoParaCentral {
  id: string;
  lead_id: string;
  inicio: string;
  fim: string;
  status: "SCHEDULED" | "CANCELLED" | "COMPLETED";
  nome: string;
  empresa: string | null;
  telefone: string | null;
  faturamento: number | null;
  card: string | null;
  /** Tela da oportunidade no Comercial (propostas e contrato); null enquanto o lead não tem oportunidade. */
  oportunidade: string | null;
  no_google: boolean;
  meet: string | null;
  /** consultoria gratuita (desde 09/12, com Meet) ou ligação (as antigas). */
  tipo: "consultoria" | "ligacao";
}

const MAX_DIAS = 62;

/** ?de=&ate= (ISO ou AAAA-MM-DD). Padrão: de ontem a +15 dias. Período de no máximo 62 dias. */
export function lerPeriodo(u: URL, agora: Date = new Date()): { de: Date; ate: Date } {
  const ler = (k: string) => {
    const v = u.searchParams.get(k);
    if (!v) return null;
    const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(v) ? `${v}T00:00:00-03:00` : v);
    if (Number.isNaN(d.getTime())) throw new ErroEntrada(`Parâmetro ${k} inválido`);
    return d;
  };
  const de = ler("de") ?? new Date(agora.getTime() - 86_400_000);
  const ate = ler("ate") ?? new Date(agora.getTime() + 15 * 86_400_000);
  if (ate <= de) throw new ErroEntrada("Período inválido");
  if (ate.getTime() - de.getTime() > MAX_DIAS * 86_400_000) throw new ErroEntrada("Período longo demais (máx. 62 dias)");
  return { de, ate };
}

const so = (s: string | null | undefined) => (s ?? "").replace(/\D/g, "");
const STATUS = new Set(["SCHEDULED", "CANCELLED", "COMPLETED"]);

/** O que a Central vê: compromisso com lead, da IA (sem oportunidade) ou consultoria (ligada à oportunidade ao marcar). */
export const ONDE_DA_IA = { leadId: { not: null }, OR: [{ oportunidadeId: null }, { title: { startsWith: TITULO_CONSULTORIA } }] } satisfies Prisma.CalendarEventWhereInput;

const CAMPOS = {
  id: true, title: true, startTime: true, endTime: true, status: true, provider: true, externalEventId: true, googleMeetLink: true, leadId: true,
  oportunidade: { select: { id: true, funilId: true } },
  lead: {
    select: {
      profileName: true, empresa: true, phoneNumber: true, faturamentoMensal: true,
      comOportunidades: { select: { id: true, funilId: true, status: true }, orderBy: { criadoEm: "desc" } },
    },
  },
} satisfies Prisma.CalendarEventSelect;

function paraCentral(e: Prisma.CalendarEventGetPayload<{ select: typeof CAMPOS }>): LigacaoParaCentral {
  const tel = so(e.lead!.phoneNumber);
  const ops = e.lead!.comOportunidades;
  const op = e.oportunidade ?? ops.find((o) => o.status === "EM_ANDAMENTO") ?? ops[0] ?? null;
  return {
    id: e.id,
    lead_id: e.leadId!,
    inicio: e.startTime.toISOString(),
    fim: e.endTime.toISOString(),
    status: (STATUS.has(e.status) ? e.status : "SCHEDULED") as LigacaoParaCentral["status"],
    nome: e.lead!.profileName?.trim() || (tel ? `+${tel}` : "Lead"),
    empresa: e.lead!.empresa?.trim() || null,
    telefone: tel ? `+${tel}` : null,
    faturamento: e.lead!.faturamentoMensal ?? null,
    card: `/comercial/funil?${new URLSearchParams({ ...(tel && { q: tel }), lead: e.leadId! })}`,
    oportunidade: op ? `/comercial/oportunidades?${new URLSearchParams({ funil: op.funilId, abrir: op.id })}` : null,
    no_google: e.provider === "GOOGLE" && Boolean(e.externalEventId),
    meet: e.googleMeetLink ?? null,
    tipo: e.title.startsWith(TITULO_CONSULTORIA) ? "consultoria" : "ligacao",
  };
}

export async function ligacoesParaCentral(de: Date, ate: Date): Promise<LigacaoParaCentral[]> {
  const evs = await prisma.calendarEvent.findMany({ where: { ...ONDE_DA_IA, startTime: { gte: de, lt: ate } }, orderBy: { startTime: "asc" }, take: 500, select: CAMPOS });
  return evs.filter((e) => e.lead && e.leadId).map(paraCentral);
}

export async function ligacaoParaCentral(id: string): Promise<LigacaoParaCentral | null> {
  const e = await prisma.calendarEvent.findFirst({ where: { ...ONDE_DA_IA, id }, select: CAMPOS });
  return e?.lead ? paraCentral(e) : null;
}
