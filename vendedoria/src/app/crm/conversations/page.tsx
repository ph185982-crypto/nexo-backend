"use client";
import { useIntervaloVisivel } from "@/hooks/useIntervaloVisivel";

import React, { Suspense, useState, useEffect, useCallback, useRef } from "react";
import { useSearchParams } from "next/navigation";
import { useQuery, useMutation, gql } from "@apollo/client";
import {
  MessageSquare, Search, RefreshCw, Clock,
  ChevronLeft, ChevronRight, Loader2, Send, Bot, UserCheck,
  AlertTriangle, CheckCheck, Check, Image as ImageIcon,
  Video, ShieldOff, MoreVertical, X, MapPin,
  Zap, TrendingUp, Info, Smile, Play, Pause,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { avisarTelaInteira } from "@/lib/embutido";
import { apiUrl } from "@/lib/api-url";

// ── GraphQL ───────────────────────────────────────────────────────────────────

const GET_ORGS = gql`
  query GetOrgsConversations {
    whatsappBusinessOrganizations { id name status }
  }
`;

const SEND_MESSAGE = gql`
  mutation SendMessage($conversationId: String!, $content: String!) {
    sendWhatsappMessage(conversationId: $conversationId, content: $content) {
      id content type role sentAt status mediaUrl
    }
  }
`;

const SEND_MEDIA = gql`
  mutation SendMedia($conversationId: String!, $mediaUrl: String!, $type: String!, $caption: String) {
    sendWhatsappMedia(conversationId: $conversationId, mediaUrl: $mediaUrl, type: $type, caption: $caption) {
      id content type role sentAt status mediaUrl
    }
  }
`;

const TAKEOVER = gql`
  mutation Takeover($conversationId: String!, $takeover: Boolean!) {
    takeoverConversation(conversationId: $conversationId, takeover: $takeover) {
      id humanTakeover
    }
  }
`;

const DEESCALATE = gql`
  mutation Deescalate($conversationId: String!) {
    deescalateConversation(conversationId: $conversationId) {
      id humanTakeover lead { id status }
    }
  }
`;

// ── Types ─────────────────────────────────────────────────────────────────────

interface LastMessage { content: string; role: string; sentAt: string; type: string }
interface FollowUp { status: string; step: number; nextSendAt: string }
interface Lead { id: string; profileName: string | null; phoneNumber: string; status: string }
interface Conversation {
  id: string;
  customerWhatsappBusinessId: string;
  profileName: string | null;
  lastMessageAt: string | null;
  isActive: boolean;
  humanTakeover: boolean;
  aiLockUntil: string | null;
  etapa: string;
  localizacaoRecebida: boolean;
  lead: Lead | null;
  messages: LastMessage[];
  followUp: FollowUp | null;
}
interface Message {
  id: string; content: string; role: string; sentAt: string; type: string; status?: string; mediaUrl?: string | null;
}

// ── Emoji picker data ─────────────────────────────────────────────────────────
const EMOJI_LIST = [
  "😀","😂","🥲","😊","😍","🤩","😎","🤔","😮","😢","😡","🥹",
  "😆","🤣","😅","🫡","😇","😋","😜","🤪","😏","😒","😔","😴",
  "👍","👎","👋","🙌","👏","🤝","💪","🫶","🤜","🤛","🤞","✌️",
  "❤️","🧡","💛","💚","💙","💜","🖤","🤍","💔","❤️‍🔥","✅","❌",
  "🌟","⭐","🔥","💧","🌈","☀️","🌙","⚡","🎯","💡","📌","🚀",
  "🎉","🎊","🏆","🥇","🎁","🎂","🎈","🎀","🍾","🥂","🪄","🎶",
  "🍕","🍔","🌮","🍜","🍣","🍰","🍪","☕","🧃","🍺","🥤","🍭",
  "💰","💳","📦","🚗","🏠","📱","💻","📷","🎥","🗓️","⏰","🔑",
];

// ── Audio player component ────────────────────────────────────────────────────
function AudioPlayer({ url }: { url: string }) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying]   = useState(false);
  const [progress, setProgress] = useState(0);
  const [duration, setDuration] = useState(0);

  const toggle = () => {
    const a = audioRef.current;
    if (!a) return;
    if (playing) { a.pause(); setPlaying(false); }
    else { void a.play().then(() => setPlaying(true)).catch(() => {}); }
  };

  const fmt = (s: number) => `${Math.floor(s / 60)}:${Math.floor(s % 60).toString().padStart(2, "0")}`;

  return (
    <div className="flex items-center gap-2 min-w-[180px] max-w-[240px]">
      <audio
        ref={audioRef}
        src={url}
        onTimeUpdate={() => { const a = audioRef.current; if (a) setProgress(a.currentTime / (a.duration || 1)); }}
        onLoadedMetadata={() => { const a = audioRef.current; if (a) setDuration(a.duration); }}
        onEnded={() => setPlaying(false)}
      />
      <button
        type="button"
        onClick={toggle}
        className="w-8 h-8 rounded-full bg-primary/20 hover:bg-primary/30 flex items-center justify-center shrink-0 transition-colors"
      >
        {playing ? <Pause className="w-3.5 h-3.5 text-primary" /> : <Play className="w-3.5 h-3.5 text-primary ml-0.5" />}
      </button>
      <div className="flex-1 flex flex-col gap-1">
        <div className="w-full h-1 bg-black/10 dark:bg-white/10 rounded-full overflow-hidden">
          <div className="h-full bg-primary rounded-full transition-all" style={{ width: `${progress * 100}%` }} />
        </div>
        <span className="text-[10px] opacity-60">{duration > 0 ? fmt(duration) : "🎙 áudio"}</span>
      </div>
    </div>
  );
}

// ── Constants ─────────────────────────────────────────────────────────────────

const STATUS_COLORS: Record<string, string> = {
  OPEN:      "bg-secondary text-primary",
  ESCALATED: "bg-orange-100 text-orange-700 dark:bg-orange-950 dark:text-orange-400",
  BLOCKED:   "bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-400",
  CLOSED:    "bg-muted text-muted-foreground",
};
const STATUS_LABELS: Record<string, string> = {
  OPEN: "Aberto", ESCALATED: "Escalado", BLOCKED: "Bloqueado", CLOSED: "Fechado",
};

function isAiProcessing(conv: Conversation): boolean {
  return !!conv.aiLockUntil && new Date(conv.aiLockUntil).getTime() > Date.now();
}

