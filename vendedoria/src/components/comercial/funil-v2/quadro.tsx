"use client";

// Quadro do funil v2: altura da tela, as 3 tentativas numa coluna só ("Em follow-up"), colunas vazias recolhidas numa
// faixa fina (continua dando para soltar card nela) e cartões com a próxima ação colorida pelo que precisa de você.

import Link from "next/link";
import { useState } from "react";
import { DndContext, DragOverlay, PointerSensor, TouchSensor, useDraggable, useDroppable, useSensor, useSensors, type DragEndEvent, type DragStartEvent } from "@dnd-kit/core";
import { hrefNaZona } from "@/lib/zona-comercial";
import { moeda } from "@/lib/comercial/formatar";
import { defColunaV2, type ColunaV2 } from "@/lib/crm/funil-v2";
import type { CartaoV2, ColunaQuadroV2, QuadroV2 } from "@/lib/crm/funil-v2-servidor";
import { FAIXA, SELO, horaDe, iniciais, telefone } from "./comum";

const QUEM: Record<ColunaQuadroV2["quem"], string> = { IA: "A IA move", VOCE: "Você move", FIM: "No período" };

export function Cartao({ c, onAbrir, sobreposto }: { c: CartaoV2; onAbrir?: () => void; sobreposto?: boolean }) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: c.id, data: { cartao: c } });
  const fechado = c.coluna === "ganho" || c.coluna === "perdido";
  return (
    <article
      ref={setNodeRef}
      {...listeners}
      {...attributes}
      onClick={onAbrir}
      data-cartao={c.id}
      data-tom={c.acao.tom}
      aria-label={`${c.nome}: ${c.acao.texto}`}
      className={`relative mb-2 cursor-grab overflow-hidden rounded-2xl border bg-card p-3 pl-3.5 shadow-suave transition-shadow before:absolute before:inset-y-0 before:left-0 before:w-1 before:content-[''] hover:shadow-vidro active:cursor-grabbing ${FAIXA[c.acao.tom]} ${isDragging ? "opacity-40" : ""} ${sobreposto ? "rotate-1 border-primary" : "border-border"}`}
    >
      <div className="flex items-start gap-2.5">
        <span aria-hidden className="grid h-8 w-8 flex-none place-items-center rounded-full bg-secondary text-[11.5px] font-bold text-secondary-foreground">{iniciais(c.nome)}</span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13.5px] font-semibold leading-tight">{c.nome}</p>
          <p className="mt-0.5 truncate text-[11.5px] text-muted-foreground">
            {c.empresa ?? telefone(c.telefone)}{c.faturamentoMensal ? ` · R$ ${Math.round(c.faturamentoMensal / 1000)} mil/mês` : ""}
          </p>
        </div>
        {c.conversaId && !fechado && (
          <Link
            href={hrefNaZona(`/crm/conversations?id=${c.conversaId}`)}
            onClick={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
            title="Abrir conversa"
            aria-label={`Abrir conversa com ${c.nome}`}
            className="grid h-7 w-7 flex-none place-items-center rounded-full text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12Z" /></svg>
          </Link>
        )}
      </div>
      <p className={`mt-2 rounded-lg px-2 py-1 text-[11.5px] font-semibold leading-snug ${SELO[c.acao.tom]}`} data-acao>{c.acao.texto}</p>
      <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[10.5px]">
        {c.tentativa && <span className="rounded-full bg-muted px-2 py-0.5 font-bold">{c.tentativa}ª tentativa</span>}
        {c.icpQualificado && <span className="rounded-full bg-secondary px-2 py-0.5 font-bold text-secondary-foreground" title="Loja/estoque + CNPJ">ICP ✓</span>}
        {c.humano && <span className="rounded-full bg-muted px-2 py-0.5 font-bold" title="Você assumiu a conversa">Você assumiu</span>}
        {c.oportunidade && c.oportunidade.valor > 0 && <span className="rounded-full bg-muted px-2 py-0.5 font-semibold">{moeda(c.oportunidade.valor)}</span>}
        {c.reuniaoEm && c.meet && c.coluna === "reuniao" && (
          <a href={c.meet} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} onPointerDown={(e) => e.stopPropagation()} className="rounded-full bg-laranja px-2 py-0.5 font-bold text-marinho">
            Meet {horaDe(c.reuniaoEm)}
          </a>
        )}
        {c.anuncio && <span className="min-w-0 max-w-full truncate text-muted-foreground" title={`Veio do anúncio: ${c.anuncio}`}>· {c.anuncio}</span>}
      </div>
    </article>
  );
}

