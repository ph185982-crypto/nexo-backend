"use client";
import { useIntervaloVisivel } from "@/hooks/useIntervaloVisivel";

import React, { useEffect, useState, useCallback } from "react";
import { Menu, LogOut, User, Bell, ShoppingBag, AlertTriangle, BellOff, LayoutGrid } from "lucide-react";
import { signOut, useSession } from "next-auth/react";
import { naZona } from "@/lib/zona-comercial";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem,
  DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { ThemeToggle } from "@/components/ui/theme-switcher";
import { Logo } from "@/components/ui/logo";
import { useQuery, gql } from "@apollo/client";
import { cn, getInitials } from "@/lib/utils";
import { apiUrl } from "@/lib/api-url";
import { useApiUrl } from "@/hooks/useApiUrl";
import { estaParada, idadeTexto, ordenarNotificacoes } from "@/lib/notificacoes-idade";

const GET_ORG_ID = gql`
  query GetOrgIdForNotifications {
    whatsappBusinessOrganizations { id }
  }
`;

interface Notification {
  id: string;
  type: string;
  title: string;
  body: string;
  read: boolean;
  createdAt: string;
}

const TYPE_ICON: Record<string, React.ElementType> = {
  ORDER: ShoppingBag,
  ESCALATION: AlertTriangle,
  OPT_OUT: BellOff,
};

const TYPE_COLOR: Record<string, string> = {
  ORDER: "text-primary",
  ESCALATION: "text-aviso-texto",
  OPT_OUT: "text-red-600 dark:text-red-400",
};

