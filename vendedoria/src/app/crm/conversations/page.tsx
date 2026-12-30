"use client";
// Conversas do WhatsApp (refeita em 29/12/2026: tela limpa). Aqui ficam os dados e as ações; o visual está em
// components/conversas (Lista, Cabecalho, Mensagens, Compositor, Ficha) e as regras em lib/conversas/tela.ts.
import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { gql, useMutation, useQuery } from "@apollo/client";
import { ArrowDown, Loader2, MessageCircle, X } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Cabecalho } from "@/components/conversas/Cabecalho";
import { Compositor } from "@/components/conversas/Compositor";
import { Ficha } from "@/components/conversas/Ficha";
import { Lista } from "@/components/conversas/Lista";
import { Mensagens } from "@/components/conversas/Mensagens";
import { MenuMensagem } from "@/components/conversas/MenuMensagem";
import { useIntervaloVisivel } from "@/hooks/useIntervaloVisivel";
import { apiUrl } from "@/lib/api-url";
import { textoParaCopiar } from "@/lib/conversas/copiar";
import { assinatura, janelaFechada, naoLida, quemAtende, type Conversa, type Mensagem } from "@/lib/conversas/tela";
import { avisarTelaInteira } from "@/lib/embutido";
import { cn } from "@/lib/utils";

const GET_ORGS = gql`query GetOrgsConversations { whatsappBusinessOrganizations { id name status } }`;
const SEND_MESSAGE = gql`
  mutation SendMessage($conversationId: String!, $content: String!) {
    sendWhatsappMessage(conversationId: $conversationId, content: $content) { id content type role sentAt status mediaUrl }
  }`;
const SEND_MEDIA = gql`
  mutation SendMedia($conversationId: String!, $mediaUrl: String!, $type: String!, $caption: String) {
    sendWhatsappMedia(conversationId: $conversationId, mediaUrl: $mediaUrl, type: $type, caption: $caption) { id content type role sentAt status mediaUrl }
  }`;
const TAKEOVER = gql`
  mutation Takeover($conversationId: String!, $takeover: Boolean!) {
    takeoverConversation(conversationId: $conversationId, takeover: $takeover) { id humanTakeover }
  }`;
const DEESCALATE = gql`
  mutation Deescalate($conversationId: String!) {
    deescalateConversation(conversationId: $conversationId) { id humanTakeover lead { id status } }
  }`;
const MENSAGENS = `query($id: String!) { getConversationMessages(conversationId: $id) { messages { id content type role sentAt status mediaUrl } } }`;

const CHAVE_RASCUNHOS = "avz-rascunhos"; // sobrevive à atualização automática do app (components/AppVivo.tsx)
const CHAVE_FICHA = "nexo-ai-panel-collapsed"; // "1" = a pessoa fechou a ficha

