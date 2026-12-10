"use client";

// Visão "Hoje": o que precisa de você agora. Consultorias do dia, resultado das que já passaram, leads esperando
// resposta, qualificados sem horário, quem entra no grupo de diagnóstico e os parados (encerrar em lote, com
// confirmação mostrando quantos mudam). Nada muda sem o seu clique.

import Link from "next/link";
import { useMemo, useState } from "react";
import { hrefNaZona } from "@/lib/zona-comercial";
import type { ColunaV2 } from "@/lib/crm/funil-v2";
import type { CartaoV2, HojeV2 } from "@/lib/crm/funil-v2-servidor";
import { Dialogo, botaoPrimario, botaoSecundario } from "@/components/comercial/dialogo";
import { SELO, Vazio, enviar, horaDe, iniciais, motivosDoLead, telefone } from "./comum";

const mini = "rounded-full px-3 py-1.5 text-[12px] font-bold";
const miniPrimario = `${mini} bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-50`;
const miniSecundario = `${mini} border border-border text-foreground hover:bg-accent disabled:opacity-50`;
const miniLaranja = `${mini} bg-laranja text-marinho hover:bg-laranja-hover`;

function Linha({ c, onAbrir, children, inicio }: { c: CartaoV2; onAbrir: () => void; children?: React.ReactNode; inicio?: React.ReactNode }) {
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl border border-border bg-card px-3 py-2.5 shadow-suave" data-linha={c.id}>
      {inicio}
      <button type="button" onClick={onAbrir} className="flex min-w-[200px] flex-1 basis-[240px] items-center gap-2.5 text-left">
        <span aria-hidden className="grid h-8 w-8 flex-none place-items-center rounded-full bg-secondary text-[11px] font-bold text-secondary-foreground">{iniciais(c.nome)}</span>
        <span className="min-w-0">
          <span className="block truncate text-[13.5px] font-semibold">{c.nome}<span className="font-normal text-muted-foreground"> · {c.empresa ?? telefone(c.telefone)}</span></span>
          <span className={`mt-0.5 inline-block max-w-full truncate rounded-md px-1.5 py-0.5 text-[11.5px] font-semibold ${SELO[c.acao.tom]}`}>{c.acao.texto}</span>
        </span>
      </button>
      {children && <div className="ml-auto flex flex-wrap items-center gap-1.5">{children}</div>}
    </li>
  );
}

function Secao({ titulo, dica, total, children, id }: { titulo: string; dica: string; total: number; children: React.ReactNode; id: string }) {
  return (
    <section aria-label={titulo} data-secao={id} className="rounded-[22px] border border-border p-4 shadow-suave vidro">
      <header className="mb-3 flex items-baseline justify-between gap-3">
        <div>
          <h2 className="text-[15px] font-extrabold">{titulo}</h2>
          <p className="text-[12px] text-muted-foreground">{dica}</p>
        </div>
        <span className={`grid h-7 min-w-[30px] place-items-center rounded-full px-2 text-[12px] font-bold ${total > 0 ? "bg-primary text-primary-foreground" : "bg-secondary text-secondary-foreground"}`}>{total}</span>
      </header>
      {children}
    </section>
  );
}

const conversa = (c: CartaoV2, rotulo = "Abrir conversa") =>
  c.conversaId ? <Link className={miniSecundario} href={hrefNaZona(`/crm/conversations?id=${c.conversaId}`)}>{rotulo}</Link> : null;

/** Motivo usado ao encerrar parados: "Parou de responder" (Qualificação) ou "Sem resposta" (Novos). */
const MOTIVO_PARADO: Partial<Record<string, string>> = { qualificacao: "Parou de responder", leads: "Sem resposta" };

