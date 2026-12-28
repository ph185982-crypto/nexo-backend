"use client";

// Tela da oportunidade (28/12/2026, pedido do dono): página inteira. De um lado o contato (nome, telefone, anúncio); do
// outro a oportunidade: etapas em cima (um clique muda), Editar, Ganho, Perdido, e embaixo o feedback com a conversa.
// Quem tem lead muda de etapa pelo caminho único do funil (POST /api/comercial/funil/mover).
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { hrefNaZona } from "@/lib/zona-comercial";
import { defColunaV2, type ColunaV2 } from "@/lib/crm/funil-v2";
import type { VisaoOportunidade } from "@/lib/comercial/oportunidades/visao";
import { telaDaOportunidade } from "@/lib/comercial/oportunidades/endereco";
import { formatarCnpj } from "@/lib/ai/sdr/julia/cnpj-lead";
import { reaisInteiros } from "@/lib/comercial/valor";
import { botaoPrimario, botaoSecundario } from "@/components/comercial/dialogo";
import { DialogoGanho, DialogoPerda, QUEM_ROTULO, dataHora, enviar, iniciais, pegar, telefone } from "@/components/comercial/funil-v2/comum";
import { DialogoMotivo } from "@/components/comercial/dialogo-motivo";
import { AbaCombinados } from "@/components/comercial/ficha-combinados";
import { AbaContratos } from "@/components/comercial/ficha-contratos";
import { AbaProdutos } from "@/components/comercial/ficha-produtos";
import { AbaPropostas } from "@/components/comercial/ficha-propostas";
import { AbaTarefas } from "@/components/comercial/ficha-tarefas";
import { LinhaDoTempo, NovoFeedback } from "./linha";

type Aba = "linha" | "proposta" | "tarefas";
const ABAS: ReadonlyArray<readonly [Aba, string]> = [["linha", "Feedback e conversa"], ["proposta", "Proposta e contrato"], ["tarefas", "Tarefas"]];

function Copiar({ texto }: { texto: string }) {
  const [ok, setOk] = useState(false);
  useEffect(() => { if (!ok) return; const t = setTimeout(() => setOk(false), 1800); return () => clearTimeout(t); }, [ok]);
  return (
    <button type="button" onClick={() => { void navigator.clipboard?.writeText(texto).then(() => setOk(true)).catch(() => {}); }}
      className="rounded-full px-2.5 py-1.5 text-[12.5px] font-semibold text-muted-foreground hover:text-foreground" aria-live="polite">{ok ? "Copiado" : "Copiar"}</button>
  );
}

const Dado = ({ nome, children, oculto = false }: { nome: string; children: React.ReactNode; oculto?: boolean }) => (
  <div className={`min-w-0 ${oculto ? "hidden lg:block" : ""}`}><dt className="text-[12.5px] text-muted-foreground">{nome}</dt><dd className="mt-0.5 break-words text-[14px] font-semibold">{children}</dd></div>
);

