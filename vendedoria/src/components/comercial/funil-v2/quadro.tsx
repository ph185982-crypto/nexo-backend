"use client";

// Quadro do funil (27/12/2026): só as colunas do funil escolhido, dividindo a largura toda (sem barra horizontal). No
// celular, uma coluna por vez. O cartão mostra nome, empresa ou telefone, valor e UMA linha de situação; quem precisa de
// você ganha só um ponto. Ao arrastar aparece uma faixa com os destinos que não estão na tela (outro funil, Perdido).

import Link from "next/link";
import { useState } from "react";
import { DndContext, DragOverlay, PointerSensor, TouchSensor, pointerWithin, rectIntersection, useDraggable, useDroppable, useSensor, useSensors, type CollisionDetection, type DragEndEvent, type DragStartEvent } from "@dnd-kit/core";
import { hrefNaZona } from "@/lib/zona-comercial";
import { reaisInteiros } from "@/lib/comercial/valor";
import { VISTAS_V2, defColunaV2, type ColunaV2, type Tom, type VistaV2 } from "@/lib/crm/funil-v2";
import type { CartaoV2, ColunaQuadroV2, QuadroV2 } from "@/lib/crm/funil-v2-servidor";
import { telefone } from "./comum";

const PONTO: Partial<Record<Tom, string>> = { parado: "bg-destructive-texto", quente: "bg-laranja", atencao: "bg-aviso-texto" };
/** Destinos fora da vista, mostrados na faixa que aparece ao arrastar. */
const DESTINOS_FORA: Record<VistaV2, ColunaV2[]> = {
  qualificacao: ["reuniao", "ganho", "perdido"],
  vendas: ["qualificacao", "perdido"],
  ganhos: ["reuniao", "perdido"],
  perdidos: ["qualificacao", "reuniao"],
};
/** A faixa de destinos fica por cima das colunas: o ponteiro manda; fora de tudo, a maior sobreposição. */
const colisao: CollisionDetection = (args) => {
  const p = pointerWithin(args);
  if (!p.length) return rectIntersection(args);
  return p.filter((x) => String(x.id).startsWith("fora:")).concat(p.filter((x) => !String(x.id).startsWith("fora:")));
};

export function Cartao({ c, onAbrir, sobreposto }: { c: CartaoV2; onAbrir?: () => void; sobreposto?: boolean }) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: c.id, data: { cartao: c } });
  const ponto = PONTO[c.acao.tom];
  const parar = (e: React.SyntheticEvent) => e.stopPropagation();
  return (
    <article
      ref={setNodeRef}
      {...listeners}
      {...attributes}
      onClick={onAbrir}
      onKeyDown={(e) => { if (e.key === "Enter" && e.target === e.currentTarget) onAbrir?.(); }}
      data-cartao={c.id}
      data-tom={c.acao.tom}
      aria-label={`${c.nome}, ${reaisInteiros(c.valor)}. ${c.acao.texto}`}
      className={`cursor-grab rounded-lg border px-3.5 py-3 transition-shadow hover:shadow-suave active:cursor-grabbing ${isDragging && !sobreposto ? "opacity-40" : ""} ${sobreposto ? "border-primary bg-popover shadow-vidro" : "border-border bg-card"}`}
    >
      <div className="flex items-baseline justify-between gap-2">
        <p className="min-w-0 truncate text-[14px] font-semibold leading-tight">{c.nome}</p>
        <span className="flex-none text-[13px] font-bold tabular-nums" title={c.valorPadrao ? "Plano inicial" : undefined} data-valor>{reaisInteiros(c.valor)}</span>
      </div>
      <p className="mt-1 truncate text-[12px] text-muted-foreground">{c.empresa ?? telefone(c.telefone)}</p>
      <div className="mt-2 flex h-7 items-center gap-1.5">
        {ponto && <span className={`h-2 w-2 flex-none rounded-full ${ponto}`} title={c.acao.urgente ? "Precisa de você" : undefined} />}
        <p className="min-w-0 flex-1 truncate text-[12px]" title={c.acao.texto} data-acao>{c.acao.curto}</p>
        {c.reuniaoEm && c.meet && c.coluna === "reuniao" && (
          <a href={c.meet} target="_blank" rel="noreferrer" onClick={parar} onPointerDown={parar} className="flex-none rounded-full px-1.5 py-1 text-[12px] font-semibold underline underline-offset-2">Meet</a>
        )}
        {c.conversaId && (
          <Link href={hrefNaZona(`/crm/conversations?id=${c.conversaId}`)} onClick={parar} onPointerDown={parar} title="Abrir conversa" aria-label={`Abrir conversa com ${c.nome}`}
            className="-mr-1.5 grid h-8 w-8 flex-none place-items-center rounded-full text-muted-foreground hover:bg-accent hover:text-foreground">
            <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12Z" /></svg>
          </Link>
        )}
      </div>
    </article>
  );
}

