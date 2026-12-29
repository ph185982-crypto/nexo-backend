"use client";
// Topo da conversa. A chave "IA | Você" mostra quem responde e troca com um toque; o nome abre a ficha do cliente.
import { Bot, ChevronLeft, PanelRight, UserRound } from "lucide-react";
import { cn } from "@/lib/utils";
import { iaEscrevendo, nomeDaConversa, quemAtende, telefoneBr, type Conversa } from "@/lib/conversas/tela";
import { Avatar } from "./Avatar";

const SITUACAO: Record<string, string> = { BLOCKED: "Bloqueada", CLOSED: "Fechada" };

export function Cabecalho({ conversa: c, trocando, aoTrocar, aoVoltar, ficha, aoFicha }: {
  conversa: Conversa; trocando: boolean; aoTrocar: (para: "ia" | "voce") => void; aoVoltar: () => void; ficha: boolean; aoFicha: () => void;
}) {
  const quem = quemAtende(c), situacao = SITUACAO[c.lead?.status ?? ""];
  const chave = (para: "ia" | "voce", rotulo: string, titulo: string, Icone: typeof Bot) => (
    <button type="button" aria-pressed={quem === para} aria-label={titulo} title={titulo} disabled={trocando} onClick={() => { if (quem !== para) aoTrocar(para); }}
      className={cn("flex h-10 items-center gap-1.5 rounded-full px-3 text-[13px] font-semibold transition-colors md:h-8",
        quem === para ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground", trocando && "opacity-60")}>
      <Icone className="h-4 w-4" /><span className={quem === para ? "" : "hidden sm:inline"}>{rotulo}</span>
    </button>
  );
  return (
    <header className="flex shrink-0 items-center gap-1 border-b border-border/70 py-2 pl-1 pr-2 md:gap-2 md:pl-4 md:pr-3">
      <button type="button" onClick={aoVoltar} aria-label="Voltar para a lista" className="tap-target grid shrink-0 place-items-center rounded-full press-scale md:hidden"><ChevronLeft className="h-6 w-6" /></button>
      <button type="button" onClick={aoFicha} title="Ver ficha do cliente" className="flex min-h-11 min-w-0 flex-1 items-center gap-3 rounded-xl text-left">
        <Avatar conversa={c} className="h-10 w-10 text-[13px]" />
        <span className="min-w-0">
          <span className="block truncate text-[15px] font-bold leading-tight">{nomeDaConversa(c)}</span>
          <span className="block truncate text-[12.5px] leading-tight text-muted-foreground">
            {iaEscrevendo(c, new Date()) ? "IA escrevendo…" : telefoneBr(c.lead?.phoneNumber ?? c.customerWhatsappBusinessId)}{situacao && ` · ${situacao}`}
          </span>
        </span>
      </button>
      <div role="group" aria-label="Quem atende" className="flex shrink-0 rounded-full bg-muted p-0.5">
        {chave("ia", "IA", "A IA atende", Bot)}
        {chave("voce", "Você", "Você atende", UserRound)}
      </div>
      <button type="button" onClick={aoFicha} aria-pressed={ficha} aria-label="Ficha do cliente" title="Ficha do cliente"
        className={cn("hidden h-10 w-10 shrink-0 place-items-center rounded-full hover:text-foreground md:grid", ficha ? "bg-muted text-foreground" : "text-muted-foreground")}><PanelRight className="h-[18px] w-[18px]" /></button>
    </header>
  );
}
