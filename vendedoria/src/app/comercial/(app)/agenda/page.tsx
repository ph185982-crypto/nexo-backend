"use client";

import { useCallback, useEffect, useState } from "react";
import { botaoPrimario, botaoSecundario, campo, Dialogo } from "@/components/comercial/dialogo";
import { localParaIso } from "@/lib/comercial/formatar-atividades";
import { apiUrl } from "@/lib/api-url";
import { hrefNaZona } from "@/lib/zona-comercial";

// Calendário único do Comercial (etapa 5): compromissos do Comercial e, ligado por padrão, as reuniões que o Vendedor IA
// (SDR) marcou com os leads. A tela antiga do SDR (/crm/calendar: Google Agenda, horários e KPIs) continua por um link.

interface Comp { id: string; assunto: string; tipo: string; inicio: string; fim: string; local: string | null; status: string; contato: { nome: string } | null; oportunidade: { nome: string } | null }

const inicioDaSemana = (d: Date) => { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); x.setDate(x.getDate() - x.getDay()); return x; };
const hora = (iso: string) => new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });

export default function CalendarioPage() {
  const [base, setBase] = useState(() => inicioDaSemana(new Date()));
  const [itens, setItens] = useState<Comp[] | null>(null);
  const [escopo, setEscopo] = useState<"eu" | "todos">("eu");
  const [sdr, setSdr] = useState(true);
  const [novo, setNovo] = useState(false);
  const [aberto, setAberto] = useState<Comp | null>(null);

  const carregar = useCallback(async () => {
    const fim = new Date(base); fim.setDate(fim.getDate() + 7);
    const r = await fetch(apiUrl(`/api/comercial/compromissos?de=${base.toISOString()}&ate=${fim.toISOString()}&responsavel=${escopo}${sdr ? "&sdr=1" : ""}`));
    if (r.ok) setItens((await r.json()).compromissos);
  }, [base, escopo, sdr]);
  useEffect(() => { setItens(null); void carregar(); }, [carregar]);

  const dias = Array.from({ length: 7 }, (_, i) => { const d = new Date(base); d.setDate(d.getDate() + i); return d; });
  const hoje = new Date().toDateString();
  const mover = (n: number) => setBase((b) => { const d = new Date(b); d.setDate(d.getDate() + n * 7); return d; });
  const titulo = `${dias[0].toLocaleDateString("pt-BR", { day: "2-digit", month: "short" })} – ${dias[6].toLocaleDateString("pt-BR", { day: "2-digit", month: "short", year: "numeric" })}`;

  return (
    <div className="flex h-full flex-col">
      <header className="flex flex-wrap items-center gap-3.5 px-6 py-3.5">
        <button onClick={() => setNovo(true)} aria-label="Novo compromisso" className="grid h-[34px] w-[34px] place-items-center rounded-md bg-primary text-[20px] font-bold leading-none text-primary-foreground">+</button>
        <h1 className="text-[20px] font-extrabold leading-none tracking-tight">Calendário</h1>
        <div className="flex items-center gap-2 text-[14px] font-semibold">
          <button onClick={() => mover(-1)} aria-label="Semana anterior" className="rounded-md border border-border bg-card px-2.5 py-1">‹</button>
          <button onClick={() => setBase(inicioDaSemana(new Date()))} className="rounded-md border border-border bg-card px-3 py-1">Hoje</button>
          <button onClick={() => mover(1)} aria-label="Próxima semana" className="rounded-md border border-border bg-card px-2.5 py-1">›</button>
          <span className="ml-2 text-muted-foreground">{titulo}</span>
        </div>
        <label className="ml-auto flex items-center gap-2 text-[12px] font-semibold text-muted-foreground">
          <input type="checkbox" checked={sdr} onChange={(e) => setSdr(e.target.checked)} className="h-4 w-4 accent-[hsl(var(--primary))]" />
          Reuniões marcadas pelo SDR
        </label>
        <a href={hrefNaZona("/crm/calendar")} className="text-[12px] font-semibold text-foreground underline underline-offset-2">Google Agenda e horários do SDR</a>
        <div className="flex overflow-hidden rounded-full border border-border bg-card text-[12px] font-semibold">
          {(["eu", "todos"] as const).map((e) => <button key={e} onClick={() => setEscopo(e)} aria-pressed={escopo === e} className={`px-4 py-1.5 ${escopo === e ? "bg-primary text-primary-foreground" : "text-muted-foreground"}`}>{e === "eu" ? "Meus" : "Todos"}</button>)}
        </div>
      </header>
      <div className="mx-6 grid flex-1 grid-cols-7 gap-2 overflow-auto pb-6">
        {dias.map((d) => {
          const doDia = itens?.filter((c) => new Date(c.inicio).toDateString() === d.toDateString()) ?? [];
          return (
            <section key={d.toISOString()} aria-label={d.toLocaleDateString("pt-BR", { weekday: "long", day: "numeric" })} className={`min-w-[130px] rounded-md border bg-card p-2 ${d.toDateString() === hoje ? "border-primary" : "border-border"}`}>
              <h3 className={`mb-2 px-1 text-[12px] font-bold ${d.toDateString() === hoje ? "text-foreground" : ""}`}>{d.toLocaleDateString("pt-BR", { weekday: "short", day: "2-digit" })}</h3>
              {itens === null && <p className="px-1 text-[12px] text-muted-foreground">…</p>}
              {doDia.map((c) => (
                <button key={c.id} onClick={() => setAberto(c)} className={`mb-1.5 block w-full rounded-md bg-secondary px-2 py-1.5 text-left ${c.status === "REALIZADO" ? "opacity-60" : ""}`}>
                  <span className="block text-[12px] font-bold text-foreground">{hora(c.inicio)}–{hora(c.fim)}</span>
                  <span className={`block text-[12px] font-semibold leading-tight ${c.status === "REALIZADO" ? "line-through" : ""}`}>{c.assunto}</span>
                  {(c.contato || c.oportunidade)
                    ? <span className="block truncate text-[12px] text-muted-foreground">{c.oportunidade?.nome ?? c.contato?.nome}</span>
                    : <span className="block truncate text-[12px] text-muted-foreground">Marcada pelo SDR</span>}
                </button>
              ))}
            </section>
          );
        })}
      </div>
      {novo && <NovoCompromisso dia={base} onFechar={() => setNovo(false)} onCriado={() => { setNovo(false); void carregar(); }} />}
      {aberto && <DetalheCompromisso c={aberto} onFechar={() => setAberto(null)} onMudou={() => { setAberto(null); void carregar(); }} />}
    </div>
  );
}