function Contato({ v }: { v: VisaoOportunidade }) {
  const { cliente: c } = v;
  const digitos = (c.telefone ?? "").replace(/\D/g, "");
  const [mais, setMais] = useState(false); // no celular, só o essencial até pedir o resto
  return (
    <aside aria-label="Contato" className="rounded-2xl border border-border bg-card p-5" data-contato>
      <div className="flex items-center gap-3 lg:block">
        <span aria-hidden className="grid h-12 w-12 flex-none place-items-center rounded-full bg-secondary text-[16px] font-extrabold text-secondary-foreground lg:h-14 lg:w-14">{iniciais(c.nome)}</span>
        <h2 className="min-w-0 break-words text-[20px] font-extrabold leading-tight lg:mt-3">{c.nome}</h2>
      </div>
      {c.telefone && (
        <div className="mt-1 flex flex-wrap items-center gap-x-1">
          <a href={`https://wa.me/${digitos.length <= 11 ? `55${digitos}` : digitos}`} target="_blank" rel="noreferrer" title="Abrir no WhatsApp" className="py-1 text-[16px] font-semibold tabular-nums underline-offset-4 hover:underline" data-telefone>{telefone(c.telefone)}</a>
          <Copiar texto={telefone(c.telefone)} />
        </div>
      )}
      {v.conversaHref && <Link href={hrefNaZona(v.conversaHref)} className={`${botaoSecundario} mt-3 block text-center`}>Abrir conversa</Link>}
      <dl className="mt-4 space-y-4 border-t border-border pt-4 lg:mt-5 lg:pt-5">
        <Dado nome="Veio do anúncio">
          {!v.anuncio ? <span className="font-normal text-muted-foreground">{v.origem ?? "Sem anúncio identificado"}</span> : v.anuncio.url
            ? <a href={v.anuncio.url} target="_blank" rel="noreferrer" className="underline underline-offset-4" data-anuncio>{v.anuncio.nome}{"\u00a0"}↗</a>
            : <>{v.anuncio.nome}<span className="block text-[12.5px] font-normal text-muted-foreground">A Meta não mandou o link deste.</span></>}
        </Dado>
        <Dado nome="Empresa" oculto={!mais}>
          {c.empresa ?? "—"}
          {c.cnpj ? <span className="block text-[13px] font-normal tabular-nums">{formatarCnpj(c.cnpj)}</span> : null}
          <span className="block text-[12.5px] font-normal text-muted-foreground">{c.pessoaJuridica ? "Pessoa jurídica" : c.cnpjDaConversa ? "CNPJ mandado na conversa. Confirme em Editar." : "Sem CNPJ no cadastro"}</span>
        </Dado>
        {c.email && <Dado nome="E-mail" oculto={!mais}><a href={`mailto:${c.email}`} className="underline-offset-4 hover:underline">{c.email}</a></Dado>}
        {!!v.faturamentoMensal && <Dado nome="Faturamento" oculto={!mais}>{reaisInteiros(v.faturamentoMensal)} por mês</Dado>}
        {v.consultoria && (
          <Dado nome="Consultoria" oculto={!mais}>{dataHora(v.consultoria.inicio)}{v.consultoria.meet && <a href={v.consultoria.meet} target="_blank" rel="noreferrer" className="ml-2 underline underline-offset-4">Entrar no Meet</a>}</Dado>
        )}
        <Dado nome="Chegou em" oculto={!mais}>{dataHora(v.chegouEm)}</Dado>
      </dl>
      <button type="button" aria-expanded={mais} onClick={() => setMais((x) => !x)} className="mt-3 py-1.5 text-[13px] font-semibold text-muted-foreground underline underline-offset-4 lg:hidden">{mais ? "Mostrar menos" : "Mais dados do contato"}</button>
    </aside>
  );
}