function Conversas() {
  const params = useSearchParams();
  const { data: orgsData } = useQuery(GET_ORGS);
  const orgs: Array<{ id: string; name: string }> = useMemo(() => orgsData?.whatsappBusinessOrganizations ?? [], [orgsData]);
  const [orgId, setOrgId] = useState("");
  const [busca, setBusca] = useState("");
  const [termo, setTermo] = useState("");
  const [filtro, setFiltro] = useState("all");
  const [conversas, setConversas] = useState<Conversa[]>([]);
  const [esperando, setEsperando] = useState(0);
  const [carregando, setCarregando] = useState(true);
  const [cursor, setCursor] = useState<string | null>(null);
  const [id, setId] = useState<string | null>(null);
  const [conversa, setConversa] = useState<Conversa | null>(null);
  const [mensagens, setMensagens] = useState<Mensagem[]>([]);
  const [abrindo, setAbrindo] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [falha, setFalha] = useState<string | null>(null);
  const [rascunhos, setRascunhos] = useState<Record<string, string>>({}); // um por conversa: o texto nunca vai para outra pessoa
  const [enviando, setEnviando] = useState(false);
  const [subindo, setSubindo] = useState(false);
  const [trocando, setTrocando] = useState(false);
  const [foto, setFoto] = useState<string | null>(null);
  const [menu, setMenu] = useState<Mensagem | null>(null);
  const [copiou, setCopiou] = useState<string | null>(null);
  const [painel, setPainel] = useState<"lista" | "conversa">("lista"); // só no celular
  const [ficha, setFicha] = useState(false);
  const [longe, setLonge] = useState(false);
  const [celular, setCelular] = useState(false);

  const fim = useRef<HTMLDivElement>(null), rolagem = useRef<HTMLDivElement>(null);
  const idAtual = useRef<string | null>(null), marca = useRef(""), primeira = useRef(true), noFim = useRef(true), pedido = useRef(0);

  const [enviarTexto] = useMutation(SEND_MESSAGE);
  const [enviarMidia] = useMutation(SEND_MEDIA);
  const [assumir] = useMutation(TAKEOVER);
  const [devolver] = useMutation(DEESCALATE);

  const irParaOFim = useCallback((suave = true) => {
    noFim.current = true;
    setTimeout(() => fim.current?.scrollIntoView({ behavior: suave ? "smooth" : "instant", block: "end" }), 40);
  }, []);

  // O campo cresceu ou o teclado abriu: quem estava no fim continua vendo a última mensagem.
  const temConversa = conversa?.id === id && !!id;
  useEffect(() => {
    const el = rolagem.current;
    if (!temConversa || !el) return;
    const o = new ResizeObserver(() => { if (noFim.current) el.scrollTop = el.scrollHeight; });
    o.observe(el);
    return () => o.disconnect();
  }, [temConversa]);

  useEffect(() => { if (!orgId && orgs.length) setOrgId(orgs[0].id); }, [orgs, orgId]);
  useEffect(() => { const q = params.get("id"); if (q) { setId(q); setPainel("conversa"); } else setPainel("lista"); }, [params]); // no celular, a conversa aberta está no endereço
  useEffect(() => { const t = setTimeout(() => setTermo(busca.trim()), 250); return () => clearTimeout(t); }, [busca]);
  // A ficha só abre sozinha onde cabe ao lado da conversa.
  useEffect(() => { setFicha(window.matchMedia("(min-width: 1280px)").matches && localStorage.getItem(CHAVE_FICHA) !== "1"); }, []);
  useEffect(() => {
    const q = window.matchMedia("(max-width: 767px)"), ver = () => setCelular(q.matches);
    ver(); q.addEventListener("change", ver);
    return () => q.removeEventListener("change", ver);
  }, []);
  useEffect(() => { try { setRascunhos((r) => ({ ...JSON.parse(sessionStorage.getItem(CHAVE_RASCUNHOS) ?? "{}"), ...r })); } catch { /* sem armazenamento */ } }, []);
  useEffect(() => { if (!copiou) return; const t = setTimeout(() => setCopiou(null), 1600); return () => clearTimeout(t); }, [copiou]);
  const segurou = useRef<(id: string) => void>(() => {});
  segurou.current = (qual) => { const m = mensagens.find((x) => x.id === qual); if (m && textoParaCopiar(m)) setMenu(m); };
  const aoSegurar = useCallback((qual: string) => segurou.current(qual), []);
  const alternarFicha = useCallback(() => setFicha((v) => { localStorage.setItem(CHAVE_FICHA, v ? "1" : "0"); return !v; }), []);

  // ── Lista ─────────────────────────────────────────────────────────────────
  const buscarLista = useCallback(async ({ mais = null as string | null, quieto = false } = {}) => {
    if (!orgId) return;
    const n = ++pedido.current;
    if (!quieto) setCarregando(true);
    try {
      const q = new URLSearchParams({ organizationId: orgId, status: filtro });
      if (termo) q.set("search", termo);
      if (mais) q.set("cursor", mais);
      const r = await fetch(apiUrl(`/api/conversations?${q}`));
      if (!r.ok) return;
      const d = await r.json() as { conversations: Conversa[]; hasMore: boolean; nextCursor: string | null; esperando?: number };
      if (n !== pedido.current) return; // já trocou o filtro ou a busca
      setConversas((antes) => {
        if (mais) return [...antes, ...d.conversations];
        // Em "Não lidas", a que está aberta deixou de contar, mas fica no lugar até a pessoa ir para outra.
        const i = filtro === "esperando" ? antes.findIndex((c) => c.id === idAtual.current) : -1;
        if (i < 0 || d.conversations.some((c) => c.id === antes[i].id)) return d.conversations;
        return [...d.conversations.slice(0, i), antes[i], ...d.conversations.slice(i)];
      });
      setCursor(d.hasMore ? d.nextCursor : null);
      if (d.esperando != null) setEsperando(d.esperando);
      const aberta = idAtual.current;
      if (!aberta) return;
      const nova = d.conversations.find((c) => c.id === aberta);
      if (nova) { setConversa(nova); return; }
      // fora desta lista: busca sozinha, para o topo da conversa continuar certo
      const um = await fetch(apiUrl(`/api/conversations?organizationId=${orgId}&id=${aberta}`)).then((x) => x.json()) as { conversation: Conversa | null };
      if (um.conversation && idAtual.current === aberta) setConversa(um.conversation);
    } catch { /* sem conexão: a próxima repetição tenta de novo */ }
    finally { if (n === pedido.current) setCarregando(false); }
  }, [orgId, termo, filtro]);
  useEffect(() => { void buscarLista(); }, [buscarLista]);
  useIntervaloVisivel(() => void buscarLista({ quieto: true }), 8_000);

  // ── Mensagens ─────────────────────────────────────────────────────────────
  const buscarMensagens = useCallback(async (conv: string, quieto = false) => {
    if (!quieto) { setAbrindo(true); setErro(null); }
    try {
      const r = await fetch(apiUrl("/api/graphql"), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ query: MENSAGENS, variables: { id: conv } }) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const j = await r.json() as { data?: { getConversationMessages?: { messages?: Mensagem[] } }; errors?: Array<{ message: string }> };
      if (j.errors?.length) throw new Error(j.errors.map((e) => e.message).join("; "));
      if (conv !== idAtual.current) return;
      const novas = j.data?.getConversationMessages?.messages ?? [], nova = assinatura(novas);
      if (!primeira.current && nova === marca.current) return; // nada mudou, nem o status
      marca.current = nova;
      setMensagens(novas);
      if (primeira.current) { primeira.current = false; irParaOFim(false); } else if (noFim.current) irParaOFim();
    } catch (e) {
      if (conv !== idAtual.current) return;
      console.error("[conversas] mensagens", e);
      if (!quieto) setErro("Não consegui carregar as mensagens.");
    } finally { if (!quieto && conv === idAtual.current) setAbrindo(false); }
  }, [irParaOFim]);
  useEffect(() => {
    idAtual.current = id;
    if (!id) return;
    primeira.current = true; noFim.current = true; marca.current = "";
    setMensagens([]); setLonge(false); setFalha(null);
    void buscarMensagens(id);
  }, [id, buscarMensagens]);
  useIntervaloVisivel(() => { if (id) void buscarMensagens(id, true); }, 4_000, Boolean(id));

  // ── Celular: conversa em tela cheia e gesto de voltar ─────────────────────
  // Abrir a conversa entra no histórico: o gesto de voltar do iPhone (e o botão do Android) volta para a lista, em vez de sair da tela.
  const entrar = (conv: string) => { if (celular && painel === "lista") window.history.pushState({ conversaAberta: true }, "", `${window.location.pathname}?id=${conv}`); setPainel("conversa"); };
  const voltar = () => {
    if ((window.history.state as { conversaAberta?: boolean } | null)?.conversaAberta) { window.history.back(); return; }
    setPainel("lista");
    if (params.get("id")) window.history.replaceState(null, "", window.location.pathname);
  };
  useEffect(() => {
    const aberta = painel === "conversa";
    document.body.dataset.chatOpen = aberta ? "true" : "false";
    avisarTelaInteira(aberta);
    return () => { delete document.body.dataset.chatOpen; avisarTelaInteira(false); };
  }, [painel]);
  const toque = useRef({ x: 0, y: 0, vale: false });
  const aoTocar = (e: React.TouchEvent) => { const t = e.touches[0]; toque.current = { x: t.clientX, y: t.clientY, vale: t.clientX < 40 }; };
  const aoSoltar = (e: React.TouchEvent) => {
    const { x, y, vale } = toque.current, t = e.changedTouches[0];
    toque.current.vale = false;
    if (vale && t.clientX - x > 70 && Math.abs(t.clientY - y) < 60 && painel === "conversa") voltar();
  };

  // ── Quem atende ───────────────────────────────────────────────────────────
  const aplicar = useCallback((conv: string, muda: (c: Conversa) => Conversa) => {
    setConversas((l) => l.map((c) => c.id === conv ? muda(c) : c));
    setConversa((c) => c?.id === conv ? muda(c) : c);
  }, []);
  // ── Lidas ─────────────────────────────────────────────────────────────────
  // Está na tela: vista até a última mensagem do cliente. No celular, só com a conversa aberta (a lista cobre tudo).
  const naTela = !celular || painel === "conversa", tratada = useRef<string | null>(null); // uma tentativa por mensagem: se falhar, abrir de novo repete
  const ultimaDele = useMemo(() => [...mensagens].reverse().find((m) => m.role === "USER")?.sentAt ?? null, [mensagens]);
  const gravarVisto = useCallback(async (conv: string, ate: string | null) => {
    aplicar(conv, (c) => ({ ...c, vistoEm: ate }));
    await fetch(apiUrl(`/api/conversations/${conv}/visto`), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ate }) }).catch(() => {});
    await buscarLista({ quieto: true });
  }, [aplicar, buscarLista]);
  const visto = conversa?.id === id ? conversa?.vistoEm : undefined;
  useEffect(() => {
    if (!id || !naTela || !ultimaDele || visto === undefined || tratada.current === id + ultimaDele) return;
    if (visto && Date.parse(visto) >= Date.parse(ultimaDele)) return;
    tratada.current = id + ultimaDele;
    void gravarVisto(id, ultimaDele);
  }, [id, naTela, ultimaDele, visto, gravarVisto]);
  const marcarNaoLida = () => {
    if (!id || !ultimaDele) return;
    tratada.current = id + ultimaDele; // senão a tela marcaria como lida de novo na mesma hora
    if (window.innerWidth < 1280) setFicha(false);
    if (painel === "conversa") voltar();
    void gravarVisto(id, null);
  };
  const visiveis = filtro === "esperando" ? conversas.filter((c) => naoLida(c, new Date()) || (c.id === id && naTela)) : conversas;

  const passarParaMim = useCallback(async (conv: string) => {
    await assumir({ variables: { conversationId: conv, takeover: true } });
    aplicar(conv, (c) => ({ ...c, humanTakeover: true }));
  }, [assumir, aplicar]);
  const trocar = async (para: "ia" | "voce") => {
    if (!conversa || trocando) return;
    const conv = conversa;
    setTrocando(true); setFalha(null);
    try {
      if (para === "voce") await passarParaMim(conv.id);
      else if (conv.lead?.status === "ESCALATED") {
        await devolver({ variables: { conversationId: conv.id } });
        aplicar(conv.id, (c) => ({ ...c, humanTakeover: false, lead: c.lead ? { ...c.lead, status: "OPEN" } : c.lead }));
      } else {
        await assumir({ variables: { conversationId: conv.id, takeover: false } });
        aplicar(conv.id, (c) => ({ ...c, humanTakeover: false }));
      }
    } catch (e) { console.error("[conversas] trocar", e); setFalha("Não consegui trocar quem atende. Tente de novo."); }
    finally { setTrocando(false); }
  };
  /** Quem escreve assume: a IA para antes de a mensagem sair, para os dois não falarem juntos. */
  const comigo = conversa?.humanTakeover ?? false;
  const antesDeEnviar = useCallback(async () => { if (id && !comigo) await passarParaMim(id); }, [id, comigo, passarParaMim]);

  // ── Enviar ────────────────────────────────────────────────────────────────
  const texto = id ? rascunhos[id] ?? "" : "";
  const escrever = useCallback((conv: string, t: string) => setRascunhos((r) => {
    const n = { ...r, [conv]: t };
    try { sessionStorage.setItem(CHAVE_RASCUNHOS, JSON.stringify(Object.fromEntries(Object.entries(n).filter(([, v]) => v)))); } catch { /* sem armazenamento */ }
    return n;
  }), []);
  const provisoria = (content: string, type: string): Mensagem => ({ id: `opt-${Date.now()}`, content, role: "ASSISTANT", sentAt: new Date().toISOString(), type, status: "SENDING" });
  const tirar = (m: Mensagem) => setMensagens((l) => l.filter((x) => x.id !== m.id));

  const enviar = async () => {
    const content = texto.trim(), conv = id;
    if (!content || !conv || enviando) return;
    const m = provisoria(content, "TEXT");
    setEnviando(true); setFalha(null); escrever(conv, "");
    setMensagens((l) => [...l, m]); irParaOFim();
    try {
      await antesDeEnviar();
      await enviarTexto({ variables: { conversationId: conv, content } });
      if (idAtual.current === conv) { marca.current = ""; await buscarMensagens(conv, true); }
    } catch (e) {
      console.error("[conversas] enviar", e);
      escrever(conv, content);
      if (idAtual.current === conv) { tirar(m); setFalha("A mensagem não foi enviada. O texto continua no campo."); }
    } finally { setEnviando(false); }
  };
  const mandarArquivo = async (arquivo: File) => {
    const conv = id;
    if (!conv || subindo) return;
    const type = arquivo.type.startsWith("video/") ? "VIDEO" : "IMAGE", m = provisoria(type === "VIDEO" ? "[Vídeo]" : "[Imagem]", type);
    setSubindo(true); setFalha(null);
    setMensagens((l) => [...l, m]); irParaOFim();
    try {
      const corpo = new FormData(); corpo.append("file", arquivo);
      const r = await fetch(apiUrl("/api/upload"), { method: "POST", body: corpo });
      if (!r.ok) throw new Error("upload");
      const { url } = await r.json() as { url: string };
      await antesDeEnviar();
      await enviarMidia({ variables: { conversationId: conv, mediaUrl: url, type } });
      if (idAtual.current === conv) { marca.current = ""; await buscarMensagens(conv, true); }
    } catch (e) {
      console.error("[conversas] arquivo", e);
      if (idAtual.current === conv) { tirar(m); setFalha("O arquivo não foi enviado. Tente de novo."); }
    } finally { setSubindo(false); }
  };
  const aoEnviarAudio = useCallback(async () => { if (id) { await buscarMensagens(id, true); irParaOFim(); } }, [id, buscarMensagens, irParaOFim]);

  const aberta = conversa && conversa.id === id ? conversa : null;
  return (
    <div className="relative flex h-full min-h-0 flex-1 overflow-hidden bg-popover">
      {foto && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-marinho/90 p-4" onClick={() => setFoto(null)}>
          <button type="button" aria-label="Fechar foto" onClick={() => setFoto(null)} className="tap-target absolute right-4 top-4 grid place-items-center rounded-full bg-marinho text-creme"><X className="h-6 w-6" /></button>
          <img src={foto} alt="Foto ampliada" className="max-h-full max-w-full rounded-lg object-contain" onClick={(e) => e.stopPropagation()} />
        </div>
      )}

      <aside aria-label="Lista de conversas" className={cn("min-h-0 shrink-0 flex-col border-r border-border/70 md:flex md:w-[320px] lg:w-[340px]", painel === "lista" ? "flex w-full" : "hidden")}>
        <Lista conversas={visiveis} selecionada={id} busca={busca} aoBuscar={setBusca} filtro={filtro} aoFiltrar={setFiltro} esperando={esperando}
          carregando={carregando} temMais={!!cursor} aoCarregarMais={() => void buscarLista({ mais: cursor })}
          aoAbrir={(c) => { tratada.current = null; if (c.id === id && ultimaDele && naoLida(c, new Date())) void gravarVisto(c.id, ultimaDele); setId(c.id); setConversa(c); entrar(c.id); }}
          topo={orgs.length > 1 && (
            <Select value={orgId} onValueChange={setOrgId}>
              <SelectTrigger className="h-10 text-[13px]" aria-label="Empresa"><SelectValue /></SelectTrigger>
              <SelectContent>{orgs.map((o) => <SelectItem key={o.id} value={o.id}>{o.name}</SelectItem>)}</SelectContent>
            </Select>
          )} />
      </aside>

      <section aria-label="Conversa" onTouchStart={aoTocar} onTouchEnd={aoSoltar} className={cn("relative min-h-0 min-w-0 flex-1 flex-col md:flex", painel === "conversa" ? "flex" : "hidden")}>
        {!aberta ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center text-muted-foreground">
            {id ? <Loader2 className="h-6 w-6 animate-spin" /> : <><MessageCircle className="h-10 w-10 opacity-25" /><p className="text-[15px] font-semibold text-foreground">Escolha uma conversa</p>
              <p className="text-sm">{esperando > 0 ? `${esperando} ${esperando === 1 ? "conversa não lida" : "conversas não lidas"}.` : "Nenhuma conversa sem ler."}</p></>}
          </div>
        ) : <>
          <Cabecalho conversa={aberta} trocando={trocando} aoTrocar={(p) => void trocar(p)} aoVoltar={() => { setFicha((v) => v && window.innerWidth >= 1280); voltar(); }} ficha={ficha} aoFicha={alternarFicha} />
          <div ref={rolagem} onScroll={() => {
            const el = rolagem.current; if (!el) return;
            const falta = el.scrollHeight - el.scrollTop - el.clientHeight;
            noFim.current = falta < 60; setLonge(falta > 400);
          }} className="min-h-0 flex-1 overflow-y-auto px-3 momentum-scroll scrollbar-thin md:px-5">
            {abrindo && !mensagens.length && <div className="flex justify-center py-16"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" aria-label="Carregando mensagens" /></div>}
            {erro && !mensagens.length && <div className="flex flex-col items-center gap-3 py-16 text-center"><p className="text-sm">{erro}</p>
              <button type="button" onClick={() => id && void buscarMensagens(id)} className="h-10 rounded-full bg-muted px-4 text-[13.5px] font-semibold">Tentar de novo</button></div>}
            <Mensagens mensagens={mensagens} aoAmpliar={setFoto} aoSegurar={aoSegurar} />
            <div ref={fim} />
          </div>
          <div className="relative">
            {copiou && <p role="status" className="pointer-events-none absolute bottom-full left-1/2 z-20 mb-2 -translate-x-1/2 whitespace-nowrap rounded-full bg-primary px-4 py-2 text-[13px] font-semibold text-primary-foreground shadow-suave">{copiou}</p>}
            {longe && <button type="button" onClick={() => irParaOFim()} aria-label="Ir para a última mensagem" className="absolute bottom-full right-4 z-20 mb-2 grid h-10 w-10 place-items-center rounded-full border border-border bg-popover shadow-suave press-scale"><ArrowDown className="h-5 w-5" /></button>}
            {falha && <p role="alert" className="mx-auto flex max-w-[780px] items-center justify-between gap-3 px-5 text-[13px] font-semibold text-destructive-texto">{falha}<button type="button" aria-label="Fechar aviso" onClick={() => setFalha(null)} className="grid h-9 w-9 shrink-0 place-items-center"><X className="h-4 w-4" /></button></p>}
          </div>
          <Compositor conversaId={aberta.id} texto={texto} aoEscrever={(t) => escrever(aberta.id, t)} aoEnviar={() => void enviar()} enviando={enviando}
            aoArquivo={(f) => void mandarArquivo(f)} subindo={subindo} antesDeEnviar={antesDeEnviar} aoEnviarAudio={aoEnviarAudio}
            comIa={quemAtende(aberta) === "ia"} foraDaJanela={janelaFechada(mensagens, new Date())} />
        </>}
      </section>

      {menu && <MenuMensagem mensagem={menu} aoFechar={() => setMenu(null)} aoCopiar={(ok) => setCopiou(ok ? "Copiado" : "Não consegui copiar")} />}

      {aberta && ficha && <>
        <button type="button" aria-label="Fechar ficha" onClick={alternarFicha} className="absolute inset-0 z-40 bg-marinho/40 xl:hidden" />
        <aside aria-label="Ficha do cliente" className="absolute inset-y-0 right-0 z-50 w-full max-w-[360px] border-l border-border/70 vidro-forte xl:static xl:z-auto xl:w-[300px] xl:shrink-0 xl:bg-none xl:shadow-none">
          <Ficha conversa={aberta} aoFechar={alternarFicha} aoRecarregar={() => { primeira.current = true; void buscarMensagens(aberta.id); }}
            aoNaoLida={quemAtende(aberta) === "voce" && aberta.messages[0]?.role === "USER" ? marcarNaoLida : undefined} />
        </aside>
      </>}
    </div>
  );
}

export default function PaginaConversas() {
  return (
    <Suspense fallback={<div className="flex h-full flex-1 items-center justify-center text-sm text-muted-foreground">Carregando conversas…</div>}>
      <Conversas />
    </Suspense>
  );
}
