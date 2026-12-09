"use client";

import { useEffect, useRef } from "react";

/** Diálogo modal nativo (<dialog>): foco preso e ESC fechando, sem biblioteca. */
export function Dialogo({ titulo, onFechar, children }: { titulo: string; onFechar: () => void; children: React.ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
    return () => { if (d?.open) d.close(); };
  }, []);
  return (
    <dialog
      ref={ref}
      // Em desenvolvimento (React StrictMode) o efeito roda, fecha e reabre: o evento "close" dessa volta chega com o
      // diálogo já aberto de novo e não deve fechar a tela.
      onClose={() => { if (!ref.current?.open) onFechar(); }}
      onClick={(e) => { if (e.target === ref.current) onFechar(); }}
      className="w-[min(420px,92vw)] rounded-2xl border border-border bg-card p-0 text-foreground"
    >
      <div className="p-6">
        <h2 className="mb-4 text-[18px] font-extrabold">{titulo}</h2>
        {children}
      </div>
    </dialog>
  );
}

export const campo = "w-full rounded-md border border-input bg-background px-3.5 py-2.5 text-[14px] text-foreground";
export const botaoPrimario = "rounded-full bg-primary hover:bg-primary/90 px-4 py-2.5 text-[13px] font-bold text-primary-foreground disabled:opacity-50";
export const botaoSecundario = "rounded-full border border-primary px-4 py-2.5 text-[13px] font-bold text-foreground";
