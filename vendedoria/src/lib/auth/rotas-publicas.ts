// Regras de acesso das rotas /api/*, avaliadas no middleware (Edge, sem banco).
//
// Até 30/10 só /crm/* era protegido: /api/followups devolvia telefones de
// leads para qualquer um, /api/agent/prompt/restore trocava o prompt da IA
// sem login, /api/integrations/google/status (DELETE) desconectava o Google.
// Agora a regra é "fechado por padrão": só passa quem está logado, quem traz
// uma credencial que a própria rota valida (chave de API, segredo do cron,
// assinatura da Meta) ou o que está na lista pública abaixo.

/** Prefixos públicos por desenho — cada rota aqui ou é pública mesmo ou se protege sozinha. */
export const PREFIXOS_PUBLICOS = [
  "/api/auth/",                 // NextAuth (login, sessão, csrf)
  "/api/sso/",                  // login único: o callback confere o token assinado pela Central; /central só redireciona
  "/api/health",                // monitoramento externo
  "/api/integracoes/avanteza/metricas", // só leitura, agregados; a rota confere Bearer AVANTEZA_METRICS_KEY (503 sem a variável)
  "/api/integracoes/avanteza/marketing-funil", // funil por anúncio (só agregados); a rota confere Bearer AVANTEZA_METRICS_KEY (503 sem a variável)
  "/api/integracoes/avanteza/financeiro", // API de serviço do financeiro; a rota confere Bearer AVANTEZA_FINANCE_KEY (503 sem a variável)
  "/api/integracoes/avanteza/entregas", // Funil de Entrega da Central (mesmo contrato do CRM antigo); a rota confere Bearer AVANTEZA_CRM_KEY (503 sem a variável)
  "/api/integracoes/avanteza/busca", // busca global da Central (só leitura); a rota confere Bearer AVANTEZA_CRM_KEY (503 sem a variável)
  "/api/integracoes/avanteza/agenda", // ligações marcadas pela IA para a Agenda da Central (ler, editar, excluir); a rota confere Bearer AVANTEZA_CRM_KEY (503 sem a variável)
  "/api/keepalive",
  "/api/max/health",
  "/api/webhooks/",             // Meta: GET de verificação sem assinatura; POST assinado (a rota valida)
  "/api/pagamentos/webhook",    // Mercado Pago (a rota valida a assinatura)
  "/api/interno/transcrever",   // transcrição de áudio: a rota confere a assinatura do próprio app
  "/api/cron/",                 // exige CRON_SECRET dentro da rota
  "/api/oauth/",                // descoberta OAuth do MCP precisa ser anônima
  "/api/mcp",                   // mcp-handler devolve o 401 com WWW-Authenticate que o fluxo OAuth exige
  "/api/checkout/",             // página pública de pagamento do cliente
  "/api/cep/",                  // consulta de CEP usada no checkout
  "/api/push/vapid-public-key", // chave pública do push (não é segredo)
  "/api/media/",                // imagens de produto da página pública
  "/api/integrations/google/callback", // redirect do Google após autorizar
  "/api/debug/",                // exigem ?secret=CRON_SECRET dentro da rota
  "/api/admin/setup",           // só funciona com banco vazio ou com o segredo
  "/api/admin/reset-admin",     // exige segredo
  "/api/admin/migrate-from-render",
  "/api/admin/deescalate-all",
  "/api/comercial/publico/propostas/", // proposta pública do Comercial: o token de 32 caracteres é a credencial (só leitura e resposta)
  "/api/ext/",                  // extensão do WhatsApp: a rota confere o token pessoal (Bearer avz_ext_…, hash, revogável); CORS só para a extensão
] as const;

/** Páginas públicas fora de /api (o resto de /comercial e /crm exige login). Prefixo exato. */
export const PAGINAS_PUBLICAS = ["/comercial/p/"] as const;

/**
 * Arquivos estáticos sob /comercial (assetPrefix e cópias de public/, ver src/lib/zona-comercial.ts): sem login,
 * senão a proposta pública (e qualquer página antes do login único) sai sem CSS/JS.
 */
export const ARQUIVOS_DA_ZONA = /^\/comercial\/(_next\/|fonts\/|gravador\/|icon-\d+\.png$|manifest\.json$|offline\.html$)/;

export const paginaPublica = (pathname: string) => PAGINAS_PUBLICAS.some((p) => pathname.startsWith(p)) || ARQUIVOS_DA_ZONA.test(pathname);

/**
 * O Comercial também responde a API em /comercial/api/* (endereço sob a Central). A regra de acesso é
 * a mesma de /api/*: normaliza o prefixo antes de decidir, para o alias não furar a proteção.
 */
export function normalizarCaminhoApi(pathname: string): string {
  return pathname.startsWith("/comercial/api/") ? pathname.slice("/comercial".length) : pathname;
}

export function rotaPublica(caminho: string): boolean {
  const pathname = normalizarCaminhoApi(caminho);
  return PREFIXOS_PUBLICOS.some((p) => (p.endsWith("/") ? pathname.startsWith(p) : pathname === p || pathname.startsWith(`${p}/`)));
}

/** Headers que indicam uma credencial que a rota vai validar por conta própria. */
const HEADERS_DE_CREDENCIAL = ["authorization", "x-api-key", "x-cron-secret", "x-hub-signature-256"] as const;

export type DecisaoAcesso = "permitir" | "negar";

/** Decide o acesso a uma rota /api/* sem tocar no banco. */
export function decidirAcessoApi(
  pathname: string,
  logado: boolean,
  headers: { get(nome: string): string | null },
): DecisaoAcesso {
  if (rotaPublica(pathname)) return "permitir";
  if (logado) return "permitir";
  if (HEADERS_DE_CREDENCIAL.some((h) => Boolean(headers.get(h)?.trim()))) return "permitir";
  return "negar";
}
