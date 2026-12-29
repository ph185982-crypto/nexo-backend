"use client";
// Áudio do cliente. Baixa o arquivo inteiro antes de tocar (o Safari exige) e, se o aparelho não abre o formato do
// WhatsApp (ogg/opus), pede a versão em WAV. Mostra o motivo quando não dá, em vez de um botão que não faz nada.
import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2, Pause, Play } from "lucide-react";

const PREFIXO = /^\[Áudio transcrito\]:\s*/;
/** O que a pessoa falou, quando a transcrição saiu. */
export const textoDoAudio = (conteudo: string): string | null => (PREFIXO.test(conteudo) ? conteudo.replace(PREFIXO, "").trim() || null : null);

const fmt = (s: number) => `${Math.floor(s / 60)}:${Math.floor(s % 60).toString().padStart(2, "0")}`;

export function AudioPlayer({ url, texto }: { url: string; texto?: string | null }) {
  const audio = useRef<HTMLAudioElement>(null);
  const caixa = useRef<HTMLDivElement>(null);
  const baixando = useRef<Promise<string | null> | null>(null);
  const objeto = useRef<string | null>(null);
  const emWav = useRef(false);
  const querTocar = useRef(false);
  const [estado, setEstado] = useState<"parado" | "carregando" | "tocando">("parado");
  const [erro, setErro] = useState<string | null>(null);
  const [progresso, setProgresso] = useState(0);
  const [duracao, setDuracao] = useState(0);
  const externo = /^https?:/.test(url);

  const baixar = useCallback((wav: boolean): Promise<string | null> => {
    emWav.current = wav;
    baixando.current = (async () => {
      // arquivo hospedado fora (enviado por nós): toca direto do endereço
      if (externo) { objeto.current = url; if (audio.current) audio.current.src = url; return url; }
      try {
        const r = await fetch(wav ? `${url}?formato=wav` : url);
        if (!r.ok) { setErro(r.status === 401 ? "Entre de novo para ouvir" : r.status === 410 ? "O WhatsApp já apagou este áudio" : "Não consegui baixar o áudio"); return null; }
        const o = URL.createObjectURL(await r.blob());
        if (objeto.current) URL.revokeObjectURL(objeto.current);
        objeto.current = o;
        if (audio.current) { audio.current.src = o; audio.current.load(); }
        setErro(null);
        return o;
      } catch {
        setErro("Sem conexão para baixar o áudio");
        return null;
      }
    })();
    return baixando.current;
  }, [url, externo]);

  const primeira = useCallback(() => baixando.current ?? baixar(!externo && !audio.current?.canPlayType("audio/ogg; codecs=opus")), [baixar, externo]);

  // Já deixa pronto quando o áudio aparece na tela: no iPhone o som só sai se o play vier direto do toque.
  useEffect(() => {
    if (!caixa.current) return;
    const o = new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting)) { o.disconnect(); void primeira(); } });
    o.observe(caixa.current);
    return () => o.disconnect();
  }, [primeira]);
  useEffect(() => () => { if (objeto.current) URL.revokeObjectURL(objeto.current); }, []);

  const tocar = async () => {
    const a = audio.current;
    if (!a) return;
    try { await a.play(); setEstado("tocando"); } catch (e) {
      // formato recusado: quem resolve é o onError (WAV). Bloqueio do navegador: o arquivo está pronto, o próximo toque sai na hora
      if ((e as Error).name === "NotAllowedError") { querTocar.current = false; setEstado("parado"); }
    }
  };
  const alternar = async () => {
    const a = audio.current;
    if (!a) return;
    if (estado === "tocando") { querTocar.current = false; a.pause(); setEstado("parado"); return; }
    querTocar.current = true;
    if (erro) { baixando.current = null; setErro(null); }
    if (objeto.current && !erro) return tocar();
    setEstado("carregando");
    if (await primeira()) await tocar(); else setEstado("parado");
  };
  const falhou = async () => {
    if (!objeto.current) return;
    if (emWav.current || externo) { setErro("Este aparelho não conseguiu tocar o áudio"); setEstado("parado"); return; }
    if (querTocar.current) setEstado("carregando");
    if ((await baixar(true)) && querTocar.current) await tocar(); else setEstado("parado");
  };

  return (
    <div ref={caixa} className="flex flex-col gap-1.5 min-w-[180px] max-w-[280px]">
      <div className="flex items-center gap-2">
        <audio
          ref={audio}
          onTimeUpdate={(e) => setProgresso(e.currentTarget.currentTime / (e.currentTarget.duration || 1))}
          onLoadedMetadata={(e) => setDuracao(Number.isFinite(e.currentTarget.duration) ? e.currentTarget.duration : 0)}
          onError={() => void falhou()}
          onPause={() => setEstado((x) => (x === "tocando" ? "parado" : x))}
          onEnded={() => { querTocar.current = false; setEstado("parado"); setProgresso(0); }}
        />
        <button
          type="button"
          onClick={() => void alternar()}
          aria-label={estado === "tocando" ? "Pausar áudio" : "Ouvir áudio"}
          className="w-10 h-10 rounded-full bg-primary/20 hover:bg-primary/30 flex items-center justify-center shrink-0 transition-colors"
        >
          {estado === "carregando" ? <Loader2 className="w-4 h-4 text-primary animate-spin" /> : estado === "tocando" ? <Pause className="w-4 h-4 text-primary" /> : <Play className="w-4 h-4 text-primary ml-0.5" />}
        </button>
        <div className="flex-1 flex flex-col gap-1">
          <div className="w-full h-1 bg-black/10 dark:bg-white/10 rounded-full overflow-hidden">
            <div className="h-full bg-primary rounded-full transition-all" style={{ width: `${progresso * 100}%` }} />
          </div>
          <span className="text-xs opacity-70">{erro ?? (duracao > 0 ? fmt(duracao) : "🎙 áudio")}</span>
        </div>
      </div>
      {texto && <p className="text-sm italic opacity-80 whitespace-pre-wrap">{texto}</p>}
    </div>
  );
}
