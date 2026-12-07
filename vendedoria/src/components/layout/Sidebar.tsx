"use client";

// Menu lateral — o mesmo da Central (etapa 6): as áreas da Central em três blocos sem rótulo (dia a dia, departamentos,
// sistema), item ativo laranja com texto marinho, recolhível (data-sidebar no <html>, lembrado em "avanteza-menu",
// aplicado antes da pintura) e gaveta no celular. Aqui a área ativa é sempre o Comercial, aberta com os seus subitens.
// As áreas vêm da Central (GET /api/shell/menu, mesma origem quando o Comercial está em app.avanteza.com.br/comercial),
// então cada pessoa vê exatamente o que vê lá; fora dessa origem, ou se a leitura falhar, vale a lista padrão abaixo
// (a Central continua barrando o que a pessoa não pode abrir). O CSS está em globals.css (.sidebar, .sb-*).
import React, { useEffect, useState } from "react";
import Link from "next/link";
import { hrefNaZona } from "@/lib/zona-comercial";
import { usePathname } from "next/navigation";
import {
  Kanban, MessageSquare, Bot, Settings, X, Radar, Wallet, ChevronsLeft, ChevronsRight,
  PhoneCall, Send, Briefcase, Users, ListChecks, CalendarClock, FileText, FileSignature, LayoutGrid,
  CircleCheck, BarChart3, Store, Megaphone, List,
} from "lucide-react";
import { Logo } from "@/components/ui/logo";
import { ThemeToggle } from "@/components/ui/theme-switcher";
import { lembrar, SIDEBAR_KEY, type SidebarState } from "@/lib/theme/tema";
import { useQuery } from "@apollo/client";
import { gql } from "@apollo/client";

const GET_ORGS = gql`
  query GetOrgs {
    whatsappBusinessOrganizations {
      id
      name
      status
      accounts {
        id
        accountName
        displayPhoneNumber
        status
        agent { id displayName kind status }
      }
    }
  }
`;

export const CENTRAL = "https://app.avanteza.com.br";

type Icone = React.ComponentType<{ className?: string }>;
type ItemMenu = { href: string; label: string; icon: Icone };
export type AreaCentral = { href: string; label: string; icon: string };

/** Ícones das áreas (mesmos nomes de src/lib/shell/areas.ts da Central). */
const ICONES: Record<string, Icone> = {
  dashboard: LayoutGrid, check: CircleCheck, users: Users, chart: BarChart3, store: Store, briefcase: Briefcase,
  megaphone: Megaphone, wallet: Wallet, list: List, settings: Settings,
};

/** Lista padrão das áreas da Central (dono/admin), usada quando o menu da Central não pode ser lido. */
export const AREAS_PADRAO: AreaCentral[][] = [
  [
    { href: "/dashboards", label: "Início", icon: "dashboard" },
    { href: "/operacoes", label: "Hoje", icon: "check" },
    { href: "/clientes", label: "Clientes", icon: "users" },
    { href: "/operacoes/aprovacoes", label: "Aprovações", icon: "check" },
    { href: "/operacoes/relatorios", label: "Relatórios", icon: "chart" },
  ],
  [
    { href: "/", label: "Marketplaces", icon: "store" },
    { href: "/comercial", label: "Comercial", icon: "briefcase" },
    { href: "/marketing", label: "Marketing", icon: "megaphone" },
    { href: "/financeiro", label: "Financeiro", icon: "wallet" },
  ],
  [
    { href: "/operacoes/playbooks", label: "Rotinas", icon: "list" },
    { href: "/configuracoes", label: "Ajustes", icon: "settings" },
  ],
];

// Subitens do Comercial (a área aberta). Um calendário só (etapa 5): "Calendário" mostra os compromissos do Comercial e
// as reuniões marcadas pelo SDR; a tela antiga /crm/calendar saiu do menu e abre por um link nela.
// Fora do menu (as rotas continuam existindo): Funil de Entrega antigo (/crm/delivery), Anúncios (/crm/anuncios,
// vai para o Marketing da Central), Pedidos e Checkout. O Financeiro mora na Central.
export const gruposMenu: Array<{ titulo: string | null; itens: ItemMenu[] }> = [
  {
    titulo: "Vendedor IA",
    itens: [
      { href: "/crm/conversations",   label: "Conversas",    icon: MessageSquare },
      { href: "/crm/ligacoes",        label: "Ligações",     icon: PhoneCall },
      { href: "/crm/lead/kanban",     label: "Leads (SDR)",  icon: Kanban },
      { href: "/crm/prospeccao",      label: "Prospecções",  icon: Radar },
      { href: "/crm/disparos",        label: "Disparos",     icon: Send },
      { href: "/crm/configure-agent", label: "Agente",       icon: Bot },
    ],
  },
  {
    titulo: "Comercial",
    itens: [
      { href: "/comercial/oportunidades", label: "Oportunidades", icon: Briefcase },
      { href: "/comercial/contatos",      label: "Contatos",      icon: Users },
      { href: "/comercial/tarefas",       label: "Tarefas",       icon: ListChecks },
      { href: "/comercial/agenda",        label: "Calendário",    icon: CalendarClock },
      { href: "/comercial/propostas",     label: "Propostas",     icon: FileText },
      { href: "/comercial/contratos",     label: "Contratos",     icon: FileSignature },
      { href: "/crm/settings",            label: "Configurações", icon: Settings },
    ],
  },
];

