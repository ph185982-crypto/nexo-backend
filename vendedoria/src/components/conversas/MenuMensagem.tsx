"use client";
// Segurar o dedo na mensagem abre as opções dela, como no WhatsApp. Antes o iPhone abria a seleção de texto do navegador,
// que quase não dava para usar (30/12/2026). No computador nada muda: selecionar com o mouse continua igual.
import { useMemo, useRef, useState, type PointerEvent, type MouseEvent } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Copy, TextSelect } from "lucide-react";
import { copiar, textoParaCopiar, trechosUteis } from "@/lib/conversas/copiar";
import { hora, type Mensagem } from "@/lib/conversas/tela";

const SEGURAR_MS = 400;

/** Liga o "segurar" numa lista: vale para qualquer elemento com data-msg dentro dela. */
export function useSegurar(aoSegurar: (id: string) => void) {
  const r = useRef<{ t?: ReturnType<typeof setTimeout>; x: number; y: number; abriu: boolean; dedo: boolean }>({ x: 0, y: 0, abriu: false, dedo: false });
  const parar = () => clearTimeout(r.current.t);
  return {
    onPointerDown: (e: PointerEvent) => {
      const alvo = (e.target as HTMLElement).closest<HTMLElement>("[data-msg]");
      parar();
      r.current = { x: e.clientX, y: e.clientY, abriu: false, dedo: e.pointerType !== "mouse" };
      if (!alvo || !r.current.dedo || !e.isPrimary) return;
      r.current.t = setTimeout(() => { r.current.abriu = true; navigator.vibrate?.(10); aoSegurar(alvo.dataset.msg!); }, SEGURAR_MS);
    },
    onPointerMove: (e: PointerEvent) => { if (Math.hypot(e.clientX - r.current.x, e.clientY - r.current.y) > 10) parar(); },
    onPointerUp: parar,
    onPointerCancel: parar,
    onContextMenu: (e: MouseEvent) => { if (r.current.dedo) e.preventDefault(); },
    onClickCapture: (e: MouseEvent) => { if (r.current.abriu) { r.current.abriu = false; e.preventDefault(); e.stopPropagation(); } }, // soltar o dedo não abre a foto
  };
}

export function MenuMensagem({ mensagem: m, aoFechar, aoCopiar }: { mensagem: Mensagem; aoFechar: () => void; aoCopiar: (ok: boolean) => void }) {
  const texto = textoParaCopiar(m) ?? "", trechos = useMemo(() => trechosUteis(texto), [texto]);
  const [escolhendo, setEscolhendo] = useState(false);
  const copia = async (v: string) => { const ok = await copiar(v); aoCopiar(ok); aoFechar(); };
  const opcao = "flex min-h-[52px] w-full items-center gap-3.5 rounded-xl px-3 text-left text-[16px] font-semibold active:bg-muted";
  return (
    <Dialog.Root open onOpenChange={(v) => { if (!v) aoFechar(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[90] bg-marinho/50 animate-in fade-in-0 duration-150" />
        <Dialog.Content aria-describedby={undefined} data-menu-mensagem className="fixed inset-x-0 bottom-0 z-[91] mx-auto flex max-h-[85dvh] max-w-[520px] flex-col rounded-t-[26px] [background:var(--avz-solid)] px-3 pb-4 pt-2 text-popover-foreground shadow-vidro outline-none animate-in slide-in-from-bottom duration-200 safe-area-bottom">
          <span aria-hidden className="mx-auto mb-2 h-1 w-9 shrink-0 rounded-full bg-border" />
          <Dialog.Title className="px-3 text-[13px] font-semibold text-muted-foreground">{escolhendo ? "Segure no texto e arraste até o trecho" : `${m.role === "ASSISTANT" ? "Enviada" : "Recebida"} às ${hora(m.sentAt)}`}</Dialog.Title>
          <p className={escolhendo ? "texto-livre my-2 min-h-0 overflow-y-auto whitespace-pre-wrap break-words rounded-xl bg-muted p-4 text-[17px] leading-relaxed" : "mb-1.5 mt-1 line-clamp-3 whitespace-pre-wrap break-words px-3 text-[15px]"}>{texto}</p>
          <button type="button" className={opcao} onClick={() => void copia(texto)}><Copy className="h-5 w-5 shrink-0" />{m.type === "AUDIO" ? "Copiar o que foi falado" : "Copiar mensagem"}</button>
          {!escolhendo && trechos.map((t) => (
            <button key={t.valor} type="button" className={opcao} onClick={() => void copia(t.valor)}><Copy className="h-5 w-5 shrink-0" />
              <span className="min-w-0"><span className="block">Copiar só o {t.rotulo}</span><span className="block truncate text-[13px] font-medium text-muted-foreground">{t.valor}</span></span></button>
          ))}
          {!escolhendo && <button type="button" className={opcao} onClick={() => setEscolhendo(true)}><TextSelect className="h-5 w-5 shrink-0" />Escolher um trecho</button>}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