function timeAgo(dateStr: string | null): string {
  if (!dateStr) return "—";
  const diff = Date.now() - new Date(dateStr).getTime();
  const m = Math.floor(diff / 60000);
  if (m < 1) return "agora";
  if (m < 60) return `${m}min`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h`;
  return `${Math.floor(h / 24)}d`;
}

function formatTime(iso: string) {
  return new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
}

function getContactName(conv: Conversation): string {
  return conv.lead?.profileName ?? conv.profileName ?? conv.customerWhatsappBusinessId;
}

function getContactInitial(conv: Conversation): string {
  return (getContactName(conv)?.[0] ?? "?").toUpperCase();
}

// Format Brazilian phone for display
function formatPhone(raw: string): string {
  const d = raw.replace(/\D/g, "");
  const local = d.startsWith("55") && d.length > 11 ? d.slice(2) : d;
  if (local.length === 11) return `(${local.slice(0,2)}) ${local.slice(2,7)}-${local.slice(7)}`;
  if (local.length === 10) return `(${local.slice(0,2)}) ${local.slice(2,6)}-${local.slice(6)}`;
  return local || raw;
}

const AVATAR_COLORS = [
  "bg-indigo-500 text-white",
  "bg-primary text-primary-foreground",
  "bg-amber-500 text-white",
  "bg-rose-500 text-white",
  "bg-sky-500 text-white",
  "bg-violet-500 text-white",
  "bg-orange-500 text-white",
];
function avatarColor(name: string): string {
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) & 0xffff;
  return AVATAR_COLORS[h % AVATAR_COLORS.length];
}

/** Resolve WhatsApp raw media_id to proxy URL; pass through full URLs (Cloudinary etc.) */
function resolveMedia(mediaUrl: string): string {
  if (mediaUrl.startsWith("http://") || mediaUrl.startsWith("https://")) return mediaUrl;
  return `/api/whatsapp/media/${mediaUrl}`;
}

function ContactCard({ content }: { content: string }) {
  const nome   = content.match(/nome="([^"]+)"/)?.[1]  ?? "Contato";
  const phones = content.match(/phones="([^"]+)"/)?.[1] ?? null;
  const email  = content.match(/email="([^"]+)"/)?.[1]  ?? null;
  const org    = content.match(/org="([^"]+)"/)?.[1]    ?? null;
  return (
    <div className="flex items-start gap-3 p-3 rounded-lg border border-black/10 dark:border-white/10 bg-white/60 dark:bg-white/5 min-w-[200px] max-w-[260px]">
      <div className="w-9 h-9 rounded-full bg-secondary flex items-center justify-center shrink-0 text-base">👤</div>
      <div className="flex flex-col gap-0.5 min-w-0">
        <span className="font-semibold text-sm truncate">{nome}</span>
        {org    && <span className="text-xs opacity-60 truncate">{org}</span>}
        {phones && <span className="text-xs opacity-70 truncate">📞 {phones}</span>}
        {email  && <span className="text-xs opacity-70 truncate">✉️ {email}</span>}
      </div>
    </div>
  );
}

function MessageContent({ msg, onImageClick }: { msg: Message; onImageClick?: (url: string) => void }) {
  if (msg.type === "IMAGE") {
    if (msg.mediaUrl) {
      const src = resolveMedia(msg.mediaUrl);
      return (
        <img
          src={src}
          alt="imagem"
          className="max-w-full rounded-lg cursor-pointer object-cover"
          style={{ maxHeight: 240 }}
          onClick={() => onImageClick?.(src)}
          loading="lazy"
        />
      );
    }
    return <span className="flex items-center gap-1.5 italic opacity-80 text-sm"><ImageIcon className="w-4 h-4 shrink-0" /> Imagem</span>;
  }
  if (msg.type === "VIDEO") {
    if (msg.mediaUrl) return (
      <video
        src={resolveMedia(msg.mediaUrl)}
        controls
        playsInline
        className="max-w-full rounded-lg"
        style={{ maxHeight: 260 }}
      />
    );
    return <span className="flex items-center gap-1.5 italic opacity-80 text-sm"><Video className="w-4 h-4 shrink-0" /> Vídeo</span>;
  }
  if (msg.type === "AUDIO") {
    if (msg.mediaUrl) return <AudioPlayer url={resolveMedia(msg.mediaUrl)} />;
    return <span className="italic opacity-80 text-sm">🎙 Áudio</span>;
  }
  if (msg.type === "LOCATION") {
    const m = msg.content.match(/lat:([-\d.]+)\s+lng:([-\d.]+)/);
    const lat = m?.[1]; const lng = m?.[2];
    const mapsUrl = lat && lng ? `https://www.google.com/maps?q=${lat},${lng}` : null;
    const label = msg.content.match(/ponto:\s*([^|]+)/)?.[1]?.trim()
      ?? msg.content.match(/endereço:\s*([^|]+)/)?.[1]?.trim()
      ?? null;
    return (
      <a href={mapsUrl ?? "#"} target="_blank" rel="noopener noreferrer"
        className="flex items-center gap-2 p-3 rounded-lg border border-black/10 dark:border-white/10 bg-white/60 dark:bg-white/5 hover:bg-white/80 transition-colors min-w-[180px]">
        <MapPin className="w-5 h-5 shrink-0 text-primary" />
        <div className="flex flex-col">
          <span className="text-xs font-medium">{label ?? "Localização"}</span>
          <span className="text-[10px] opacity-60 text-blue-600">Abrir no mapa →</span>
        </div>
      </a>
    );
  }
  if (msg.content.startsWith("[CONTATO_CARD]")) {
    return <ContactCard content={msg.content} />;
  }
  return <p className="whitespace-pre-wrap break-words leading-[1.45] text-[15px]">{msg.content}</p>;
}

// ── Avatar Component ─────────────────────────────────────────────────────────

function Avatar({ conv, size = "md" }: { conv: Conversation; size?: "sm" | "md" | "lg" }) {
  const status = conv.lead?.status ?? "OPEN";
  const sizeClass = { sm: "w-8 h-8 text-xs", md: "w-10 h-10 text-sm", lg: "w-12 h-12 text-base" }[size];
  const dotColor = {
    OPEN: "bg-green-500", ESCALATED: "bg-orange-500",
    BLOCKED: "bg-red-500", CLOSED: "bg-muted-foreground/40",
  }[status] ?? "bg-muted-foreground/40";

  return (
    <div className="relative shrink-0">
      <div className={cn("rounded-full font-semibold flex items-center justify-center", avatarColor(getContactName(conv)), sizeClass)}>
        {getContactInitial(conv)}
      </div>
      <span className={cn("absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full border-2 border-card", dotColor)} />
    </div>
  );
}

// ── Main Component ────────────────────────────────────────────────────────────

