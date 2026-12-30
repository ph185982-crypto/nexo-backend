"use client";
import { memo, useMemo } from "react";
import { Check, CheckCheck, Clock, Image as ImageIcon, MapPin, User, Video } from "lucide-react";
import { apiUrl } from "@/lib/api-url";
import { cn } from "@/lib/utils";
import { agrupar, hora, type Mensagem } from "@/lib/conversas/tela";
import { AudioPlayer, textoDoAudio } from "./AudioPlayer";
import { useSegurar } from "./MenuMensagem";

/** Mídia do WhatsApp vem pelo nosso servidor; endereço completo passa direto. */
const endereco = (m: string) => (/^https?:\/\//.test(m) ? m : apiUrl(`/api/whatsapp/media/${m}`)); // dentro da Central, "/api" é da Central

const SemArquivo = ({ Icone, texto }: { Icone: typeof Video; texto: string }) => <span className="flex items-center gap-1.5 text-sm italic opacity-80"><Icone className="h-4 w-4 shrink-0" />{texto}</span>;

function Conteudo({ m, aoAmpliar }: { m: Mensagem; aoAmpliar: (url: string) => void }) {
  if (m.type === "IMAGE") {
    if (!m.mediaUrl) return <SemArquivo Icone={ImageIcon} texto="Foto" />;
    const src = endereco(m.mediaUrl);
    return <button type="button" onClick={() => aoAmpliar(src)} aria-label="Ampliar foto" className="block"><img src={src} alt="Foto enviada na conversa" loading="lazy" className="max-h-72 max-w-full rounded-xl object-cover" /></button>;
  }
  if (m.type === "VIDEO") return m.mediaUrl
    ? <video src={endereco(m.mediaUrl)} controls playsInline className="max-h-72 max-w-full rounded-xl" />
    : <SemArquivo Icone={Video} texto="Vídeo" />;
  if (m.type === "AUDIO") return m.mediaUrl ? <AudioPlayer url={endereco(m.mediaUrl)} texto={textoDoAudio(m.content)} /> : <span className="text-sm italic opacity-80">Áudio</span>;
  if (m.type === "LOCATION") {
    const c = m.content.match(/lat:([-\d.]+)\s+lng:([-\d.]+)/);
    const nome = m.content.match(/ponto:\s*([^|]+)/)?.[1]?.trim() ?? m.content.match(/endereço:\s*([^|]+)/)?.[1]?.trim() ?? "Localização";
    const texto = <span className="min-w-0"><span className="block text-sm font-semibold">{nome}</span>{c && <span className="block text-xs underline underline-offset-2">Abrir no mapa</span>}</span>;
    return c
      ? <a href={`https://www.google.com/maps?q=${c[1]},${c[2]}`} target="_blank" rel="noopener noreferrer" className="flex min-h-11 items-center gap-2.5"><MapPin className="h-5 w-5 shrink-0" />{texto}</a>
      : <span className="flex min-h-11 items-center gap-2.5"><MapPin className="h-5 w-5 shrink-0" />{texto}</span>;
  }
  if (m.content.startsWith("[CONTATO_CARD]")) {
    const campo = (n: string) => m.content.match(new RegExp(`${n}="([^"]+)"`))?.[1] ?? null;
    return (
      <span className="flex min-w-[180px] items-start gap-2.5"><User className="mt-0.5 h-5 w-5 shrink-0" />
        <span className="min-w-0"><span className="block truncate text-sm font-semibold">{campo("nome") ?? "Contato"}</span>
          {[campo("org"), campo("phones"), campo("email")].filter(Boolean).map((t) => <span key={t} className="block truncate text-xs opacity-80">{t}</span>)}</span>
      </span>
    );
  }
  return <p className="whitespace-pre-wrap break-words text-[14.5px] leading-[1.5]">{m.content}</p>;
}

function Entrega({ status }: { status?: string }) {
  if (status === "SENDING") return <Clock className="h-3 w-3" aria-label="Enviando" />;
  if (status === "FAILED") return null;
  if (status === "READ") return <CheckCheck className="h-3.5 w-3.5 text-blue-700 dark:text-blue-300" aria-label="Lida" />;
  if (status === "DELIVERED") return <CheckCheck className="h-3.5 w-3.5" aria-label="Entregue" />;
  return <Check className="h-3.5 w-3.5" aria-label="Enviada" />;
}

/** Conversa por dia; mensagens seguidas da mesma pessoa ficam juntas. `aoSegurar`: dedo parado em cima da mensagem. */
export const Mensagens = memo(function Mensagens({ mensagens, aoAmpliar, aoSegurar }: { mensagens: Mensagem[]; aoAmpliar: (url: string) => void; aoSegurar: (id: string) => void }) {
  const dias = useMemo(() => agrupar(mensagens, new Date()), [mensagens]);
  const segurar = useSegurar(aoSegurar);
  return (
    <div {...segurar} className="mx-auto flex w-full max-w-[780px] flex-col pb-4">
      {dias.map((d) => (
        <section key={d.chave} aria-label={d.rotulo}>
          <div className="pointer-events-none sticky top-0 z-10 flex justify-center py-3"><span className="conversa-dia">{d.rotulo}</span></div>
          <div className="flex flex-col gap-3">
            {d.blocos.map((b) => (
              <div key={b.chave} className={cn("flex flex-col gap-1", b.nossa ? "items-end" : "items-start")}>
                {b.mensagens.map((m, i) => (
                  <div key={m.id} className={cn("flex max-w-[84%] flex-col sm:max-w-[70%]", b.nossa && "items-end")}>
                    <div data-msg={m.id} className={cn("rounded-[18px] px-3.5 py-2", b.nossa ? "msg-bubble-sent" : "msg-bubble-received", i === b.mensagens.length - 1 && (b.nossa ? "rounded-br-md" : "rounded-bl-md"), "flex max-w-full flex-wrap items-end justify-end gap-x-3")}>
                      <div className="mr-auto min-w-0 max-w-full"><Conteudo m={m} aoAmpliar={aoAmpliar} /></div>
                      <div className="mt-0.5 flex items-center justify-end gap-1 text-[11px] tabular-nums opacity-75">{hora(m.sentAt)}{b.nossa && <Entrega status={m.status} />}</div>
                    </div>
                    {b.nossa && m.status === "FAILED" && <p className="mt-1 px-1 text-[12px] font-semibold text-destructive-texto">Não entregue: o WhatsApp recusou.</p>}
                  </div>
                ))}
              </div>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
});
