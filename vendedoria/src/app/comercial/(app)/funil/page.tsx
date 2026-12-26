"use client";

// Funil v2 do Comercial (10/12/2026). Três perguntas numa tela:
//  - "onde está travando?"  → barra do funil (coorte do período, conversão por etapa, custo por consultoria);
//  - "o que faço com este lead?" → quadro com a próxima ação em cada cartão e painel lateral do lead;
//  - "o que precisa de mim hoje?" → visão Hoje. E a Lista, para procurar e ordenar.
// Regras puras em src/lib/crm/funil-v2.ts; servidor em src/lib/crm/funil-v2-servidor.ts. Mover continua pelo caminho
// único (POST /api/comercial/funil/mover → moverNoFunil). O endereço antigo ?q=&lead= (Agenda da Central) abre o lead.

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { apiUrl } from "@/lib/api-url";
import { PERIODOS, defColunaV2, type ColunaV2 } from "@/lib/crm/funil-v2";
import type { CartaoV2, HojeV2, MetricasV2, QuadroV2 } from "@/lib/crm/funil-v2-servidor";
import { BarraDoFunil } from "@/components/comercial/funil-v2/barra";
import { Quadro } from "@/components/comercial/funil-v2/quadro";
import { Ficha } from "@/components/comercial/funil-v2/ficha";
import { Hoje } from "@/components/comercial/funil-v2/hoje";
import { Lista } from "@/components/comercial/funil-v2/lista";
import { DialogoGanho, DialogoPerda, campoCompacto, pegar } from "@/components/comercial/funil-v2/comum";

type Visao = "hoje" | "quadro" | "lista";
const CHAVE_VISAO = "avanteza-funil-visao";

function lerLocal(chave: string): string | null {
  try { return window.localStorage.getItem(chave); } catch { return null; }
}
function gravarLocal(chave: string, valor: string) {
  try { window.localStorage.setItem(chave, valor); } catch { /* sem armazenamento */ }
}

