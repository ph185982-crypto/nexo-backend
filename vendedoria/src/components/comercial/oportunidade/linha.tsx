"use client";

// Linha do tempo da oportunidade: escrever um feedback e ler, numa lista só, feedbacks, conversa do WhatsApp e etapas.
import { useState } from "react";
import type { ItemLinha, MensagemLinha } from "@/lib/comercial/oportunidades/linha";
import { ROTULO_INTENCAO } from "@/lib/comercial/atividades/intencoes";
import { botaoPrimario } from "@/components/comercial/dialogo";
import { dataHora, enviar, horaDe } from "@/components/comercial/funil-v2/comum";

type Filtro = "tudo" | "feedback" | "conversa";
const FILTROS: ReadonlyArray<readonly [Filtro, string]> = [["tudo", "Tudo"], ["feedback", "Feedbacks"], ["conversa", "Conversa"]];
const ABERTAS = 4;

const diaPorExtenso = (dia: string) => new Date(`${dia}T12:00:00-03:00`).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo", weekday: "long", day: "2-digit", month: "2-digit" });

export function NovoFeedback({ id, onSalvo }: { id: string; onSalvo: () => Promise<void> }) {
  const [texto, setTexto] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const salvar = async (e: React.FormEvent) => {
    e.preventDefault();
    setEnviando(true); setErro(null);
    const r = await enviar(`/api/comercial/oportunidades/${encodeURIComponent(id)}/feedbacks`, { tipo: "NOTA", texto }).catch(() => ({ ok: false, dados: {} as Record<string, unknown> }));
    if (r.ok) { setTexto(""); await onSalvo(); } else setErro(typeof r.dados.erro === "string" ? r.dados.erro : "Não foi possível salvar o feedback.");
    setEnviando(false);
  };
  return (
    <form onSubmit={salvar} className="rounded-2xl border border-input bg-card p-3 focus-within:border-ring" data-novo-feedback>
      <textarea required rows={3} maxLength={5000} value={texto} onChange={(e) => setTexto(e.target.value)} aria-label="Escrever feedback"
        placeholder="Escreva um feedback: o que aconteceu e qual é o próximo passo?" className="block w-full resize-y bg-transparent px-1.5 py-1 text-[15px] leading-relaxed outline-none placeholder:text-muted-foreground" />
      <div className="mt-1 flex items-center justify-between gap-3">
        <p role={erro ? "alert" : undefined} className="text-[12.5px] text-destructive-texto">{erro}</p>
        <button type="submit" disabled={enviando || !texto.trim()} className={botaoPrimario}>{enviando ? "Salvando…" : "Salvar feedback"}</button>
      </div>
    </form>
  );
}

function Mensagens({ mensagens }: { mensagens: MensagemLinha[] }) {
  return (
    <ol className="space-y-3">
      {mensagens.map((m) => (
        <li key={m.id} className="text-[14px] leading-relaxed" data-de={m.deles ? "cliente" : "nos"}>
          <p className="text-[12px] text-muted-foreground"><b className={m.deles ? "text-foreground" : "text-laranja-texto"}>{m.deles ? "Cliente" : "Avanteza"}</b> · {horaDe(m.em)}{m.audio ? " · áudio transcrito" : ""}</p>
          <p className="whitespace-pre-wrap break-words">{m.texto || "—"}</p>
        </li>
      ))}
    </ol>
  );
}

function Conversa({ item, primeira }: { item: Extract<ItemLinha, { tipo: "conversa" }>; primeira: boolean }) {
  const [aberta, setAberta] = useState(false);
  const total = item.mensagens.length;
  const inteira = aberta || total <= ABERTAS || (primeira && total <= 12);
  return (
    <li className="rounded-2xl border border-border bg-card p-4" data-item="conversa">
      <p className="mb-3 text-[13px]"><b>Conversa no WhatsApp</b> <span className="text-muted-foreground">· {diaPorExtenso(item.dia)}</span></p>
      {!inteira && <button type="button" onClick={() => setAberta(true)} className="mb-3 text-[13px] font-semibold underline underline-offset-2">Ver as {total} mensagens deste dia</button>}
      <Mensagens mensagens={inteira ? item.mensagens : item.mensagens.slice(-ABERTAS)} />
    </li>
  );
}

export function LinhaDoTempo({ itens }: { itens: ItemLinha[] }) {
  const [filtro, setFiltro] = useState<Filtro>("tudo");
  const [quantos, setQuantos] = useState(25);
  const visiveis = itens.filter((i) => filtro === "tudo" || i.tipo === filtro);
  const primeiraConversa = visiveis.find((i) => i.tipo === "conversa")?.id;
  return (
    <section aria-label="Feedbacks e conversa">
      <div role="group" aria-label="Mostrar" className="mb-3 flex gap-1">
        {FILTROS.map(([k, r]) => (
          <button key={k} type="button" aria-pressed={filtro === k} onClick={() => setFiltro(k)}
            className={`rounded-full px-3.5 py-2 text-[13px] font-semibold ${filtro === k ? "bg-secondary text-secondary-foreground" : "text-muted-foreground hover:text-foreground"}`}>{r}</button>
        ))}
      </div>
      {visiveis.length === 0 && <p className="py-10 text-center text-[14px] text-muted-foreground">{filtro === "conversa" ? "Nenhuma mensagem ainda." : "Nenhum feedback ainda."}</p>}
      <ol className="space-y-3" data-linha>
        {visiveis.slice(0, quantos).map((i) => i.tipo === "conversa" ? <Conversa key={i.id} item={i} primeira={i.id === primeiraConversa} /> : i.tipo === "evento" ? (
          <li key={i.id} className="flex gap-3 px-4 py-1 text-[13px] text-muted-foreground" data-item="evento">
            <span aria-hidden className="mt-[7px] h-1.5 w-1.5 flex-none rounded-full bg-laranja" />
            <span className="min-w-0"><span className="text-foreground">{i.texto}</span> · {dataHora(i.em)}{i.detalhe && <span className="mt-0.5 block whitespace-pre-wrap break-words">{i.detalhe}</span>}</span>
          </li>
        ) : (
          <li key={i.id} className="rounded-2xl border border-border bg-card p-4" data-item="feedback">
            <p className="mb-1.5 text-[13px]"><b>{i.rotulo}</b> <span className="text-muted-foreground">· {[i.autor, dataHora(i.em)].filter(Boolean).join(" · ")}{i.importante ? " · importante" : ""}</span></p>
            <p className="whitespace-pre-wrap break-words text-[14px] leading-relaxed">{i.texto}</p>
            {i.sinal && <p className="mt-2 text-[12.5px] font-semibold text-muted-foreground">{ROTULO_INTENCAO[i.sinal as keyof typeof ROTULO_INTENCAO] ?? i.sinal}</p>}
          </li>
        ))}
      </ol>
      {visiveis.length > quantos && <button type="button" onClick={() => setQuantos((n) => n + 25)} className="mt-4 w-full rounded-full py-3 text-[13px] font-semibold text-muted-foreground hover:text-foreground">Ver mais antigos</button>}
    </section>
  );
}
