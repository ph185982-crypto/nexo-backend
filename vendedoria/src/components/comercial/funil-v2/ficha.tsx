"use client";

// Painel lateral do lead: próxima ação, conversa (últimas mensagens), linha do tempo das etapas, consultorias e ações.
// Nada muda sozinho: mover, marcar o grupo e abrir a conversa são cliques seus.

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { hrefNaZona } from "@/lib/zona-comercial";
import { reaisInteiros } from "@/lib/comercial/valor";
import { COLUNAS_V2, haQuanto, type ColunaV2 } from "@/lib/crm/funil-v2";
import type { CartaoV2, FichaV2 } from "@/lib/crm/funil-v2-servidor";
import { botaoPrimario, botaoSecundario, campo } from "@/components/comercial/dialogo";
import { QUEM_ROTULO, SELO, dataHora, enviar, iniciais, pegar, telefone } from "./comum";

type Aba = "conversa" | "tempo" | "dados";
const ORIGEM: Record<string, string> = { CRIACAO: "chegou", PIPELINE: "pela IA", IA: "pela IA", MANUAL: "manual", SINCRONIZACAO: "sincronização", BACKFILL: "aproximado" };

export function Ficha({ leadId, inicial, onFechar, onMover, onMudou }: {
  leadId: string;
  inicial?: CartaoV2 | null;
  onFechar: () => void;
  onMover: (c: CartaoV2, para: ColunaV2) => void;
  onMudou: () => void;
}) {
  const [f, setF] = useState<FichaV2 | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aba, setAba] = useState<Aba>("conversa");
  const [salvando, setSalvando] = useState(false);
  const fim = useRef<HTMLDivElement>(null);
  const painel = useRef<HTMLElement>(null);

  const carregar = useCallback(async () => {
    try { setF(await pegar<FichaV2>(`/api/comercial/funil/lead/${encodeURIComponent(leadId)}`)); setErro(null); }
    catch { setErro("Não foi possível abrir o lead."); }
  }, [leadId]);
  useEffect(() => { setF(null); setAba("conversa"); void carregar(); }, [carregar]);
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => { if (e.key === "Escape") onFechar(); };
    window.addEventListener("keydown", tecla);
    painel.current?.focus();
    return () => window.removeEventListener("keydown", tecla);
  }, [onFechar]);
  useEffect(() => { if (aba === "conversa") fim.current?.scrollIntoView({ block: "end" }); }, [f, aba]);

  const c = f?.cartao ?? inicial ?? null;
  const agora = new Date();

  const grupo = async (noGrupo: boolean) => {
    if (!c) return;
    setSalvando(true);
    setF((x) => (x ? { ...x, cartao: { ...x.cartao, noGrupo } } : x)); // resposta imediata na tela
    const r = await enviar("/api/comercial/funil/grupo", { leadId: c.id, noGrupo });
    setSalvando(false);
    if (!r.ok) { setErro("Não foi possível marcar o grupo."); return; }
    await carregar();
    onMudou();
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end" role="presentation">
      <button type="button" aria-label="Fechar" tabIndex={-1} onClick={onFechar} className="absolute inset-0 bg-[hsl(var(--marinho)/0.35)] backdrop-blur-[2px]" />
      <aside
        ref={painel}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={c ? `Lead ${c.nome}` : "Lead"}
        data-ficha={leadId}
        className="relative flex h-full w-full max-w-[520px] flex-col border-l border-border shadow-vidro outline-none vidro-forte sm:rounded-l-[26px]"
      >
        <header className="flex items-start gap-3 border-b border-border p-4 pr-3">
          <span aria-hidden className="grid h-11 w-11 flex-none place-items-center rounded-full bg-secondary text-[14px] font-bold text-secondary-foreground">{iniciais(c?.nome ?? "?")}</span>
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-[17px] font-extrabold leading-tight">{c?.nome ?? "Carregando…"}</h2>
            {c && <p className="mt-0.5 truncate text-[12.5px] text-muted-foreground">{telefone(c.telefone)}{c.empresa ? ` · ${c.empresa}` : ""}</p>}
            {c && (
              <p className="mt-0.5 text-[12px] text-muted-foreground">
                {COLUNAS_V2.find((x) => x.chave === c.coluna)?.nome}{c.tentativa ? ` (${c.tentativa}ª tentativa)` : ""} · desde {haQuanto(new Date(c.etapaDesdeEm), agora)}
              </p>
            )}
          </div>
          {c && <span className="mt-1 flex-none text-[15px] font-bold tabular-nums" title={c.valorPadrao ? "Plano inicial" : undefined} data-valor>{reaisInteiros(c.valor)}</span>}
          <button type="button" onClick={onFechar} aria-label="Fechar painel" className="grid h-9 w-9 place-items-center rounded-full text-[20px] leading-none text-muted-foreground hover:bg-accent hover:text-foreground">×</button>
        </header>

        {c && (
          <div className="space-y-3 border-b border-border p-4">
            <div className={`rounded-xl px-3 py-2 text-[13px] font-semibold ${SELO[c.acao.tom]}`} data-acao>
              {c.acao.texto}
              {QUEM_ROTULO[c.acao.quem] && <span className="ml-1 font-normal opacity-80">· {QUEM_ROTULO[c.acao.quem]}</span>}
            </div>
            <div className="flex flex-wrap gap-2">
              {c.conversaId && <Link className={botaoPrimario} href={hrefNaZona(`/crm/conversations?id=${c.conversaId}`)}>Abrir conversa</Link>}
              {c.meet && c.reuniaoEm && <a className={botaoSecundario} href={c.meet} target="_blank" rel="noreferrer">Entrar no Meet ({dataHora(c.reuniaoEm)})</a>}
              {c.oportunidade && <Link className={botaoSecundario} href={`/comercial/oportunidades?funil=${c.oportunidade.funilId}&abrir=${c.oportunidade.id}`}>Propostas e contrato</Link>}
            </div>
            <div className="flex flex-wrap items-end gap-3">
              <label className="min-w-[180px] flex-1">
                <span className="mb-1 block text-[12px] font-semibold text-muted-foreground">Mover para</span>
                <select value={c.coluna} onChange={(ev) => onMover(c, ev.target.value as ColunaV2)} className={campo} data-mover>
                  {COLUNAS_V2.map((x) => <option key={x.chave} value={x.chave}>{x.nome}</option>)}
                </select>
              </label>
              <label className="flex items-center gap-2 pb-2.5 text-[13px]">
                <input type="checkbox" checked={c.noGrupo} disabled={salvando} onChange={(ev) => void grupo(ev.target.checked)} className="h-4 w-4 accent-[hsl(var(--primary))]" data-grupo />
                No grupo de diagnóstico
              </label>
            </div>
          </div>
        )}

        {erro && <p role="alert" className="mx-4 mt-3 rounded-xl border border-border px-3 py-2 text-[12.5px] text-destructive-texto">{erro}</p>}

        <nav className="flex gap-1 px-4 pt-3" aria-label="Seções do lead">
          {([["conversa", "Conversa"], ["tempo", "Linha do tempo"], ["dados", "Dados"]] as const).map(([k, r]) => (
            <button key={k} type="button" onClick={() => setAba(k)} aria-pressed={aba === k}
              className={`rounded-full px-3 py-1.5 text-[12.5px] font-semibold ${aba === k ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-accent hover:text-foreground"}`}>{r}</button>
          ))}
        </nav>

        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          {!f ? <p className="py-10 text-center text-[13px] text-muted-foreground">Carregando…</p> : aba === "conversa" ? (
            f.mensagens.length === 0 ? <p className="py-10 text-center text-[13px] text-muted-foreground">Sem mensagens.</p> : (
              <ol className="space-y-2" data-mensagens>
                {f.mensagens.map((m) => (
                  <li key={m.id} className={`flex ${m.deles ? "justify-start" : "justify-end"}`}>
                    <div className={`max-w-[85%] rounded-2xl px-3 py-2 text-[13px] leading-snug shadow-suave ${m.deles ? "rounded-bl-md bg-card" : "rounded-br-md bg-secondary text-secondary-foreground"}`}>
                      <p className="whitespace-pre-wrap break-words">{m.texto || "—"}</p>
                      <p className="mt-1 text-right text-[10.5px] opacity-70">{m.deles ? "Lead" : "Nós"} · {dataHora(m.em)}</p>
                    </div>
                  </li>
                ))}
                <div ref={fim} />
              </ol>
            )
          ) : aba === "tempo" ? (
            <div className="space-y-5">
              {f.consultorias.length > 0 && (
                <section>
                  <h3 className="mb-2 text-[12px] font-bold uppercase tracking-wide text-muted-foreground">Consultorias</h3>
                  <ul className="space-y-1.5">
                    {f.consultorias.map((k, i) => (
                      <li key={i} className="flex items-center justify-between gap-2 rounded-xl border border-border bg-card px-3 py-2 text-[13px]">
                        <span><strong>{dataHora(k.inicio)}</strong> <span className="text-muted-foreground">· {k.status === "CANCELLED" ? "cancelada" : k.status === "COMPLETED" ? "feita" : "marcada"}</span></span>
                        {k.meet && <a href={k.meet} target="_blank" rel="noreferrer" className="text-[12px] font-semibold underline">Meet</a>}
                      </li>
                    ))}
                  </ul>
                </section>
              )}
              <section>
                <h3 className="mb-2 text-[12px] font-bold uppercase tracking-wide text-muted-foreground">Etapas</h3>
                {f.historico.length === 0 ? <p className="text-[13px] text-muted-foreground">Sem histórico.</p> : (
                  <ol className="relative ml-2 space-y-3 border-l border-border pl-4" data-historico>
                    {f.historico.map((h, i) => (
                      <li key={i} className="relative">
                        <span aria-hidden className={`absolute -left-[21px] top-1 h-2.5 w-2.5 rounded-full ${i === 0 ? "bg-laranja" : "bg-border"}`} />
                        <p className="text-[13px] font-semibold">{h.etapa}</p>
                        <p className="text-[11.5px] text-muted-foreground">{dataHora(h.entrou)}{ORIGEM[h.origem] ? ` · ${ORIGEM[h.origem]}` : ""}</p>
                        {h.motivo && <p className="mt-0.5 text-[12px] text-muted-foreground">{h.motivo}</p>}
                      </li>
                    ))}
                  </ol>
                )}
              </section>
            </div>
          ) : (
            <dl className="grid grid-cols-[auto,1fr] gap-x-4 gap-y-2 text-[13px]">
              {([
                ["Telefone", c ? telefone(c.telefone) : null],
                ["E-mail", f.dados.email],
                ["Empresa", c?.empresa],
                ["Faturamento", c?.faturamentoMensal ? `R$ ${c.faturamentoMensal.toLocaleString("pt-BR")}/mês` : null],
                ["Segmento", f.dados.segmento],
                ["Loja física", f.dados.lojaFisica],
                ["CNPJ", f.dados.cnpj],
                ["Dor principal", f.dados.dor],
                ["Anúncio", c?.anuncio],
                ["Chegou", c ? dataHora(c.criadoEm) : null],
              ] as Array<[string, string | null | undefined]>).map(([k, v]) => (
                <div key={k} className="contents"><dt className="text-muted-foreground">{k}</dt><dd className="min-w-0 break-words font-medium">{v || "—"}</dd></div>
              ))}
            </dl>
          )}
        </div>
      </aside>
    </div>
  );
}