function Etapas({ v, ocupado, onMover }: { v: VisaoOportunidade; ocupado: boolean; onMover: (chave: string) => void }) {
  const atual = v.etapas.findIndex((e) => e.chave === v.etapa);
  const barra = useRef<HTMLOListElement>(null);
  // No celular a barra rola: a etapa atual fica à vista.
  useEffect(() => {
    const el = barra.current?.querySelector<HTMLElement>("[aria-current=step]");
    if (el && barra.current) barra.current.scrollLeft = el.offsetLeft - barra.current.clientWidth / 2 + el.clientWidth / 2;
  }, [v.etapa]);
  return (
    <ol ref={barra} aria-label="Etapas do funil" className="relative flex gap-1.5 overflow-x-auto pb-1" data-etapas>
      {v.etapas.map((e, i) => {
        const daqui = i === atual;
        const passou = v.situacao === "ganha" || i < atual;
        return (
          <li key={e.chave} className="min-w-[104px] flex-1">
            <button type="button" disabled={ocupado || daqui} aria-current={daqui ? "step" : undefined} onClick={() => onMover(e.chave)} data-etapa={e.chave}
              title={daqui ? "Etapa atual" : `Mudar para ${e.nome}`}
              className="group block w-full py-1 text-left disabled:cursor-default">
              <span aria-hidden className={`block h-2 rounded-full ${daqui ? "bg-laranja" : passou ? "bg-primary" : "bg-secondary group-hover:bg-muted-foreground"}`} />
              <span className={`mt-1.5 block truncate text-[13px] ${daqui ? "font-extrabold" : "font-semibold text-muted-foreground group-hover:text-foreground"}`}>{e.nome}</span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}

export function TelaOportunidade({ id, q }: { id: string; q?: string }) {
  const [v, setV] = useState<VisaoOportunidade | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aba, setAba] = useState<Aba>("linha");
  const [movendo, setMovendo] = useState(false);
  const [final, setFinal] = useState<"ganho" | "perdido" | null>(null);
  const [aviso, setAviso] = useState<{ texto: string; voltar: string | null } | null>(null);
  const pedido = useRef(0);

  const carregar = useCallback(async () => {
    const n = ++pedido.current;
    try {
      const d = await pegar<VisaoOportunidade>(`/api/comercial/oportunidades/${encodeURIComponent(id)}/visao`);
      if (n === pedido.current) { setV(d); setErro(null); }
    } catch (e) {
      if (n === pedido.current) setErro(e instanceof Error && e.message === "404" ? "Essa oportunidade não existe mais." : "Não foi possível abrir a oportunidade.");
    }
  }, [id]);
  useEffect(() => {
    void carregar();
    const voltou = () => { if (document.visibilityState === "visible") void carregar(); };
    document.addEventListener("visibilitychange", voltou);
    return () => document.removeEventListener("visibilitychange", voltou);
  }, [carregar]);

  const funil = `/comercial/funil${q ? `?${new URLSearchParams({ q })}` : ""}`;
  const mover = async (chave: string, extra: { motivoId?: string | null; motivoDetalhe?: string | null; valor?: number } = {}) => {
    if (!v || movendo) return;
    const antes = v.situacao === "aberta" ? v.etapa : null;
    setMovendo(true); setErro(null); setAviso(null);
    const r = await (v.modo === "lead"
      ? enviar("/api/comercial/funil/mover", { leadId: v.leadId, para: defColunaV2(chave as ColunaV2).destino, ...extra })
      : enviar(`/api/comercial/oportunidades/${encodeURIComponent(v.oportunidadeId!)}/mover`, { etapaId: chave, ...extra })
    ).catch(() => ({ ok: false, dados: {} as Record<string, unknown> }));
    await carregar();
    setMovendo(false);
    if (!r.ok) { setErro(typeof r.dados.erro === "string" ? r.dados.erro : "Não foi possível mudar a etapa."); return; }
    const nome = chave === v.finais.ganho ? "Ganho" : chave === v.finais.perdido ? "Perdido" : v.etapas.find((e) => e.chave === chave)?.nome;
    setAviso({ texto: `Agora em ${nome}.`, voltar: chave === v.finais.ganho || chave === v.finais.perdido ? null : antes });
  };

  if (!v) {
    return (
      <div className="flex-1 p-6 text-center">
        <p role={erro ? "alert" : "status"} className="py-16 text-[15px] text-muted-foreground">{erro ?? "Carregando…"}</p>
        {erro && <Link href={funil} className={botaoSecundario}>Voltar ao funil</Link>}
      </div>
    );
  }
  const aberta = v.situacao === "aberta";
  const op = v.oportunidadeId;
  return (
    <div className="min-h-0 flex-1 overflow-y-auto" data-oportunidade={v.id}>
      <div className="grid gap-5 p-4 md:p-6 lg:grid-cols-[280px,minmax(0,1fr)] lg:items-start">
        <div className="space-y-3 lg:sticky lg:top-6">
          <Link href={funil} className="inline-block py-1 text-[13.5px] font-semibold text-muted-foreground hover:text-foreground">← Funil</Link>
          <Contato v={v} />
        </div>

        <div className="min-w-0 space-y-5">
          <header className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
            <div className="min-w-0">
              <h1 className="break-words text-[24px] font-extrabold leading-tight">{v.nome}</h1>
              <p className="mt-1 text-[14px] text-muted-foreground"><b className="text-foreground tabular-nums" data-valor>{reaisInteiros(v.valor)}</b>{v.valorPadrao ? " (plano inicial)" : ""}{v.codigo ? ` · ${v.codigo}` : ""}</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Link href={telaDaOportunidade(v.id, q, "/editar")} className={botaoSecundario} data-editar>Editar</Link>
              {v.situacao !== "perdida" && v.finais.perdido && <button type="button" disabled={movendo} onClick={() => setFinal("perdido")} className="rounded-full border border-border px-4 py-2.5 text-[13px] font-bold text-destructive-texto disabled:opacity-50" data-perdido>Perdido</button>}
              {v.situacao !== "ganha" && v.finais.ganho && <button type="button" disabled={movendo} onClick={() => setFinal("ganho")} className="rounded-full bg-laranja px-5 py-2.5 text-[13px] font-extrabold text-marinho disabled:opacity-50" data-ganho>Ganho</button>}
            </div>
          </header>

          <div className="space-y-2">
            {!aberta && <p className={`text-[14px] font-bold ${v.situacao === "ganha" ? "text-ok-texto" : "text-destructive-texto"}`} data-situacao={v.situacao}>{v.situacao === "ganha" ? "Venda ganha" : `Perdida${v.motivo ? `: ${v.motivo}` : ""}`} <span className="font-normal text-muted-foreground">Clique numa etapa para reabrir.</span></p>}
            <Etapas v={v} ocupado={movendo} onMover={(k) => void mover(k)} />
            {aviso && <p role="status" className="text-[13.5px]" data-aviso>{aviso.texto}{aviso.voltar && <button type="button" onClick={() => void mover(aviso.voltar!)} className="ml-2 font-bold underline underline-offset-2">Desfazer</button>}</p>}
            {erro && <p role="alert" className="text-[13.5px] text-destructive-texto">{erro}</p>}
            {aberta && v.acao && !aviso && <p className="text-[13.5px] text-muted-foreground" data-acao><b className={v.acao.tom === "parado" ? "text-destructive-texto" : "text-foreground"}>{v.acao.texto}</b>{QUEM_ROTULO[v.acao.quem] ? ` · ${QUEM_ROTULO[v.acao.quem]}` : ""}</p>}
          </div>

          {op && (
            <div role="tablist" aria-label="Partes da oportunidade" className="flex gap-5 overflow-x-auto border-b border-border">
              {ABAS.map(([k, r]) => (
                <button key={k} type="button" role="tab" aria-selected={aba === k} onClick={() => setAba(k)} data-aba={k}
                  className={`-mb-px whitespace-nowrap border-b-2 py-2.5 text-[14px] font-semibold ${aba === k ? "border-laranja text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"}`}>{r}</button>
              ))}
            </div>
          )}
          {(aba === "linha" || !op) && <div className="space-y-5"><NovoFeedback id={v.id} onSalvo={carregar} /><LinhaDoTempo itens={v.linha} /></div>}
          {aba === "proposta" && op && (
            <div className="space-y-4">
              {([["Produtos", <AbaProdutos key="p" oportunidadeId={op} onAtividade={() => void carregar()} />], ["Propostas", <AbaPropostas key="r" oportunidadeId={op} onAtividade={() => void carregar()} />], ["Contratos", <AbaContratos key="c" oportunidadeId={op} />]] as const).map(([titulo, conteudo]) => (
                <section key={titulo} className="rounded-2xl border border-border bg-card pt-4"><h2 className="px-5 text-[16px] font-extrabold">{titulo}</h2>{conteudo}</section>
              ))}
              {v.entregaId && <Link href={`/comercial/entregas/${v.entregaId}`} className={`${botaoPrimario} inline-block`}>Abrir a entrega</Link>}
            </div>
          )}
          {aba === "tarefas" && op && (
            <div className="space-y-4">
              <section className="rounded-2xl border border-border bg-card pt-4"><h2 className="px-5 text-[16px] font-extrabold">Tarefas</h2><AbaTarefas oportunidadeId={op} onAtividade={() => void carregar()} /></section>
              <section className="rounded-2xl border border-border bg-card pt-4"><h2 className="px-5 text-[16px] font-extrabold">Combinados</h2><AbaCombinados oportunidadeId={op} onAtividade={() => void carregar()} /></section>
            </div>
          )}
        </div>
      </div>

      {final && v.modo === "oportunidade" && (
        <DialogoMotivo nomeOportunidade={v.nome} etapa={{ id: v.finais[final]!, nome: final === "ganho" ? "Ganho" : "Perdido", tipo: final === "ganho" ? "GANHA" : "PERDIDA" }}
          onCancelar={() => setFinal(null)} onConfirmar={(motivoId, motivoDetalhe) => { const k = v.finais[final]!; setFinal(null); void mover(k, { motivoId, motivoDetalhe }); }} />
      )}
      {final === "ganho" && v.modo === "lead" && <DialogoGanho nome={v.nome} sugerido={v.valor} onCancelar={() => setFinal(null)} onConfirmar={(valor) => { setFinal(null); void mover("ganho", { valor }); }} />}
      {final === "perdido" && v.modo === "lead" && <DialogoPerda leadId={v.leadId!} nome={v.nome} onCancelar={() => setFinal(null)} onConfirmar={(motivoId, motivoDetalhe) => { setFinal(null); void mover("perdido", { motivoId, motivoDetalhe }); }} />}
    </div>
  );
}