function VerMais({ col, onMais }: { col: ColunaQuadroV2; onMais: () => void }) {
  if (!col.temMais) return null;
  return (
    <button type="button" onClick={onMais} className="w-full rounded-full py-2.5 text-[12.5px] font-semibold text-muted-foreground hover:bg-accent hover:text-foreground">
      Ver mais ({col.total - col.cartoes.length})
    </button>
  );
}

function Coluna({ col, visivelNoCelular, buscando, onAbrir, onMais }: { col: ColunaQuadroV2; visivelNoCelular: boolean; buscando: boolean; onAbrir: (c: CartaoV2) => void; onMais: () => void }) {
  const { setNodeRef, isOver } = useDroppable({ id: col.chave });
  return (
    <section ref={setNodeRef} aria-label={col.nome} data-coluna={col.chave}
      className={`min-h-0 min-w-0 flex-col overflow-hidden rounded-xl border border-border bg-muted ${visivelNoCelular ? "flex" : "hidden md:flex"} ${isOver ? "ring-2 ring-ring" : ""}`}>
      <header className="px-4 pb-2 pt-3">
        <div className="flex items-baseline gap-2">
          <h2 className="truncate text-[14px] font-bold">{col.nome}</h2>
          <span className="text-[13px] tabular-nums text-muted-foreground">{col.total}</span>
          {col.urgentes > 0 && col.quem !== "FIM" && (
            <span className="ml-auto flex flex-none items-center gap-1.5 text-[12px] tabular-nums text-muted-foreground" title={`${col.urgentes} precisam de você`}>
              <span aria-hidden className="h-2 w-2 rounded-full bg-destructive-texto" />{col.urgentes}<span className="sr-only"> precisam de você</span>
            </span>
          )}
        </div>
        <p className="mt-0.5 text-[12.5px] font-semibold tabular-nums text-muted-foreground" data-soma>{reaisInteiros(col.soma)}</p>
      </header>
      <div className="min-h-[96px] flex-1 space-y-2 overflow-y-auto overscroll-contain px-2 pb-2">
        {col.cartoes.map((c) => <Cartao key={c.id} c={c} onAbrir={() => onAbrir(c)} />)}
        {col.total === 0 && <p className="px-3 pt-5 text-center text-[12.5px] leading-relaxed text-muted-foreground">{buscando ? "Ninguém aqui." : col.descricao}</p>}
        <VerMais col={col} onMais={onMais} />
      </div>
    </section>
  );
}

function Destino({ coluna }: { coluna: ColunaV2 }) {
  const { setNodeRef, isOver } = useDroppable({ id: `fora:${coluna}` });
  return (
    <div ref={setNodeRef} data-destino={coluna} className={`flex-1 rounded-lg border-2 border-dashed px-3 py-4 text-center text-[13px] font-bold ${isOver ? "border-laranja bg-laranja text-marinho" : "border-border"}`}>
      {defColunaV2(coluna).nome}
    </div>
  );
}