export function Hoje({ hoje, onAbrir, onMover, onPerder, onRecarregar }: {
  hoje: HojeV2;
  onAbrir: (c: CartaoV2) => void;
  onMover: (c: CartaoV2, para: ColunaV2) => void;
  onPerder: (c: CartaoV2, sugerido?: string) => void;
  onRecarregar: () => Promise<void> | void;
}) {
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [confirmar, setConfirmar] = useState(false);
  const [rodando, setRodando] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const [grupoFeito, setGrupoFeito] = useState<Set<string>>(new Set());

  const selecionados = useMemo(() => hoje.parados.filter((c) => sel.has(c.id)), [hoje.parados, sel]);
  const porEtapa = useMemo(() => {
    const m = new Map<string, CartaoV2[]>();
    for (const c of selecionados) m.set(c.etapa, [...(m.get(c.etapa) ?? []), c]);
    return m;
  }, [selecionados]);
  const todos = hoje.parados.length > 0 && sel.size === hoje.parados.length;

  const jaNoGrupo = async (c: CartaoV2) => {
    const r = await enviar("/api/comercial/funil/grupo", { leadId: c.id, noGrupo: true });
    if (r.ok) setGrupoFeito((s) => new Set(s).add(c.id));
    else setAviso("Não foi possível marcar o grupo.");
  };

  const encerrar = async () => {
    setRodando(true);
    let movidos = 0;
    const falhas: string[] = [];
    for (const [etapa, lista] of porEtapa) {
      const nome = MOTIVO_PARADO[etapa];
      const motivos = await motivosDoLead(lista[0].id);
      const motivo = motivos.find((m) => m.nome === nome) ?? null;
      if (!motivo) { falhas.push(`${lista.length} sem o motivo "${nome}" cadastrado`); continue; }
      const r = await enviar("/api/comercial/funil/lote", { leadIds: lista.map((c) => c.id), para: "perdido", motivoId: motivo.id, motivoDetalhe: "Encerrado na visão Hoje (parado)" });
      if (!r.ok) { falhas.push(String(r.dados.erro ?? "erro")); continue; }
      movidos += Number(r.dados.movidos ?? 0);
      const f = (r.dados.falhas as unknown[] | undefined)?.length ?? 0;
      if (f) falhas.push(`${f} não moveram`);
    }
    setRodando(false);
    setConfirmar(false);
    setSel(new Set());
    setAviso(`${movidos} encerrado${movidos === 1 ? "" : "s"} como perdido${falhas.length ? ` · ${falhas.join(" · ")}` : ""}.`);
    await onRecarregar();
  };

  const grupo = hoje.grupoDiagnostico.filter((c) => !grupoFeito.has(c.id));

  return (
    <div className="grid min-h-0 flex-1 auto-rows-max gap-3 overflow-y-auto pb-4 lg:grid-cols-2" data-hoje>
      {aviso && <p role="status" className="rounded-xl border border-border bg-card px-4 py-2.5 text-[13px] lg:col-span-2">{aviso}</p>}

      <Secao id="consultorias" titulo="Consultorias de hoje" dica="Entre no Meet na hora. Depois, registre o resultado." total={hoje.consultoriasHoje.length}>
        {hoje.consultoriasHoje.length === 0 ? <Vazio>Nenhuma consultoria marcada para hoje.</Vazio> : (
          <ul className="space-y-2">
            {hoje.consultoriasHoje.map((c) => (
              <Linha key={c.id} c={c} onAbrir={() => onAbrir(c)} inicio={<span className="w-12 text-center text-[15px] font-extrabold tabular-nums">{c.reuniaoEm ? horaDe(c.reuniaoEm) : "—"}</span>}>
                {c.meet && <a className={miniLaranja} href={c.meet} target="_blank" rel="noreferrer">Entrar no Meet</a>}
                {conversa(c, "Conversa")}
              </Linha>
            ))}
          </ul>
        )}
      </Secao>

      <Secao id="resultado" titulo="Resultado da consultoria" dica="Já passou da hora. Aconteceu? Vira Proposta. Não veio? Perdido com o motivo." total={hoje.resultadoPendente.length}>
        {hoje.resultadoPendente.length === 0 ? <Vazio>Tudo registrado.</Vazio> : (
          <ul className="space-y-2">
            {hoje.resultadoPendente.map((c) => (
              <Linha key={c.id} c={c} onAbrir={() => onAbrir(c)}>
                <button type="button" className={miniPrimario} onClick={() => onMover(c, "proposta")}>Aconteceu → Proposta</button>
                <button type="button" className={miniSecundario} onClick={() => onPerder(c, "Não compareceu")}>Não compareceu</button>
              </Linha>
            ))}
          </ul>
        )}
      </Secao>

      <Secao id="sem-resposta" titulo="Esperando resposta" dica="O lead escreveu e ninguém respondeu. Lead quente esfria rápido." total={hoje.semResposta.length}>
        {hoje.semResposta.length === 0 ? <Vazio>Ninguém esperando.</Vazio> : (
          <ul className="space-y-2">{hoje.semResposta.map((c) => <Linha key={c.id} c={c} onAbrir={() => onAbrir(c)}>{conversa(c, "Responder")}</Linha>)}</ul>
        )}
      </Secao>

      <Secao id="qualificados" titulo="Qualificados sem horário" dica="Passaram no perfil e ainda não marcaram. Ofereça dois horários." total={hoje.qualificadosSemHorario.length}>
        {hoje.qualificadosSemHorario.length === 0 ? <Vazio>Nenhum qualificado esperando horário.</Vazio> : (
          <ul className="space-y-2">{hoje.qualificadosSemHorario.map((c) => <Linha key={c.id} c={c} onAbrir={() => onAbrir(c)}>{conversa(c)}</Linha>)}</ul>
        )}
      </Secao>

      <Secao id="grupo" titulo="Adicionar ao grupo de diagnóstico" dica="Fizeram a consultoria nos últimos 14 dias e ainda não estão no grupo." total={grupo.length}>
        {grupo.length === 0 ? <Vazio>Ninguém para adicionar.</Vazio> : (
          <ul className="space-y-2">
            {grupo.map((c) => (
              <Linha key={c.id} c={c} onAbrir={() => onAbrir(c)}>
                <button type="button" className={miniSecundario} onClick={() => void jaNoGrupo(c)}>Já adicionei</button>
              </Linha>
            ))}
          </ul>
        )}
      </Secao>

      <Secao id="parados" titulo="Parados há mais de 7 dias" dica="Em Novos ou Qualificação sem andar. Chame de novo pela conversa ou encerre." total={hoje.totalParados}>
        {hoje.parados.length === 0 ? <Vazio>Nenhum parado.</Vazio> : (
          <>
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <label className="flex items-center gap-2 text-[12.5px] font-semibold">
                <input type="checkbox" checked={todos} onChange={() => setSel(todos ? new Set() : new Set(hoje.parados.map((c) => c.id)))} className="h-4 w-4 accent-[hsl(var(--primary))]" data-todos />
                Selecionar todos ({hoje.parados.length}{hoje.totalParados > hoje.parados.length ? ` de ${hoje.totalParados}` : ""})
              </label>
              <button type="button" className={`${miniPrimario} ml-auto`} disabled={sel.size === 0} onClick={() => setConfirmar(true)} data-encerrar>
                Encerrar {sel.size || ""} como perdido
              </button>
            </div>
            <ul className="max-h-[420px] space-y-2 overflow-y-auto pr-1">
              {hoje.parados.map((c) => (
                <Linha key={c.id} c={c} onAbrir={() => onAbrir(c)}
                  inicio={<input type="checkbox" aria-label={`Selecionar ${c.nome}`} checked={sel.has(c.id)} onChange={() => setSel((s) => { const n = new Set(s); if (n.has(c.id)) n.delete(c.id); else n.add(c.id); return n; })} className="h-4 w-4 accent-[hsl(var(--primary))]" />}>
                  {conversa(c, "Chamar de novo")}
                </Linha>
              ))}
            </ul>
          </>
        )}
      </Secao>

      {confirmar && (
        <Dialogo titulo="Encerrar parados?" onFechar={() => !rodando && setConfirmar(false)}>
          <p className="mb-3 text-[13px]">Vão para <strong>Perdido</strong> (dá para mover de volta depois pelo painel do lead):</p>
          <ul className="mb-4 space-y-1 text-[13px]" data-resumo-lote>
            {[...porEtapa].map(([etapa, l]) => (
              <li key={etapa}><strong>{l.length}</strong> de {etapa === "leads" ? "Novos" : "Qualificação"}, motivo “{MOTIVO_PARADO[etapa]}”</li>
            ))}
          </ul>
          <p className="mb-5 text-[12px] text-muted-foreground">Nenhuma mensagem é enviada ao lead.</p>
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" className={botaoSecundario} disabled={rodando} onClick={() => setConfirmar(false)}>Cancelar</button>
            <button type="button" className={botaoPrimario} disabled={rodando} onClick={() => void encerrar()} data-confirmar-lote>{rodando ? "Encerrando…" : `Encerrar ${selecionados.length}`}</button>
          </div>
        </Dialogo>
      )}
    </div>
  );
}
