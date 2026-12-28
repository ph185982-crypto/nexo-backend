"use client";

// Tarefas da oportunidade (aba "Tarefas" da tela da oportunidade).
import { useCallback, useEffect, useState } from "react";
import { apiUrl } from "@/lib/api-url";
import { botaoPrimario } from "./dialogo";
import { NovaTarefa } from "./form-tarefa";
import { TarefaItem, type TarefaDTO } from "./tarefa-item";

/** Tarefa ou feedback muda o aviso "sem próxima atividade" e os indicadores do cartão: o quadro recarrega. */
export function AbaTarefas({ oportunidadeId, onAtividade }: { oportunidadeId: string; onAtividade: () => void }) {
  const [tarefas, setTarefas] = useState<TarefaDTO[] | null>(null);
  const [nova, setNova] = useState(false);
  const carregar = useCallback(async () => {
    const r = await fetch(apiUrl(`/api/comercial/tarefas?visao=abertas&responsavel=todos&oportunidadeId=${oportunidadeId}`));
    if (r.ok) setTarefas((await r.json()).tarefas);
  }, [oportunidadeId]);
  useEffect(() => { setTarefas(null); void carregar(); }, [carregar]);
  const mudou = async () => { await carregar(); onAtividade(); };
  return (
    <div className="px-5 pb-8 pt-3">
      <button onClick={() => setNova(true)} className={`${botaoPrimario} w-full`}>Nova tarefa</button>
      <ul className="mt-2">
        {tarefas === null && <li className="py-3 text-[12px] text-muted-foreground">Carregando…</li>}
        {tarefas?.length === 0 && <li className="py-3 text-[12px] text-muted-foreground">Nenhuma tarefa aberta.</li>}
        {tarefas?.map((t) => <TarefaItem key={t.id} t={t} onMudou={mudou} mostrarVinculo={false} />)}
      </ul>
      {nova && <NovaTarefa oportunidadeId={oportunidadeId} onFechar={() => setNova(false)} onCriada={() => { setNova(false); void mudou(); }} />}
    </div>
  );
}