export function Quadro({ quadro, vista, buscando, onAbrir, onMais, onSoltar }: {
  quadro: QuadroV2;
  vista: VistaV2;
  buscando: boolean;
  onAbrir: (c: CartaoV2) => void;
  onMais: (col: ColunaV2) => void;
  onSoltar: (c: CartaoV2, para: ColunaV2) => void;
}) {
  const [arrastando, setArrastando] = useState<CartaoV2 | null>(null);
  const [noCelular, setNoCelular] = useState<ColunaV2 | null>(null);
  const sensores = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 8 } }), useSensor(TouchSensor, { activationConstraint: { delay: 220, tolerance: 8 } }));
  const colunas = VISTAS_V2[vista].colunas.map((k) => quadro.colunas.find((c) => c.chave === k)!);
  const encerrados = vista === "ganhos" || vista === "perdidos";
  const escolhida = colunas.find((c) => c.chave === noCelular) ?? (buscando ? colunas.find((c) => c.total > 0) : undefined) ?? colunas[0];
  const aoPegar = (ev: DragStartEvent) => setArrastando((ev.active.data.current as { cartao?: CartaoV2 } | undefined)?.cartao ?? null);
  const aoSoltar = (ev: DragEndEvent) => {
    const c = arrastando;
    setArrastando(null);
    if (!c || !ev.over) return;
    const para = String(ev.over.id).replace(/^fora:/, "") as ColunaV2;
    if (para !== c.coluna) onSoltar(c, para);
  };
  return (
    <DndContext sensors={sensores} collisionDetection={colisao} onDragStart={aoPegar} onDragEnd={aoSoltar} onDragCancel={() => setArrastando(null)}>
      <div className="relative flex min-h-0 flex-1 flex-col gap-3" data-quadro={vista}>
        {encerrados ? (
          <section aria-label={VISTAS_V2[vista].nome} data-coluna={colunas[0].chave} className="flex min-h-0 flex-1 flex-col">
            <p className="px-1 pb-3 text-[13px] text-muted-foreground">
              <strong className="text-foreground">{colunas[0].total}</strong> {vista === "ganhos" ? (colunas[0].total === 1 ? "ganho" : "ganhos") : (colunas[0].total === 1 ? "perdido" : "perdidos")} · <strong className="tabular-nums text-foreground" data-soma>{reaisInteiros(colunas[0].soma)}</strong>
            </p>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-2">
              <div className="grid gap-2.5 [grid-template-columns:repeat(auto-fill,minmax(min(100%,250px),1fr))]">
                {colunas[0].cartoes.map((c) => <Cartao key={c.id} c={c} onAbrir={() => onAbrir(c)} />)}
              </div>
              {colunas[0].total === 0 && <p className="py-14 text-center text-[13px] text-muted-foreground">{buscando ? "Ninguém aqui." : vista === "ganhos" ? "Nenhuma venda fechada no período." : "Nenhum lead perdido no período."}</p>}
              <VerMais col={colunas[0]} onMais={() => onMais(colunas[0].chave)} />
            </div>
          </section>
        ) : (
          <>
            <div className="flex gap-1.5 overflow-x-auto md:hidden" role="group" aria-label="Etapa" data-etapas-celular>
              {colunas.map((c) => (
                <button key={c.chave} type="button" aria-pressed={c.chave === escolhida.chave} onClick={() => setNoCelular(c.chave)}
                  className={`flex-none rounded-full border px-3.5 py-2.5 text-[13px] font-semibold ${c.chave === escolhida.chave ? "border-primary bg-primary text-primary-foreground" : "border-border text-muted-foreground"}`}>
                  {c.nome} {c.total}
                </button>
              ))}
            </div>
            <div className={`grid min-h-0 flex-1 grid-cols-1 gap-3 ${colunas.length === 4 ? "md:grid-cols-4" : "md:grid-cols-3"}`} style={{ gridTemplateRows: "minmax(0, 1fr)" }}>
              {colunas.map((col) => (
                <Coluna key={col.chave} col={col} visivelNoCelular={col.chave === escolhida.chave} buscando={buscando} onAbrir={onAbrir} onMais={() => onMais(col.chave)} />
              ))}
            </div>
          </>
        )}
        {arrastando && (
          <div className="absolute inset-x-2 bottom-2 z-20 flex gap-2 rounded-xl border border-border p-2 shadow-vidro vidro-forte" data-destinos>
            {DESTINOS_FORA[vista].map((d) => <Destino key={d} coluna={d} />)}
          </div>
        )}
      </div>
      <DragOverlay>{arrastando && <Cartao c={arrastando} sobreposto />}</DragOverlay>
    </DndContext>
  );
}
