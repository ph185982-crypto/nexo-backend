"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { DndContext, DragOverlay, PointerSensor, TouchSensor, useDroppable, useSensor, useSensors, type DragEndEvent, type DragStartEvent } from "@dnd-kit/core";
import type { CartaoDTO, EtapaDTO, QuadroDTO } from "@/lib/comercial/funil/quadro";
import { tipoMotivoDaEtapa } from "@/lib/comercial/funil/encerramento";
import { moeda } from "@/lib/comercial/formatar";
import { Cartao } from "@/components/comercial/cartao";
import { indiceQualificacao } from "@/lib/comercial/funil/qualificacao";
import { Painel } from "@/components/comercial/painel";
import { DialogoMotivo } from "@/components/comercial/dialogo-motivo";
import { NovaOportunidade } from "@/components/comercial/nova-oportunidade";
import { csvOportunidades, filtrarQuadro, opcoesDoQuadro, SEM_FILTRO, SITUACOES, temFiltro, type Filtros, type Situacao } from "@/lib/comercial/funil/filtro";
import { data, PROBABILIDADE } from "@/lib/comercial/formatar";
import { diasDesde } from "@/lib/comercial/funil/encerramento";
import { apiUrl } from "@/lib/api-url";

interface FunilItem { id: string; nome: string; padrao: boolean }

/** Cartões por vez em cada coluna (etapa 4.6); "Ver mais" traz mais 20. */
const POR_VEZ = 20;

function VerMais({ total, limite, onMais }: { total: number; limite: number; onMais: () => void }) {
  if (total <= limite) return null;
  return <button type="button" onClick={onMais} className="mb-2.5 min-h-10 w-full rounded-full border border-border bg-card px-3 py-2 text-[12px] font-bold hover:border-primary">Ver mais ({total - limite})</button>;
}

function Coluna({ etapa, ultima, selecionado, onAbrir, avisarSemProxima }: { etapa: EtapaDTO; ultima: boolean; selecionado: string | null; onAbrir: (c: CartaoDTO) => void; avisarSemProxima: boolean }) {
  const { setNodeRef, isOver } = useDroppable({ id: etapa.id });
  const [limite, setLimite] = useState(POR_VEZ);
  // Antes da qualificação (leads novos), "sem próxima atividade" é o normal: vira um contador no topo, não um selo em cada cartão.
  const semProxima = avisarSemProxima ? 0 : etapa.oportunidades.filter((c) => c.status === "EM_ANDAMENTO" && !c.proximaAtividade).length;
  return (
    <section className={`relative w-[292px] flex-none pr-[22px] ${isOver ? "rounded-md ring-2 ring-primary/60" : ""}`} aria-label={etapa.nome}>
      {!ultima && <span aria-hidden className="absolute right-0.5 top-2 text-[20px] leading-none text-border">›</span>}
      <header className="mb-2.5 flex items-start justify-between rounded-lg bg-secondary px-3 py-2 text-secondary-foreground">
        <div>
          <h3 className="text-[12px] font-bold uppercase tracking-[0.04em]">{etapa.nome}</h3>
          <span className="text-[12px] text-muted-foreground">{moeda(etapa.total)}</span>
        </div>
        <span className="grid h-[22px] min-w-[26px] place-items-center rounded-full border border-border bg-card px-1 text-[12px] font-semibold">{etapa.quantidade}</span>
      </header>
      {semProxima > 0 && <p className="mb-2.5 pr-2.5 text-[12px] font-semibold text-muted-foreground" title="Nenhuma tarefa aberta nem compromisso futuro">{semProxima} sem próxima atividade</p>}
      <div ref={setNodeRef} className="min-h-[120px]">
        {etapa.oportunidades.slice(0, limite).map((c) => <Cartao key={c.id} c={c} selecionado={selecionado === c.id} onAbrir={() => onAbrir(c)} avisarSemProxima={avisarSemProxima} />)}
        <VerMais total={etapa.oportunidades.length} limite={limite} onMais={() => setLimite((l) => l + POR_VEZ)} />
        {etapa.quantidade === 0 && (
          <>
            {etapa.descricao && (
              <div className="rounded-md border-[1.5px] border-dashed border-border p-3 text-[12px] leading-normal text-muted-foreground">
                <i className="mb-1 block font-titulo text-[12px] font-bold not-italic text-foreground">Descrição</i>
                {etapa.descricao}
              </div>
            )}
            <p className="mt-9 text-center text-[12px] text-muted-foreground">Etapa vazia</p>
          </>
        )}
      </div>
    </section>
  );
}

