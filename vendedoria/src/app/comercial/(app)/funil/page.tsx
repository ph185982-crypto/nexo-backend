"use client";

// Funil único do Comercial (09/12/2026): um quadro só, com os leads que chegaram pelo tráfego.
// Leads → 1ª/2ª/3ª tentativa → Qualificação (a IA move) → Reunião → Proposta e negociação → Contrato → Ganho (você move).
// Perdido pede o motivo, filtrado pela etapa de onde o card sai. Regras em src/lib/crm/funil-unico.ts.

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { DndContext, DragOverlay, PointerSensor, TouchSensor, useDraggable, useDroppable, useSensor, useSensors, type DragEndEvent, type DragStartEvent } from "@dnd-kit/core";
import { apiUrl } from "@/lib/api-url";
import { hrefNaZona } from "@/lib/zona-comercial";
import { diasDesde } from "@/lib/comercial/funil/encerramento";
import { moeda } from "@/lib/comercial/formatar";
import { Dialogo, botaoPrimario, botaoSecundario, campo } from "@/components/comercial/dialogo";
import type { CartaoFunil, EtapaQuadro, QuadroFunil } from "@/lib/crm/funil-unico-servidor";
import type { EtapaFunil } from "@/lib/crm/funil-unico";

const QUEM: Record<EtapaQuadro["quem"], string> = { IA: "A IA move", VOCE: "Você move", FIM: "" };

function telefone(t: string) {
  const d = t.replace(/\D/g, "").replace(/^55/, "");
  return d.length >= 10 ? `(${d.slice(0, 2)}) ${d.slice(2, d.length - 4)}-${d.slice(-4)}` : t;
}
const iniciais = (n: string) => n.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase()).join("") || "?";
const quando = (iso: string) => new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

function Cartao({ c, etapa, onAbrir, sobreposto }: { c: CartaoFunil; etapa: EtapaFunil; onAbrir?: () => void; sobreposto?: boolean }) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: c.id, data: { cartao: c, etapa } });
  const dias = diasDesde(c.etapaDesdeEm);
  const parado = etapa !== "ganho" && etapa !== "perdido" && dias >= 3;
  return (
    <div
      ref={setNodeRef}
      {...listeners}
      {...attributes}
      onClick={onAbrir}
      data-cartao={c.id}
      className={`mb-2.5 cursor-grab rounded-xl border bg-card p-3 shadow-suave active:cursor-grabbing ${isDragging ? "opacity-40" : ""} ${sobreposto ? "rotate-1 border-primary" : "border-border"}`}
    >
      <div className="flex items-start gap-2.5">
        <span aria-hidden className="grid h-9 w-9 flex-none place-items-center rounded-full bg-secondary text-[12px] font-bold text-secondary-foreground">{iniciais(c.nome)}</span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13.5px] font-semibold leading-tight">{c.nome}</p>
          <p className="mt-0.5 text-[12px] text-muted-foreground">{telefone(c.telefone)}</p>
          {(c.empresa || c.faturamentoMensal) && (
            <p className="mt-0.5 truncate text-[11.5px] text-muted-foreground">
              {c.empresa ?? "Empresa"}{c.faturamentoMensal ? ` · R$ ${Math.round(c.faturamentoMensal / 1000)} mil/mês` : ""}
            </p>
          )}
          {c.reuniaoEm && <p className="mt-0.5 truncate text-[11.5px] font-semibold text-ok-texto">Ligação {quando(c.reuniaoEm)}</p>}
          {c.anuncio && <p className="mt-0.5 truncate text-[11.5px] text-laranja-texto" title={`Veio do anúncio: ${c.anuncio}`}>Anúncio: {c.anuncio}</p>}
        </div>
      </div>
      <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
        {c.icpStatus === "QUALIFICADO" && <span className="rounded-full bg-secondary px-2 py-0.5 text-[10.5px] font-bold text-secondary-foreground" title="Loja/estoque + CNPJ">ICP ✓</span>}
        {c.oportunidade && c.oportunidade.valor > 0 && <span className="rounded-full bg-muted px-2 py-0.5 text-[10.5px] font-semibold">{moeda(c.oportunidade.valor)}</span>}
      </div>
      {etapa === "perdido" || etapa === "ganho" ? (
        <p className="mt-2 truncate text-[11px] text-muted-foreground">{c.motivo ? `Motivo: ${c.motivo}` : etapa === "perdido" ? "Sem motivo registrado" : `Ganho há ${dias}d`}</p>
      ) : (
        <p className={`mt-2 text-[11px] ${parado ? "font-semibold text-destructive-texto" : "text-muted-foreground"}`}>{dias === 0 ? "Entrou hoje" : `${dias}d na etapa`}</p>
      )}
    </div>
  );
}