function timeAgo(d: string) {
  const diff = Date.now() - new Date(d).getTime();
  const m = Math.floor(diff / 60000);
  if (m < 1) return "agora";
  if (m < 60) return `${m}min`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h atrás`;
  return `${Math.floor(h / 24)}d atrás`;
}

function Clock() {
  const [time, setTime] = useState("");
  const [date, setDate] = useState("");

  useEffect(() => {
    const update = () => {
      const now = new Date();
      setTime(now.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }));
      setDate(now.toLocaleDateString("pt-BR", { weekday: "short", day: "2-digit", month: "short" }));
    };
    update();
    const interval = setInterval(update, 1000);
    return () => clearInterval(interval);
  }, []);

  return (
    <div className="text-right hidden sm:block select-none">
      <p className="text-sm font-semibold tabular-nums text-foreground">{time}</p>
      <p className="text-[12px] text-muted-foreground capitalize">{date}</p>
    </div>
  );
}

interface HeaderProps { onToggleSidebar: () => void; menuAberto?: boolean }

export function Header({ onToggleSidebar, menuAberto = false }: HeaderProps) {
  const api = useApiUrl(); // sob /comercial: /comercial/api/… já no HTML do servidor
  const { data: session } = useSession();
  const userName = session?.user?.name ?? "Usuário";
  const { data: orgData } = useQuery(GET_ORG_ID);
  const orgId = orgData?.whatsappBusinessOrganizations?.[0]?.id as string | undefined;

  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [open, setOpen] = useState(false);

  const fetchNotifications = useCallback(async () => {
    if (!orgId) return;
    try {
      const res = await fetch(apiUrl(`/api/notifications?organizationId=${orgId}&unread=true`));
      setNotifications(await res.json());
    } catch { /* silent */ }
  }, [orgId]);

  useEffect(() => { fetchNotifications(); }, [fetchNotifications]);
  useIntervaloVisivel(fetchNotifications, 30_000);

  const unreadCount = notifications.filter(n => !n.read).length;

  const markAllRead = async () => {
    if (!orgId) return;
    await fetch(apiUrl("/api/notifications/read-all"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ organizationId: orgId }),
    });
    setNotifications([]);
  };

  return (
    // Barra superior de vidro (flutuante, como a da Central): no celular faz o papel da barra com menu, logo e tema.
    <header className="vidro mx-3 mt-2 mb-2 flex h-14 flex-shrink-0 items-center justify-between gap-3 rounded-full py-2 pl-2 pr-2.5 safe-area-top md:mx-0 md:mr-4 md:mt-4 md:mb-3 md:rounded-2xl md:pl-3 md:pr-3">
      {/* Left */}
      <div className="flex min-w-0 items-center gap-2">
        <button
          type="button"
          onClick={onToggleSidebar}
          className="icon-btn"
          aria-label="Abrir ou recolher o menu"
          aria-expanded={menuAberto}
          aria-controls="menu-lateral"
        >
          <Menu className="h-5 w-5" aria-hidden />
        </button>
        <Logo className="text-[20px] md:hidden" />
        <div className="hidden md:block">
          <p className="text-sm text-muted-foreground">
            Bem-vindo, <span className="font-semibold text-foreground">{userName}</span>
          </p>
        </div>
      </div>

      {/* Right */}
      <div className="flex items-center gap-1.5">
        <Clock />

        {/* Atalho discreto para a Central da Avanteza (os outros aplicativos do login único) */}
        <Button variant="ghost" size="sm" asChild className="hidden px-2.5 text-muted-foreground hover:text-foreground sm:inline-flex">
          <a href={api("/api/sso/central")} title="Central Avanteza" aria-label="Central Avanteza">
            <LayoutGrid className="w-4 h-4" />
            <span className="hidden lg:inline text-xs">Central</span>
          </a>
        </Button>

        <ThemeToggle className="md:hidden" />

        {/* Notification bell */}
        <DropdownMenu open={open} onOpenChange={setOpen}>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              className="relative rounded-full text-muted-foreground hover:text-foreground"
              onClick={fetchNotifications}
              aria-label={unreadCount > 0 ? `Notificações: ${unreadCount} não lidas` : "Notificações"}
            >
              <Bell className="w-4 h-4" />
              {unreadCount > 0 && (
                <span className="absolute -top-0.5 -right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-areia px-1 text-[12px] font-extrabold text-marinho">
                  {unreadCount > 9 ? "9+" : unreadCount}
                </span>
              )}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-80">
            <DropdownMenuLabel className="flex items-center justify-between">
              <span>Notificações</span>
              {unreadCount > 0 && (
                <button onClick={markAllRead} className="text-xs text-primary hover:underline font-normal">
                  Marcar todas como lidas
                </button>
              )}
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            {notifications.length === 0 ? (
              <div className="py-6 text-center text-sm text-muted-foreground">
                <Bell className="w-6 h-6 mx-auto mb-2 opacity-30" />
                Nenhuma notificação
              </div>
            ) : (
              ordenarNotificacoes(notifications).slice(0, 8).map(n => {
                const Icon = TYPE_ICON[n.type] ?? Bell;
                const parada = estaParada(n);
                return (
                  <DropdownMenuItem key={n.id} className={cn("flex items-start gap-3 p-3 cursor-default", parada && "border-l-[3px] border-aviso")}>
                    <div className={cn("mt-0.5 flex-shrink-0", TYPE_COLOR[n.type] ?? "text-primary")}>
                      <Icon className="w-4 h-4" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium leading-tight truncate">{n.title}</p>
                      <p className="text-xs text-muted-foreground mt-0.5 line-clamp-2">{n.body.slice(0, 100)}</p>
                      {parada
                        ? <p className="mt-1"><span className="inline-flex rounded-full border border-aviso px-2 text-[12px] font-semibold text-aviso-texto">Sem ação {idadeTexto(n.createdAt)}</span></p>
                        : <p className="text-[12px] text-muted-foreground mt-1">{timeAgo(n.createdAt)}</p>}
                    </div>
                  </DropdownMenuItem>
                );
              })
            )}
          </DropdownMenuContent>
        </DropdownMenu>

        {/* User avatar */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" className="rounded-full" aria-label="Conta">
              <Avatar className="w-7 h-7">
                <AvatarImage src={session?.user?.image ?? ""} alt={userName} />
                <AvatarFallback className="text-[12px] font-semibold text-primary-foreground bg-primary">
                  {getInitials(userName)}
                </AvatarFallback>
              </Avatar>
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            <DropdownMenuLabel className="font-normal">
              <div className="flex flex-col space-y-1">
                <p className="text-sm font-medium leading-none">{userName}</p>
                <p className="text-xs leading-none text-muted-foreground">{session?.user?.email}</p>
              </div>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem><User className="mr-2 h-4 w-4" />Perfil</DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              className="text-destructive focus:text-destructive"
              onClick={() => signOut({ callbackUrl: naZona(window.location.pathname) ? apiUrl("/api/sso/central") : "/login" })}
            >
              <LogOut className="mr-2 h-4 w-4" />Sair
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  );
}
