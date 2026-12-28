"use client";

// Editar (página própria): de um lado a oportunidade e o nome do cliente; do outro o bonequinho, que abre os dados do
// cliente. Com o CNPJ, os dados vêm da Receita e o cadastro passa a pessoa jurídica. Só grava o que mudou.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { apiUrl } from "@/lib/api-url";
import type { VisaoOportunidade } from "@/lib/comercial/oportunidades/visao";
import { telaDaOportunidade } from "@/lib/comercial/oportunidades/endereco";
import { validarCnpj } from "@/lib/comercial/contratos/cnpj";
import { lerValor } from "@/lib/comercial/contratos/modelo";
import { PROBABILIDADE } from "@/lib/comercial/formatar";
import { botaoPrimario, botaoSecundario, campo } from "@/components/comercial/dialogo";
import { Prorrogar } from "@/components/comercial/ficha-editar";
import { pegar, telefone } from "@/components/comercial/funil-v2/comum";

interface Detalhe { usuarios: Array<{ id: string; nome: string }>; pessoas: Array<{ id: string; nome: string; tipo: string }>; pessoaId: string | null }
interface Receita { razao_social?: string; nome_fantasia?: string; municipio?: string; uf?: string }
type Op = { nome: string; valorUnico: string; valorMensal: string; probabilidade: string; origem: string; tags: string; finalizaEm: string; responsavelId: string; pessoaId: string };
type Cliente = { nome: string; telefone: string; email: string; empresa: string; segmento: string; cnpj: string };

const rotulo = "mb-1.5 block text-[13px] font-semibold text-muted-foreground";
const dia = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" }) : "");
const emReais = (n: number) => (n ? n.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "");
const mascara = (v: string) => v.replace(/\D/g, "").slice(0, 14).replace(/^(\d{2})(\d)/, "$1.$2").replace(/^(\d{2})\.(\d{3})(\d)/, "$1.$2.$3").replace(/\.(\d{3})(\d)/, ".$1/$2").replace(/(\d{4})(\d)/, "$1-$2");
const mudou = <T extends object>(a: T, b: T) => (Object.keys(a) as Array<keyof T>).filter((k) => a[k] !== b[k]);

async function gravar(caminho: string, corpo: unknown): Promise<string | null> {
  const r = await fetch(apiUrl(caminho), { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(corpo) }).catch(() => null);
  if (r?.ok) return null;
  return ((await r?.json().catch(() => null)) as { erro?: string } | null)?.erro ?? "Não foi possível salvar.";
}