function ConversationsContent() {
  const searchParams = useSearchParams();

  const { data: orgsData } = useQuery(GET_ORGS);
  const orgs: Array<{ id: string; name: string }> = orgsData?.whatsappBusinessOrganizations ?? [];

  const [orgId, setOrgId]               = useState("");
  const [search, setSearch]             = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [loading, setLoading]           = useState(false);
  const [hasMore, setHasMore]           = useState(false);
  const [nextCursor, setNextCursor]     = useState<string | null>(null);
  const [selectedId, setSelectedId]     = useState<string | null>(null);
  const [selectedConv, setSelectedConv] = useState<Conversation | null>(null);
  const [messages, setMessages]         = useState<Message[]>([]);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [msgError, setMsgError]         = useState<string | null>(null);
  const [msgInput, setMsgInput]         = useState("");
  const [sending, setSending]           = useState(false);
  const [takingOver, setTakingOver]     = useState(false);
  const [deescalating, setDeescalating] = useState(false);
  const [diagResult, setDiagResult]     = useState<Record<string, unknown> | null>(null);
  const [diagLoading, setDiagLoading]   = useState(false);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [uploadingMedia, setUploadingMedia]   = useState(false);
  const [lightboxUrl, setLightboxUrl]         = useState<string | null>(null);
  // Mobile: "list" = show conversation list; "chat" = show chat panel
  const [mobilePanel, setMobilePanel]   = useState<"list" | "chat">("list");
  const [showSearch, setShowSearch]     = useState(false);
  // Lazy init lê a preferência salva — evita "piscar" expandido antes de recolher.
  const [infoPanelCollapsed, setInfoPanelCollapsed] = useState(() => {
    if (typeof window === "undefined") return false;
    return window.localStorage.getItem("nexo-ai-panel-collapsed") === "1";
  });
  const toggleInfoPanel = () =>
    setInfoPanelCollapsed((v) => {
      const next = !v;
      window.localStorage.setItem("nexo-ai-panel-collapsed", next ? "1" : "0");
      return next;
    });
  // Aparece quando o usuário rolou pra cima no histórico
  const [showJumpToLatest, setShowJumpToLatest] = useState(false);

  const messagesEndRef       = useRef<HTMLDivElement>(null);
  const messagesContainerRef = useRef<HTMLDivElement>(null);
  const prevLastMsgIdRef     = useRef<string>("");
  const prevMsgCountRef      = useRef(0);
  const currentConvIdRef     = useRef<string | null>(null);
  const isFirstLoadRef       = useRef(false);
  const atBottomRef          = useRef(true);
  const inputRef             = useRef<HTMLTextAreaElement>(null);
  const fileInputRef         = useRef<HTMLInputElement>(null);
  const emojiPickerRef       = useRef<HTMLDivElement>(null);

  const handleContainerScroll = useCallback(() => {
    const el = messagesContainerRef.current;
    if (!el) return;
    const dist = el.scrollHeight - el.scrollTop - el.clientHeight;
    atBottomRef.current = dist < 60;
    setShowJumpToLatest(dist > 400);
  }, []);

  const scrollToLatest = useCallback(() => {
    atBottomRef.current = true;
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, []);

  const [sendMessage]        = useMutation(SEND_MESSAGE);
  const [sendMedia]          = useMutation(SEND_MEDIA);
  const [takeoverMutation]   = useMutation(TAKEOVER);
  const [deescalateMutation] = useMutation(DEESCALATE);

  // Auto-select org
  useEffect(() => {
    if (!orgId && orgs.length > 0) setOrgId(orgs[0].id);
  }, [orgs, orgId]);

  // Open conversation from URL param (?id=xxx)
  useEffect(() => {
    const idParam = searchParams.get("id");
    if (idParam) { setSelectedId(idParam); setMobilePanel("chat"); }
  }, [searchParams]);

  // ── Fetch conversation list ──────────────────────────────────────────────────
  const fetchConversations = useCallback(async (reset = true) => {
    if (!orgId) return;
    if (reset) setLoading(true);
    try {
      const cursor = reset ? "" : (nextCursor ?? "");
      const params = new URLSearchParams({ organizationId: orgId, status: statusFilter });
      if (search) params.set("search", search);
      if (cursor) params.set("cursor", cursor);
      const res = await fetch(apiUrl(`/api/conversations?${params}`));
      const data = await res.json() as {
        conversations: Conversation[];
        hasMore: boolean;
        nextCursor: string | null;
      };
      setConversations(prev => reset ? data.conversations : [...prev, ...data.conversations]);
      setHasMore(data.hasMore);
      setNextCursor(data.nextCursor);
      // Keep selectedConv in sync with the refreshed list
      const selId = currentConvIdRef.current;
      if (selId) {
        const fresh = data.conversations.find(c => c.id === selId);
        if (fresh) {
          setSelectedConv(fresh);
        } else if (reset) {
          // Conversation not in this batch — fetch individually so the chat header stays visible
          fetch(apiUrl(`/api/conversations?organizationId=${orgId}&id=${selId}`))
            .then(r => r.json())
            .then((d: { conversation: Conversation | null }) => { if (d.conversation) setSelectedConv(d.conversation); })
            .catch(() => {});
        }
      }
    } finally {
      if (reset) setLoading(false);
    }
  }, [orgId, search, statusFilter, nextCursor]);

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { fetchConversations(true); }, [orgId, search, statusFilter]);

  useIntervaloVisivel(() => fetchConversations(true), 8_000);

  // ── Fetch messages ────────────────────────────────────────────────────────────
  const fetchMessages = useCallback(async (convId: string, silent = false) => {
    if (!silent) { setLoadingMessages(true); setMsgError(null); }
    try {
      const res = await fetch(apiUrl(`/api/graphql`), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          query: `query($id: String!) {
            getConversationMessages(conversationId: $id) {
              messages { id content type role sentAt status mediaUrl }
            }
          }`,
          variables: { id: convId },
        }),
      });

      if (!res.ok) {
        const text = await res.text().catch(() => "");
        throw new Error(`HTTP ${res.status}: ${text.slice(0, 200)}`);
      }

      const json = await res.json() as {
        data?: { getConversationMessages?: { messages?: Message[] } };
        errors?: Array<{ message: string }>;
      };

      if (json.errors?.length) {
        throw new Error(json.errors.map(e => e.message).join("; "));
      }

      const newMsgs = json.data?.getConversationMessages?.messages ?? [];
      const newLastId = newMsgs[newMsgs.length - 1]?.id ?? "";
      // Stale-request guard: discard if user switched conversations while fetch was in-flight
      if (convId !== currentConvIdRef.current) return;

      const isFirstLoad = isFirstLoadRef.current;
      const hasNewMessages = newMsgs.length > prevMsgCountRef.current;

      // Skip state update entirely if content is identical (avoids re-render + scroll fight)
      if (!isFirstLoad && newLastId === prevLastMsgIdRef.current && newMsgs.length === prevMsgCountRef.current) {
        return;
      }

      setMessages(newMsgs);
      prevLastMsgIdRef.current = newLastId;
      prevMsgCountRef.current  = newMsgs.length;

      if (isFirstLoad) {
        // First load of this conversation: jump instantly to bottom
        isFirstLoadRef.current = false;
        atBottomRef.current = true;
        setTimeout(() => messagesEndRef.current?.scrollIntoView({ behavior: "instant" }), 50);
      } else if (hasNewMessages && atBottomRef.current) {
        // New message arrived and user is already at bottom: smooth scroll
        setTimeout(() => messagesEndRef.current?.scrollIntoView({ behavior: "smooth" }), 80);
      }
    } catch (err) {
      if (convId !== currentConvIdRef.current) return;
      const msg = err instanceof Error ? err.message : String(err);
      console.error("[fetchMessages]", msg);
      if (!silent) setMsgError(msg);
    } finally {
      if (!silent) setLoadingMessages(false);
    }
  }, []);

  useEffect(() => {
    if (selectedId) {
      currentConvIdRef.current = selectedId;
      isFirstLoadRef.current   = true;
      atBottomRef.current      = true;
      prevMsgCountRef.current  = 0;
      prevLastMsgIdRef.current = "";
      fetchMessages(selectedId);
    } else {
      currentConvIdRef.current = null;
    }
  }, [selectedId, fetchMessages]);

  useIntervaloVisivel(() => { if (selectedId) fetchMessages(selectedId, true); }, 4_000, Boolean(selectedId));

  // ── Select conversation ───────────────────────────────────────────────────────
  const selectConversation = useCallback((id: string, conv?: Conversation) => {
    setSelectedId(id);
    if (conv) setSelectedConv(conv);
    setMobilePanel("chat");
  }, []);

  const handleBackToList = useCallback(() => {
    setMobilePanel("list");
    // Keep selectedId so desktop stays selected
  }, []);

  // No mobile, dentro do chat a MobileTabBar sai de cena (CSS lê esse atributo)
  useEffect(() => {
    const aberto = mobilePanel === "chat";
    document.body.dataset.chatOpen = aberto ? "true" : "false";
    avisarTelaInteira(aberto);
    return () => { delete document.body.dataset.chatOpen; avisarTelaInteira(false); };
  }, [mobilePanel]);

  // Swipe da borda esquerda para voltar à lista — gesto padrão do iOS
  const swipeRef = useRef<{ x: number; y: number; active: boolean }>({ x: 0, y: 0, active: false });
  const handleTouchStart = useCallback((e: React.TouchEvent) => {
    const t = e.touches[0];
    // Só conta como "voltar" se o toque começar perto da borda esquerda
    swipeRef.current = { x: t.clientX, y: t.clientY, active: t.clientX < 40 };
  }, []);
  const handleTouchEnd = useCallback((e: React.TouchEvent) => {
    if (!swipeRef.current.active) return;
    swipeRef.current.active = false;
    const t = e.changedTouches[0];
    const dx = t.clientX - swipeRef.current.x;
    const dy = Math.abs(t.clientY - swipeRef.current.y);
    // Horizontal o suficiente e claramente mais horizontal que vertical
    if (dx > 70 && dy < 60) handleBackToList();
  }, [handleBackToList]);

  // ── De-escalate ───────────────────────────────────────────────────────────────
  const handleDeescalate = useCallback(async () => {
    if (!selectedId || deescalating) return;
    setDeescalating(true);
    try {
      await deescalateMutation({ variables: { conversationId: selectedId } });
      const patch = (c: Conversation) =>
        c.id === selectedId
          ? { ...c, humanTakeover: false, lead: c.lead ? { ...c.lead, status: "OPEN" } : c.lead }
          : c;
      setConversations(prev => prev.map(patch));
      setSelectedConv(prev => prev ? patch(prev) : prev);
    } finally { setDeescalating(false); }
  }, [selectedId, deescalating, deescalateMutation]);

  // ── Takeover toggle ───────────────────────────────────────────────────────────
  const handleTakeover = useCallback(async (takeover: boolean) => {
    if (!selectedId || takingOver) return;
    setTakingOver(true);
    try {
      await takeoverMutation({ variables: { conversationId: selectedId, takeover } });
      const patch = (c: Conversation) =>
        c.id === selectedId ? { ...c, humanTakeover: takeover } : c;
      setConversations(prev => prev.map(patch));
      setSelectedConv(prev => prev ? patch(prev) : prev);
      if (takeover) setTimeout(() => inputRef.current?.focus(), 100);
    } finally { setTakingOver(false); }
  }, [selectedId, takingOver, takeoverMutation]);

  // ── Send message ──────────────────────────────────────────────────────────────
  const handleSend = useCallback(async () => {
    const content = msgInput.trim();
    if (!content || !selectedId || sending) return;
    setMsgInput("");
    setSending(true);
    const optimistic: Message = {
      id: `opt-${Date.now()}`, content, role: "ASSISTANT",
      sentAt: new Date().toISOString(), type: "TEXT", status: "SENDING",
    };
    setMessages(prev => [...prev, optimistic]);
    setTimeout(() => messagesEndRef.current?.scrollIntoView({ behavior: "smooth" }), 50);
    try {
      await sendMessage({ variables: { conversationId: selectedId, content } });
      await fetchMessages(selectedId, true);
    } catch (e) {
      console.error(e);
      setMessages(prev => prev.filter(m => m.id !== optimistic.id));
      setMsgInput(content);
    } finally { setSending(false); }
  }, [msgInput, selectedId, sending, sendMessage, fetchMessages]);

  // ── File upload (image / video) ───────────────────────────────────────────────
  const handleFileSelected = useCallback(async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !selectedId) return;
    const type = file.type.startsWith("video/") ? "VIDEO" : "IMAGE";
    setUploadingMedia(true);
    const optimistic: Message = {
      id: `opt-${Date.now()}`, content: type === "VIDEO" ? "[Vídeo]" : "[Imagem]",
      role: "ASSISTANT", sentAt: new Date().toISOString(), type, status: "SENDING",
    };
    setMessages(prev => [...prev, optimistic]);
    setTimeout(() => messagesEndRef.current?.scrollIntoView({ behavior: "smooth" }), 50);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const uploadRes = await fetch(apiUrl("/api/upload"), { method: "POST", body: formData });
      if (!uploadRes.ok) throw new Error("Upload falhou");
      const { url } = await uploadRes.json() as { url: string };
      await sendMedia({ variables: { conversationId: selectedId, mediaUrl: url, type } });
      await fetchMessages(selectedId, true);
    } catch (err) {
      console.error("[handleFileSelected]", err);
      setMessages(prev => prev.filter(m => m.id !== optimistic.id));
    } finally {
      setUploadingMedia(false);
    }
  }, [selectedId, sendMedia, fetchMessages]);

  // Close emoji picker when clicking outside
  useEffect(() => {
    if (!showEmojiPicker) return;
    const handler = (e: MouseEvent) => {
      if (emojiPickerRef.current && !emojiPickerRef.current.contains(e.target as Node)) {
        setShowEmojiPicker(false);
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [showEmojiPicker]);

  const selected       = selectedConv;
  const isHumanControl = selected?.humanTakeover ?? false;
  const isEscalated    = selected?.lead?.status === "ESCALATED";

  // ── Render ────────────────────────────────────────────────────────────────────
  return (
    <div className="flex flex-1 min-h-0 overflow-hidden" style={{ height: "100%" }}>

      {/* ── Lightbox ──────────────────────────────────────────────────────────── */}
      {lightboxUrl && (
        <div
          className="fixed inset-0 bg-black/90 z-[100] flex items-center justify-center p-4"
          onClick={() => setLightboxUrl(null)}
        >
          <button
            type="button"
            className="absolute top-4 right-4 text-white bg-black/50 hover:bg-black/70 rounded-full p-2 transition-colors"
            onClick={() => setLightboxUrl(null)}
          >
            <X className="w-6 h-6" />
          </button>
          <img
            src={lightboxUrl}
            alt="imagem ampliada"
            className="max-w-full max-h-full object-contain rounded-lg"
            onClick={e => e.stopPropagation()}
          />
        </div>
      )}

      {/* ════════════════════════════════════════════════════════════════════════
          LEFT PANEL — Conversation list
          On mobile: full screen, hidden when chat is open
          On desktop: fixed 320px column
      ════════════════════════════════════════════════════════════════════════ */}
      <div className={cn(
        "flex-shrink-0 border-r border-border flex flex-col bg-card",
        // Desktop: always visible at 320px
        "md:w-80 md:flex",
        // Mobile: full width, toggle visibility
        mobilePanel === "list" ? "flex w-full" : "hidden",
      )}>
        {/* Header */}
        <div className="border-b border-border">
          <div className="px-4 pt-3 pb-2 flex items-center justify-between gap-2">
            <h2 className="font-bold text-[22px] tracking-tight leading-none">Conversas</h2>
            <div className="flex items-center gap-0.5">
              {loading && <Loader2 className="w-4 h-4 animate-spin text-muted-foreground mr-1" />}
              <button
                type="button"
                aria-label={showSearch ? "Fechar busca" : "Buscar"}
                className="tap-target flex items-center justify-center rounded-full text-muted-foreground press-scale"
                onClick={() => setShowSearch(s => !s)}
              >
                {showSearch ? <X className="w-[22px] h-[22px]" /> : <Search className="w-[22px] h-[22px]" />}
              </button>
              <button
                type="button"
                aria-label="Atualizar"
                className="tap-target flex items-center justify-center rounded-full text-muted-foreground press-scale"
                onClick={() => fetchConversations(true)}
              >
                <RefreshCw className="w-[20px] h-[20px]" />
              </button>
            </div>
          </div>

          {/* Search — collapsible */}
          {showSearch && (
            <div className="px-4 pb-2">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" />
                <Input
                  autoFocus
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                  placeholder="Nome ou telefone"
                  // rounded-full + bg-muted = campo de busca padrão do iOS
                  className="h-10 pl-9 pr-9 rounded-full bg-muted border-transparent"
                />
                {search && (
                  <button
                    type="button"
                    aria-label="Limpar busca"
                    onClick={() => setSearch("")}
                    className="absolute right-2 top-1/2 -translate-y-1/2 w-7 h-7 flex items-center justify-center rounded-full bg-foreground/15 text-background"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          )}

          {orgs.length > 1 && (
            <div className="px-4 pb-2">
              <Select value={orgId} onValueChange={setOrgId}>
                <SelectTrigger className="h-9 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {orgs.map(o => <SelectItem key={o.id} value={o.id}>{o.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          )}

          {/* Status filters — rolagem horizontal, sem quebrar linha */}
          <div className="flex gap-2 overflow-x-auto scrollbar-hide momentum-scroll px-4 pb-2.5">
            {[
              ["all", "Todos"],
              ["hot", "🔥 Quentes"],
              ["open", "Abertos"],
              ["escalated", "Escalados"],
              ["blocked", "Bloqueados"],
              ["closed", "Fechados"],
            ].map(([v, l]) => (
              <button
                key={v}
                onClick={() => setStatusFilter(v)}
                className={cn(
                  "px-3.5 h-9 shrink-0 rounded-full text-[13px] font-medium transition-colors press-scale",
                  statusFilter === v
                    ? "bg-primary text-primary-foreground"
                    : "bg-muted text-muted-foreground"
                )}
              >
                {l}
              </button>
            ))}
          </div>
        </div>

        {/* Conversation list */}
        <div className="flex-1 overflow-y-auto momentum-scroll">
          {conversations.length === 0 && !loading && (
            <div className="flex flex-col items-center justify-center py-16 text-muted-foreground">
              <MessageSquare className="w-10 h-10 mb-2 opacity-20" />
              <p className="text-sm">Nenhuma conversa</p>
            </div>
          )}

          {conversations.map(conv => {
            const lastMsg    = conv.messages[0];
            const leadStatus = conv.lead?.status ?? "OPEN";
            const isSelected = selectedId === conv.id;

            return (
              <button
                key={conv.id}
                onClick={() => selectConversation(conv.id, conv)}
                className={cn(
                  "w-full text-left pl-4 pr-3 py-2.5 active:bg-muted/70 transition-colors",
                  isSelected ? "bg-primary/10 dark:bg-primary/15" : "hover:bg-muted/40"
                )}
              >
                <div className="flex items-center gap-3">
                  <Avatar conv={conv} size="lg" />

                  {/* border no filho, não na linha: o separador começa depois
                      do avatar, como nas listas nativas do iOS */}
                  <div className="flex-1 min-w-0 border-b border-border/70 pb-2.5 -mb-2.5">
                    {/* Nome + horário */}
                    <div className="flex items-baseline gap-2">
                      <p className="text-[15px] font-semibold truncate flex-1 leading-tight">
                        {getContactName(conv)}
                      </p>
                      <span className="text-[12px] text-muted-foreground shrink-0 tabular-nums">
                        {timeAgo(conv.lastMessageAt)}
                      </span>
                    </div>

                    {/* Prévia da última mensagem */}
                    {lastMsg && (
                      <p className="text-[13px] text-muted-foreground truncate mt-0.5 leading-snug">
                        {lastMsg.role === "ASSISTANT"
                          ? (conv.humanTakeover ? "👤 " : "🤖 ")
                          : ""}
                        {lastMsg.type === "IMAGE"  ? "🖼 Imagem"
                          : lastMsg.type === "VIDEO"  ? "🎥 Vídeo"
                          : lastMsg.type === "AUDIO"  ? "🎙 Áudio"
                          : lastMsg.type === "LOCATION" ? "📍 Localização"
                          : lastMsg.content.slice(0, 70)}
                      </p>
                    )}

                    {/* Badges — só o que não é o estado normal, pra não poluir */}
                    {(leadStatus !== "OPEN" || conv.humanTakeover || conv.followUp?.status === "ACTIVE"
                      || conv.localizacaoRecebida || conv.etapa === "PEDIDO_CONFIRMADO" || isAiProcessing(conv)) && (
                      <div className="flex items-center gap-1.5 mt-1.5 flex-wrap">
                        {isAiProcessing(conv) && (
                          <span className="text-[11px] px-2 py-0.5 rounded-full font-medium bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-300 animate-pulse">
                            ⏳ IA respondendo…
                          </span>
                        )}
                        {leadStatus !== "OPEN" && (
                          <span className={cn(
                            "text-[11px] px-2 py-0.5 rounded-full font-medium",
                            STATUS_COLORS[leadStatus]
                          )}>
                            {STATUS_LABELS[leadStatus] ?? leadStatus}
                          </span>
                        )}
                        {conv.humanTakeover && (
                          <span className="text-[11px] px-2 py-0.5 rounded-full font-medium bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300">
                            👤 Você
                          </span>
                        )}
                        {conv.etapa === "PEDIDO_CONFIRMADO" && (
                          <span className="text-[11px] px-2 py-0.5 rounded-full font-medium bg-purple-100 text-purple-700 dark:bg-purple-950 dark:text-purple-300">
                            ✅ Confirmado
                          </span>
                        )}
                        {conv.followUp?.status === "ACTIVE" && (
                          <span className="text-[11px] text-amber-700 dark:text-amber-400 flex items-center gap-0.5 font-medium">
                            <Clock className="w-3 h-3" />F{conv.followUp.step}
                          </span>
                        )}
                        {conv.localizacaoRecebida && (
                          <span className="text-[11px] text-primary flex items-center gap-0.5 font-medium">
                            <MapPin className="w-3 h-3" />Loc
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  <ChevronLeft className="w-4 h-4 text-muted-foreground/50 rotate-180 shrink-0" />
                </div>
              </button>
            );
          })}

          {hasMore && (
            <button
              onClick={() => fetchConversations(false)}
              className="w-full py-4 text-xs text-primary hover:underline active:opacity-70"
            >
              Carregar mais conversas
            </button>
          )}
        </div>
      </div>

      {/* ════════════════════════════════════════════════════════════════════════
          CENTER PANEL — Chat
          On mobile: full screen, hidden when list is shown
          On desktop: takes remaining width
      ════════════════════════════════════════════════════════════════════════ */}
      <div
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
        className={cn(
          "flex-col overflow-hidden relative",
          "chat-fundo",
        "md:flex md:flex-1",
        mobilePanel === "chat" ? "flex flex-1 w-full" : "hidden",
      )}>
        {!selected ? (
          <div className="flex flex-col items-center justify-center h-full text-muted-foreground gap-3">
            <MessageSquare className="w-16 h-16 opacity-15" />
            <p className="text-sm font-medium">Selecione uma conversa</p>
            <p className="text-xs opacity-60">Escolha uma conversa na lista para ver o chat</p>
          </div>
        ) : (
          <>
            {/* ── Chat Header ─────────────────────────────────────────────────── */}
            <div className="bg-card/90 backdrop-blur-xl border-b border-border pl-1 pr-2 py-1.5 flex items-center gap-1.5 flex-shrink-0">
              {/* Back button — mobile only */}
              <button
                onClick={handleBackToList}
                aria-label="Voltar para a lista"
                className="md:hidden tap-target flex items-center justify-center rounded-full text-primary press-scale shrink-0"
              >
                <ChevronLeft className="w-7 h-7 -ml-1" />
              </button>

              {/* Avatar */}
              <div className="md:ml-2">
                <Avatar conv={selected} size="md" />
              </div>

              {/* Name + phone */}
              <div className="flex-1 min-w-0 ml-1">
                <div className="flex items-center gap-1.5">
                  <p className="text-[15px] font-semibold truncate leading-tight">
                    {getContactName(selected)}
                  </p>
                  {selected.lead?.status && selected.lead.status !== "OPEN" && (
                    <Badge className={cn("text-[10px] shrink-0 hidden sm:inline-flex", STATUS_COLORS[selected.lead.status])}>
                      {STATUS_LABELS[selected.lead.status]}
                    </Badge>
                  )}
                </div>
                <p className="text-[12px] text-muted-foreground truncate leading-tight mt-0.5">
                  {formatPhone(selected.lead?.phoneNumber ?? selected.customerWhatsappBusinessId)}
                  {selected.followUp?.status === "ACTIVE" && (
                    <span className="hidden sm:inline ml-1 text-amber-700 dark:text-amber-400">
                      · Follow-up {selected.followUp.step}
                    </span>
                  )}
                </p>
              </div>

              {/* Controls — compact on mobile, expanded on desktop */}
              <div className="flex items-center gap-1.5 shrink-0">
                {isEscalated ? (
                  <>
                    {/* Mobile: dropdown */}
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="outline" size="icon" className="h-10 w-10 md:hidden border-orange-200">
                          <AlertTriangle className="w-4 h-4 text-orange-700 dark:text-orange-400" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem onClick={handleDeescalate} disabled={deescalating}>
                          <ShieldOff className="w-4 h-4 mr-2 text-primary" />
                          Voltar para IA
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => handleTakeover(true)} disabled={takingOver}>
                          <UserCheck className="w-4 h-4 mr-2 text-blue-600" />
                          Assumir eu mesmo
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                    {/* Desktop: full buttons */}
                    <div className="hidden md:flex items-center gap-2">
                      <div className="flex items-center gap-1.5 px-2.5 py-1.5 bg-orange-50 border border-orange-200 rounded-lg text-xs text-orange-700 font-medium">
                        <AlertTriangle className="w-3.5 h-3.5" />
                        Escalado
                      </div>
                      <Button size="sm" variant="outline" onClick={handleDeescalate} disabled={deescalating}
                        className="h-8 text-xs gap-1.5 border-border text-primary hover:bg-accent">
                        {deescalating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ShieldOff className="w-3.5 h-3.5" />}
                        Voltar IA
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => handleTakeover(true)} disabled={takingOver}
                        className="h-8 text-xs gap-1.5 border-blue-200 text-blue-700 hover:bg-blue-50 dark:border-blue-300/40 dark:text-blue-200 dark:hover:bg-blue-400/10">
                        {takingOver ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <UserCheck className="w-3.5 h-3.5" />}
                        Assumir
                      </Button>
                    </div>
                  </>
                ) : isHumanControl ? (
                  <>
                    <Button size="icon" variant="outline" onClick={() => handleTakeover(false)} disabled={takingOver}
                      className="h-10 w-10 md:hidden border-border text-primary">
                      {takingOver ? <Loader2 className="w-4 h-4 animate-spin" /> : <Bot className="w-4 h-4" />}
                    </Button>
                    <div className="hidden md:flex items-center gap-2">
                      <div className="flex items-center gap-1.5 px-2.5 py-1.5 bg-blue-50 border border-blue-200 rounded-lg text-xs text-blue-700 font-medium">
                        <UserCheck className="w-3.5 h-3.5" />
                        Você no controle
                      </div>
                      <Button size="sm" variant="outline" onClick={() => handleTakeover(false)} disabled={takingOver}
                        className="h-8 text-xs gap-1.5 border-border text-primary hover:bg-accent">
                        {takingOver ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Bot className="w-3.5 h-3.5" />}
                        Devolver IA
                      </Button>
                    </div>
                  </>
                ) : (
                  <>
                    <Button size="icon" variant="outline" onClick={() => handleTakeover(true)} disabled={takingOver}
                      className="h-10 w-10 md:hidden border-blue-200 text-blue-700">
                      {takingOver ? <Loader2 className="w-4 h-4 animate-spin" /> : <UserCheck className="w-4 h-4" />}
                    </Button>
                    <div className="hidden md:flex items-center gap-2">
                      <div className="flex items-center gap-1.5 px-2.5 py-1.5 bg-secondary border border-border rounded-lg text-xs text-primary font-medium">
                        <Bot className="w-3.5 h-3.5" />
                        IA ativa
                      </div>
                      <Button size="sm" variant="outline" onClick={() => handleTakeover(true)} disabled={takingOver}
                        className="h-8 text-xs gap-1.5 border-blue-200 text-blue-700 hover:bg-blue-50 dark:border-blue-300/40 dark:text-blue-200 dark:hover:bg-blue-400/10">
                        {takingOver ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <UserCheck className="w-3.5 h-3.5" />}
                        Tomar controle
                      </Button>
                    </div>
                  </>
                )}

                {/* Info panel toggle — desktop only */}
                <Button
                  variant="ghost" size="icon"
                  className={cn("h-8 w-8 hidden xl:flex", !infoPanelCollapsed && "text-primary")}
                  onClick={toggleInfoPanel}
                  title={infoPanelCollapsed ? "Expandir painel de IA" : "Minimizar painel de IA"}
                >
                  <Info className="w-4 h-4" />
                </Button>

                {/* More options menu */}
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="icon" className="h-10 w-10 md:h-8 md:w-8">
                      <MoreVertical className="w-4 h-4" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onClick={() => fetchMessages(selectedId!, false)}>
                      <RefreshCw className="w-4 h-4 mr-2" /> Recarregar chat
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={async () => {
                      if (!selectedId) return;
                      setDiagLoading(true);
                      setDiagResult(null);
                      try {
                        const res = await fetch(apiUrl("/api/debug/passagem-diag"), {
                          method: "POST",
                          headers: { "Content-Type": "application/json" },
                          body: JSON.stringify({ conversationId: selectedId }),
                        });
                        setDiagResult(await res.json() as Record<string, unknown>);
                      } finally { setDiagLoading(false); }
                    }} disabled={diagLoading}>
                      {diagLoading
                        ? <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                        : <AlertTriangle className="w-4 h-4 mr-2 text-amber-700 dark:text-amber-400" />}
                      Diagnóstico passagem
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            </div>

            {/* ── Diagnóstico passagem ─────────────────────────────────────────── */}
            {diagResult && (
              <div className="bg-muted text-foreground text-[11px] px-3 py-2.5 flex-shrink-0 relative">
                <button
                  onClick={() => setDiagResult(null)}
                  aria-label="Fechar diagnóstico"
                  className="absolute top-1.5 right-2 text-muted-foreground hover:text-foreground text-base leading-none"
                >×</button>
                <p className="font-bold mb-1.5 text-amber-700 dark:text-amber-300">
                  {(diagResult.dadosCompletos as boolean)
                    ? "✅ Dados completos — passagem deveria disparar"
                    : "❌ Dados INCOMPLETOS — passagem bloqueada"}
                </p>
                {Array.isArray(diagResult.camposFaltando) && (diagResult.camposFaltando as string[]).length > 0 && (
                  <p className="text-red-700 dark:text-red-300 mb-1">
                    Faltando: {(diagResult.camposFaltando as string[]).join(" | ")}
                  </p>
                )}
                {(diagResult.passagemJaFeita as boolean) && (
                  <p className="text-yellow-700 dark:text-yellow-300 mb-1">⚠️ passagemJaFeita=true — [PASSAGEM] já foi emitido antes</p>
                )}
                <div className="grid grid-cols-2 gap-x-4 gap-y-0.5 mt-1">
                  {Object.entries(diagResult.camposDetectados as Record<string, string | null>).map(([k, v]) => (
                    <span key={k}>
                      <span className={v ? "text-green-700 dark:text-green-300" : "text-red-700 dark:text-red-400"}>{v ? "✅" : "❌"}</span>
                      {" "}<span className="text-muted-foreground">{k}:</span>
                      {" "}<span className="text-white">{v ? v.substring(0, 50) : "não detectado"}</span>
                    </span>
                  ))}
                </div>
                {(diagResult.etapa as string) && (
                  <p className="mt-1 text-muted-foreground">etapa DB: <span className="text-foreground">{diagResult.etapa as string}</span></p>
                )}
              </div>
            )}

            {/* ── Status banners ───────────────────────────────────────────────── */}
            {isEscalated && (
              <div className="bg-orange-500 text-white text-xs px-3 py-2 flex items-start gap-2 flex-shrink-0">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  <strong>Escalado para humano.</strong>
                  {" "}IA parada.{" "}
                  <span className="opacity-80">Toque no ícone <AlertTriangle className="w-3 h-3 inline" /> acima para retomar ou assumir.</span>
                </span>
              </div>
            )}
            {!isEscalated && isHumanControl && (
              <div className="bg-blue-600 text-white text-xs px-3 py-2 flex items-start gap-2 flex-shrink-0">
                <UserCheck className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  <strong>IA pausada.</strong>
                  {" "}Você está respondendo manualmente.
                </span>
              </div>
            )}

            {/* ── Messages area ────────────────────────────────────────────────── */}
            <div
              ref={messagesContainerRef}
              onScroll={handleContainerScroll}
              className="flex-1 overflow-y-auto momentum-scroll px-3 py-3 space-y-1 relative"
              style={{ backgroundImage: "url(\"data:image/svg+xml,%3Csvg width='60' height='60' viewBox='0 0 60 60' xmlns='http://www.w3.org/2000/svg'%3E%3Cg fill='none' fill-rule='evenodd'%3E%3Cg fill='%23000000' fill-opacity='0.015'%3E%3Cpath d='M36 34v-4h-2v4h-4v2h4v4h2v-4h4v-2h-4zm0-30V0h-2v4h-4v2h4v4h2V6h4V4h-4zM6 34v-4H4v4H0v2h4v4h2v-4h4v-2H6zM6 4V0H4v4H0v2h4v4h2V6h4V4H6z'/%3E%3C/g%3E%3C/g%3E%3C/svg%3E\")" }}
            >
              {loadingMessages && messages.length === 0 && (
                <div className="flex justify-center py-12">
                  <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
                </div>
              )}

              {msgError && messages.length === 0 && (
                <div className="flex flex-col items-center justify-center py-12 gap-3 text-center px-4">
                  <AlertTriangle className="w-8 h-8 text-amber-700 dark:text-amber-400" />
                  <p className="text-sm font-medium text-foreground">Erro ao carregar mensagens</p>
                  <p className="text-xs text-muted-foreground max-w-xs break-all">{msgError}</p>
                  <button
                    onClick={() => fetchMessages(selectedId!, false)}
                    className="text-xs text-primary underline underline-offset-2 hover:opacity-80"
                  >
                    Tentar novamente
                  </button>
                </div>
              )}

              {messages.map((msg, i) => {
                const isMe   = msg.role === "ASSISTANT";
                const prevMsg = messages[i - 1];
                const showTime = !prevMsg ||
                  (new Date(msg.sentAt).getTime() - new Date(prevMsg.sentAt).getTime()) > 5 * 60 * 1000;

                return (
                  <React.Fragment key={msg.id}>
                    {showTime && (
                      // sticky: a data fica visível no topo enquanto se rola o dia
                      <div className="flex justify-center my-3 sticky top-0 z-10 pointer-events-none">
                        <span className="text-[11px] font-medium text-muted-foreground bg-card/85 px-3 py-1 rounded-full backdrop-blur-md">
                          {new Date(msg.sentAt).toLocaleDateString("pt-BR", {
                            day: "2-digit", month: "short",
                          })} {formatTime(msg.sentAt)}
                        </span>
                      </div>
                    )}
                    <div className={cn("flex", isMe ? "justify-end" : "justify-start")}>
                      <div className={cn(
                        "max-w-[82%] sm:max-w-[72%] rounded-lg px-3 py-1.5",
                        isMe
                          ? "msg-bubble-sent"
                          : "msg-bubble-received"
                      )}>
                        <MessageContent msg={msg} onImageClick={setLightboxUrl} />
                        <div className="flex items-center justify-end gap-1 mt-1">
                          <span className="text-[10px] opacity-60">{formatTime(msg.sentAt)}</span>
                          {isMe && (
                            msg.status === "SENDING"
                              ? <Clock className="w-3 h-3 opacity-50" />
                              : msg.status === "FAILED"
                              ? <span title="Falha ao enviar — o cliente não recebeu esta mensagem" className="flex items-center gap-0.5 text-red-600 dark:text-red-400"><AlertTriangle className="w-3 h-3" /></span>
                              : msg.status === "READ"
                              ? <CheckCheck className="w-3 h-3 text-blue-600 dark:text-blue-400" />
                              : <Check className="w-3 h-3 opacity-50" />
                          )}
                        </div>
                      </div>
                    </div>
                  </React.Fragment>
                );
              })}
              <div ref={messagesEndRef} />
            </div>

            {/* Botão flutuante para voltar ao fim do histórico */}
            {showJumpToLatest && (
              <button
                type="button"
                onClick={scrollToLatest}
                aria-label="Ir para a mensagem mais recente"
                className="absolute bottom-24 right-4 z-20 w-10 h-10 rounded-full bg-card border border-border flex items-center justify-center text-foreground/70 press-scale"
              >
                <ChevronLeft className="w-5 h-5 -rotate-90" />
              </button>
            )}

            {/* ── Message input ────────────────────────────────────────────────── */}
            <div className="bg-card border-t border-border flex-shrink-0 safe-area-bottom">
              {!isHumanControl && (
                // Barra compacta: antes o texto corrido quebrava em 3 linhas no
                // iPhone e empurrava o campo pra fora da tela.
                <button
                  type="button"
                  onClick={() => handleTakeover(true)}
                  className="w-full px-4 py-2 flex items-center gap-2 border-b border-border/60 active:bg-muted/60 transition-colors text-left"
                >
                  <Bot className="w-4 h-4 shrink-0 text-primary" />
                  <span className="text-[13px] text-muted-foreground flex-1 truncate">
                    IA respondendo automaticamente
                  </span>
                  <span className="text-[13px] font-semibold text-blue-700 dark:text-blue-200 shrink-0">
                    Assumir
                  </span>
                </button>
              )}
              <div className="px-2 py-2 flex gap-1 items-end relative">
                {/* Emoji picker */}
                {showEmojiPicker && (
                  <div
                    ref={emojiPickerRef}
                    className="absolute bottom-full mb-2 left-2 bg-card border border-border rounded-lg p-2.5 z-50"
                  >
                    <div className="grid grid-cols-12 gap-0.5" style={{ width: 312 }}>
                      {EMOJI_LIST.map(e => (
                        <button
                          key={e}
                          type="button"
                          onClick={() => {
                            setMsgInput(prev => prev + e);
                            setShowEmojiPicker(false);
                            inputRef.current?.focus();
                          }}
                          className="w-6 h-6 flex items-center justify-center text-base hover:bg-muted rounded-lg transition-colors"
                        >
                          {e}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Emoji button */}
                <button
                  type="button"
                  title="Emojis"
                  aria-label="Abrir seletor de emojis"
                  disabled={!isHumanControl}
                  onClick={() => setShowEmojiPicker(s => !s)}
                  className="h-10 w-10 shrink-0 flex items-center justify-center rounded-full text-muted-foreground hover:text-foreground transition-colors disabled:opacity-30 press-scale"
                >
                  <Smile className="w-5 h-5" />
                </button>

                {/* Image / video upload */}
                <button
                  type="button"
                  title="Enviar foto ou vídeo"
                  aria-label="Enviar foto ou vídeo"
                  disabled={!isHumanControl || uploadingMedia}
                  onClick={() => fileInputRef.current?.click()}
                  className="h-10 w-10 shrink-0 flex items-center justify-center rounded-full text-muted-foreground hover:text-foreground transition-colors disabled:opacity-30 press-scale"
                >
                  {uploadingMedia
                    ? <Loader2 className="w-5 h-5 animate-spin" />
                    : <ImageIcon className="w-5 h-5" />}
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*,video/*"
                  className="hidden"
                  onChange={handleFileSelected}
                />

                <Textarea
                  ref={inputRef}
                  value={msgInput}
                  onChange={e => setMsgInput(e.target.value)}
                  placeholder={
                    isHumanControl
                      ? "Mensagem"
                      : "Assuma para responder"
                  }
                  rows={1}
                  // rounded-lg + bg-muted = campo de mensagem padrão do iOS.
                  // O tamanho de fonte vem do CSS (16px no iOS) pra não dar zoom.
                  className="min-h-[40px] max-h-32 resize-none flex-1 leading-snug py-2 px-3.5 rounded-lg bg-muted border-transparent"
                  onKeyDown={e => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      void handleSend();
                    }
                  }}
                />
                <button
                  type="button"
                  aria-label="Enviar mensagem"
                  onClick={() => void handleSend()}
                  disabled={sending || !msgInput.trim()}
                  className={cn(
                    "h-10 w-10 shrink-0 rounded-full flex items-center justify-center transition-all press-scale",
                    msgInput.trim()
                      ? (isHumanControl ? "bg-blue-600 text-primary-foreground" : "bg-primary text-primary-foreground")
                      : "bg-muted text-muted-foreground/50"
                  )}
                >
                  {sending
                    ? <Loader2 className="w-[18px] h-[18px] animate-spin" />
                    : <Send className="w-[18px] h-[18px]" />}
                </button>
              </div>
              {/* Atalhos só fazem sentido com teclado físico */}
              <p className="hidden md:block text-[10px] text-muted-foreground px-3 pb-2">
                Enter · enviar &nbsp;·&nbsp; Shift+Enter · nova linha
              </p>
            </div>
          </>
        )}
      </div>

      {/* ════════════════════════════════════════════════════════════════════════
          RIGHT PANEL — AI Intelligence Panel (xl+ only)
      ════════════════════════════════════════════════════════════════════════ */}
      {selected && infoPanelCollapsed && (
        <div className="hidden xl:flex flex-col w-12 flex-shrink-0 border-l border-border bg-card items-center py-4 gap-4">
          <button
            onClick={toggleInfoPanel}
            className="w-8 h-8 rounded-lg flex items-center justify-center text-muted-foreground hover:text-primary hover:bg-muted transition-colors"
            title="Expandir painel de IA"
            aria-label="Expandir painel de IA"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <Zap className="w-4 h-4 text-primary" />
          {selected.humanTakeover
            ? <UserCheck className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            : selected.lead?.status === "ESCALATED"
            ? <AlertTriangle className="w-4 h-4 text-orange-700 dark:text-orange-400" />
            : <Bot className="w-4 h-4 text-primary" />
          }
        </div>
      )}

      {selected && !infoPanelCollapsed && (
        <div className="hidden xl:flex flex-col w-72 flex-shrink-0 border-l border-border bg-card overflow-y-auto">
          <div className="p-4 border-b border-border flex items-start justify-between gap-2">
            <div>
              <div className="flex items-center gap-2 mb-1">
                <Zap className="w-4 h-4 text-primary" />
                <h3 className="text-sm font-semibold">Inteligência IA</h3>
              </div>
              <p className="text-xs text-muted-foreground">Contexto da conversa atual</p>
            </div>
            <button
              onClick={toggleInfoPanel}
              className="w-6 h-6 flex-shrink-0 rounded-md flex items-center justify-center text-muted-foreground hover:text-primary hover:bg-muted transition-colors"
              title="Minimizar painel"
              aria-label="Minimizar painel"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <div className="p-4 space-y-5">
            {isAiProcessing(selected) && (
              <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-300 text-xs font-medium">
                <span className="w-2 h-2 rounded-full bg-sky-500 animate-pulse shrink-0" />
                IA respondendo agora — evite mandar mensagem por cima
              </div>
            )}
            {/* Contact info */}
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-widest text-muted-foreground mb-2">Contato</p>
              <div className="space-y-1.5">
                <div className="flex items-center gap-2">
                  <div className={cn("w-8 h-8 rounded-full font-semibold text-sm flex items-center justify-center flex-shrink-0", avatarColor(getContactName(selected)))}>
                    {getContactInitial(selected)}
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-medium truncate">{getContactName(selected)}</p>
                    <p className="text-xs text-muted-foreground truncate">
                      {formatPhone(selected.lead?.phoneNumber ?? selected.customerWhatsappBusinessId)}
                    </p>
                  </div>
                </div>
              </div>
            </div>

            {/* Lead status */}
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-widest text-muted-foreground mb-2">Status do Lead</p>
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs text-muted-foreground">Status</span>
                  <span className={cn("text-[11px] px-2 py-0.5 rounded-full font-medium", STATUS_COLORS[selected.lead?.status ?? "OPEN"])}>
                    {STATUS_LABELS[selected.lead?.status ?? "OPEN"]}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-xs text-muted-foreground">Etapa</span>
                  <span className="text-xs font-medium text-foreground">{selected.etapa?.replace(/_/g, " ") ?? "—"}</span>
                </div>
                {selected.localizacaoRecebida && (
                  <div className="flex items-center gap-1.5 text-xs text-primary">
                    <MapPin className="w-3 h-3" />
                    <span>Localização recebida</span>
                  </div>
                )}
              </div>
            </div>

            {/* AI mode */}
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-widest text-muted-foreground mb-2">Modo de Resposta</p>
              <div className={cn(
                "flex items-center gap-2 px-3 py-2.5 rounded-lg border text-sm font-medium",
                selected.humanTakeover
                  ? "bg-blue-50 border-blue-200 text-blue-700 dark:bg-blue-950 dark:border-blue-800 dark:text-blue-300"
                  : selected.lead?.status === "ESCALATED"
                  ? "bg-orange-50 border-orange-200 text-orange-700 dark:bg-orange-950 dark:border-orange-800 dark:text-orange-300"
                  : "bg-secondary border-border text-primary"
              )}>
                {selected.humanTakeover
                  ? <><UserCheck className="w-4 h-4" /><span>Controle humano</span></>
                  : selected.lead?.status === "ESCALATED"
                  ? <><AlertTriangle className="w-4 h-4" /><span>Escalado</span></>
                  : <><Bot className="w-4 h-4" /><span>IA ativa</span></>
                }
              </div>
            </div>

            {/* Follow-up */}
            {selected.followUp && (
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-widest text-muted-foreground mb-2">Follow-up</p>
                <div className="flex items-center gap-2 px-3 py-2.5 rounded-lg border border-amber-200 bg-amber-50 dark:border-amber-800 dark:bg-amber-950 text-xs text-amber-700 dark:text-amber-300">
                  <Clock className="w-3.5 h-3.5 flex-shrink-0" />
                  <div>
                    <p className="font-medium">Passo {selected.followUp.step} ativo</p>
                    <p className="opacity-80 mt-0.5">
                      {new Date(selected.followUp.nextSendAt).toLocaleString("pt-BR", {
                        day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit"
                      })}
                    </p>
                  </div>
                </div>
              </div>
            )}

            {/* Message count */}
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-widest text-muted-foreground mb-2">Histórico</p>
              <div className="flex items-center gap-3">
                <div className="flex-1 bg-muted rounded-lg px-3 py-2 text-center">
                  <p className="text-lg font-bold text-foreground tabular-nums">{messages.length}</p>
                  <p className="text-[10px] text-muted-foreground">mensagens</p>
                </div>
                <div className="flex-1 bg-muted rounded-lg px-3 py-2 text-center">
                  <p className="text-lg font-bold text-primary tabular-nums">
                    {messages.filter(m => m.role === "ASSISTANT").length}
                  </p>
                  <p className="text-[10px] text-muted-foreground">respostas IA</p>
                </div>
              </div>
            </div>

            {/* Activity */}
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-widest text-muted-foreground mb-2">Última atividade</p>
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <TrendingUp className="w-3.5 h-3.5 flex-shrink-0 text-primary" />
                <span>{timeAgo(selected.lastMessageAt)}</span>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function ConversationsPage() {
  return (
    <Suspense fallback={
      <div className="flex flex-1 items-center justify-center h-full text-muted-foreground">
        <span className="text-sm">Carregando conversas...</span>
      </div>
    }>
      <ConversationsContent />
    </Suspense>
  );
}
