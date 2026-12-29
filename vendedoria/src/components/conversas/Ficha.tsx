"use client";
// Ficha do cliente ao lado da conversa: o que ajuda a responder. Os dados são os da tela da oportunidade.
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { CalendarClock, Check, Copy, ExternalLink, MailOpen, RefreshCw, Stethoscope, Video, X } from "lucide-react";
import { apiUrl } from "@/lib/api-url";
import { hrefNaZona } from "@/lib/zona-comercial";
import { formatarCnpj } from "@/lib/ai/sdr/julia/cnpj-lead";
import { nomeDaConversa, telefoneBr, type Conversa } from "@/lib/conversas/tela";
import type { VisaoOportunidade } from "@/lib/comercial/oportunidades/visao";
import { Avatar } from "./Avatar";

const quando = (iso: string) => new Date(iso).toLocaleString("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });
const reais = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });

const Dado = ({ nome, children }: { nome: string; children: React.ReactNode }) => (
  <div><dt className="text-[12px] text-muted-foreground">{nome}</dt><dd className="mt-0.5 break-words text-[14px] font-semibold">{children}</dd></div>
);

export function Ficha({ conversa: c, aoFechar, aoRecarregar, aoNaoLida }: { conversa: Conversa; aoFechar: () => void; aoRecarregar: () => void; aoNaoLida?: () => void }) {
  const leadId = c.lead?.id ?? null, caminho = usePathname();
  const [v, setV] = useState<VisaoOportunidade | null>(null);
  const [estado, setEstado] = useState<"carregando" | "pronto" | "erro">("carregando");
  const [copiado, setCopiado] = useState(false);
  const [diag, setDiag] = useState<Record<string, unknown> | "carregando" | null>(null);

  useEffect(() => {
    setV(null); setDiag(null);
    if (!leadId) { setEstado("pronto"); return; }
    const corte = new AbortController();
    setEstado("carregando");
    fetch(apiUrl(`/api/comercial/oportunidades/${leadId}/visao`), { signal: corte.signal })
      .then(async (r) => { if (r.ok) setV(await r.json() as VisaoOportunidade); else if (r.status !== 404) throw new Error(String(r.status)); setEstado("pronto"); })
      .catch(() => { if (!corte.signal.aborted) setEstado("erro"); });
    return () => corte.abort();
  }, [leadId]);
  useEffect(() => { if (!copiado) return; const t = setTimeout(() => setCopiado(false), 1600); return () => clearTimeout(t); }, [copiado]);

  const diagnosticar = async () => {
    setDiag("carregando");
    try {
      const r = await fetch(apiUrl("/api/debug/passagem-diag"), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ conversationId: c.id }) });
      setDiag(r.ok ? await r.json() as Record<string, unknown> : null);
    } catch { setDiag(null); }
  };

  const fone = telefoneBr(c.lead?.phoneNumber ?? c.customerWhatsappBusinessId);
  const etapa = v ? v.situacao === "ganha" ? "Ganho" : v.situacao === "perdida" ? `Perdido${v.motivo ? `: ${v.motivo}` : ""}` : v.etapas.find((e) => e.chave === v.etapa)?.nome ?? null : null;
  const acao = "flex min-h-11 w-full items-center gap-2.5 rounded-lg px-2 text-[13.5px] font-semibold text-muted-foreground hover:bg-muted hover:text-foreground";
  return (
    <div className="flex h-full flex-col overflow-y-auto scrollbar-thin" data-ficha>
      <div className="flex items-center justify-between py-2 pl-5 pr-2"><h2 className="text-[14px] font-bold">Ficha do cliente</h2>
        <button type="button" onClick={aoFechar} aria-label="Fechar ficha" className="tap-target grid place-items-center rounded-full text-muted-foreground hover:text-foreground"><X className="h-5 w-5" /></button></div>

      <div className="flex items-center gap-3 px-5 pb-4">
        <Avatar conversa={c} className="h-12 w-12 text-[15px]" />
        <div className="min-w-0"><p className="truncate text-[15.5px] font-bold">{nomeDaConversa(c)}</p>
          <button type="button" onClick={() => { void navigator.clipboard?.writeText(fone).then(() => setCopiado(true)).catch(() => {}); }} className="flex min-h-8 items-center gap-1.5 text-[13px] text-muted-foreground hover:text-foreground" aria-live="polite">
            {copiado ? <>Copiado<Check className="h-3.5 w-3.5" /></> : <>{fone}<Copy className="h-3.5 w-3.5" /></>}</button></div>
      </div>

      {v?.consultoria && (
        <div className="mx-4 mb-4 rounded-xl bg-muted p-4">
          <p className="flex items-center gap-2 text-[12.5px] text-muted-foreground"><CalendarClock className="h-4 w-4" />Consultoria</p>
          <p className="mt-1 text-[15px] font-bold first-letter:uppercase">{quando(v.consultoria.inicio)}</p>
          {v.consultoria.meet && <a href={v.consultoria.meet} target="_blank" rel="noopener noreferrer" className="mt-2 inline-flex min-h-10 items-center gap-2 text-[13.5px] font-semibold underline underline-offset-4"><Video className="h-4 w-4" />Abrir o Meet</a>}
        </div>
      )}

      {estado === "carregando" ? <div className="space-y-3 px-5" aria-label="Carregando ficha">{[70, 50, 85, 60].map((l) => <div key={l} className="h-9 animate-pulse rounded-lg bg-muted" style={{ width: `${l}%` }} />)}</div>
        : estado === "erro" ? <p className="px-5 text-[13.5px] text-muted-foreground">Não consegui carregar os dados do funil agora.</p>
        : <dl className="space-y-3.5 px-5">
          {etapa && <Dado nome="Etapa no funil">{etapa}</Dado>}
          {v?.acao?.texto && v.situacao === "aberta" && <Dado nome="Próximo passo">{v.acao.texto}</Dado>}
          {c.followUp?.status === "ACTIVE" && <Dado nome={`Follow-up ${c.followUp.step}`}>{quando(c.followUp.nextSendAt)}</Dado>}
          {v?.cliente.segmento && <Dado nome="O que vende">{v.cliente.segmento}</Dado>}
          {v?.cliente.empresa && <Dado nome="Empresa">{v.cliente.empresa}</Dado>}
          {v?.faturamentoMensal != null && <Dado nome="Faturamento por mês">{reais(v.faturamentoMensal)}</Dado>}
          {v?.lojaFisica && <Dado nome="Loja física">{v.lojaFisica}</Dado>}
          {v?.cliente.cnpj && <Dado nome="CNPJ">{formatarCnpj(v.cliente.cnpj)}</Dado>}
          {v?.dor && <Dado nome="Dificuldade">{v.dor}</Dado>}
          {v?.anuncio && <Dado nome="Veio do anúncio">{v.anuncio.url ? <a href={v.anuncio.url} target="_blank" rel="noopener noreferrer" className="underline underline-offset-4">{v.anuncio.nome}</a> : v.anuncio.nome}</Dado>}
          {c.localizacaoRecebida && <Dado nome="Localização">Recebida na conversa</Dado>}
          {v && <Dado nome="Chegou em">{quando(v.chegouEm)}</Dado>}
          {!v && <p className="text-[13.5px] text-muted-foreground">Ainda não há dados do funil para este contato.</p>}
        </dl>}

      <div className="mt-5 px-4">{leadId && <Link href={hrefNaZona(`/comercial/oportunidades/${leadId}`, caminho)} className="flex h-11 items-center justify-center gap-2 rounded-full bg-primary px-4 text-[14px] font-bold text-primary-foreground"><ExternalLink className="h-4 w-4" />Abrir oportunidade</Link>}</div>
      <div className="mt-4 border-t border-border/70 px-3 py-2">
        {aoNaoLida && <button type="button" className={acao} onClick={aoNaoLida}><MailOpen className="h-4 w-4" />Marcar como não lida</button>}
        <button type="button" className={acao} onClick={aoRecarregar}><RefreshCw className="h-4 w-4" />Recarregar conversa</button>
        <button type="button" className={acao} disabled={diag === "carregando"} onClick={() => void diagnosticar()}><Stethoscope className="h-4 w-4" />{diag === "carregando" ? "Verificando…" : "Diagnóstico da passagem"}</button>
        {diag && diag !== "carregando" && <Diagnostico d={diag} />}
      </div>
    </div>
  );
}

function Diagnostico({ d }: { d: Record<string, unknown> }) {
  const faltando = Array.isArray(d.camposFaltando) ? d.camposFaltando as string[] : [];
  return (
    <div className="space-y-1.5 px-2 pb-3 text-[12.5px]">
      <p className="font-bold">{d.dadosCompletos ? "Dados completos: a passagem deveria sair." : "Dados incompletos: a passagem não sai."}</p>
      {faltando.length > 0 && <p>Falta: {faltando.join(", ")}</p>}
      {!!d.passagemJaFeita && <p>A passagem já foi feita antes.</p>}
      {Object.entries((d.camposDetectados ?? {}) as Record<string, string | null>).map(([k, valor]) => <p key={k} className="break-words text-muted-foreground">{k}: <span className="text-foreground">{valor ? valor.slice(0, 50) : "não detectado"}</span></p>)}
      {typeof d.etapa === "string" && d.etapa && <p className="text-muted-foreground">Etapa no banco: <span className="text-foreground">{d.etapa}</span></p>}
    </div>
  );
}
