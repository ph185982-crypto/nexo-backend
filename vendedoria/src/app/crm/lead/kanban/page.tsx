"use client";

import React, { useState, useEffect } from "react";
import { useQuery, useMutation, gql } from "@apollo/client";
import {
  Search, SlidersHorizontal, Phone, MoreVertical, ChevronDown, Loader2, Plus,
} from "lucide-react";
import {
  DndContext, PointerSensor, TouchSensor, useSensor, useSensors,
  useDraggable, useDroppable, DragOverlay,
  type DragStartEvent, type DragEndEvent,
} from "@dnd-kit/core";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
  DropdownMenuSub, DropdownMenuSubTrigger, DropdownMenuSubContent, DropdownMenuPortal,
} from "@/components/ui/dropdown-menu";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { getInitials, getAvatarColor, formatPhone } from "@/lib/utils";
import { LeadDetailModal } from "@/components/crm/LeadDetailModal";
import { Label } from "@/components/ui/label";
import { tipoEncerramento } from "@/lib/crm/encerramento";
import { indiceQualificacao } from "@/lib/comercial/funil/qualificacao";

// Cartão em aberto parado há tanto tempo na mesma etapa muda de cor.
const PARADO_ATENCAO_DIAS = 7;
const PARADO_CRITICO_DIAS = 14;

function diasDesde(iso?: string | null): number {
  if (!iso) return 0;
  return Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000));
}

const GET_KANBAN = gql`
  query GetKanban($organizationId: String!, $leadsPerColumn: Int, $filters: KanbanFilter) {
    getKanbanBoard(organizationId: $organizationId, leadsPerColumn: $leadsPerColumn, filters: $filters) {
      columns {
        id name order type color isDefaultEntry totalLeadsCount hasMoreLeads nextCursor
        leads {
          id phoneNumber profileName leadOrigin status createdAt lastActivityAt adSourceId adHeadline valorContrato
          etapaDesdeEm encerradoEm motivoDetalhe motivoEncerramento { id nome tipo }
          empresa segmento faturamentoMensal lojaFisica cnpjStatus dorPrincipal icpStatus scoreSdr reuniaoEm
          kanbanColumn { name color type }
          tags { id name color kind }
        }
      }
    }
  }
`;

const MOVE_LEAD = gql`
  mutation MoveLead($leadId: String!, $columnId: String!, $motivoEncerramentoId: String, $motivoDetalhe: String) {
    updateLeadKanbanColumn(leadId: $leadId, columnId: $columnId, motivoEncerramentoId: $motivoEncerramentoId, motivoDetalhe: $motivoDetalhe) {
      id kanbanColumnId
    }
  }
`;

const GET_MOTIVOS = gql`
  query MotivosEncerramento($organizationId: String!, $tipo: String) {
    motivosEncerramento(organizationId: $organizationId, tipo: $tipo) { id nome tipo }
  }
`;

const SET_VALOR_CONTRATO = gql`
  mutation SetValorContrato($leadId: String!, $input: UpdateLeadInput!) {
    updateLead(leadId: $leadId, input: $input) {
      id
    }
  }
`;

const CREATE_LEAD = gql`
  mutation CreateLeadKanban($input: CreateLeadInput!) {
    createLead(input: $input) {
      id
    }
  }
`;

const GET_ORGS = gql`
  query GetOrgsKanban {
    whatsappBusinessOrganizations { id name status }
  }
`;

interface Lead {
  id: string;
  phoneNumber: string;
  profileName?: string;
  leadOrigin: string;
  status: string;
  createdAt: string;
  lastActivityAt?: string;
  adSourceId?: string | null;
  adHeadline?: string | null;
  valorContrato?: number | null;
  empresa?: string | null;
  segmento?: string | null;
  faturamentoMensal?: number | null;
  lojaFisica?: string | null;
  cnpjStatus?: string | null;
  dorPrincipal?: string | null;
  icpStatus?: string | null;
  scoreSdr?: number | null;
  reuniaoEm?: string | null;
  etapaDesdeEm?: string | null;
  encerradoEm?: string | null;
  motivoDetalhe?: string | null;
  motivoEncerramento?: { id: string; nome: string; tipo: string } | null;
  kanbanColumn?: { name: string; color: string; type: string };
  tags?: Array<{ id: string; name: string; color: string; kind: string }>;
}