function Coluna({ e, onAbrir, onMais }: { e: EtapaQuadro; onAbrir: (c: CartaoFunil, etapa: EtapaFunil) => void; onMais: () => void }) {
  const { setNodeRef, isOver } = useDroppable({ id: e.chave });
  return (
    <section aria-label={e.nome} data-etapa={e.chave} className={`flex w-[272px] flex-none flex-col rounded-2xl border border-border vidro ${isOver ? "ring-2 ring-ring" : ""}`}>
      <header className="flex items-center justify-between gap-2 rounded-t-2xl border-b border-border px-3.5 py-3">
        <div className="min-w-0">
          <h2 className="truncate text-[13.5px] font-bold">{e.nome}</h2>
          {QUEM[e.quem] && <p className="text-[11px] text-muted-foreground">{QUEM[e.quem]}</p>}
        </div>
        <span className={`grid h-6 min-w-[28px] place-items-center rounded-full px-2 text-[11.5px] font-bold ${e.chave === "ganho" ? "bg-laranja text-marinho" : "bg-secondary text-secondary-foreground"}`}>{e.total}</span>
      </header>
      <div ref={setNodeRef} className="min-h-[140px] flex-1 overflow-y-auto p-2.5 md:max-h-[calc(100dvh-260px)]">
        {e.cartoes.map((c) => <Cartao key={c.id} c={c} etapa={e.chave} onAbrir={() => onAbrir(c, e.chave)} />)}
        {e.total === 0 && <p className="px-1 pt-6 text-center text-[12px] leading-relaxed text-muted-foreground">{e.descricao}</p>}
        {e.temMais && <button type="button" onClick={onMais} className="w-full rounded-full py-2 text-[12px] font-semibold text-muted-foreground hover:bg-accent hover:text-foreground">Ver mais</button>}
      </div>
    </section>
  );
}

function DialogoPerda({ c, onCancelar, onConfirmar }: { c: CartaoFunil; onCancelar: () => void; onConfirmar: (motivoId: string, detalhe: string | null) => void }) {
  const [motivos, setMotivos] = useState<Array<{ id: string; nome: string }> | null>(null);
  const [motivoId, setMotivoId] = useState("");
  const [detalhe, setDetalhe] = useState("");
  useEffect(() => {
    let vivo = true;
    fetch(apiUrl(`/api/comercial/funil/motivos?leadId=${encodeURIComponent(c.id)}`)).then((r) => r.json()).then((j) => { if (vivo) setMotivos(j.motivos ?? []); }).catch(() => { if (vivo) setMotivos([]); });
    return () => { vivo = false; };
  }, [c.id]);
  return (
    <Dialogo titulo="Por que perdemos?" onFechar={onCancelar}>
      <p className="mb-4 text-[13px] text-muted-foreground">{c.nome} → <strong className="text-foreground">Perdido</strong>. Os motivos são os da etapa de onde o card sai.</p>
      <label className="mb-3 block">
        <span className="mb-1 block text-[12px] font-semibold text-muted-foreground">Motivo</span>
        <select value={motivoId} onChange={(ev) => setMotivoId(ev.target.value)} disabled={motivos === null} className={campo} data-motivos>
          <option value="">{motivos === null ? "Carregando…" : "Escolha o motivo"}</option>
          {motivos?.map((m) => <option key={m.id} value={m.id}>{m.nome}</option>)}
        </select>
      </label>
      <label className="mb-5 block">
        <span className="mb-1 block text-[12px] font-semibold text-muted-foreground">Detalhe (opcional)</span>
        <input value={detalhe} maxLength={500} onChange={(ev) => setDetalhe(ev.target.value)} className={campo} />
      </label>
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" className={botaoSecundario} onClick={onCancelar}>Cancelar</button>
        <button type="button" className={botaoPrimario} disabled={!motivoId} onClick={() => onConfirmar(motivoId, detalhe.trim() || null)}>Marcar como perdido</button>
      </div>
    </Dialogo>
  );
}

