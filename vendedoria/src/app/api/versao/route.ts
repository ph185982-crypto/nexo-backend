import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/** Versão publicada: o app aberto no celular compara com a dele e se atualiza (components/AppVivo.tsx). */
export function GET() {
  return NextResponse.json({ versao: process.env.NEXT_PUBLIC_VERSAO ?? "" }, { headers: { "Cache-Control": "no-store" } });
}
