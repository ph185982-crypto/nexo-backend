"use client";
// Tela de erro do app (error boundary do Next.js): quando um componente quebra, a pessoa vê o que aconteceu em português
// e um botão para tentar de novo, nunca o "Application error" cru. O detalhe técnico vai só para o console/log.
import { useEffect } from "react";
import { AlertTriangle, RotateCcw } from "lucide-react";
import { hrefNaZona } from "@/lib/zona-comercial";

export function ErroDaTela({ error, reset, inicio = "/crm" }: { error: Error & { digest?: string }; reset: () => void; inicio?: string }) {
  useEffect(() => {
    console.error("[tela] erro de componente", { mensagem: error.message, digest: error.digest, pilha: error.stack });
  }, [error]);
  return (
    <div role="alert" className="min-h-[60vh] flex items-center justify-center p-6">
      <div className="max-w-md w-full rounded-2xl border border-border bg-card p-6 text-center space-y-4">
        <AlertTriangle className="w-8 h-8 mx-auto text-amber-600" aria-hidden />
        <h1 className="text-lg font-semibold text-foreground">Esta tela não abriu direito</h1>
        <p className="text-sm text-muted-foreground">
          Algo deu errado ao montar a página. Seus dados estão salvos. Tente de novo; se continuar, avise o suporte com o
          código abaixo.
        </p>
        <div className="flex flex-wrap justify-center gap-2">
          <button type="button" onClick={reset} className="inline-flex items-center gap-2 min-h-[44px] px-5 rounded-full bg-primary text-primary-foreground font-medium">
            <RotateCcw className="w-4 h-4" aria-hidden /> Tentar de novo
          </button>
          <a href={hrefNaZona(inicio)} className="inline-flex items-center min-h-[44px] px-5 rounded-full border border-border text-foreground">
            Voltar ao início
          </a>
        </div>
        {error.digest ? <p className="text-xs text-muted-foreground">Código: {error.digest}</p> : null}
      </div>
    </div>
  );
}