function Ficha({ c, etapa, etapas, onFechar, onMover }: { c: CartaoFunil; etapa: EtapaFunil; etapas: EtapaQuadro[]; onFechar: () => void; onMover: (para: EtapaFunil) => void }) {
  return (
    <Dialogo titulo={c.nome} onFechar={onFechar}>
      <p className="text-[13px] text-muted-foreground">{telefone(c.telefone)}{c.empresa ? ` · ${c.empresa}` : ""}</p>
      {c.reuniaoEm && <p className="mt-1 text-[13px] font-semibold text-ok-texto">Ligação {quando(c.reuniaoEm)}</p>}
      {c.anuncio && <p className="mt-1 text-[12.5px] text-laranja-texto">Anúncio: {c.anuncio}</p>}
      <div className="my-4 flex flex-wrap gap-2">
        {c.conversaId && <Link className={botaoPrimario} href={hrefNaZona(`/crm/conversations?id=${c.conversaId}`)}>Abrir conversa</Link>}
        {c.oportunidade && <Link className={botaoSecundario} href={`/comercial/oportunidades?funil=${c.oportunidade.funilId}&abrir=${c.oportunidade.id}`}>Propostas e contrato</Link>}
      </div>
      <label className="block">
        <span className="mb-1 block text-[12px] font-semibold text-muted-foreground">Mover para</span>
        <select value={etapa} onChange={(ev) => onMover(ev.target.value as EtapaFunil)} className={campo} data-mover>
          {etapas.map((e) => <option key={e.chave} value={e.chave}>{e.nome}</option>)}
        </select>
      </label>
    </Dialogo>
  );
}