/** Aparece só durante o arrasto: Ganha e Perdida sempre ao alcance, mesmo com o painel aberto. */
function ZonasFinais({ etapas }: { etapas: EtapaDTO[] }) {
  return (
    <div className="pointer-events-none fixed bottom-20 left-0 right-0 z-40 flex justify-center gap-4 px-6 md:bottom-5 md:left-64">
      {etapas.map((e) => <ZonaFixa key={e.id} etapa={e} />)}
    </div>
  );
}

function ZonaFixa({ etapa }: { etapa: EtapaDTO }) {
  const { setNodeRef, isOver } = useDroppable({ id: `final:${etapa.id}` });
  return (
    <div
      ref={setNodeRef}
      className={`pointer-events-auto w-60 rounded-md border-2 border-dashed px-4 py-4 text-center text-[14px] font-bold ${isOver ? "border-primary bg-primary text-primary-foreground" : "border-primary bg-card text-foreground"}`}
    >
      Soltar em: {etapa.nome}
    </div>
  );
}

function Finalizadas({ quadro, selecionado, onAbrir }: { quadro: QuadroDTO; selecionado: string | null; onAbrir: (c: CartaoDTO) => void }) {
  const [ano, mes] = quadro.finalizadas.mes.split("-");
  const nomeMes = new Date(Number(ano), Number(mes) - 1, 1).toLocaleDateString("pt-BR", { month: "long" });
  return (
    <section className="w-[292px] flex-none border-l border-border pl-5" aria-label="Finalizadas no mês">
      <h3 className="mb-2.5 text-[12px] font-bold uppercase tracking-[0.04em]">Finalizadas em {nomeMes}</h3>
      {quadro.finalizadas.etapas.map((e) => <Zona key={e.id} etapa={e} selecionado={selecionado} onAbrir={onAbrir} />)}
    </section>
  );
}

function Zona({ etapa, selecionado, onAbrir }: { etapa: EtapaDTO; selecionado: string | null; onAbrir: (c: CartaoDTO) => void }) {
  const { setNodeRef, isOver } = useDroppable({ id: etapa.id });
  const [limite, setLimite] = useState(POR_VEZ);
  return (
    <div ref={setNodeRef} className={`mb-4 min-h-[88px] rounded-md border border-dashed p-2 ${isOver ? "border-primary bg-secondary" : "border-border"}`}>
      <div className="mb-2 flex items-center justify-between px-1">
        <span className="text-[12px] font-bold">{etapa.nome}</span>
        <span className="text-[12px] text-muted-foreground">{etapa.quantidade} · {moeda(etapa.total)}</span>
      </div>
      {etapa.oportunidades.slice(0, limite).map((c) => <Cartao key={c.id} c={c} selecionado={selecionado === c.id} onAbrir={() => onAbrir(c)} />)}
      <VerMais total={etapa.oportunidades.length} limite={limite} onMais={() => setLimite((l) => l + POR_VEZ)} />
    </div>
  );
}

function Filtro({ rotulo, valor, onMudar, opcoes }: { rotulo: string; valor: string; onMudar: (v: string) => void; opcoes: Array<readonly [string, string] | string[]> }) {
  return (
    <label className={`flex items-center gap-1 rounded-full border px-2.5 py-1 ${valor ? "border-primary bg-secondary text-foreground" : "border-border bg-card text-muted-foreground"}`}>
      <span className="font-semibold">{rotulo}:</span>
      <select value={valor} onChange={(e) => onMudar(e.target.value)} className="max-w-[160px] cursor-pointer bg-transparent font-semibold text-foreground outline-none">
        <option value="">Todos</option>
        {opcoes.map(([v, r]) => <option key={v} value={v}>{r}</option>)}
      </select>
    </label>
  );
}

