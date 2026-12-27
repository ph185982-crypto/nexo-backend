"use client";

// Funil do Comercial (27/12/2026, pedido do dono): abre direto nas oportunidades, em dois funis — Qualificação (leads com
// a IA) e Vendas (já qualificados, com você) — com uma busca só (nome, empresa, telefone, CNPJ) e o filtro Em aberto /
// Ganhos / Perdidos. Os números saíram daqui (voltam nos dashboards; as rotas metricas/hoje/lista continuam no ar).
// Regras puras em src/lib/crm/funil-v2.ts; servidor em funil-v2-servidor.ts. Mover continua pelo caminho único
// (POST /api/comercial/funil/mover → moverNoFunil). O endereço ?q=&lead= (Agenda da Central) abre o lead; ?funil= escolhe.

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { apiUrl } from "@/lib/api-url";
import { FUNIS_V2, PERIODOS, VISTAS_V2, achadosFora, defColunaV2, ehVistaV2, type ColunaV2, type FunilV2, type VistaV2 } from "@/lib/crm/funil-v2";
import type { CartaoV2, QuadroV2 } from "@/lib/crm/funil-v2-servidor";
import { Quadro } from "@/components/comercial/funil-v2/quadro";
import { Ficha } from "@/components/comercial/funil-v2/ficha";
import { DialogoGanho, DialogoPerda, campoCompacto, pegar } from "@/components/comercial/funil-v2/comum";

const CHAVE = "avanteza-funil";
const FUNIS = Object.entries(FUNIS_V2) as Array<[FunilV2, (typeof FUNIS_V2)[FunilV2]]>;

function lembrarVista(v: VistaV2) {
  try { window.localStorage.setItem(CHAVE, v); } catch { /* sem armazenamento */ }
  try {
    const u = new URL(window.location.href);
    u.searchParams.set("funil", v);
    window.history.replaceState(window.history.state, "", u);
  } catch { /* sem histórico */ }
}

/** Anúncio e período ficam guardados num botão só. */
function Filtros({ anuncio, periodo, anuncios, onAnuncio, onPeriodo }: {
  anuncio: string; periodo: string; anuncios: QuadroV2["anuncios"]; onAnuncio: (v: string) => void; onPeriodo: (v: string) => void;
}) {
  const [aberto, setAberto] = useState(false);
  const caixa = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!aberto) return;
    const fora = (e: PointerEvent) => { if (!caixa.current?.contains(e.target as Node)) setAberto(false); };
    const tecla = (e: KeyboardEvent) => { if (e.key === "Escape") setAberto(false); };
    document.addEventListener("pointerdown", fora);
    document.addEventListener("keydown", tecla);
    return () => { document.removeEventListener("pointerdown", fora); document.removeEventListener("keydown", tecla); };
  }, [aberto]);
  const ativos = Number(!!anuncio) + Number(periodo !== "tudo");
  return (
    <div ref={caixa} className="relative">
      <button type="button" aria-expanded={aberto} onClick={() => setAberto((v) => !v)} data-filtros
        className="rounded-md border border-input px-3.5 py-2 text-[13.5px] font-semibold text-muted-foreground hover:text-foreground">
        Filtros{ativos ? ` (${ativos})` : ""}
      </button>
      {aberto && (
        <div className="absolute right-0 top-full z-30 mt-2 w-[270px] space-y-3 rounded-xl border border-border bg-popover p-4 shadow-vidro">
          <label className="block">
            <span className="mb-1 block text-[12px] font-semibold text-muted-foreground">Anúncio</span>
            <select value={anuncio} onChange={(e) => onAnuncio(e.target.value)} className={`${campoCompacto} w-full`} data-anuncio>
              <option value="">Todos</option>
              {anuncios.map((a) => <option key={a.id} value={a.id}>{a.nome} ({a.total})</option>)}
            </select>
          </label>
          <label className="block">
            <span className="mb-1 block text-[12px] font-semibold text-muted-foreground">Ganhos e perdidos de</span>
            <select value={periodo} onChange={(e) => onPeriodo(e.target.value)} className={`${campoCompacto} w-full`} data-periodo>
              {PERIODOS.map((p) => <option key={p.id} value={p.id}>{p.rotulo}</option>)}
            </select>
          </label>
          {ativos > 0 && <button type="button" onClick={() => { onAnuncio(""); onPeriodo("tudo"); }} className="text-[12.5px] font-semibold underline underline-offset-2">Limpar filtros</button>}
        </div>
      )}
    </div>
  );
}

