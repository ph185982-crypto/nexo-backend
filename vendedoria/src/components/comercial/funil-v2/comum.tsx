"use client";

// Peças comuns da tela do funil v2 (10/12/2026): formatação, cores da próxima ação e o diálogo de perda.
// Cores só por tokens do tema (nada de hex): parado = vermelho do tema, atenção = aviso, quente = laranja (preenchimento
// com texto marinho), ok = verde do tema, neutro = discreto.

import { useEffect, useState } from "react";
import { apiUrl } from "@/lib/api-url";
import { Dialogo, botaoPrimario, botaoSecundario, campo } from "@/components/comercial/dialogo";
import { lerValor } from "@/lib/comercial/contratos/modelo";
import type { Tom } from "@/lib/crm/funil-v2";

/** Campo compacto (filtros e selects em linha): o `campo` do diálogo é largura total. */
export const campoCompacto = "rounded-md border border-input bg-background px-3 py-2 text-[13.5px] text-foreground";

export function telefone(t: string) {
  const d = t.replace(/\D/g, "").replace(/^55/, "");
  return d.length >= 10 ? `(${d.slice(0, 2)}) ${d.slice(2, d.length - 4)}-${d.slice(-4)}` : t;
}
export const iniciais = (n: string) => n.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase()).join("") || "?";
export const reais = (v: number | null | undefined) =>
  v == null ? "—" : `R$ ${v.toLocaleString("pt-BR", { minimumFractionDigits: v < 100 ? 2 : 0, maximumFractionDigits: v < 100 ? 2 : 0 })}`;
export const pct = (v: number | null | undefined) => (v == null ? "—" : `${v.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`);
export const dataHora = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
export const horaDe = (iso: string) => new Date(iso).toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });

/** Faixa lateral do cartão por tom. */
export const FAIXA: Record<Tom, string> = {
  parado: "before:bg-destructive-texto",
  atencao: "before:bg-aviso-texto",
  quente: "before:bg-laranja",
  ok: "before:bg-ok-texto",
  neutro: "before:bg-transparent",
};
/** Selo da próxima ação. */
export const SELO: Record<Tom, string> = {
  parado: "bg-[hsl(var(--destructive-texto)/0.12)] text-destructive-texto",
  atencao: "bg-[hsl(var(--aviso-texto)/0.14)] text-aviso-texto",
  quente: "bg-laranja text-marinho",
  ok: "bg-[hsl(var(--ok-texto)/0.12)] text-ok-texto",
  neutro: "bg-muted text-muted-foreground",
};
export const QUEM_ROTULO = { IA: "A IA cuida", VOCE: "Com você", LEAD: "Esperando o lead", FIM: "" } as const;

export async function pegar<T>(caminho: string): Promise<T> {
  const r = await fetch(apiUrl(caminho), { cache: "no-store" });
  if (!r.ok) throw new Error(String(r.status));
  return (await r.json()) as T;
}
export async function enviar(caminho: string, corpo: unknown): Promise<{ ok: boolean; dados: Record<string, unknown> }> {
  const r = await fetch(apiUrl(caminho), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(corpo) });
  return { ok: r.ok, dados: ((await r.json().catch(() => ({}))) ?? {}) as Record<string, unknown> };
}

export interface Motivo { id: string; nome: string }
export async function motivosDoLead(leadId: string): Promise<Motivo[]> {
  try { return (await pegar<{ motivos?: Motivo[] }>(`/api/comercial/funil/motivos?leadId=${encodeURIComponent(leadId)}`)).motivos ?? []; } catch { return []; }
}

/** Perdido pede o motivo (os da etapa de onde o card sai). `sugerido` pré-seleciona pelo nome. */
export function DialogoPerda({ leadId, nome, sugerido, onCancelar, onConfirmar }: {
  leadId: string; nome: string; sugerido?: string;
  onCancelar: () => void; onConfirmar: (motivoId: string, detalhe: string | null) => void;
}) {
  const [motivos, setMotivos] = useState<Motivo[] | null>(null);
  const [motivoId, setMotivoId] = useState("");
  const [detalhe, setDetalhe] = useState("");
  useEffect(() => {
    let vivo = true;
    void motivosDoLead(leadId).then((m) => {
      if (!vivo) return;
      setMotivos(m);
      const s = sugerido && m.find((x) => x.nome === sugerido);
      if (s) setMotivoId(s.id);
    });
    return () => { vivo = false; };
  }, [leadId, sugerido]);
  return (
    <Dialogo titulo="Por que perdemos?" onFechar={onCancelar}>
      <p className="mb-4 text-[13px] text-muted-foreground">{nome} → <strong className="text-foreground">Perdido</strong>. Os motivos são os da etapa de onde o card sai.</p>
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

/** Ganho pede o valor fechado: é ele que vai para a Meta (evento de compra) e para a receita do funil. */
export function DialogoGanho({ nome, sugerido, onCancelar, onConfirmar }: {
  nome: string; sugerido?: number | null; onCancelar: () => void; onConfirmar: (valor: number) => void;
}) {
  const [texto, setTexto] = useState(sugerido && sugerido > 0 ? sugerido.toLocaleString("pt-BR") : "");
  const valor = lerValor(texto);
  const ok = valor !== null && valor > 0;
  return (
    <Dialogo titulo="Venda fechada" onFechar={onCancelar}>
      <form onSubmit={(ev) => { ev.preventDefault(); if (ok) onConfirmar(valor); }}>
        <p className="mb-4 text-[13px] text-muted-foreground">{nome} → <strong className="text-foreground">Ganho</strong>. Se o lead veio de anúncio, a Meta é avisada da compra com este valor.</p>
        <label className="mb-5 block">
          <span className="mb-1 block text-[12px] font-semibold text-muted-foreground">Valor fechado (R$)</span>
          <input value={texto} onChange={(ev) => setTexto(ev.target.value)} inputMode="decimal" autoFocus placeholder="Ex.: 2.500,00" className={campo} data-valor-ganho />
        </label>
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className={botaoSecundario} onClick={onCancelar}>Cancelar</button>
          <button type="submit" className={botaoPrimario} disabled={!ok}>Marcar como ganho</button>
        </div>
      </form>
    </Dialogo>
  );
}

export function Vazio({ children }: { children: React.ReactNode }) {
  return <p className="rounded-xl border border-dashed border-border px-4 py-6 text-center text-[12.5px] text-muted-foreground">{children}</p>;
}