function meses(agora = new Date()) {
  return Array.from({ length: 12 }, (_, i) => {
    const d = new Date(agora.getFullYear(), agora.getMonth() - i, 1);
    return { valor: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`, rotulo: d.toLocaleDateString("pt-BR", { month: "long", year: "numeric" }) };
  });
}

function Funil() {
  const [quadro, setQuadro] = useState<QuadroFunil | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [busca, setBusca] = useState("");
  const [mes, setMes] = useState("");
  const [limites, setLimites] = useState<Partial<Record<EtapaFunil, number>>>({});
  const [arrastando, setArrastando] = useState<{ c: CartaoFunil; etapa: EtapaFunil } | null>(null);
  const [aberto, setAberto] = useState<{ c: CartaoFunil; etapa: EtapaFunil } | null>(null);
  const [perda, setPerda] = useState<CartaoFunil | null>(null);
  const sensores = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 8 } }), useSensor(TouchSensor, { activationConstraint: { delay: 220, tolerance: 8 } }));

  const carregar = useCallback(async () => {
    const p = new URLSearchParams();
    if (busca.trim().length >= 2) p.set("q", busca.trim());
    if (mes) p.set("mes", mes);
    const lim = Object.entries(limites).map(([k, v]) => `${k}:${v}`).join(",");
    if (lim) p.set("limites", lim);
    try {
      const r = await fetch(apiUrl(`/api/comercial/funil?${p}`));
      if (!r.ok) throw new Error(String(r.status));
      setQuadro(await r.json());
      setErro(null);
    } catch {
      setErro("Não foi possível carregar o funil.");
    }
  }, [busca, mes, limites]);

  useEffect(() => { const t = setTimeout(() => void carregar(), busca ? 300 : 0); return () => clearTimeout(t); }, [carregar, busca]);

  // Link vindo da Agenda da Central (ligação marcada pela IA): ?q=<telefone>&lead=<id> filtra e abre o card.
  const [alvo, setAlvo] = useState<string | null>(null);
  useEffect(() => {
    try {
      const u = new URLSearchParams(window.location.search);
      const q = u.get("q")?.trim();
      if (q && q.length >= 2) setBusca(q.slice(0, 80));
      setAlvo(u.get("lead"));
    } catch { /* sem endereço */ }
  }, []);
  useEffect(() => {
    if (!alvo || !quadro) return;
    for (const e of quadro.etapas) {
      const c = e.cartoes.find((x) => x.id === alvo);
      if (c) { setAberto({ c, etapa: e.chave }); break; }
    }
    setAlvo(null);
  }, [alvo, quadro]);

  const mover = useCallback(async (c: CartaoFunil, para: EtapaFunil, motivoId?: string, detalhe?: string | null) => {
    const r = await fetch(apiUrl("/api/comercial/funil/mover"), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ leadId: c.id, para, motivoId: motivoId ?? null, motivoDetalhe: detalhe ?? null }) });
    if (!r.ok) setErro((await r.json().catch(() => ({}))).erro ?? "Não foi possível mover.");
    setAberto(null);
    await carregar();
  }, [carregar]);

  const pedirMover = useCallback((c: CartaoFunil, de: EtapaFunil, para: EtapaFunil) => {
    if (de === para) return;
    if (para === "perdido") { setAberto(null); setPerda(c); return; }
    void mover(c, para);
  }, [mover]);

  const aoSoltar = (ev: DragEndEvent) => {
    const origem = arrastando;
    setArrastando(null);
    if (!origem || !ev.over) return;
    pedirMover(origem.c, origem.etapa, ev.over.id as EtapaFunil);
  };
  const aoPegar = (ev: DragStartEvent) => {
    const d = ev.active.data.current as { cartao: CartaoFunil; etapa: EtapaFunil } | undefined;
    setArrastando(d ? { c: d.cartao, etapa: d.etapa } : null);
  };
  const opcoesMes = useMemo(() => meses(), []);

  return (
    <div className="flex min-h-0 flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="mr-auto text-[22px] font-extrabold">Funil</h1>
        <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar por nome, empresa ou telefone" aria-label="Buscar" className={`${campo} w-full sm:w-72`} />
        <label className="flex items-center gap-2 text-[12.5px] text-muted-foreground">
          Ganhos de
          <select value={mes || quadro?.mesGanho || ""} onChange={(e) => setMes(e.target.value)} className={`${campo} w-auto py-2`}>
            {opcoesMes.map((m) => <option key={m.valor} value={m.valor}>{m.rotulo}</option>)}
          </select>
        </label>
      </div>
      {quadro && quadro.escondidos > 0 && (
        <p className="text-[12px] text-muted-foreground">Só leads que chegaram pelo tráfego (anúncio). {quadro.escondidos.toLocaleString("pt-BR")} outros (prospecção e entradas antigas) não aparecem aqui.</p>
      )}
      {erro && <p role="alert" className="rounded-xl border border-border bg-card px-4 py-2.5 text-[13px] text-destructive-texto">{erro}</p>}
      {!quadro ? (
        <p className="py-16 text-center text-muted-foreground">Carregando…</p>
      ) : (
        <DndContext sensors={sensores} onDragStart={aoPegar} onDragEnd={aoSoltar} onDragCancel={() => setArrastando(null)}>
          <div className="-mx-4 flex gap-3 overflow-x-auto px-4 pb-4" data-quadro>
            {quadro.etapas.map((e) => (
              <Coluna key={e.chave} e={e} onAbrir={(c, etapa) => setAberto({ c, etapa })} onMais={() => setLimites((l) => ({ ...l, [e.chave]: (l[e.chave] ?? 30) + 30 }))} />
            ))}
          </div>
          <DragOverlay>{arrastando && <Cartao c={arrastando.c} etapa={arrastando.etapa} sobreposto />}</DragOverlay>
        </DndContext>
      )}
      {aberto && quadro && <Ficha c={aberto.c} etapa={aberto.etapa} etapas={quadro.etapas} onFechar={() => setAberto(null)} onMover={(para) => pedirMover(aberto.c, aberto.etapa, para)} />}
      {perda && <DialogoPerda c={perda} onCancelar={() => setPerda(null)} onConfirmar={(motivoId, detalhe) => { const c = perda; setPerda(null); void mover(c, "perdido", motivoId, detalhe); }} />}
    </div>
  );
}

export default function PaginaFunil() {
  return <Suspense fallback={null}><Funil /></Suspense>;
}