function Funil() {
  const [vista, setVista] = useState<VistaV2 | null>(null);
  const [ultimoFunil, setUltimoFunil] = useState<FunilV2>("qualificacao");
  const [busca, setBusca] = useState("");
  const [periodo, setPeriodo] = useState("tudo");
  const [anuncio, setAnuncio] = useState("");
  const [limites, setLimites] = useState<Partial<Record<ColunaV2, number>>>({});
  const [quadro, setQuadro] = useState<{ q: string; dados: QuadroV2 } | null>(null);
  const [versao, setVersao] = useState(0);
  const [erro, setErro] = useState<string | null>(null);
  const [aberto, setAberto] = useState<{ id: string; c: CartaoV2 | null } | null>(null);
  const [ganho, setGanho] = useState<CartaoV2 | null>(null);
  const [perda, setPerda] = useState<CartaoV2 | null>(null);
  const [foiPara, setFoiPara] = useState<{ nome: string; vista: VistaV2 } | null>(null);
  const pedido = useRef(0);

  // Preferência e link de entrada.
  useEffect(() => {
    const u = new URLSearchParams(window.location.search);
    let salvo: string | null = null;
    try { salvo = window.localStorage.getItem(CHAVE); } catch { /* sem armazenamento */ }
    const v = [u.get("funil"), salvo].find(ehVistaV2) ?? "qualificacao";
    setVista(v);
    if (v === "qualificacao" || v === "vendas") setUltimoFunil(v);
    const q = u.get("q")?.trim();
    if (q && q.length >= 2) setBusca(q.slice(0, 80));
    const lead = u.get("lead");
    if (lead) setAberto({ id: lead, c: null });
  }, []);
  const trocar = useCallback((v: VistaV2) => {
    setVista(v);
    setFoiPara(null);
    if (v === "qualificacao" || v === "vendas") setUltimoFunil(v);
    lembrarVista(v);
  }, []);

  const termo = busca.trim().length >= 2 ? busca.trim() : "";
  const consulta = useMemo(() => {
    const p = new URLSearchParams({ periodo });
    if (termo) p.set("q", termo);
    if (anuncio) p.set("anuncio", anuncio);
    const lim = Object.entries(limites).map(([k, v]) => `${k}:${v}`).join(",");
    if (lim) p.set("limites", lim);
    return p.toString();
  }, [termo, anuncio, periodo, limites]);

  const carregar = useCallback(async () => {
    const n = ++pedido.current; // resposta velha não passa por cima da nova
    try {
      const dados = await pegar<QuadroV2>(`/api/comercial/funil/v2?${consulta}`);
      if (n !== pedido.current) return;
      setQuadro({ q: termo, dados });
      setErro(null);
    } catch { if (n === pedido.current) setErro("Não foi possível carregar o funil."); }
  }, [consulta, termo]);
  useEffect(() => { const t = setTimeout(() => void carregar(), termo ? 300 : 0); return () => clearTimeout(t); }, [carregar, termo]);

  const recarregar = useCallback(async () => { setVersao((v) => v + 1); await carregar(); }, [carregar]);

  const mover = useCallback(async (c: CartaoV2, para: ColunaV2, motivoId?: string, detalhe?: string | null, valor?: number) => {
    const r = await fetch(apiUrl("/api/comercial/funil/mover"), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ leadId: c.id, para: defColunaV2(para).destino, motivoId: motivoId ?? null, motivoDetalhe: detalhe ?? null, valor: valor ?? null }),
    });
    const falhou = r.ok ? null : ((await r.json().catch(() => ({}))).erro ?? "Não foi possível mover.");
    await recarregar();
    if (falhou) { setErro(falhou); return; }
    const destino = (Object.keys(VISTAS_V2) as VistaV2[]).find((v) => v !== "ganhos" && VISTAS_V2[v].colunas.includes(para))!;
    setFoiPara(vista && !VISTAS_V2[vista].colunas.includes(para) ? { nome: c.nome, vista: destino } : null);
  }, [recarregar, vista]);

  const pedirMover = useCallback((c: CartaoV2, para: ColunaV2) => {
    if (para === c.coluna) return;
    if (para === "perdido") { setPerda(c); return; }
    if (para === "ganho") { setGanho(c); return; }
    void mover(c, para);
  }, [mover]);

  const totais = useMemo(() => Object.fromEntries((quadro?.dados.colunas ?? []).map((c) => [c.chave, c.total])) as Partial<Record<ColunaV2, number>>, [quadro]);
  // Só o que está em aberto conta no seletor (Ganho aparece em Vendas, mas é resultado).
  const abertosDe = (f: FunilV2) => FUNIS_V2[f].colunas.filter((c) => c !== "ganho").reduce((n, c) => n + (totais[c] ?? 0), 0);
  const fora = vista && termo && quadro?.q === termo ? achadosFora(vista, totais) : [];
  const nada = !!vista && VISTAS_V2[vista].colunas.every((c) => !totais[c]);
  const situacao = vista === "ganhos" || vista === "perdidos" ? vista : "aberto";

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 p-3 md:p-4" data-funil-v2>
      <h1 className="sr-only">Funil</h1>
      <div className="flex flex-wrap items-center gap-2">
        <div role="group" aria-label="Escolher o funil" className="flex w-full rounded-full border border-border p-1 sm:w-auto">
          {FUNIS.map(([k, f]) => (
            <button key={k} type="button" aria-pressed={vista === k} onClick={() => trocar(k)} data-funil={k}
              className={`flex-1 rounded-full px-4 py-2 text-[13.5px] font-bold sm:flex-none ${vista === k ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"}`}>
              {f.nome}{quadro && <span className="ml-1.5 font-semibold tabular-nums opacity-80">{abertosDe(k)}</span>}
            </button>
          ))}
        </div>
        <input type="search" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Nome, empresa, telefone ou CNPJ" aria-label="Buscar por nome, empresa, telefone ou CNPJ"
          className={`${campoCompacto} w-full min-w-0 sm:w-auto sm:flex-1`} data-busca />
        <select value={situacao} onChange={(e) => trocar(e.target.value === "aberto" ? ultimoFunil : (e.target.value as VistaV2))} aria-label="Situação" className={`${campoCompacto} flex-1 sm:flex-none`} data-situacao>
          <option value="aberto">Em aberto</option>
          <option value="ganhos">Ganhos</option>
          <option value="perdidos">Perdidos</option>
        </select>
        <Filtros anuncio={anuncio} periodo={periodo} anuncios={quadro?.dados.anuncios ?? []} onAnuncio={setAnuncio} onPeriodo={setPeriodo} />
      </div>

      {erro && <p role="alert" className="rounded-lg border border-border bg-card px-4 py-2.5 text-[13px] text-destructive-texto">{erro}</p>}
      {fora.length > 0 && (
        <p role="status" className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-border bg-card px-4 py-2 text-[13px]" data-achados-fora>
          {nada ? "Não está aqui, mas achei em" : "Também achei em"}
          {fora.map((f) => <button key={f.vista} type="button" onClick={() => trocar(f.vista)} className="py-1 font-bold underline underline-offset-2">{VISTAS_V2[f.vista].nome} ({f.total})</button>)}
        </p>
      )}
      {foiPara && (
        <p role="status" className="flex flex-wrap items-center gap-x-3 rounded-lg border border-border bg-card px-4 py-2 text-[13px]" data-foi-para>
          <span>{foiPara.nome} foi para {VISTAS_V2[foiPara.vista].nome}.</span>
          <button type="button" onClick={() => trocar(foiPara.vista)} className="py-1 font-bold underline underline-offset-2">Ver</button>
        </p>
      )}

      {!quadro || !vista ? (!erro && <p className="py-16 text-center text-muted-foreground">Carregando…</p>) : (
        <Quadro
          key={vista}
          quadro={quadro.dados}
          vista={vista}
          buscando={!!termo}
          onAbrir={(c) => setAberto({ id: c.id, c })}
          onMais={(col) => setLimites((l) => ({ ...l, [col]: (l[col] ?? 40) + 40 }))}
          onSoltar={pedirMover}
        />
      )}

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
          sugerido={ganho.valor}
          onCancelar={() => setGanho(null)}
          onConfirmar={(valor) => { const c = ganho; setGanho(null); void mover(c, "ganho", undefined, null, valor); }}
        />
      )}
      {perda && (
        <DialogoPerda
          leadId={perda.id}
          nome={perda.nome}
          onCancelar={() => setPerda(null)}
          onConfirmar={(motivoId, detalhe) => { const c = perda; setPerda(null); void mover(c, "perdido", motivoId, detalhe); }}
        />
      )}
    </div>
  );
}

export default function PaginaFunil() {
  return <Suspense fallback={null}><Funil /></Suspense>;
}