type ColunaLista = "nome" | "etapa" | "responsavel" | "valor" | "finaliza" | "parada";
/** Modo lista: todas as oportunidades do quadro (filtradas) numa tabela ordenável. */
function Lista({ quadro, selecionado, onAbrir }: { quadro: QuadroDTO; selecionado: string | null; onAbrir: (c: CartaoDTO) => void }) {
  const [ordem, setOrdem] = useState<{ col: ColunaLista; desc: boolean }>({ col: "parada", desc: true });
  const [limite, setLimite] = useState(50);
  const linhas = useMemo(() => {
    const todas = [...quadro.etapas, ...quadro.finalizadas.etapas].flatMap((e, i) => e.oportunidades.map((c) => ({ c, etapa: e.nome, ordemEtapa: i })));
    const chave = (l: (typeof todas)[number]): string | number => {
      switch (ordem.col) {
        case "nome": return l.c.nome.toLowerCase();
        case "etapa": return l.ordemEtapa;
        case "responsavel": return (l.c.responsavel ?? "").toLowerCase();
        case "valor": return l.c.valorTotal;
        case "finaliza": return l.c.finalizaEm ?? "9999";
        case "parada": return diasDesde(l.c.ultimaAtividadeEm);
      }
    };
    return todas.sort((a, b) => { const x = chave(a), y = chave(b); return (x < y ? -1 : x > y ? 1 : 0) * (ordem.desc ? -1 : 1); });
  }, [quadro, ordem]);
  const cab = (col: ColunaLista, rotulo: string, direita = false) => (
    <th className={`border-b border-border px-3 py-2.5 font-semibold ${direita ? "text-right" : ""}`} aria-sort={ordem.col === col ? (ordem.desc ? "descending" : "ascending") : undefined}>
      <button onClick={() => setOrdem({ col, desc: ordem.col === col ? !ordem.desc : col === "valor" || col === "parada" })} className="uppercase">{rotulo}{ordem.col === col ? (ordem.desc ? " ↓" : " ↑") : ""}</button>
    </th>
  );
  return (
    <div className="overflow-auto rounded-md border border-border bg-card">
      <table className="w-full min-w-[860px] text-left text-[14px]">
        <thead className="text-[12px] tracking-wide text-muted-foreground"><tr>
          {cab("nome", "Oportunidade")}{cab("etapa", "Etapa")}{cab("responsavel", "Responsável")}{cab("valor", "Valor", true)}
          <th className="border-b border-border px-3 py-2.5 font-semibold uppercase">Probab.</th>{cab("finaliza", "Finaliza em")}{cab("parada", "Sem atividade", true)}
          <th className="border-b border-border px-3 py-2.5 font-semibold uppercase">Próxima</th>
        </tr></thead>
        <tbody>
          {linhas.length === 0 && <tr><td colSpan={8} className="px-3 py-4 text-muted-foreground">Nenhuma oportunidade com esses filtros.</td></tr>}
          {linhas.slice(0, limite).map(({ c, etapa }) => {
            const aberta = c.status === "EM_ANDAMENTO";
            const atrasada = aberta && c.finalizaEm && new Date(c.finalizaEm) < new Date();
            const parada = diasDesde(c.ultimaAtividadeEm);
            return (
              <tr key={c.id} onClick={() => onAbrir(c)} className={`cursor-pointer border-b border-border last:border-0 hover:bg-background ${selecionado === c.id ? "bg-secondary" : ""}`}>
                <td className="px-3 py-2"><span className="block font-semibold">{c.nome}</span><span className="text-[12px] text-foreground">{c.contato.nome}</span></td>
                <td className="px-3 py-2">{etapa}{!aberta && <span className="ml-1 text-[12px] text-muted-foreground">({c.status === "GANHA" ? "ganha" : "perdida"})</span>}</td>
                <td className="px-3 py-2">{c.responsavel ?? "—"}</td>
                <td className="px-3 py-2 text-right font-semibold">{moeda(c.valorTotal)}</td>
                <td className="px-3 py-2">{PROBABILIDADE[c.probabilidade ?? ""] ?? "—"}</td>
                <td className={`px-3 py-2 ${atrasada ? "font-bold text-destructive" : ""}`}>{data(c.finalizaEm)}</td>
                <td className={`px-3 py-2 text-right ${aberta && parada >= 14 ? "font-bold text-destructive" : aberta && parada >= 7 ? "font-bold" : "text-muted-foreground"}`}>{aberta ? `${parada}d` : "—"}</td>
                <td className="px-3 py-2">{aberta ? (c.proximaAtividade ? (c.proximaAtividade.quando ? <span className={new Date(c.proximaAtividade.quando) < new Date() ? "font-bold text-destructive" : ""}>{data(c.proximaAtividade.quando)}</span> : "Sem prazo") : <span className="rounded-full bg-aviso px-2 py-0.5 text-[12px] font-bold text-marinho">Nenhuma</span>) : "—"}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {linhas.length > limite && <button type="button" onClick={() => setLimite((l) => l + 50)} className="mt-3 min-h-10 rounded-full border border-border bg-card px-4 py-2 text-[12px] font-bold hover:border-primary">Ver mais ({linhas.length - limite})</button>}
    </div>
  );
}

export default function OportunidadesPage() {
  return <Suspense><Oportunidades /></Suspense>;
}

function Oportunidades() {
  const [funis, setFunis] = useState<FunilItem[]>([]);
  const [funilId, setFunilId] = useState<string>("");
  const [quadro, setQuadro] = useState<QuadroDTO | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aberto, setAberto] = useState<string | null>(null);
  const [arrastando, setArrastando] = useState<CartaoDTO | null>(null);
  const [pendente, setPendente] = useState<{ cartao: CartaoDTO; etapa: EtapaDTO } | null>(null);
  const [nova, setNova] = useState(false);
  const [filtros, setFiltros] = useState<Filtros>(SEM_FILTRO);
  const [modo, setModo] = useState<"quadro" | "lista">("quadro");
  useEffect(() => { try { if (localStorage.getItem("crm.oportunidades.modo") === "lista") setModo("lista"); } catch { /* sem armazenamento */ } }, []);
  const trocarModo = (m: "quadro" | "lista") => { setModo(m); try { localStorage.setItem("crm.oportunidades.modo", m); } catch { /* sem armazenamento */ } };

  const sensores = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 8 } }), useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 8 } }));

  useEffect(() => {
    fetch(apiUrl("/api/comercial/funis")).then((r) => r.json()).then((j: { funis: FunilItem[] }) => {
      setFunis(j.funis);
      setFunilId((atual) => atual || (j.funis.find((f) => f.padrao) ?? j.funis[0])?.id || "");
    }).catch(() => setErro("Não foi possível carregar os funis"));
  }, []);
  // Links da busca e dos avisos: /oportunidades?funil=…&abrir=… (também quando já se está nesta tela).
  const params = useSearchParams();
  useEffect(() => {
    const funil = params.get("funil"), abrir = params.get("abrir");
    if (funil) setFunilId(funil);
    if (abrir) setAberto(abrir);
  }, [params]);

  const carregar = useCallback(async () => {
    if (!funilId) return;
    const r = await fetch(apiUrl(`/api/comercial/quadro?funilId=${funilId}`));
    if (!r.ok) { setErro("Não foi possível carregar o quadro"); return; }
    setErro(null);
    setQuadro(await r.json());
  }, [funilId]);
  useEffect(() => { void carregar(); }, [carregar]);

  const todasEtapas = useMemo(() => (quadro ? [...quadro.etapas, ...quadro.finalizadas.etapas] : []), [quadro]);
  const cartoes = useMemo(() => todasEtapas.flatMap((e) => e.oportunidades), [todasEtapas]);
  const selecionado = cartoes.find((c) => c.id === aberto) ?? null;
  const visivel = useMemo(() => (quadro ? filtrarQuadro(quadro, filtros) : null), [quadro, filtros]);
  const opcoes = useMemo(() => (quadro ? opcoesDoQuadro(quadro) : { responsaveis: [], tags: [] }), [quadro]);
  const totalAndamento = visivel?.etapas.reduce((s, e) => s + e.quantidade, 0) ?? 0;
  const valorAndamento = visivel?.etapas.reduce((s, e) => s + e.total, 0) ?? 0;
  const exportar = () => {
    if (!visivel) return;
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csvOportunidades(visivel)], { type: "text/csv;charset=utf-8" }));
    a.download = `oportunidades-${visivel.funil.nome.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  const mover = async (cartao: CartaoDTO, etapaId: string, motivoId: string | null = null, motivoDetalhe: string | null = null) => {
    const r = await fetch(apiUrl(`/api/comercial/oportunidades/${cartao.id}/mover`), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ etapaId, motivoId, motivoDetalhe }) });
    if (!r.ok) setErro(((await r.json().catch(() => null)) as { erro?: string } | null)?.erro ?? "Não foi possível mover");
    await carregar();
  };

  // Caminho único para arrastar ou escolher no painel: etapa final pergunta o motivo antes.
  const pedirMover = (cartao: CartaoDTO, etapaId: string) => {
    const destino = todasEtapas.find((x) => x.id === etapaId);
    if (!destino || destino.id === cartao.etapaId) return;
    if (tipoMotivoDaEtapa(destino.tipo)) setPendente({ cartao, etapa: destino });
    else void mover(cartao, destino.id);
  };

  const aoSoltar = (e: DragEndEvent) => {
    setArrastando(null);
    const cartao = (e.active.data.current as { cartao: CartaoDTO } | undefined)?.cartao;
    if (!cartao || !e.over) return;
    pedirMover(cartao, String(e.over.id).replace(/^final:/, ""));
  };

  return (
    <div className="flex h-full">
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center gap-3.5 px-6 py-3.5">
          <button onClick={() => setNova(true)} disabled={!funilId} aria-label="Nova oportunidade" className="grid h-[34px] w-[34px] place-items-center rounded-md bg-primary text-[20px] font-bold leading-none text-primary-foreground disabled:opacity-50">+</button>
          <div>
            <h1 className="text-[20px] font-extrabold leading-none tracking-tight">Oportunidades</h1>
            <p className="mt-1.5 text-[14px] text-muted-foreground">Negócios em andamento, com valor e etapa da venda. Nascem de leads qualificados ou são criadas aqui.</p>
          </div>
        </header>

        <div className="mx-6 flex items-center gap-2 rounded-md border border-border bg-card px-3 py-2">
          <label className="flex items-center font-titulo text-[14px] font-extrabold">
            <span className="font-extrabold text-foreground" aria-hidden>[</span>
            <select value={funilId} onChange={(e) => { setFunilId(e.target.value); setAberto(null); setQuadro(null); }} aria-label="Funil" className="cursor-pointer bg-transparent px-1 uppercase">
              {funis.map((f) => <option key={f.id} value={f.id}>{f.nome}</option>)}
            </select>
            <span className="font-extrabold text-foreground" aria-hidden>]</span>
          </label>
          <span className="mx-1 h-5 w-px bg-secondary" aria-hidden />
          <input value={filtros.q} onChange={(e) => setFiltros({ ...filtros, q: e.target.value })} placeholder="Buscar no funil…" aria-label="Buscar no funil" className="min-w-0 flex-1 bg-transparent px-1 py-1 text-[14px] outline-none" />
          <div className="flex items-center gap-1" role="group" aria-label="Visualização">
            {(["quadro", "lista"] as const).map((m) => <button key={m} onClick={() => trocarModo(m)} aria-pressed={modo === m} className={`rounded-md px-2.5 py-1 text-[12px] font-bold ${modo === m ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"}`}>{m === "quadro" ? "Quadro" : "Lista"}</button>)}
          </div>
          <button onClick={exportar} disabled={!visivel} title="Exportar o que está na tela (CSV)" className="rounded-md px-2.5 py-1 text-[12px] font-bold text-foreground disabled:opacity-50">Exportar</button>
        </div>
        <div className="mx-6 mt-2 flex flex-wrap items-center gap-2 text-[12px]">
          <Filtro rotulo="Responsável" valor={filtros.responsavel} onMudar={(v) => setFiltros({ ...filtros, responsavel: v })} opcoes={opcoes.responsaveis.map((r) => [r, r])} />
          <Filtro rotulo="Probabilidade" valor={filtros.probabilidade} onMudar={(v) => setFiltros({ ...filtros, probabilidade: v })} opcoes={[...Object.entries(PROBABILIDADE), ["—", "Sem probabilidade"]]} />
          {opcoes.tags.length > 0 && <Filtro rotulo="Tag" valor={filtros.tag} onMudar={(v) => setFiltros({ ...filtros, tag: v })} opcoes={opcoes.tags.map((t) => [t, `#${t}`])} />}
          <Filtro rotulo="Situação" valor={filtros.situacao} onMudar={(v) => setFiltros({ ...filtros, situacao: v as Situacao })} opcoes={Object.entries(SITUACOES).filter(([k]) => k)} />
          {temFiltro(filtros) && <button onClick={() => setFiltros(SEM_FILTRO)} className="font-bold text-foreground">Limpar filtros</button>}
        </div>

        {erro && <p role="alert" className="mx-6 mt-3 text-[14px] font-semibold text-destructive">{erro}</p>}

        <div className="flex-1 overflow-auto px-6 pb-6 pt-3.5">
          {!quadro || !visivel ? (
            <p className="text-muted-foreground">{funilId ? "Carregando…" : "Nenhum funil configurado. Rode o seed (npm run db:seed)."}</p>
          ) : modo === "lista" ? (
            <Lista quadro={visivel} selecionado={aberto} onAbrir={(c) => setAberto(c.id)} />
          ) : (
            <DndContext sensors={sensores} onDragStart={(e: DragStartEvent) => setArrastando((e.active.data.current as { cartao: CartaoDTO }).cartao)} onDragEnd={aoSoltar} onDragCancel={() => setArrastando(null)}>
              <p className="mb-2.5 font-titulo text-[14px] font-bold">Em andamento <small className="font-texto text-[12px] font-normal text-muted-foreground">({totalAndamento}) · {moeda(valorAndamento)}</small></p>
              <div className="flex min-w-max items-start">
                {visivel.etapas.map((e, i) => <Coluna key={e.id} etapa={e} ultima={i === visivel.etapas.length - 1} selecionado={aberto} onAbrir={(c) => setAberto(c.id)} avisarSemProxima={i >= indiceQualificacao(visivel.etapas)} />)}
                <Finalizadas quadro={visivel} selecionado={aberto} onAbrir={(c) => setAberto(c.id)} />
              </div>
              <DragOverlay>{arrastando && <Cartao c={arrastando} sobreposto />}</DragOverlay>
              {arrastando && <ZonasFinais etapas={quadro.finalizadas.etapas} />}
            </DndContext>
          )}
        </div>
      </div>

      {selecionado && <Painel c={selecionado} etapaNome={todasEtapas.find((e) => e.id === selecionado.etapaId)?.nome ?? ""} etapas={todasEtapas} onMover={(etapaId) => pedirMover(selecionado, etapaId)} onFechar={() => setAberto(null)} onAtividade={() => void carregar()} />}

      {pendente && (
        <DialogoMotivo
          nomeOportunidade={pendente.cartao.nome}
          etapa={pendente.etapa}
          onCancelar={() => setPendente(null)}
          onConfirmar={(motivoId, detalhe) => { const p = pendente; setPendente(null); void mover(p.cartao, p.etapa.id, motivoId, detalhe); }}
        />
      )}
      {nova && <NovaOportunidade funilId={funilId} onFechar={() => setNova(false)} onCriada={() => { setNova(false); void carregar(); }} />}
    </div>
  );
}
