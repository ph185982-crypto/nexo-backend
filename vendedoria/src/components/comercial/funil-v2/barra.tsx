"use client";

// Barra do funil: a coorte do período (quem chegou pelo anúncio) e até onde cada um chegou, com a conversão de uma
// etapa para a seguinte e o custo (gasto dos anúncios vem da Central). Responde "onde está travando?".

import { useState } from "react";
import type { MetricasV2 } from "@/lib/crm/funil-v2-servidor";
import { pct, reais } from "./comum";

/** Rótulos curtos da barra (o completo fica no título ao passar o mouse). */
const CURTO: Record<string, string> = { leads: "Leads", responderam: "Responderam", qualificados: "Qualificados", marcadas: "Marcaram", feitas: "Compareceram", propostas: "Proposta", ganhos: "Ganhos" };

function tempo(h: number | null) {
  if (h == null) return "—";
  if (h < 1) return `${Math.max(1, Math.round(h * 60))} min`;
  if (h < 48) return `${h.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} h`;
  return `${Math.round(h / 24)} dias`;
}

export function BarraDoFunil({ m, carregando }: { m: MetricasV2 | null; carregando: boolean }) {
  const [porAnuncio, setPorAnuncio] = useState(false);
  if (!m) {
    return <div className="h-[92px] flex-none animate-pulse rounded-[22px] border border-border vidro" aria-busy="true" aria-label="Carregando a barra do funil" />;
  }
  const max = Math.max(1, m.barra.etapas[0]?.valor ?? 1);
  const pior = m.barra.etapas.slice(1).filter((e) => e.taxa != null && e.chave !== "ganhos").sort((a, b) => (a.taxa ?? 100) - (b.taxa ?? 100))[0];
  const gargalo = pior && (pior.taxa ?? 100) < 50 ? pior : null;
  return (
    <section aria-label="Barra do funil" data-barra className={`flex-none rounded-[22px] border border-border px-1.5 py-2 shadow-suave vidro ${carregando ? "opacity-70" : ""}`}>
      <ol className="flex overflow-x-auto">
        {m.barra.etapas.map((e, i) => (
          <li key={e.chave} data-etapa-barra={e.chave} title={`${e.rotulo}${e.taxa != null ? ` · ${pct(e.taxa)} da etapa anterior · ${pct(e.doTotal)} dos leads` : ""}`}
            className={`min-w-[108px] flex-1 px-3 py-1 ${i > 0 ? "border-l border-border" : ""}`}>
            <p className="truncate text-[10.5px] font-bold uppercase tracking-wide text-muted-foreground">{CURTO[e.chave] ?? e.rotulo}</p>
            <p className="flex items-baseline gap-1.5">
              <span className="text-[20px] font-extrabold leading-tight tabular-nums">{e.valor.toLocaleString("pt-BR")}</span>
              {e.taxa != null && <span className={`text-[11px] tabular-nums ${gargalo?.chave === e.chave ? "font-bold text-destructive-texto" : "text-muted-foreground"}`}>{pct(e.taxa)}</span>}
            </p>
            <div className="mt-1 h-1 overflow-hidden rounded-full bg-muted" aria-hidden>
              <div className={`h-full rounded-full ${e.chave === "ganhos" ? "bg-laranja" : "bg-primary"}`} style={{ width: `${Math.max(e.valor > 0 ? 3 : 0, (e.valor / max) * 100)}%` }} />
            </div>
          </li>
        ))}
      </ol>
      <div className="mx-3 mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-border pt-2 text-[12px]">
        {gargalo && <span className="font-semibold text-destructive-texto" data-gargalo>Maior queda: {CURTO[gargalo.chave]} ({pct(gargalo.taxa)} da etapa anterior)</span>}
        <span><span className="text-muted-foreground">Gasto nos anúncios </span><strong className="tabular-nums">{reais(m.gasto)}</strong></span>
        <span data-custo-consultoria><span className="text-muted-foreground">Custo por consultoria </span><strong className="tabular-nums">{reais(m.custos.porConsultoria)}</strong></span>
        <span><span className="text-muted-foreground">por lead </span><strong className="tabular-nums">{reais(m.custos.porLead)}</strong></span>
        <span><span className="text-muted-foreground">por cliente </span><strong className="tabular-nums">{reais(m.custos.porGanho)}</strong></span>
        <span><span className="text-muted-foreground">Até marcar </span><strong className="tabular-nums">{tempo(m.barra.horasAteMarcar)}</strong></span>
        {m.barra.receita > 0 && <span><span className="text-muted-foreground">Receita </span><strong className="tabular-nums">{reais(m.barra.receita)}</strong></span>}
        {m.fonteGasto == null && <span className="text-[11px] text-muted-foreground">Gasto indisponível agora (vem da Central).</span>}
        {m.porAnuncio.length > 0 && (
          <button type="button" onClick={() => setPorAnuncio((v) => !v)} aria-expanded={porAnuncio} className="ml-auto rounded-full px-3 py-0.5 text-[12px] font-semibold text-muted-foreground hover:bg-accent hover:text-foreground">
            {porAnuncio ? "Esconder anúncios" : `Por anúncio (${m.porAnuncio.length})`}
          </button>
        )}
      </div>
      {porAnuncio && (
        <div className="mx-3 mt-2 overflow-x-auto">
          <table className="w-full min-w-[620px] text-left text-[12.5px]" data-por-anuncio>
            <thead className="text-[11px] uppercase tracking-wide text-muted-foreground">
              <tr><th className="py-1.5 pr-3 font-semibold">Anúncio</th><th className="px-2 font-semibold">Leads</th><th className="px-2 font-semibold">Qualif.</th><th className="px-2 font-semibold">Consultorias</th><th className="px-2 font-semibold">Ganhos</th><th className="px-2 font-semibold">Gasto</th><th className="px-2 font-semibold">Custo/consultoria</th></tr>
            </thead>
            <tbody>
              {m.porAnuncio.map((a) => (
                <tr key={a.id} className="border-t border-border">
                  <td className="max-w-[280px] truncate py-1.5 pr-3 font-semibold" title={a.nome}>{a.nome}</td>
                  <td className="px-2 tabular-nums">{a.leads}</td>
                  <td className="px-2 tabular-nums">{a.qualificados}</td>
                  <td className="px-2 tabular-nums">{a.marcadas}</td>
                  <td className="px-2 tabular-nums">{a.ganhos}</td>
                  <td className="px-2 tabular-nums">{reais(a.gasto)}</td>
                  <td className="px-2 font-semibold tabular-nums">{reais(a.custoPorConsultoria)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
