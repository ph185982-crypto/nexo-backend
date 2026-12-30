"use client";
// Mensagem de voz na conversa. Grava direto em ogg/opus mono, o único formato que o WhatsApp entrega como áudio de voz
// (o gravador do iPhone e o do Chrome usam outros). O codificador é um arquivo nosso: public/gravador.
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowUp, Loader2, Mic, Trash2 } from "lucide-react";
import type Recorder from "opus-recorder";
import { apiUrl } from "@/lib/api-url";
import { MAX_SEGUNDOS_VOZ } from "@/lib/whatsapp/voz";
import { ativo } from "@/lib/zona-comercial";

const fmt = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
const carregar = () => import("opus-recorder").then((m) => m.default);

function motivo(e: unknown): string {
  const nome = (e as { name?: string })?.name;
  if (nome === "NotAllowedError" || nome === "SecurityError") return "O microfone está bloqueado. Libere o microfone para este site e tente de novo.";
  if (nome === "NotFoundError") return "Não encontrei um microfone neste aparelho.";
  if (nome === "NotReadableError") return "O microfone está em uso por outro aplicativo.";
  return "Não consegui gravar neste navegador.";
}

/**
 * Botão do microfone. Enquanto grava, ocupa a linha toda (`aoMudar(true)` esconde os outros botões).
 * Se o envio falhar, o áudio fica guardado para tentar de novo.
 */
export function Gravador({ conversationId, antesDeEnviar, aoMudar, aoEnviar }: {
  conversationId: string; /** Passa a conversa para a pessoa, se ainda estiver com a IA. */ antesDeEnviar: () => Promise<void>; aoMudar: (ativo: boolean) => void; aoEnviar: () => void | Promise<void>;
}) {
  const [estado, setEstado] = useState<"parado" | "abrindo" | "gravando" | "enviando" | "falhou">("parado");
  const [segundos, setSegundos] = useState(0);
  const [erro, setErro] = useState<string | null>(null);
  const gravador = useRef<Recorder | null>(null);
  const audio = useRef<Blob | null>(null);
  const vivo = useRef(true);

  useEffect(() => {
    vivo.current = true;
    void carregar().catch(() => {}); // já deixa pronto: no iPhone o microfone precisa abrir direto do toque
    return () => { vivo.current = false; void gravador.current?.close().catch(() => {}); };
  }, []);
  useEffect(() => { aoMudar(estado !== "parado"); }, [estado, aoMudar]);

  const largar = () => { const g = gravador.current; gravador.current = null; void g?.close().catch(() => {}); };

  const comecar = async () => {
    setErro(null); setSegundos(0); setEstado("abrindo");
    try {
      const Gravadora = await carregar();
      if (!Gravadora.isRecordingSupported()) throw new Error("sem suporte");
      const g = new Gravadora({
        encoderPath: ativo("/gravador/encoderWorker.min.js"),
        numberOfChannels: 1, encoderSampleRate: 24_000, encoderApplication: 2048, encoderBitRate: 16_000, streamPages: false,
        mediaTrackConstraints: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      gravador.current = g;
      await g.start();
      if (!vivo.current) return largar();
      setEstado("gravando");
    } catch (e) {
      largar();
      if (!vivo.current) return;
      setErro(motivo(e)); setEstado("parado");
    }
  };

  const enviar = useCallback(async () => {
    setErro(null); setEstado("enviando");
    try {
      const g = gravador.current;
      if (g) {
        const dados = await new Promise<ArrayBuffer | Uint8Array>((ok, falha) => {
          const t = setTimeout(() => falha(new Error("tempo esgotado")), 15_000);
          g.ondataavailable = (d) => { clearTimeout(t); ok(d); };
          g.stop().catch(falha);
        });
        audio.current = new Blob([dados as BlobPart], { type: "audio/ogg" });
        gravador.current = null;
        void g.close().catch(() => {});
      }
      if (!audio.current) throw new Error("sem áudio");
      await antesDeEnviar();
      const r = await fetch(apiUrl(`/api/conversations/${conversationId}/audio`), { method: "POST", headers: { "Content-Type": "audio/ogg" }, body: audio.current });
      if (!r.ok) throw new Error(((await r.json().catch(() => null)) as { error?: string } | null)?.error || "Não consegui enviar o áudio.");
      audio.current = null;
      if (!vivo.current) return;
      setEstado("parado");
      await aoEnviar();
    } catch (e) {
      if (!vivo.current) return;
      const texto = (e as Error).message;
      setErro(/^Failed to fetch|^Load failed|NetworkError/.test(texto) ? "Sem conexão. O áudio está guardado, tente de novo." : texto);
      setEstado(audio.current ? "falhou" : "parado");
      if (!audio.current) largar();
    }
  }, [conversationId, antesDeEnviar, aoEnviar]);

  useEffect(() => {
    if (estado !== "gravando") return;
    const inicio = Date.now();
    const t = setInterval(() => {
      const s = Math.floor((Date.now() - inicio) / 1000);
      setSegundos(s);
      if (s >= MAX_SEGUNDOS_VOZ) { clearInterval(t); void enviar(); } // passou disso, o WhatsApp entrega como arquivo
    }, 250);
    return () => clearInterval(t);
  }, [estado, enviar]);

  const descartar = () => { largar(); audio.current = null; setErro(null); setEstado("parado"); };

  const aviso = erro && <p role="alert" className="absolute bottom-full left-2 right-2 mb-2 rounded-lg border border-border bg-card px-3 py-2 text-sm text-foreground z-40">{erro}</p>;

  if (estado === "parado" || estado === "abrindo") return (
    <>
      {aviso}
      <button
        type="button"
        onClick={() => void comecar()}
        disabled={estado === "abrindo"}
        title="Gravar áudio"
        aria-label="Gravar áudio"
        className="h-10 w-10 shrink-0 rounded-full flex items-center justify-center text-foreground hover:bg-muted transition-colors press-scale disabled:opacity-40"
      >
        {estado === "abrindo" ? <Loader2 className="w-5 h-5 animate-spin" /> : <Mic className="w-5 h-5" />}
      </button>
    </>
  );

  return (
    <div data-gravando className="flex flex-1 items-center gap-2 min-w-0">
      {aviso}
      <button type="button" onClick={descartar} disabled={estado === "enviando"} aria-label="Descartar áudio" title="Descartar"
        className="h-10 w-10 shrink-0 rounded-full flex items-center justify-center text-muted-foreground hover:text-foreground press-scale disabled:opacity-30">
        <Trash2 className="w-5 h-5" />
      </button>
      <div className="flex flex-1 min-w-0 items-center gap-2 h-10 px-1.5" aria-live="polite">
        {estado === "gravando" && <span className="w-2.5 h-2.5 shrink-0 rounded-full bg-destructive animate-pulse" />}
        <span className="tabular-nums text-sm">{fmt(segundos)}</span>
        <span className="text-sm text-muted-foreground truncate">{estado === "gravando" ? "Gravando…" : estado === "enviando" ? "Enviando…" : "Não enviado"}</span>
      </div>
      <button type="button" onClick={() => void enviar()} disabled={estado === "enviando" || (estado === "gravando" && segundos < 1)} aria-label="Enviar áudio" title="Enviar áudio"
        className="h-10 w-10 shrink-0 rounded-full flex items-center justify-center bg-laranja text-marinho hover:bg-laranja-hover press-scale disabled:opacity-30">
        {estado === "enviando" ? <Loader2 className="w-[18px] h-[18px] animate-spin" /> : <ArrowUp className="w-5 h-5" strokeWidth={2.5} />}
      </button>
    </div>
  );
}
