// Idade das notificações (etapa 7, igual à Central): o que está há 7 dias ou mais sem ação (não lido) sobe para o topo,
// a mais antiga primeiro, com a idade escrita ("Sem ação há 15 dias"). Puro: usado pelo sino e pela API.
export const DIAS_PARADA = 7;
const DIA = 86_400_000;

export function idadeTexto(iso: string | Date, agora = Date.now()): string {
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return "";
  const min = Math.floor((agora - t) / 60_000);
  if (min < 1) return "agora";
  if (min < 60) return `há ${min} min`;
  if (min < 24 * 60) return `há ${Math.floor(min / 60)} h`;
  const dias = Math.floor((agora - t) / DIA);
  return dias === 1 ? "há 1 dia" : `há ${dias} dias`;
}

export function estaParada(n: { read: boolean; createdAt: string | Date }, agora = Date.now()): boolean {
  const t = new Date(n.createdAt).getTime();
  return !n.read && !Number.isNaN(t) && agora - t >= DIAS_PARADA * DIA;
}

/** Paradas primeiro (a mais antiga no topo); o resto mantém a ordem recebida (mais recentes primeiro). */
export function ordenarNotificacoes<T extends { read: boolean; createdAt: string | Date }>(itens: T[], agora = Date.now()): T[] {
  const ts = (n: T) => new Date(n.createdAt).getTime();
  const paradas = itens.filter((n) => estaParada(n, agora)).sort((a, b) => ts(a) - ts(b));
  return [...paradas, ...itens.filter((n) => !estaParada(n, agora))];
}
