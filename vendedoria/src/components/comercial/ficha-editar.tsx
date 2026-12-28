"use client";

import { useState } from "react";
import { Dialogo, botaoPrimario, botaoSecundario, campo } from "./dialogo";
import { apiUrl } from "@/lib/api-url";

const diaIso = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" }) : "");

async function salvar(id: string, corpo: Record<string, unknown>): Promise<string | null> {
  const r = await fetch(apiUrl(`/api/comercial/oportunidades/${id}`), { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(corpo) });
  return r.ok ? null : (((await r.json().catch(() => null)) as { erro?: string } | null)?.erro ?? "Não foi possível salvar");
}

/** Prorrogar = nova data limite, com o motivo registrado na linha do tempo. */
export function Prorrogar({ c, onFechar, onSalvo }: { c: { id: string; finalizaEm: string | null }; onFechar: () => void; onSalvo: () => void }) {
  const base = c.finalizaEm && new Date(c.finalizaEm) > new Date() ? new Date(c.finalizaEm) : new Date();
  const [data, setData] = useState(diaIso(new Date(base.getTime() + 7 * 86_400_000).toISOString()));
  const [motivo, setMotivo] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const enviar = async (e: React.FormEvent) => {
    e.preventDefault();
    const falha = await salvar(c.id, { finalizaEm: data });
    if (falha) { setErro(falha); return; }
    if (motivo.trim()) await fetch(apiUrl(`/api/comercial/oportunidades/${c.id}/feedbacks`), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ tipo: "NOTA", texto: `Prorrogada para ${new Date(`${data}T12:00:00`).toLocaleDateString("pt-BR")}: ${motivo.trim()}` }) });
    onSalvo();
  };
  return (
    <Dialogo titulo="Prorrogar" onFechar={onFechar}>
      <form onSubmit={enviar} className="space-y-3">
        <label className="block"><span className="mb-1 block text-[12px] font-semibold text-muted-foreground">Nova data limite</span><input required type="date" value={data} onChange={(e) => setData(e.target.value)} className={campo} /></label>
        <label className="block"><span className="mb-1 block text-[12px] font-semibold text-muted-foreground">Por quê? (opcional)</span><input maxLength={300} value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Ex.: cliente pediu para retomar depois das férias" className={campo} /></label>
        {erro && <p role="alert" className="text-[13px] font-semibold text-destructive">{erro}</p>}
        <div className="flex justify-end gap-2"><button type="button" onClick={onFechar} className={botaoSecundario}>Cancelar</button><button type="submit" className={botaoPrimario}>Prorrogar</button></div>
      </form>
    </Dialogo>
  );
}
