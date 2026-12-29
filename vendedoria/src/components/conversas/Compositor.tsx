"use client";
// Onde se escreve. Dá para escrever sempre: se a IA estiver atendendo, enviar passa a conversa para a pessoa antes.
import { useEffect, useRef, useState } from "react";
import { ArrowUp, ImagePlus, Loader2, Smile } from "lucide-react";
import { cn } from "@/lib/utils";
import { Gravador } from "./Gravador";

const EMOJIS = ["😀","😂","😊","😍","🤩","😎","🤔","😮","😢","🥹","😆","🤣","😅","🫡","😇","😜","😏","👍","👎","👏","🙌","🤝","👊","✌️","🤞","👋","🙏","💪","🫶","❤️","🧡","💛","💚","💙","🖤","🔥","⭐","🎉","🎯","✅","📱","📷","📦","🚚","🏠","📞","💬","📋","💰","📝","🚀","⏰"];

export function Compositor({ conversaId, texto, aoEscrever, aoEnviar, enviando, aoArquivo, subindo, antesDeEnviar, aoEnviarAudio, comIa, foraDaJanela }: {
  conversaId: string; texto: string; aoEscrever: (t: string) => void; aoEnviar: () => void; enviando: boolean;
  aoArquivo: (f: File) => void; subindo: boolean; antesDeEnviar: () => Promise<void>; aoEnviarAudio: () => void | Promise<void>; comIa: boolean; foraDaJanela: boolean;
}) {
  const [emojis, setEmojis] = useState(false);
  const [gravando, setGravando] = useState(false);
  const campo = useRef<HTMLTextAreaElement>(null), arquivo = useRef<HTMLInputElement>(null), painel = useRef<HTMLDivElement>(null);

  useEffect(() => { // cresce com o texto, até 6 linhas
    const el = campo.current; if (!el) return;
    el.style.height = "auto"; el.style.height = `${Math.min(el.scrollHeight, 144)}px`;
  }, [texto, gravando, conversaId]);
  useEffect(() => {
    if (!emojis) return;
    const fora = (e: MouseEvent) => { if (!painel.current?.contains(e.target as Node)) setEmojis(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setEmojis(false); };
    document.addEventListener("mousedown", fora); document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", fora); document.removeEventListener("keydown", esc); };
  }, [emojis]);

  const aviso = foraDaJanela ? "O cliente não escreve há mais de 24 h. O WhatsApp só entrega quando ele responder." : comIa ? "A IA está atendendo. Se você enviar algo, ela para nesta conversa." : null;
  const icone = "grid h-10 w-10 shrink-0 place-items-center rounded-full text-muted-foreground transition-colors hover:text-foreground press-scale disabled:opacity-40";
  return (
    <div className="shrink-0 px-2 pb-2 pt-1 safe-area-bottom md:px-5 md:pb-4">
      <div className="relative mx-auto max-w-[780px]">
        {aviso && <p className="px-3 pb-1.5 text-[12.5px] text-muted-foreground">{aviso}</p>}
        {emojis && (
          <div ref={painel} className="absolute bottom-full left-0 z-50 mb-2 grid max-h-56 grid-cols-8 overflow-y-auto rounded-2xl border border-border p-2 vidro-forte">
            {EMOJIS.map((e) => <button key={e} type="button" onClick={() => { aoEscrever(texto + e); setEmojis(false); campo.current?.focus(); }} className="grid h-10 w-10 place-items-center rounded-lg text-xl hover:bg-muted">{e}</button>)}
          </div>
        )}
        <div className="flex items-end rounded-[26px] border border-border bg-popover p-1.5 shadow-suave transition-shadow focus-within:border-ring">
          {!gravando && <>
            <button type="button" aria-label="Emojis" title="Emojis" onMouseDown={(e) => e.stopPropagation()} onClick={() => setEmojis((v) => !v)} className={icone}><Smile className="h-5 w-5" /></button>
            <button type="button" aria-label="Enviar foto ou vídeo" title="Foto ou vídeo" disabled={subindo} onClick={() => arquivo.current?.click()} className={icone}>{subindo ? <Loader2 className="h-5 w-5 animate-spin" /> : <ImagePlus className="h-5 w-5" />}</button>
            <input ref={arquivo} type="file" accept="image/*,video/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) aoArquivo(f); }} />
            <textarea ref={campo} rows={1} value={texto} onChange={(e) => aoEscrever(e.target.value)} placeholder="Escreva uma mensagem" aria-label="Mensagem"
              title="Enter envia. Shift+Enter pula linha."
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); aoEnviar(); } }}
              className="max-h-36 min-h-10 min-w-0 flex-1 resize-none bg-transparent px-1.5 py-2.5 text-[14.5px] leading-5 outline-none placeholder:text-muted-foreground" style={{ outline: "none" }} />
          </>}
          {(gravando || !texto.trim()) && !enviando ? (
            <Gravador key={conversaId} conversationId={conversaId} antesDeEnviar={antesDeEnviar} aoMudar={setGravando} aoEnviar={aoEnviarAudio} />
          ) : (
            <button type="button" aria-label="Enviar mensagem" title="Enviar" onClick={aoEnviar} disabled={enviando}
              className={cn("grid h-10 w-10 shrink-0 place-items-center rounded-full bg-laranja text-marinho press-scale hover:bg-laranja-hover")}>
              {enviando ? <Loader2 className="h-[18px] w-[18px] animate-spin" /> : <ArrowUp className="h-5 w-5" strokeWidth={2.5} />}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
