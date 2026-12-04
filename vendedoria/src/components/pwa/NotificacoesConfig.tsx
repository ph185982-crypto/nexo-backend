"use client";
// Configurações → Notificações: o único lugar onde o convite volta depois que a pessoa recusou o aviso.
import { Bell } from "lucide-react";
import { useState } from "react";
import { usePushNotifications } from "@/hooks/usePushNotifications";
import { registrarAviso } from "@/lib/aviso-notificacoes";

export function NotificacoesConfig() {
  const { permissao, suportado, ativar } = usePushNotifications();
  const [carregando, setCarregando] = useState(false);
  const estado = !suportado ? "Este navegador não recebe notificações." : permissao === "granted" ? "Ativadas neste aparelho." : permissao === "denied" ? "Bloqueadas no navegador. Libere nas configurações do navegador para este site." : "Desligadas.";
  return (
    <div className="rounded-2xl border border-border bg-card p-6 space-y-3 max-w-xl">
      <div className="flex items-center gap-2">
        <Bell className="w-5 h-5 text-foreground" aria-hidden />
        <h2 className="text-base font-semibold text-foreground">Notificações de vendas</h2>
      </div>
      <p className="text-sm text-muted-foreground">Alertas de pedido novo, lead quente e escalação, mesmo com o app em segundo plano.</p>
      <p className="text-sm text-foreground">{estado}</p>
      {suportado && permissao === "default" ? (
        <button
          type="button"
          disabled={carregando}
          onClick={async () => { setCarregando(true); const r = await ativar(); setCarregando(false); if (r !== "default") registrarAviso(window.localStorage, r === "granted" ? "ativado" : "recusado"); }}
          className="min-h-[44px] px-5 rounded-full bg-primary text-primary-foreground font-medium disabled:opacity-60"
        >
          {carregando ? "Ativando…" : "Ativar notificações"}
        </button>
      ) : null}
    </div>
  );
}
