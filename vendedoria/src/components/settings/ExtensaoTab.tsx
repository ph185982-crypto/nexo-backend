"use client";

// Extensão "Avanteza no WhatsApp": token pessoal (aparece uma vez), lista e revogação.
import React, { useCallback, useEffect, useState } from "react";
import { MessageCircle, Plus, Copy, Check, Loader2, AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { apiUrl } from "@/lib/api-url";

interface TokenExt { id: string; nome: string; prefixo: string; criadoEm: string; ultimoUsoEm: string | null; revogadoEm: string | null }

const fmt = (iso: string | null) => (iso ? new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit" }) : "nunca");

export function ExtensaoTab() {
  const [tokens, setTokens] = useState<TokenExt[] | null>(null);
  const [nome, setNome] = useState("");
  const [criando, setCriando] = useState(false);
  const [revogando, setRevogando] = useState<string | null>(null);
  const [novo, setNovo] = useState<string | null>(null);
  const [copiado, setCopiado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const carregar = useCallback(async () => {
    try {
      const r = await fetch(apiUrl("/api/comercial/extensao/tokens"), { cache: "no-store" });
      if (!r.ok) throw new Error(`Erro ${r.status}`);
      setTokens(((await r.json()) as { tokens: TokenExt[] }).tokens);
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e));
    }
  }, []);
  useEffect(() => { void carregar(); }, [carregar]);

  const criar = async () => {
    setCriando(true);
    setErro(null);
    try {
      const r = await fetch(apiUrl("/api/comercial/extensao/tokens"), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ nome: nome.trim() || "Meu computador" }) });
      const d = (await r.json()) as { token?: { token: string }; erro?: string };
      if (!r.ok || !d.token) throw new Error(d.erro ?? `Erro ${r.status}`);
      setNovo(d.token.token);
      setNome("");
      await carregar();
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e));
    } finally {
      setCriando(false);
    }
  };

  const revogar = async (t: TokenExt) => {
    if (!confirm(`Revogar "${t.nome}"? A extensão que usa esse token sai na hora.`)) return;
    setRevogando(t.id);
    try {
      await fetch(apiUrl(`/api/comercial/extensao/tokens/${t.id}`), { method: "DELETE" });
      await carregar();
    } finally {
      setRevogando(null);
    }
  };

  const copiar = async (v: string) => {
    try { await navigator.clipboard.writeText(v); setCopiado(true); setTimeout(() => setCopiado(false), 2000); } catch { /* copia à mão */ }
  };

  const ativos = (tokens ?? []).filter((t) => !t.revogadoEm);
  const revogados = (tokens ?? []).filter((t) => t.revogadoEm);

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base"><MessageCircle className="w-4 h-4" /> Extensão do WhatsApp</CardTitle>
          <CardDescription>
            A extensão &quot;Avanteza no WhatsApp&quot; mostra, ao lado da conversa no WhatsApp Web, a etapa do lead, o que fazer agora,
            tarefas, notas e textos prontos. Ela nunca envia mensagem sozinha. Cada pessoa gera o próprio token; tudo o que for
            feito pela extensão fica registrado no histórico do lead com o seu e-mail.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <ol className="list-decimal pl-5 text-sm text-muted-foreground space-y-1">
            <li>Instale a extensão no Chrome (pasta <code className="rounded bg-muted px-1 text-xs">extensao</code>, como no guia).</li>
            <li>Gere um token abaixo e copie.</li>
            <li>Abra o WhatsApp Web, clique no ícone da Avanteza e cole o token.</li>
          </ol>

          {novo && (
            <div className="rounded-[14px] border border-border bg-muted/60 p-3 space-y-2" role="status">
              <p className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                <AlertTriangle className="w-3.5 h-3.5 text-laranja-texto" /> Copie agora: este token não aparece de novo.
              </p>
              <div className="flex items-center gap-2">
                <code className="flex-1 text-xs bg-background rounded-md px-2 py-1.5 border border-border overflow-x-auto whitespace-nowrap">{novo}</code>
                <Button size="sm" variant="outline" onClick={() => void copiar(novo)} aria-label="Copiar token">
                  {copiado ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                </Button>
              </div>
              <Button size="sm" variant="ghost" onClick={() => setNovo(null)}>Já copiei</Button>
            </div>
          )}

          <div className="flex gap-2">
            <Input placeholder="Nome (ex.: notebook do escritório)" value={nome} maxLength={60} onChange={(e) => setNome(e.target.value)} />
            <Button onClick={() => void criar()} disabled={criando} className="gap-1 shrink-0">
              {criando ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />} Gerar token
            </Button>
          </div>
          {erro && <p className="text-sm text-destructive-texto">{erro}</p>}

          {tokens === null ? (
            <p className="text-sm text-muted-foreground">Carregando…</p>
          ) : ativos.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nenhum token ativo.</p>
          ) : (
            <ul className="divide-y divide-border rounded-[14px] border border-border">
              {ativos.map((t) => (
                <li key={t.id} className="flex flex-wrap items-center gap-2 px-3 py-2.5">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-foreground truncate">{t.nome}</p>
                    <p className="text-xs text-muted-foreground"><code>{t.prefixo}…</code> · criado {fmt(t.criadoEm)} · último uso {fmt(t.ultimoUsoEm)}</p>
                  </div>
                  <Button size="sm" variant="outline" onClick={() => void revogar(t)} disabled={revogando === t.id}>
                    {revogando === t.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : "Revogar"}
                  </Button>
                </li>
              ))}
            </ul>
          )}
          {revogados.length > 0 && (
            <details className="text-xs text-muted-foreground">
              <summary className="cursor-pointer">Revogados ({revogados.length})</summary>
              <ul className="mt-2 space-y-1">
                {revogados.map((t) => <li key={t.id}>{t.nome} · <code>{t.prefixo}…</code> · revogado {fmt(t.revogadoEm)}</li>)}
              </ul>
            </details>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
