"use client";
import { useEffect } from "react";
import { apiUrl } from "@/lib/api-url";
import { centralAntiga, deveAtualizar, emUso, FORA_MS } from "@/lib/app-vivo";

const ler = (k: string) => { try { return sessionStorage.getItem(k); } catch { return null; } };
const gravar = (k: string, v: string) => { try { sessionStorage.setItem(k, v); } catch { /* sem armazenamento: só não repete a proteção */ } };

/** Mantém o app na versão publicada (regras em lib/app-vivo.ts). Não desenha nada. */
export function AppVivo() {
  useEffect(() => {
    if (document.documentElement.hasAttribute("data-embutido")) {
      const agora = Date.now();
      if (centralAntiga(window.parent.document, Number(ler("avz-central-em") ?? 0), agora) && !emUso(document)) { gravar("avz-central-em", String(agora)); window.parent.location.reload(); return; }
    }
    let saiu = document.visibilityState === "hidden" ? Date.now() : 0;
    const conferir = async () => {
      const publicada = await fetch(apiUrl("/api/versao"), { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).then((j) => (j as { versao?: string } | null)?.versao).catch(() => null);
      if (!deveAtualizar({ minha: process.env.NEXT_PUBLIC_VERSAO ?? "", publicada, jaTentei: ler("avz-versao"), emUso: emUso(document) })) return;
      gravar("avz-versao", publicada as string);
      window.location.reload();
    };
    const mudou = () => {
      if (document.visibilityState === "hidden") { saiu = Date.now(); return; }
      if (saiu && Date.now() - saiu >= FORA_MS) void conferir();
      saiu = 0;
    };
    document.addEventListener("visibilitychange", mudou);
    return () => document.removeEventListener("visibilitychange", mudou);
  }, []);
  return null;
}