function Coluna({ col, recolhida, onAbrir, onMais, onAlternar }: { col: ColunaQuadroV2; recolhida: boolean; onAbrir: (c: CartaoV2) => void; onMais: () => void; onAlternar: () => void }) {
  const { setNodeRef, isOver } = useDroppable({ id: col.chave });
  if (recolhida) {
    return (
      <section ref={setNodeRef} aria-label={`${col.nome} (vazia)`} data-coluna={col.chave} data-recolhida
        className={`flex w-11 flex-none flex-col items-center gap-2 rounded-[22px] border border-border py-3 vidro ${isOver ? "ring-2 ring-ring" : ""}`}>
        <button type="button" onClick={onAlternar} title={`${col.nome}: ${col.descricao}`} className="flex flex-1 flex-col items-center gap-2 text-muted-foreground hover:text-foreground">
          <span className="grid h-6 min-w-[24px] place-items-center rounded-full bg-secondary px-1.5 text-[11px] font-bold text-secondary-foreground">{col.total}</span>
          <span className="text-[12px] font-bold [writing-mode:vertical-rl]">{col.nome}</span>
        </button>
      </section>
    );
  }
  return (
    <section aria-label={col.nome} data-coluna={col.chave} className={`flex min-h-0 w-[284px] flex-none flex-col rounded-[22px] border border-border vidro ${isOver ? "ring-2 ring-ring" : ""}`}>
      <header className="flex items-start justify-between gap-2 border-b border-border px-3.5 py-3">
        <div className="min-w-0">
          <h2 className="truncate text-[13.5px] font-bold">{col.nome}</h2>
          <p className="text-[11px] text-muted-foreground">
            {QUEM[col.quem]}
            {col.urgentes > 0 && <span className="font-bold text-destructive-texto"> · {col.urgentes} com você</span>}
          </p>
        </div>
        <span className={`grid h-6 min-w-[28px] place-items-center rounded-full px-2 text-[11.5px] font-bold ${col.chave === "ganho" ? "bg-laranja text-marinho" : "bg-secondary text-secondary-foreground"}`}>{col.total}</span>
      </header>
      <div ref={setNodeRef} className="min-h-[120px] flex-1 overflow-y-auto overscroll-contain p-2">
        {col.cartoes.map((c) => <Cartao key={c.id} c={c} onAbrir={() => onAbrir(c)} />)}
        {col.total === 0 && <p className="px-2 pt-6 text-center text-[12px] leading-relaxed text-muted-foreground">{col.descricao}</p>}
        {col.temMais && (
          <button type="button" onClick={onMais} className="w-full rounded-full py-2 text-[12px] font-semibold text-muted-foreground hover:bg-accent hover:text-foreground">
            Ver mais ({col.total - col.cartoes.length})
          </button>
        )}
      </div>
    </section>
  );
}

export function Quadro({ quadro, onAbrir, onMais, onSoltar }: {
  quadro: QuadroV2;
  onAbrir: (c: CartaoV2) => void;
  onMais: (col: ColunaV2) => void;
  onSoltar: (c: CartaoV2, para: ColunaV2) => void;
}) {
  const [arrastando, setArrastando] = useState<CartaoV2 | null>(null);
  const [abertas, setAbertas] = useState<Set<ColunaV2>>(new Set());
  const sensores = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 8 } }), useSensor(TouchSensor, { activationConstraint: { delay: 220, tolerance: 8 } }));
  const aoPegar = (ev: DragStartEvent) => setArrastando((ev.active.data.current as { cartao?: CartaoV2 } | undefined)?.cartao ?? null);
  const aoSoltar = (ev: DragEndEvent) => {
    const c = arrastando;
    setArrastando(null);
    if (!c || !ev.over) return;
    const para = ev.over.id as ColunaV2;
    if (para !== c.coluna) onSoltar(c, para);
  };
  return (
    <DndContext sensors={sensores} onDragStart={aoPegar} onDragEnd={aoSoltar} onDragCancel={() => setArrastando(null)}>
      <div className="flex min-h-0 flex-1 gap-2.5 overflow-x-auto overflow-y-hidden pb-2" data-quadro>
        {quadro.colunas.map((col) => (
          <Coluna
            key={col.chave}
            col={col}
            // Vazia e sem estar arrastando: vira faixa fina (quando arrasta, abre para facilitar soltar).
            recolhida={col.total === 0 && !abertas.has(col.chave) && !arrastando}
            onAbrir={onAbrir}
            onMais={() => onMais(col.chave)}
            onAlternar={() => setAbertas((s) => new Set(s).add(col.chave))}
          />
        ))}
      </div>
      <DragOverlay>{arrastando && <Cartao c={arrastando} sobreposto />}</DragOverlay>
    </DndContext>
  );
}

export const nomeColuna = (c: ColunaV2) => defColunaV2(c).nome;