function Formulario({ v, det, q }: { v: VisaoOportunidade; det: Detalhe | null; q?: string }) {
  const router = useRouter();
  const inicioOp = useMemo<Op>(() => ({
    nome: v.nome, valorUnico: emReais(v.edicao?.valorUnico ?? 0), valorMensal: emReais(v.edicao?.valorMensal ?? 0), probabilidade: v.edicao?.probabilidade ?? "",
    origem: v.origem ?? "", tags: (v.edicao?.tags ?? []).join(", "), finalizaEm: dia(v.edicao?.finalizaEm ?? null), responsavelId: v.edicao?.responsavelId ?? "", pessoaId: det?.pessoaId ?? "",
  }), [v, det]);
  const inicioCli = useMemo<Cliente>(() => ({
    nome: v.cliente.nome === "Sem nome" ? "" : v.cliente.nome, telefone: v.cliente.telefone ? telefone(v.cliente.telefone) : "", email: v.cliente.email ?? "",
    empresa: v.cliente.empresa ?? "", segmento: v.cliente.segmento ?? "", cnpj: v.cliente.cnpjDaConversa ? "" : mascara(v.cliente.cnpj ?? ""),
  }), [v]);
  const [op, setOp] = useState(inicioOp);
  const [cli, setCli] = useState(inicioCli);
  const [aberto, setAberto] = useState(false);
  const [receita, setReceita] = useState<{ estado: "buscando" | "achou" | "falhou"; texto: string } | null>(null);
  const [prorrogar, setProrrogar] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const consulta = useRef(0);
  const volta = telaDaOportunidade(v.id, q);
  const digitos = cli.cnpj.replace(/\D/g, "");
  const comProdutos = v.edicao?.comProdutos ?? false;
  const setO = (k: keyof Op) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setOp({ ...op, [k]: e.target.value });
  const setC = (k: keyof Cliente) => (e: React.ChangeEvent<HTMLInputElement>) => setCli({ ...cli, [k]: e.target.value });

  const mudarCnpj = async (texto: string) => {
    const n = ++consulta.current;
    const m = mascara(texto), d = m.replace(/\D/g, "");
    setCli((c) => ({ ...c, cnpj: m }));
    setReceita(null);
    if (d.length !== 14) return;
    if (!validarCnpj(d)) { setReceita({ estado: "falhou", texto: "CNPJ inválido: confira os números." }); return; }
    setReceita({ estado: "buscando", texto: "Buscando na Receita Federal…" });
    try {
      const r = await pegar<Receita>(`/api/comercial/cnpj?cnpj=${d}`);
      if (n !== consulta.current) return;
      const nome = r.nome_fantasia?.trim() || r.razao_social?.trim() || "";
      setCli((c) => ({ ...c, empresa: c.empresa.trim() && c.empresa !== inicioCli.empresa ? c.empresa : nome || c.empresa }));
      setReceita({ estado: "achou", texto: [r.razao_social, [r.municipio, r.uf].filter(Boolean).join("/")].filter(Boolean).join(" · ") });
    } catch { if (n === consulta.current) setReceita({ estado: "falhou", texto: "A Receita não respondeu. Escreva o nome da empresa e salve assim mesmo." }); }
  };

  const salvar = async (e: React.FormEvent) => {
    e.preventDefault();
    setErro(null);
    if (digitos && !validarCnpj(digitos)) { setAberto(true); setErro("CNPJ inválido: confira os números."); return; }
    if (digitos && !cli.empresa.trim()) { setAberto(true); setErro("Escreva o nome da empresa."); return; }
    const camposOp = mudou(op, inicioOp), camposCli = mudou(cli, inicioCli);
    if (!camposOp.length && !camposCli.length) { router.push(volta); return; }
    const corpo: Record<string, unknown> = {};
    for (const k of camposOp) {
      if (k === "valorUnico" || k === "valorMensal") {
        const n = op[k].trim() ? lerValor(op[k]) : 0;
        if (n === null) { setErro("Valor inválido. Ex.: 2.500,00"); return; }
        corpo[k] = n;
      } else corpo[k] = k === "nome" || k === "tags" ? op[k] : op[k] || null;
    }
    setSalvando(true);
    const base = `/api/comercial/oportunidades/${encodeURIComponent(v.id)}`;
    const falha = (camposOp.length ? await gravar(base, corpo) : null)
      ?? (camposCli.length ? await gravar(`${base}/cliente`, { ...cli, ...(v.leadId && { telefone: undefined }), cnpj: digitos || null }) : null);
    if (falha) { setErro(falha); setSalvando(false); return; }
    router.push(volta);
  };

  return (
    <form onSubmit={salvar} className="mx-auto w-full max-w-[1100px] p-4 md:p-6" data-editar-oportunidade={v.id}>
      <Link href={volta} className="inline-block py-1 text-[13.5px] font-semibold text-muted-foreground hover:text-foreground">← Voltar sem salvar</Link>
      <h1 className="mt-2 text-[24px] font-extrabold leading-tight">Editar</h1>
      <div className="mt-5 grid gap-5 lg:grid-cols-2 lg:items-start">
        <section aria-label="Oportunidade" className="space-y-4 rounded-2xl border border-border bg-card p-5">
          <label className="block"><span className={rotulo}>Nome do cliente</span><input required maxLength={120} value={cli.nome} onChange={setC("nome")} className={campo} data-campo="cliente" /></label>
          <label className="block"><span className={rotulo}>Nome da oportunidade</span><input required minLength={2} maxLength={200} value={op.nome} onChange={setO("nome")} className={campo} data-campo="oportunidade" /></label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block"><span className={rotulo}>Valor por mês (R$)</span><input inputMode="decimal" placeholder="0,00" disabled={comProdutos} value={op.valorMensal} onChange={setO("valorMensal")} className={`${campo} disabled:opacity-60`} /></label>
            <label className="block"><span className={rotulo}>Valor único (R$)</span><input inputMode="decimal" placeholder="0,00" disabled={comProdutos} value={op.valorUnico} onChange={setO("valorUnico")} className={`${campo} disabled:opacity-60`} /></label>
          </div>
          {comProdutos && <p className="text-[13px] text-muted-foreground">Os valores vêm dos produtos da oportunidade.</p>}
          <details className="group">
            <summary className="cursor-pointer py-1 text-[13.5px] font-semibold">Mais opções</summary>
            <div className="mt-3 space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <label className="block"><span className={rotulo}>Chance de fechar</span><select value={op.probabilidade} onChange={setO("probabilidade")} className={campo}><option value="">—</option>{Object.entries(PROBABILIDADE).map(([k, r]) => <option key={k} value={k}>{r}</option>)}</select></label>
                <label className="block"><span className={rotulo}>Fechar até</span><input type="date" value={op.finalizaEm} onChange={setO("finalizaEm")} className={campo} /></label>
              </div>
              {det && <label className="block"><span className={rotulo}>Responsável</span><select value={op.responsavelId} onChange={setO("responsavelId")} className={campo}><option value="">—</option>{det.usuarios.map((u) => <option key={u.id} value={u.id}>{u.nome}</option>)}</select></label>}
              {det && !v.leadId && <label className="block"><span className={rotulo}>Contato relacionado</span><select value={op.pessoaId} onChange={setO("pessoaId")} className={campo}><option value="">—</option>{det.pessoas.map((p) => <option key={p.id} value={p.id}>{p.nome}{p.tipo === "EMPRESA" ? " (empresa)" : ""}</option>)}</select></label>}
              <div className="grid grid-cols-2 gap-3">
                <label className="block"><span className={rotulo}>Origem</span><input maxLength={80} value={op.origem} onChange={setO("origem")} className={campo} /></label>
                <label className="block"><span className={rotulo}>Marcadores</span><input value={op.tags} onChange={setO("tags")} placeholder="Separe por vírgula" className={campo} /></label>
              </div>
              {v.oportunidadeId && v.situacao === "aberta" && <button type="button" onClick={() => setProrrogar(true)} className="py-1 text-[13.5px] font-semibold underline underline-offset-4">Prorrogar com motivo</button>}
            </div>
          </details>
        </section>

        <section aria-label="Dados do cliente" className="rounded-2xl border border-border bg-card p-5">
          <button type="button" aria-expanded={aberto} onClick={() => setAberto((x) => !x)} className="flex w-full items-center gap-4 rounded-xl text-left" data-bonequinho>
            <span aria-hidden className="grid h-14 w-14 flex-none place-items-center rounded-full bg-secondary text-secondary-foreground">
              <svg viewBox="0 0 24 24" className="h-7 w-7" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="8" r="4" /><path d="M4 20.5c1.2-3.8 4.2-5.7 8-5.7s6.8 1.9 8 5.7" /></svg>
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[16px] font-extrabold">Dados do cliente</span>
              <span className="block text-[13.5px] text-muted-foreground">{digitos.length === 14 ? "Pessoa jurídica" : "Pessoa física, sem CNPJ"}{!aberto && " · clique para alterar"}</span>
            </span>
            <svg viewBox="0 0 24 24" aria-hidden className={`h-5 w-5 flex-none text-muted-foreground ${aberto ? "rotate-180" : ""}`} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m6 9 6 6 6-6" /></svg>
          </button>
          {aberto && (
            <div className="mt-5 space-y-4" data-dados-cliente>
              <div>
                <label className="block"><span className={rotulo}>CNPJ</span><input inputMode="numeric" placeholder="00.000.000/0000-00" value={cli.cnpj} onChange={(e) => void mudarCnpj(e.target.value)} className={`${campo} tabular-nums`} data-campo="cnpj" /></label>
                {v.cliente.cnpjDaConversa && !digitos && v.cliente.cnpj && <button type="button" onClick={() => void mudarCnpj(v.cliente.cnpj!)} className="mt-1.5 text-[13px] font-semibold underline underline-offset-4" data-usar-cnpj>Usar o que o cliente mandou na conversa: {mascara(v.cliente.cnpj)}</button>}
                {receita && <p role="status" className={`mt-1.5 text-[13px] ${receita.estado === "falhou" ? "text-destructive-texto" : "text-muted-foreground"}`} data-receita={receita.estado}>{receita.texto}</p>}
                {digitos.length === 14 && receita?.estado !== "falhou" && !v.cliente.pessoaJuridica && <p className="mt-1.5 text-[13px] font-semibold text-ok-texto">Ao salvar, o cadastro passa para pessoa jurídica.</p>}
              </div>
              <label className="block"><span className={rotulo}>Empresa</span><input required={!!digitos} maxLength={200} value={cli.empresa} onChange={setC("empresa")} className={campo} data-campo="empresa" /></label>
              <label className="block"><span className={rotulo}>Telefone</span><input inputMode="tel" readOnly={!!v.leadId} value={cli.telefone} onChange={setC("telefone")} className={`${campo} tabular-nums read-only:opacity-70`} />{v.leadId && <span className="mt-1 block text-[12.5px] text-muted-foreground">É o WhatsApp da conversa, por isso não muda aqui.</span>}</label>
              <label className="block"><span className={rotulo}>E-mail</span><input type="email" maxLength={200} value={cli.email} onChange={setC("email")} className={campo} /></label>
              <label className="block"><span className={rotulo}>O que vende</span><input maxLength={100} value={cli.segmento} onChange={setC("segmento")} className={campo} /></label>
            </div>
          )}
        </section>
      </div>
      {erro && <p role="alert" className="mt-4 text-[14px] font-semibold text-destructive-texto">{erro}</p>}
      <div className="mt-5 flex justify-end gap-2">
        <Link href={volta} className={botaoSecundario}>Cancelar</Link>
        <button type="submit" disabled={salvando} className={botaoPrimario} data-salvar>{salvando ? "Salvando…" : "Salvar"}</button>
      </div>
      {prorrogar && v.oportunidadeId && <Prorrogar c={{ id: v.oportunidadeId, finalizaEm: v.edicao?.finalizaEm ?? null }} onFechar={() => setProrrogar(false)} onSalvo={() => router.push(volta)} />}
    </form>
  );
}

export function EditarOportunidade({ id, q }: { id: string; q?: string }) {
  const [d, setD] = useState<{ v: VisaoOportunidade; det: Detalhe | null } | null>(null);
  const [erro, setErro] = useState(false);
  useEffect(() => {
    let vivo = true;
    void (async () => {
      try {
        const v = await pegar<VisaoOportunidade>(`/api/comercial/oportunidades/${encodeURIComponent(id)}/visao`);
        const det = v.oportunidadeId ? await pegar<Detalhe>(`/api/comercial/oportunidades/${encodeURIComponent(v.oportunidadeId)}`).catch(() => null) : null;
        if (vivo) setD({ v, det });
      } catch { if (vivo) setErro(true); }
    })();
    return () => { vivo = false; };
  }, [id]);
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      {d ? <Formulario v={d.v} det={d.det} q={q} /> : <p role={erro ? "alert" : "status"} className="py-16 text-center text-[15px] text-muted-foreground">{erro ? "Não foi possível abrir a oportunidade." : "Carregando…"}</p>}
    </div>
  );
}
