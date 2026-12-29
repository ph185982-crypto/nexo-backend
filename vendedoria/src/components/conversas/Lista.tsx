"use client";
// Lista de conversas: nome, hora e a última mensagem. O ponto laranja é a única marca forte: cliente esperando você.
import { Check, ListFilter, Loader2, MessageCircle, Search, X } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { FILTROS_DO_MENU, FILTROS_PRINCIPAIS, esperandoVoce, iaEscrevendo, nomeDaConversa, previa, quandoLista, type Conversa } from "@/lib/conversas/tela";
import { Avatar } from "./Avatar";

export function Lista({ conversas, selecionada, aoAbrir, busca, aoBuscar, filtro, aoFiltrar, esperando, carregando, temMais, aoCarregarMais, topo }: {
  conversas: Conversa[]; selecionada: string | null; aoAbrir: (c: Conversa) => void;
  busca: string; aoBuscar: (v: string) => void; filtro: string; aoFiltrar: (v: string) => void;
  esperando: number; carregando: boolean; temMais: boolean; aoCarregarMais: () => void; topo?: React.ReactNode;
}) {
  const agora = new Date();
  const doMenu = FILTROS_DO_MENU.find(([v]) => v === filtro);
  return (
    <>
      <div className="px-4 pt-4 pb-2 space-y-3">
        <div className="flex items-center gap-2">
          <h1 className="flex-1 text-[20px] font-bold tracking-tight">Conversas</h1>
          {carregando && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" aria-label="Carregando" />}
        </div>
        {topo}
        <div className="flex items-center gap-2">
          <label className="flex h-10 min-w-0 flex-1 items-center gap-2 rounded-lg bg-muted px-3 focus-within:ring-2 focus-within:ring-ring">
            <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
            <input value={busca} onChange={(e) => aoBuscar(e.target.value)} placeholder="Buscar nome ou telefone" aria-label="Buscar nome ou telefone"
              className="h-full min-w-0 flex-1 bg-transparent text-[14px] outline-none placeholder:text-muted-foreground" />
            {busca && <button type="button" aria-label="Limpar busca" onClick={() => aoBuscar("")} className="-mr-2 grid h-10 w-9 shrink-0 place-items-center text-muted-foreground"><X className="h-4 w-4" /></button>}
          </label>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button" aria-label="Mais filtros" title="Mais filtros"
                className={cn("grid h-10 w-10 shrink-0 place-items-center rounded-lg press-scale", doMenu ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground hover:text-foreground")}>
                <ListFilter className="h-[18px] w-[18px]" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {FILTROS_DO_MENU.map(([v, rotulo]) => (
                <DropdownMenuItem key={v} onClick={() => aoFiltrar(filtro === v ? "all" : v)} className="min-h-10">
                  <span className="flex-1">{rotulo}</span>{filtro === v && <Check className="ml-3 h-4 w-4" />}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        <div className="-mx-4 flex gap-1 overflow-x-auto px-4 scrollbar-hide">
          {doMenu ? (
            <button type="button" onClick={() => aoFiltrar("all")} className="flex h-10 shrink-0 items-center gap-1.5 rounded-full bg-muted px-3.5 text-[13px] font-semibold md:h-8">
              {doMenu[1]}<X className="h-3.5 w-3.5" />
            </button>
          ) : FILTROS_PRINCIPAIS.map(([v, rotulo]) => (
            <button key={v} type="button" onClick={() => aoFiltrar(v)} aria-pressed={filtro === v}
              className={cn("flex h-10 shrink-0 items-center gap-1.5 rounded-full px-3 text-[13px] font-semibold transition-colors md:h-8",
                filtro === v ? "bg-muted text-foreground" : "text-muted-foreground hover:text-foreground")}>
              {rotulo}
              {v === "esperando" && esperando > 0 && <span className="grid h-5 min-w-5 place-items-center rounded-full bg-laranja px-1.5 text-[11px] font-bold tabular-nums text-marinho">{esperando}</span>}
            </button>
          ))}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-2 pb-3 momentum-scroll scrollbar-thin">
        {!conversas.length && !carregando && (
          <div className="flex flex-col items-center gap-2 px-6 py-16 text-center text-muted-foreground">
            <MessageCircle className="h-8 w-8 opacity-30" />
            <p className="text-sm">{filtro === "esperando" ? "Ninguém esperando você. Tudo em dia." : busca ? "Nada encontrado." : "Nenhuma conversa aqui."}</p>
          </div>
        )}
        {conversas.map((c) => {
          const ultima = c.messages[0], espera = esperandoVoce(c, agora), escrevendo = iaEscrevendo(c, agora), aberta = c.id === selecionada;
          return (
            <button key={c.id} type="button" onClick={() => aoAbrir(c)} aria-current={aberta || undefined}
              className={cn("flex w-full items-center gap-3 rounded-xl px-2.5 py-2.5 text-left transition-colors", aberta ? "bg-muted" : "hover:bg-muted/50")}>
              <Avatar conversa={c} className="h-11 w-11 text-[14px]" />
              <span className="min-w-0 flex-1">
                <span className="flex items-baseline gap-2">
                  <span className={cn("min-w-0 flex-1 truncate text-[14.5px]", espera ? "font-bold" : "font-semibold")}>{nomeDaConversa(c)}</span>
                  <span className={cn("shrink-0 text-[12px] tabular-nums", espera ? "font-semibold text-laranja-texto" : "text-muted-foreground")}>{quandoLista(c.lastMessageAt, agora)}</span>
                </span>
                <span className="mt-0.5 flex items-center gap-1.5">
                  {escrevendo ? <span className="flex-1 truncate text-[13px] italic text-muted-foreground">IA escrevendo…</span> : <>
                    {ultima?.role === "ASSISTANT" && <Check className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-label="Enviada por nós" />}
                    <span className={cn("min-w-0 flex-1 truncate text-[13px]", espera ? "text-foreground" : "text-muted-foreground")}>{previa(ultima)}</span>
                  </>}
                  {espera && <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-laranja" role="img" aria-label="Esperando você" />}
                </span>
              </span>
            </button>
          );
        })}
        {temMais && <button type="button" onClick={aoCarregarMais} className="h-11 w-full rounded-xl text-[13px] font-semibold text-muted-foreground hover:text-foreground">Carregar mais</button>}
      </div>
    </>
  );
}