function Funil() {
  const [visao, setVisao] = useState<Visao>("quadro");
  const [busca, setBusca] = useState("");
  const [periodo, setPeriodo] = useState("30");
  const [anuncio, setAnuncio] = useState("");
  const [limites, setLimites] = useState<Partial<Record<ColunaV2, number>>>({});
  const [quadro, setQuadro] = useState<QuadroV2 | null>(null);
  const [metricas, setMetricas] = useState<MetricasV2 | null>(null);
  const [carregandoMetricas, setCarregandoMetricas] = useState(false);
  const [hoje, setHoje] = useState<HojeV2 | null>(null);
  const [versao, setVersao] = useState(0);
  const [erro, setErro] = useState<string | null>(null);
  const [aberto, setAberto] = useState<{ id: string; c: CartaoV2 | null } | null>(null);
  const [ganho, setGanho] = useState<CartaoV2 | null>(null);
  const [perda, setPerda] = useState<{ c: CartaoV2; sugerido?: string } | null>(null);
  const [numeros, setNumeros] = useState(true);

  // Preferências e link de entrada.
  useEffect(() => {
    const u = new URLSearchParams(window.location.search);
    const v = (u.get("ver") ?? lerLocal(CHAVE_VISAO)) as Visao | null;
    if (v === "hoje" || v === "quadro" || v === "lista") setVisao(v);
    const q = u.get("q")?.trim();
    if (q && q.length >= 2) setBusca(q.slice(0, 80));
    const lead = u.get("lead");
    if (lead) setAberto({ id: lead, c: null });
    if (window.matchMedia("(max-width: 767px)").matches) setNumeros(false);
  }, []);
  const trocarVisao = (v: Visao) => { setVisao(v); gravarLocal(CHAVE_VISAO, v); };

  const filtros = useMemo(() => {
    const p = new URLSearchParams();
    if (busca.trim().length >= 2) p.set("q", busca.trim());
    if (anuncio) p.set("anuncio", anuncio);
    p.set("periodo", periodo);
    return p;
  }, [busca, anuncio, periodo]);

  const carregarQuadro = useCallback(async () => {
    const p = new URLSearchParams(filtros);
    const lim = Object.entries(limites).map(([k, v]) => `${k}:${v}`).join(",");
    if (lim) p.set("limites", lim);
    try { setQuadro(await pegar<QuadroV2>(`/api/comercial/funil/v2?${p}`)); setErro(null); }
    catch { setErro("Não foi possível carregar o funil."); }
  }, [filtros, limites]);

  const carregarMetricas = useCallback(async () => {
    const p = new URLSearchParams();
    if (anuncio) p.set("anuncio", anuncio);
    p.set("periodo", periodo);
    setCarregandoMetricas(true);
    try { setMetricas(await pegar<MetricasV2>(`/api/comercial/funil/metricas?${p}`)); } catch { /* a barra fica como estava */ }
    setCarregandoMetricas(false);
  }, [anuncio, periodo]);

  const carregarHoje = useCallback(async () => {
    try { setHoje(await pegar<HojeV2>("/api/comercial/funil/hoje")); } catch { /* fica o anterior */ }
  }, []);

  useEffect(() => { const t = setTimeout(() => void carregarQuadro(), busca ? 300 : 0); return () => clearTimeout(t); }, [carregarQuadro, busca]);
  useEffect(() => { void carregarMetricas(); }, [carregarMetricas]);
  useEffect(() => { void carregarHoje(); }, [carregarHoje]);

  const recarregar = useCallback(async () => {
    setVersao((v) => v + 1);
    await Promise.all([carregarQuadro(), carregarHoje(), carregarMetricas()]);
  }, [carregarQuadro, carregarHoje, carregarMetricas]);

  const mover = useCallback(async (c: CartaoV2, para: ColunaV2, motivoId?: string, detalhe?: string | null, valor?: number) => {
    const r = await fetch(apiUrl("/api/comercial/funil/mover"), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ leadId: c.id, para: defColunaV2(para).destino, motivoId: motivoId ?? null, motivoDetalhe: detalhe ?? null, valor: valor ?? null }),
    });
    if (!r.ok) setErro((await r.json().catch(() => ({}))).erro ?? "Não foi possível mover.");
    else setErro(null);
    await recarregar();
  }, [recarregar]);

  const pedirMover = useCallback((c: CartaoV2, para: ColunaV2) => {
    if (para === c.coluna) return;
    if (para === "perdido") { setPerda({ c }); return; }
    if (para === "ganho") { setGanho(c); return; }
    void mover(c, para);
  }, [mover]);

  const pendentesHoje = hoje ? hoje.consultoriasHoje.length + hoje.resultadoPendente.length + hoje.semResposta.length : 0;

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3 md:overflow-hidden md:p-4" data-funil-v2>
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="mr-2 text-[22px] font-extrabold">Funil</h1>
        <div role="tablist" aria-label="Visão" className="flex rounded-full border border-border p-0.5 vidro">
          {([["hoje", "Hoje"], ["quadro", "Quadro"], ["lista", "Lista"]] as const).map(([v, r]) => (
            <button key={v} type="button" role="tab" aria-selected={visao === v} onClick={() => trocarVisao(v)} data-visao={v}
              className={`flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[13px] font-bold ${visao === v ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"}`}>
              {r}
              {v === "hoje" && pendentesHoje > 0 && <span className="grid h-5 min-w-[20px] place-items-center rounded-full bg-laranja px-1 text-[10.5px] text-marinho">{pendentesHoje}</span>}
            </button>
          ))}
        </div>
        {visao === "hoje" ? (
          <p className="w-full text-[12.5px] text-muted-foreground lg:ml-auto lg:w-auto">O que precisa de você agora, de todos os períodos.</p>
        ) : (
        <div className="flex w-full flex-wrap items-center gap-2 lg:ml-auto lg:w-auto">
          <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar nome, empresa ou telefone" aria-label="Buscar" className={`${campoCompacto} min-w-0 flex-1 basis-full sm:basis-auto lg:w-56 lg:flex-none`} />
          <select value={periodo} onChange={(e) => setPeriodo(e.target.value)} aria-label="Período" className={campoCompacto} data-periodo>
            {PERIODOS.map((p) => <option key={p.id} value={p.id}>{p.rotulo}</option>)}
          </select>
          <select value={anuncio} onChange={(e) => setAnuncio(e.target.value)} aria-label="Anúncio" className={`${campoCompacto} min-w-0 max-w-[190px]`} data-anuncio>
            <option value="">Todos os anúncios</option>
            {quadro?.anuncios.map((a) => <option key={a.id} value={a.id}>{a.nome} ({a.total})</option>)}
          </select>
          <button type="button" onClick={() => setNumeros((v) => !v)} aria-expanded={numeros} className="rounded-full px-3 py-2 text-[12.5px] font-semibold text-muted-foreground hover:bg-accent hover:text-foreground">
            {numeros ? "Esconder números" : "Ver números"}
          </button>
        </div>
        )}
      </div>

      {numeros && visao !== "hoje" && <BarraDoFunil m={metricas} carregando={carregandoMetricas} />}

      {erro && <p role="alert" className="rounded-xl border border-border bg-card px-4 py-2.5 text-[13px] text-destructive-texto">{erro}</p>}

      {visao === "quadro" && (
        !quadro ? <p className="py-16 text-center text-muted-foreground">Carregando…</p> : (
          <div className="flex min-h-[70dvh] flex-1 flex-col md:min-h-0">
            <Quadro
              quadro={quadro}
              onAbrir={(c) => setAberto({ id: c.id, c })}
              onMais={(col) => setLimites((l) => ({ ...l, [col]: (l[col] ?? 40) + 40 }))}
              onSoltar={pedirMover}
            />
            {quadro.escondidos > 0 && (
              <p className="pt-1 text-[11.5px] text-muted-foreground">Só leads do tráfego (anúncio). {quadro.escondidos.toLocaleString("pt-BR")} de prospecção e entradas antigas não aparecem. Ganho e Perdido mostram o período escolhido.</p>
            )}
          </div>
        )
      )}
      {visao === "hoje" && (
        !hoje ? <p className="py-16 text-center text-muted-foreground">Carregando…</p> : (
          <Hoje hoje={hoje} onAbrir={(c) => setAberto({ id: c.id, c })} onMover={pedirMover} onPerder={(c, sugerido) => setPerda({ c, sugerido })} onRecarregar={recarregar} />
        )
      )}
      {visao === "lista" && <Lista filtros={filtros} versao={versao} onAbrir={(c) => setAberto({ id: c.id, c })} />}

      {aberto && (
        <Ficha
          key={`${aberto.id}:${versao}`}
          leadId={aberto.id}
          inicial={aberto.c}
          onFechar={() => setAberto(null)}
          onMover={(c, para) => pedirMover(c, para)}
          onMudou={() => void recarregar()}
        />
      )}
      {ganho && (
        <DialogoGanho
          nome={ganho.nome}
          sugerido={ganho.oportunidade?.valor}
          onCancelar={() => setGanho(null)}
          onConfirmar={(valor) => { const c = ganho; setGanho(null); void mover(c, "ganho", undefined, null, valor); }}
        />
      )}
      {perda && (
        <DialogoPerda
          leadId={perda.c.id}
          nome={perda.c.nome}
          sugerido={perda.sugerido}
          onCancelar={() => setPerda(null)}
          onConfirmar={(motivoId, detalhe) => { const c = perda.c; setPerda(null); void mover(c, "perdido", motivoId, detalhe); }}
        />
      )}
    </div>
  );
}

export default function PaginaFunil() {
  return <Suspense fallback={null}><Funil /></Suspense>;
}