function NovoCompromisso({ dia, onFechar, onCriado }: { dia: Date; onFechar: () => void; onCriado: () => void }) {
  const pad = (n: number) => String(n).padStart(2, "0");
  const padrao = (h: number) => `${dia.getFullYear()}-${pad(dia.getMonth() + 1)}-${pad(dia.getDate())}T${pad(h)}:00`;
  const [assunto, setAssunto] = useState(""); const [tipo, setTipo] = useState("REUNIAO");
  const [inicio, setInicio] = useState(padrao(9)); const [fim, setFim] = useState(padrao(10));
  const [local, setLocal] = useState(""); const [participantes, setParticipantes] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const salvar = async (e: React.FormEvent) => {
    e.preventDefault(); setErro(null);
    const r = await fetch(apiUrl("/api/comercial/compromissos"), { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ assunto, tipo, inicio: localParaIso(inicio), fim: localParaIso(fim), local, participantes: participantes.split(/[\s,;]+/).filter(Boolean) }) });
    if (r.ok) onCriado(); else setErro(((await r.json().catch(() => null)) as { erro?: string } | null)?.erro ?? "Não foi possível criar");
  };
  return (
    <Dialogo titulo="Novo compromisso" onFechar={onFechar}>
      <form onSubmit={salvar} className="space-y-3">
        <label className="block"><span className="mb-1 block text-[12px] font-semibold text-muted-foreground">Assunto</span><input required maxLength={200} value={assunto} onChange={(e) => setAssunto(e.target.value)} className={campo} /></label>
        <div className="grid grid-cols-2 gap-3">
          <label className="block"><span className="mb-1 block text-[12px] font-semibold text-muted-foreground">Início</span><input type="datetime-local" required value={inicio} onChange={(e) => setInicio(e.target.value)} className={campo} /></label>
          <label className="block"><span className="mb-1 block text-[12px] font-semibold text-muted-foreground">Fim</span><input type="datetime-local" required value={fim} onChange={(e) => setFim(e.target.value)} className={campo} /></label>
          <label className="block"><span className="mb-1 block text-[12px] font-semibold text-muted-foreground">Tipo</span>
            <select value={tipo} onChange={(e) => setTipo(e.target.value)} className={campo}>{["REUNIAO", "LIGACAO", "VISITA", "OUTRO"].map((t) => <option key={t} value={t}>{{ REUNIAO: "Reunião", LIGACAO: "Ligação", VISITA: "Visita", OUTRO: "Outro" }[t]}</option>)}</select></label>
          <label className="block"><span className="mb-1 block text-[12px] font-semibold text-muted-foreground">Local</span><input maxLength={200} value={local} onChange={(e) => setLocal(e.target.value)} className={campo} /></label>
        </div>
        <label className="block"><span className="mb-1 block text-[12px] font-semibold text-muted-foreground">Participantes (e-mails)</span><input value={participantes} onChange={(e) => setParticipantes(e.target.value)} className={campo} placeholder="a@empresa.com, b@empresa.com" /></label>
        {erro && <p role="alert" className="text-[14px] font-semibold text-destructive">{erro}</p>}
        <div className="flex justify-end gap-2 pt-1"><button type="button" className={botaoSecundario} onClick={onFechar}>Cancelar</button><button type="submit" className={botaoPrimario} disabled={!assunto.trim()}>Criar</button></div>
      </form>
    </Dialogo>
  );
}

function DetalheCompromisso({ c, onFechar, onMudou }: { c: Comp; onFechar: () => void; onMudou: () => void }) {
  const marcar = async (status: string) => { await fetch(apiUrl(`/api/comercial/compromissos/${c.id}`), { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ status }) }); onMudou(); };
  return (
    <Dialogo titulo={c.assunto} onFechar={onFechar}>
      <p className="mb-1 text-[14px]">{new Date(c.inicio).toLocaleDateString("pt-BR", { weekday: "long", day: "2-digit", month: "long" })}, {hora(c.inicio)}–{hora(c.fim)}</p>
      {c.local && <p className="text-[14px] text-muted-foreground">{c.local}</p>}
      {(c.oportunidade || c.contato) && <p className="text-[14px] font-semibold text-foreground">{c.oportunidade?.nome ?? c.contato?.nome}</p>}
      <div className="mt-5 flex flex-wrap justify-end gap-2">
        <button className={botaoSecundario} onClick={() => marcar("CANCELADO")}>Cancelar compromisso</button>
        {c.status !== "REALIZADO" && <button className={botaoPrimario} onClick={() => marcar("REALIZADO")}>Marcar como realizado</button>}
      </div>
    </Dialogo>
  );
}