interface Column {
  id: string;
  name: string;
  type: string;
  color: string;
  totalLeadsCount: number;
  hasMoreLeads: boolean;
  nextCursor?: string;
  leads: Lead[];
}

function LeadCard({
  lead,
  columns,
  onClick,
  onMove,
  dragging,
  avisar = true,
}: {
  lead: Lead;
  columns: Column[];
  onClick: () => void;
  onMove: (leadId: string, columnId: string) => void;
  dragging?: boolean;
  /** false antes da qualificação (leads novos): sem cor de alerta no cartão; a coluna mostra um contador. */
  avisar?: boolean;
}) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: lead.id,
    data: { lead },
  });
  const [salvarValor] = useMutation(SET_VALOR_CONTRATO, { refetchQueries: ["GetKanban"] });
  const definirValorContrato = () => {
    const atual = lead.valorContrato ? String(lead.valorContrato).replace(".", ",") : "";
    const resp = window.prompt("Valor do contrato (R$) — usado no evento de compra da Meta e no resultado dos anúncios:", atual);
    if (resp === null) return;
    const t = resp.trim();
    const valor = t === "" ? null : Number(t.includes(",") ? t.replace(/\./g, "").replace(",", ".") : t);
    if (valor !== null && !(valor > 0)) { window.alert("Informe um valor maior que zero."); return; }
    void salvarValor({ variables: { leadId: lead.id, input: { valorContrato: valor } } });
  };

  const initials = getInitials(lead.profileName ?? lead.phoneNumber);
  const avatarColor = getAvatarColor(lead.profileName);
  const encerrado = lead.kanbanColumn ? tipoEncerramento(lead.kanbanColumn.type) : null;
  const diasNaEtapa = diasDesde(lead.etapaDesdeEm);
  const diasSemAtividade = diasDesde(lead.lastActivityAt ?? lead.createdAt);
  const corParado = !avisar ? "text-muted-foreground"
    : diasNaEtapa >= PARADO_CRITICO_DIAS ? "text-red-600 dark:text-red-400 font-medium"
    : diasNaEtapa >= PARADO_ATENCAO_DIAS ? "text-amber-700 dark:text-amber-400 font-medium"
    : "text-muted-foreground";

  return (
    <div
      ref={setNodeRef}
      {...listeners}
      {...attributes}
      className={`kanban-card cursor-grab active:cursor-grabbing ${isDragging ? "opacity-40" : ""} ${dragging ? " rotate-2" : ""} ${lead.kanbanColumn?.type === "GANHO" ? "border-green-500/50 bg-green-500/5 ring-1 ring-green-500/20" : ""}`}
      onClick={onClick}
    >
      <div className="flex items-start gap-2.5">
        <Avatar className="w-9 h-9 flex-shrink-0">
          <AvatarFallback
            className="text-white text-xs font-semibold"
            style={{ backgroundColor: avatarColor }}
          >
            {initials}
          </AvatarFallback>
        </Avatar>
        <div className="flex-1 min-w-0">
          <p className="font-medium text-sm truncate">
            {lead.profileName ?? "Sem nome"}
          </p>
          <p className="text-xs text-muted-foreground flex items-center gap-1 mt-0.5">
            <Phone className="w-3 h-3" />
            {formatPhone(lead.phoneNumber)}
          </p>
          {(lead.empresa || lead.faturamentoMensal) && (
            <p className="text-[11px] text-muted-foreground mt-0.5 truncate">
              🏢 {lead.empresa ?? lead.segmento ?? "empresa"}{lead.faturamentoMensal ? ` · R$ ${Math.round(lead.faturamentoMensal / 1000)} mil/mês` : ""}
            </p>
          )}
          {lead.reuniaoEm && (
            <p className="text-[11px] text-green-700 dark:text-green-400 mt-0.5 truncate">
              📅 Ligação {new Date(lead.reuniaoEm).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}
            </p>
          )}
          {(lead.adHeadline || lead.adSourceId) && (
            <p
              className="text-[11px] text-primary mt-0.5 truncate"
              title={`Veio do anúncio${lead.adHeadline ? `: ${lead.adHeadline}` : ""}${lead.adSourceId ? ` (ID ${lead.adSourceId})` : ""}`}
            >
              📣 {lead.adHeadline ?? `Anúncio ${lead.adSourceId}`}
            </p>
          )}
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon-sm"
              className="h-6 w-6 flex-shrink-0"
              onClick={(e) => e.stopPropagation()}
              onPointerDown={(e) => e.stopPropagation()}
            >
              <MoreVertical className="w-3.5 h-3.5" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" onClick={(e) => e.stopPropagation()}>
            <DropdownMenuItem onClick={onClick}>Ver detalhes</DropdownMenuItem>
            <DropdownMenuItem onClick={definirValorContrato}>
              {lead.valorContrato ? `Valor do contrato: R$ ${lead.valorContrato.toLocaleString("pt-BR")}` : "Definir valor do contrato"}
            </DropdownMenuItem>
            <DropdownMenuSub>
              <DropdownMenuSubTrigger>Mover para</DropdownMenuSubTrigger>
              <DropdownMenuPortal>
                <DropdownMenuSubContent>
                  {columns.map((col) => (
                    <DropdownMenuItem
                      key={col.id}
                      disabled={col.type === lead.kanbanColumn?.type}
                      onClick={() => onMove(lead.id, col.id)}
                    >
                      <span
                        className="w-2 h-2 rounded-full mr-2"
                        style={{ backgroundColor: col.color }}
                      />
                      {col.name}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuSubContent>
              </DropdownMenuPortal>
            </DropdownMenuSub>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      <div className="flex items-center gap-1.5 mt-2.5 flex-wrap">
        <Badge
          variant={lead.leadOrigin === "INBOUND" ? "success" : "info"}
          className="text-xs px-1.5 py-0"
        >
          {lead.leadOrigin === "INBOUND" ? "Entrada" : "Saída"}
        </Badge>
        {lead.icpStatus === "QUALIFICADO" && (
          <Badge variant="success" className="text-xs px-1.5 py-0" title="Loja física + faturamento ≥ R$ 40 mil/mês + CNPJ">ICP ✓</Badge>
        )}
        {lead.icpStatus === "FORA" && (
          <Badge variant="muted" className="text-xs px-1.5 py-0" title="Respondeu, mas não bate o perfil (loja física, R$ 40 mil/mês, CNPJ)">Fora do ICP</Badge>
        )}
        {typeof lead.scoreSdr === "number" && lead.scoreSdr > 0 && (
          <span className="text-[10px] text-muted-foreground" title="Score do SDR">{lead.scoreSdr} pts</span>
        )}
        {lead.tags?.slice(0, 2).map((tag) => (
          <span
            key={tag.id}
            className="inline-flex items-center px-1.5 py-0.5 rounded-full text-xs font-medium text-white"
            style={{ backgroundColor: tag.color }}
          >
            {tag.name}
          </span>
        ))}
      </div>

      {encerrado ? (
        <p
          className="text-[11px] mt-2 text-muted-foreground truncate"
          title={lead.motivoDetalhe ?? undefined}
        >
          {lead.motivoEncerramento ? `Motivo: ${lead.motivoEncerramento.nome}` : "Sem motivo registrado"}
        </p>
      ) : (
        <p
          className={`text-[11px] mt-2 truncate ${corParado}`}
          title={`Na etapa desde ${lead.etapaDesdeEm ? new Date(lead.etapaDesdeEm).toLocaleString("pt-BR") : "—"} · criado há ${diasDesde(lead.createdAt)} dia(s)`}
        >
          ⏱ {diasNaEtapa === 0 ? "hoje" : `${diasNaEtapa}d`} na etapa
          {avisar && diasSemAtividade >= 2 ? ` · ${diasSemAtividade}d sem atividade` : ""}
        </p>
      )}
    </div>
  );
}

function KanbanColumn({
  column,
  columns,
  onLeadClick,
  onMove,
  avisar,
  limite,
  onVerMais,
}: {
  column: Column;
  columns: Column[];
  onLeadClick: (lead: Lead) => void;
  onMove: (leadId: string, columnId: string) => void;
  avisar: boolean;
  limite: number;
  onVerMais: () => void;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: column.id });
  const parados = avisar ? 0 : column.leads.filter((l) => diasDesde(l.lastActivityAt ?? l.createdAt) >= 2).length;
  const visiveis = column.leads.slice(0, limite);
  const temMais = column.leads.length > limite || column.hasMoreLeads;

  return (
    <div className={`kanban-column flex-shrink-0 ${isOver ? "ring-2 ring-primary/60 rounded-lg" : ""}`}>
      {/* Column Header */}
      <div
        className="flex items-center justify-between px-3 py-2.5 rounded-t-lg text-white"
        style={{ backgroundColor: column.color }}
      >
        <span className="font-semibold text-sm">{column.name}</span>
        <span className="bg-white/20 text-white text-xs font-bold px-2 py-0.5 rounded-full">
          {column.totalLeadsCount}
        </span>
      </div>

      {parados > 0 && (
        <p className="px-3 pt-2 text-xs font-semibold text-muted-foreground" title="Leads novos sem atividade há 2 dias ou mais">
          {parados} sem atividade há 2+ dias
        </p>
      )}

      {/* Leads */}
      <ScrollArea className="flex-1 max-h-[calc(100vh-280px)]">
        <div ref={setNodeRef} className="p-2 space-y-2 min-h-[120px]">
          {visiveis.map((lead) => (
            <LeadCard
              key={lead.id}
              lead={lead}
              columns={columns}
              onClick={() => onLeadClick(lead)}
              onMove={onMove}
              avisar={avisar}
            />
          ))}

          {column.leads.length === 0 && (
            <div className="py-8 text-center">
              <p className="text-xs text-muted-foreground">Nenhum lead</p>
            </div>
          )}

          {temMais && (
            <button type="button" onClick={onVerMais} className="w-full min-h-10 py-2 text-xs font-semibold text-muted-foreground hover:text-foreground flex items-center justify-center gap-1">
              <ChevronDown className="w-3 h-3" />
              Ver mais
            </button>
          )}
        </div>
      </ScrollArea>
    </div>
  );
}

export default function KanbanPage() {
  const [selectedOrgId, setSelectedOrgId] = useState("");
  const [search, setSearch] = useState("");
  const [selectedLead, setSelectedLead] = useState<Lead | null>(null);
  const [filterOpen, setFilterOpen] = useState(false);
  const [novaOpen, setNovaOpen] = useState(false);
  const [activeLead, setActiveLead] = useState<Lead | null>(null);
  // Dois funis no mesmo quadro (inbound SDR e prospecção): por padrão mostra
  // só os leads de entrada — os 1.000 de prospecção escondiam o trabalho do
  // SDR. A escolha fica guardada no navegador.
  const [filters, setFilters] = useState<{
    leadStatus?: string;
    leadOrigin?: string;
    periodDays?: number;
  }>(() => {
    if (typeof window === "undefined") return { leadOrigin: "INBOUND" };
    try {
      const salvo = window.localStorage.getItem("kanban.leadOrigin");
      if (salvo === "all") return {};
      return { leadOrigin: salvo || "INBOUND" };
    } catch {
      return { leadOrigin: "INBOUND" };
    }
  });
  useEffect(() => {
    try { window.localStorage.setItem("kanban.leadOrigin", filters.leadOrigin ?? "all"); } catch { /* sem storage */ }
  }, [filters.leadOrigin]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 8 } }),
  );

  const { data: orgsData } = useQuery(GET_ORGS);
  const orgs: Array<{ id: string; name: string; status: string }> =
    orgsData?.whatsappBusinessOrganizations ?? [];

  // Auto-seleciona a única org ativa (a Avanteza)
  useEffect(() => {
    if (!selectedOrgId && orgs.length > 0) {
      const ativa = orgs.find((o) => o.status === "ACTIVE") ?? orgs[0];
      setSelectedOrgId(ativa.id);
    }
  }, [orgs, selectedOrgId]);

  const orgId = selectedOrgId || (orgs.find((o) => o.status === "ACTIVE")?.id ?? orgs[0]?.id ?? "");

  // 20 cartões por coluna; "Ver mais" pede mais 20 só daquela coluna (o servidor traz o maior limite pedido).
  const [limites, setLimites] = useState<Record<string, number>>({});
  const porColuna = Math.max(20, ...Object.values(limites));
  const { data, loading, refetch } = useQuery(GET_KANBAN, {
    variables: {
      organizationId: orgId,
      leadsPerColumn: porColuna,
      filters: Object.keys(filters).length > 0 ? filters : undefined,
    },
    skip: !orgId,
    fetchPolicy: "cache-and-network",
  });

  const [moveLead] = useMutation(MOVE_LEAD, {
    onCompleted: () => void refetch(),
    onError: (e) => { console.error("[Kanban] moveLead:", e); void refetch(); },
  });

  const columns: Column[] = data?.getKanbanBoard?.columns ?? [];

  // Mover para Ganho/Perdido pergunta o motivo antes (dá para pular).
  const [pendente, setPendente] = useState<{ leadId: string; leadNome: string; coluna: Column } | null>(null);

  const handleMove = (leadId: string, columnId: string) => {
    const destino = columns.find((c) => c.id === columnId);
    if (destino && tipoEncerramento(destino.type)) {
      const lead = columns.flatMap((c) => c.leads).find((l) => l.id === leadId);
      setPendente({ leadId, leadNome: lead?.profileName ?? lead?.phoneNumber ?? "lead", coluna: destino });
      return;
    }
    void moveLead({ variables: { leadId, columnId } });
  };

  const onDragStart = (e: DragStartEvent) => {
    setActiveLead((e.active.data.current as { lead: Lead } | undefined)?.lead ?? null);
  };

  const onDragEnd = (e: DragEndEvent) => {
    setActiveLead(null);
    const leadId = String(e.active.id);
    const columnId = e.over ? String(e.over.id) : null;
    if (!columnId) return;
    const origem = columns.find((c) => c.leads.some((l) => l.id === leadId));
    if (origem?.id === columnId) return;
    handleMove(leadId, columnId);
  };

  // Filter by search
  const filteredColumns = columns.map((col) => ({
    ...col,
    leads: col.leads.filter((lead) => {
      if (!search) return true;
      const q = search.toLowerCase();
      return (
        lead.profileName?.toLowerCase().includes(q) ||
        lead.phoneNumber.includes(q)
      );
    }),
  }));

  return (
    <div className="flex flex-col h-full">
      {/* Header */}
      <div className="px-6 py-4 bg-card border-b border-border">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h1 className="text-xl font-semibold">Leads (SDR)</h1>
            <p className="mt-1 text-[13px] text-muted-foreground">Quem chegou pelo WhatsApp e está sendo atendido pelo Vendedor IA. Quando qualifica, vira uma oportunidade.</p>
          </div>

          <div className="flex items-center gap-2">
            <div className="relative">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <Input
                placeholder="Buscar por nome ou telefone..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="pl-9 w-64"
              />
            </div>
            <Button variant="outline" size="sm" onClick={() => setFilterOpen(true)}>
              <SlidersHorizontal className="w-4 h-4 mr-1.5" />
              Filtros
            </Button>
            <Button size="sm" onClick={() => setNovaOpen(true)}>
              <Plus className="w-4 h-4 mr-1.5" />
              Nova oportunidade
            </Button>
          </div>
        </div>
      </div>

      {/* Board */}
      {loading && columns.length === 0 ? (
        <div className="flex-1 flex items-center justify-center">
          <Loader2 className="w-8 h-8 animate-spin text-primary" />
        </div>
      ) : (
        <DndContext sensors={sensors} onDragStart={onDragStart} onDragEnd={onDragEnd}>
          <div className="flex-1 overflow-x-auto overflow-y-hidden">
            <div className="flex gap-4 p-6 h-full min-w-max">
              {filteredColumns.map((col, i) => (
                <KanbanColumn
                  key={col.id}
                  column={col}
                  columns={columns}
                  onLeadClick={setSelectedLead}
                  onMove={handleMove}
                  avisar={i >= indiceQualificacao(filteredColumns.map((c) => ({ nome: c.name })))}
                  limite={limites[col.id] ?? 20}
                  onVerMais={() => setLimites((l) => ({ ...l, [col.id]: (l[col.id] ?? 20) + 20 }))}
                />
              ))}
              {filteredColumns.length === 0 && (
                <div className="flex items-center justify-center w-full text-muted-foreground">
                  <p>Nenhuma coluna — rode o seed da Avanteza</p>
                </div>
              )}
            </div>
          </div>
          <DragOverlay>
            {activeLead && (
              <LeadCard
                lead={activeLead}
                columns={columns}
                onClick={() => {}}
                onMove={() => {}}
                dragging
              />
            )}
          </DragOverlay>
        </DndContext>
      )}

      {/* Motivo de ganho/perda */}
      {pendente && (
        <MotivoEncerramentoDialog
          key={`${pendente.leadId}:${pendente.coluna.id}`}
          organizationId={orgId}
          leadNome={pendente.leadNome}
          coluna={pendente.coluna}
          onCancel={() => setPendente(null)}
          onConfirm={(motivoEncerramentoId, motivoDetalhe) => {
            void moveLead({ variables: { leadId: pendente.leadId, columnId: pendente.coluna.id, motivoEncerramentoId, motivoDetalhe } });
            setPendente(null);
          }}
        />
      )}

      {/* Lead Detail Modal */}
      <LeadDetailModal
        lead={selectedLead}
        open={!!selectedLead}
        onClose={() => setSelectedLead(null)}
      />

      {/* Nova Oportunidade */}
      <NovaOportunidadeDialog
        open={novaOpen}
        onClose={() => setNovaOpen(false)}
        organizationId={orgId}
        columns={columns}
        onCreated={() => { setNovaOpen(false); void refetch(); }}
      />

      {/* Filter Modal */}
      <Dialog open={filterOpen} onOpenChange={setFilterOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Filtros</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label>Status do Lead</Label>
              <Select
                value={filters.leadStatus ?? "all"}
                onValueChange={(v) => setFilters((f) => ({ ...f, leadStatus: v === "all" ? undefined : v }))}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Todos" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Todos</SelectItem>
                  <SelectItem value="OPEN">Aberto</SelectItem>
                  <SelectItem value="ESCALATED">Escalado</SelectItem>
                  <SelectItem value="CLOSED">Encerrado</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Origem</Label>
              <Select
                value={filters.leadOrigin ?? "all"}
                onValueChange={(v) => setFilters((f) => ({ ...f, leadOrigin: v === "all" ? undefined : v }))}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Todas" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Todas</SelectItem>
                  <SelectItem value="INBOUND">Entrada (SDR / anúncios)</SelectItem>
                  <SelectItem value="OUTBOUND">Saída (prospecção)</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Período</Label>
              <Select
                value={String(filters.periodDays ?? "all")}
                onValueChange={(v) =>
                  setFilters((f) => ({ ...f, periodDays: v === "all" ? undefined : Number(v) }))
                }
              >
                <SelectTrigger>
                  <SelectValue placeholder="Tudo" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Tudo</SelectItem>
                  <SelectItem value="1">Hoje</SelectItem>
                  <SelectItem value="7">7 dias</SelectItem>
                  <SelectItem value="30">30 dias</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="flex gap-2 pt-2">
              <Button
                variant="outline"
                className="flex-1"
                onClick={() => { setFilters({}); setFilterOpen(false); }}
              >
                Limpar
              </Button>
              <Button className="flex-1" onClick={() => setFilterOpen(false)}>
                Aplicar
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function MotivoEncerramentoDialog({
  organizationId,
  leadNome,
  coluna,
  onCancel,
  onConfirm,
}: {
  organizationId: string;
  leadNome: string;
  coluna: Column;
  onCancel: () => void;
  onConfirm: (motivoEncerramentoId: string | null, motivoDetalhe: string | null) => void;
}) {
  const tipo = tipoEncerramento(coluna.type) ?? "PERDA";
  const { data, loading } = useQuery(GET_MOTIVOS, { variables: { organizationId, tipo }, skip: !organizationId });
  const motivos: Array<{ id: string; nome: string }> = data?.motivosEncerramento ?? [];
  const [motivoId, setMotivoId] = useState("");
  const [detalhe, setDetalhe] = useState("");

  return (
    <Dialog open onOpenChange={(aberto) => { if (!aberto) onCancel(); }}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>{tipo === "GANHO" ? "Por que ganhamos?" : "Por que perdemos?"}</DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          <p className="text-sm text-muted-foreground">
            {leadNome} → <strong>{coluna.name}</strong>. O motivo alimenta o relatório de ganhos e perdas.
          </p>
          <div className="space-y-2">
            <Label>Motivo</Label>
            <Select value={motivoId} onValueChange={setMotivoId} disabled={loading}>
              <SelectTrigger>
                <SelectValue placeholder={loading ? "Carregando…" : "Escolha o motivo"} />
              </SelectTrigger>
              <SelectContent>
                {motivos.map((m) => (
                  <SelectItem key={m.id} value={m.id}>{m.nome}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label>Detalhe (opcional)</Label>
            <Input
              value={detalhe}
              maxLength={500}
              onChange={(e) => setDetalhe(e.target.value)}
              placeholder="Ex.: achou caro frente ao concorrente X"
            />
          </div>
          <div className="flex gap-2 pt-2">
            <Button variant="outline" className="flex-1" onClick={onCancel}>Cancelar</Button>
            <Button variant="outline" className="flex-1" onClick={() => onConfirm(null, null)}>Mover sem motivo</Button>
            <Button className="flex-1" disabled={!motivoId} onClick={() => onConfirm(motivoId, detalhe.trim() || null)}>
              Confirmar
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function NovaOportunidadeDialog({
  open,
  onClose,
  organizationId,
  columns,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  organizationId: string;
  columns: Column[];
  onCreated: () => void;
}) {
  const [nome, setNome] = useState("");
  const [telefone, setTelefone] = useState("");
  const [colunaId, setColunaId] = useState("");
  const [erro, setErro] = useState<string | null>(null);

  const [createLead, { loading }] = useMutation(CREATE_LEAD, {
    onCompleted: () => {
      setNome(""); setTelefone(""); setColunaId(""); setErro(null);
      onCreated();
    },
    onError: (e) => setErro(e.message),
  });

  const salvar = () => {
    const tel = telefone.replace(/\D/g, "");
    if (!tel || tel.length < 10) {
      setErro("Informe um telefone válido com DDD.");
      return;
    }
    const kanbanColumnId = colunaId || columns[0]?.id;
    if (!kanbanColumnId) {
      setErro("Nenhuma coluna disponível.");
      return;
    }
    void createLead({
      variables: {
        input: {
          phoneNumber: tel.startsWith("55") ? tel : `55${tel}`,
          profileName: nome.trim() || undefined,
          leadOrigin: "OUTBOUND",
          organizationId,
          kanbanColumnId,
        },
      },
    });
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>Nova oportunidade</DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-2">
            <Label>Nome / Empresa</Label>
            <Input value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Loja Exemplo" />
          </div>
          <div className="space-y-2">
            <Label>WhatsApp (com DDD)</Label>
            <Input value={telefone} onChange={(e) => setTelefone(e.target.value)} placeholder="62 99999-9999" />
          </div>
          <div className="space-y-2">
            <Label>Etapa inicial</Label>
            <Select value={colunaId || columns[0]?.id} onValueChange={setColunaId}>
              <SelectTrigger>
                <SelectValue placeholder="Selecione" />
              </SelectTrigger>
              <SelectContent>
                {columns.map((c) => (
                  <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {erro && <p className="text-sm text-destructive">{erro}</p>}
          <div className="flex gap-2 pt-2">
            <Button variant="outline" className="flex-1" onClick={onClose}>Cancelar</Button>
            <Button className="flex-1" onClick={salvar} disabled={loading}>
              {loading && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
              Criar
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