/** Lê o menu da Central (mesma origem). Devolve null fora de app.avanteza.com.br ou se falhar. */
async function lerMenuCentral(): Promise<AreaCentral[][] | null> {
  if (typeof window === "undefined" || window.location.origin !== CENTRAL) return null;
  try {
    const r = await fetch(`${CENTRAL}/api/shell/menu`, { credentials: "include", cache: "no-store" });
    if (!r.ok) return null;
    const j = (await r.json()) as { grupos?: Array<{ itens?: AreaCentral[] }> };
    const g = (j.grupos ?? []).map((x) => (x.itens ?? []).filter((i) => typeof i.href === "string" && typeof i.label === "string"));
    if (!g.some((x) => x.length)) return null;
    // Quem está aqui usa o Comercial: a área aparece mesmo se o menu da Central não a trouxer.
    if (!g.flat().some((i) => i.href === "/comercial")) (g[1] ?? g[0]).push({ href: "/comercial", label: "Comercial", icon: "briefcase" });
    return g;
  } catch {
    return null;
  }
}

interface SidebarProps {
  onMobileClose?: () => void;
}

export function Sidebar({ onMobileClose }: SidebarProps) {
  const pathname = usePathname() ?? "";

  const { data } = useQuery(GET_ORGS, { fetchPolicy: "cache-and-network" });
  const orgs: Array<{
    id: string;
    name: string;
    status: string;
    accounts?: Array<{ id: string; displayPhoneNumber: string; status: string }>;
  }> = data?.whatsappBusinessOrganizations ?? [];

  const orgAtiva = orgs.find((o) => o.status === "ACTIVE");
  const conta = orgAtiva?.accounts?.[0];

  const [areas, setAreas] = useState<AreaCentral[][]>(AREAS_PADRAO);
  useEffect(() => { lerMenuCentral().then((m) => m && setAreas(m)); }, []);

  // O visual recolhido vem de data-sidebar no <html> (script no <head>); aqui só espelhamos para o botão e as dicas.
  const [recolhido, setRecolhido] = useState(false);
  useEffect(() => setRecolhido(document.documentElement.getAttribute("data-sidebar") === "collapsed"), []);
  const alternarMenu = () => {
    const prox: SidebarState = recolhido ? "expanded" : "collapsed";
    if (prox === "collapsed") document.documentElement.setAttribute("data-sidebar", "collapsed");
    else document.documentElement.removeAttribute("data-sidebar");
    lembrar(SIDEBAR_KEY, prox);
    setRecolhido(prox === "collapsed");
  };

  // Sob /comercial (endereço na Central), os links das telas antigas também ficam sob /comercial (zona-comercial.ts).
  const href = (h: string) => hrefNaZona(h, pathname);
  const isActive = (h: string) => pathname.startsWith(h) || pathname.startsWith(href(h));
  const dica = (rotulo: string) => (recolhido ? rotulo : undefined);
  const inicio = `${CENTRAL}/`;
  const subitens = gruposMenu.flatMap((g) => g.itens);

  return (
    <aside className="sidebar" id="menu-lateral" aria-label="Menu lateral">
      <div className="sb-brand">
        <a href={inicio} onClick={onMobileClose} className="sb-brand-txt" aria-label="Avanteza — início">
          <Logo className="text-[20px]" />
        </a>
        <a href={inicio} onClick={onMobileClose} className="sb-mark" aria-label="Avanteza — início"><span aria-hidden="true">a<i /></span></a>
        <ThemeToggle className="sb-theme" />
        <button type="button" onClick={onMobileClose} className="icon-btn sb-close" aria-label="Fechar menu">
          <X className="h-5 w-5" aria-hidden />
        </button>
      </div>

      <nav className="sb-nav" aria-label="Principal">
        {areas.map((grupo, gi) => (
          <div key={`g${gi}`} role="group">
            {grupo.map((area) => {
              const Icon = ICONES[area.icon] ?? LayoutGrid;
              const comercial = area.href === "/comercial";
              if (!comercial) {
                return (
                  <a key={area.href} href={`${CENTRAL}${area.href}`} onClick={onMobileClose} className="sb-link" title={dica(area.label)}>
                    <Icon aria-hidden />
                    <span className="sb-text">{area.label}</span>
                  </a>
                );
              }
              return (
                <React.Fragment key={area.href}>
                  <Link href={href("/comercial/oportunidades")} onClick={onMobileClose} className="sb-link" title={dica(area.label)} aria-current="page">
                    <Icon aria-hidden />
                    <span className="sb-text">{area.label}</span>
                  </Link>
                  <div className="sb-subnav" role="group" aria-label="Comercial">
                    {subitens.map((item) => {
                      const Sub = item.icon;
                      return (
                        <Link key={item.href} href={href(item.href)} onClick={onMobileClose} className="sb-sublink" aria-current={isActive(item.href) ? "page" : undefined}>
                          <Sub aria-hidden />
                          <span>{item.label}</span>
                        </Link>
                      );
                    })}
                  </div>
                </React.Fragment>
              );
            })}
          </div>
        ))}
      </nav>

      <div className="sb-foot">
        {conta && (
          <div className="sb-zap" title={`WhatsApp ${conta.displayPhoneNumber}`}>
            <i className={conta.status === "CONNECTED" ? "bg-green-400" : "bg-red-400"} aria-hidden />
            <span className="sb-text">WhatsApp {conta.displayPhoneNumber}</span>
          </div>
        )}
        <button
          type="button"
          className="sb-link sb-muted sb-collapse"
          onClick={alternarMenu}
          aria-pressed={recolhido}
          aria-controls="menu-lateral"
          title={recolhido ? "Expandir menu" : "Recolher menu"}
        >
          {recolhido ? <ChevronsRight aria-hidden /> : <ChevronsLeft aria-hidden />}
          <span className="sb-text">{recolhido ? "Expandir menu" : "Recolher menu"}</span>
        </button>
      </div>
    </aside>
  );
}
