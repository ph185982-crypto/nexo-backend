"use client";

// Visão "Lista": todos os leads do tráfego numa tabela, com filtro de coluna, ordem e páginas de 50.

import { useEffect, useState } from "react";
import { COLUNAS_V2, haQuanto } from "@/lib/crm/funil-v2";
import type { CartaoV2 } from "@/lib/crm/funil-v2-servidor";
import { SELO, campoCompacto, dataHora, pegar, telefone } from "./comum";

interface Pagina { total: number; pagina: number; porPagina: number; linhas: CartaoV2[] }
const ORDENS = [
  { id: "urgencia", rotulo: "O que precisa de você" },
  { id: "recentes", rotulo: "Chegaram por último" },
  { id: "antigos", rotulo: "Mais tempo na etapa" },
  { id: "consultoria", rotulo: "Próxima consultoria" },
] as const;

export function Lista({ filtros, versao, onAbrir }: { filtros: URLSearchParams; versao: number; onAbrir: (c: CartaoV2) => void }) {
  const [coluna, setColuna] = useState("");
  const [ordem, setOrdem] = useState<string>("urgencia");
  const [pagina, setPagina] = useState(1);
  const [dados, setDados] = useState<Pagina | null>(null);
  const [erro, setErro] = useState(false);
  const chave = filtros.toString();
  useEffect(() => { setPagina(1); }, [chave, coluna, ordem]);
  useEffect(() => {
    let vivo = true;
    const p = new URLSearchParams(chave);
    if (coluna) p.set("coluna", coluna);
    p.set("ordem", ordem);
    p.set("pagina", String(pagina));
    pegar<Pagina>(`/api/comercial/funil/lista?${p}`).then((d) => { if (vivo) { setDados(d); setErro(false); } }).catch(() => { if (vivo) setErro(true); });
    return () => { vivo = false; };
  }, [chave, coluna, ordem, pagina, versao]);
  const paginas = dados ? Math.max(1, Math.ceil(dados.total / dados.porPagina)) : 1;
  const agora = new Date();
  return (
    <section className="flex min-h-[70dvh] flex-1 flex-col md:min-h-0 rounded-[22px] border border-border shadow-suave vidro" aria-label="Lista de leads" data-lista>
      <div className="flex flex-wrap items-center gap-2 border-b border-border p-3">
        <select value={coluna} onChange={(e) => setColuna(e.target.value)} className={campoCompacto} aria-label="Coluna">
          <option value="">Todas as colunas</option>
          {COLUNAS_V2.map((c) => <option key={c.chave} value={c.chave}>{c.nome}</option>)}
        </select>
        <select value={ordem} onChange={(e) => setOrdem(e.target.value)} className={campoCompacto} aria-label="Ordem">
          {ORDENS.map((o) => <option key={o.id} value={o.id}>{o.rotulo}</option>)}
        </select>
        <span className="ml-auto text-[12.5px] text-muted-foreground">{dados ? `${dados.total.toLocaleString("pt-BR")} leads` : "…"}</span>
      </div>
      {erro && <p role="alert" className="px-4 py-3 text-[13px] text-destructive-texto">Não foi possível carregar a lista.</p>}
      <div className="min-h-0 flex-1 overflow-auto">
        <table className="w-full min-w-[860px] text-left text-[13px]">
          <thead className="sticky top-0 z-10 text-[11px] uppercase tracking-wide text-muted-foreground vidro-forte">
            <tr>
              <th className="px-3 py-2 font-semibold">Lead</th>
              <th className="px-2 py-2 font-semibold">Coluna</th>
              <th className="px-2 py-2 font-semibold">Próxima ação</th>
              <th className="px-2 py-2 font-semibold">Na etapa</th>
              <th className="px-2 py-2 font-semibold">Consultoria</th>
              <th className="px-2 py-2 font-semibold">Anúncio</th>
            </tr>
          </thead>
          <tbody>
            {dados?.linhas.map((c) => (
              <tr key={c.id} onClick={() => onAbrir(c)} className="cursor-pointer border-t border-border hover:bg-accent" data-linha={c.id}>
                <td className="max-w-[240px] px-3 py-2">
                  <p className="truncate font-semibold">{c.nome}</p>
                  <p className="truncate text-[11.5px] text-muted-foreground">{c.empresa ?? telefone(c.telefone)}{c.icpQualificado ? " · ICP ✓" : ""}</p>
                </td>
                <td className="whitespace-nowrap px-2">{COLUNAS_V2.find((x) => x.chave === c.coluna)?.nome}{c.tentativa ? ` (${c.tentativa}ª)` : ""}</td>
                <td className="max-w-[300px] px-2"><span className={`inline-block max-w-full truncate rounded-md px-1.5 py-0.5 text-[11.5px] font-semibold ${SELO[c.acao.tom]}`}>{c.acao.texto}</span></td>
                <td className="whitespace-nowrap px-2 text-muted-foreground">{haQuanto(new Date(c.etapaDesdeEm), agora)}</td>
                <td className="whitespace-nowrap px-2">{c.reuniaoEm ? dataHora(c.reuniaoEm) : "—"}</td>
                <td className="max-w-[200px] truncate px-2 text-muted-foreground" title={c.anuncio ?? undefined}>{c.anuncio ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {dados && dados.linhas.length === 0 && <p className="py-10 text-center text-[13px] text-muted-foreground">Nenhum lead com esses filtros.</p>}
      </div>
      <div className="flex items-center justify-end gap-2 border-t border-border p-2.5 text-[12.5px]">
        <button type="button" disabled={pagina <= 1} onClick={() => setPagina((p) => p - 1)} className="rounded-full px-3 py-1.5 font-semibold hover:bg-accent disabled:opacity-40">Anterior</button>
        <span className="tabular-nums text-muted-foreground">{pagina} de {paginas}</span>
        <button type="button" disabled={pagina >= paginas} onClick={() => setPagina((p) => p + 1)} className="rounded-full px-3 py-1.5 font-semibold hover:bg-accent disabled:opacity-40">Próxima</button>
      </div>
    </section>
  );
}
