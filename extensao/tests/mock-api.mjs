// API falsa (em memória) que segue extensao/API.md. Usada só nos testes.
// Registra cada chamada em `chamadas` para os testes conferirem.

export const TOKEN_BOM = "avz_ext_" + "0123456789abcdef".repeat(3);

const COLUNAS = [
  { chave: "leads", nome: "Novos" },
  { chave: "followup", nome: "Em follow-up" },
  { chave: "qualificacao", nome: "Qualificação" },
  { chave: "reuniao", nome: "Consultoria" },
  { chave: "proposta", nome: "Proposta" },
  { chave: "contrato", nome: "Contrato" },
  { chave: "ganho", nome: "Ganho" },
  { chave: "perdido", nome: "Perdido" },
];
const PERDIDO = { id: "perdido", rotulo: "Perdido", para: "perdido", pedeMotivo: true, tipo: "mover" };

function horasAtras(h) {
  return new Date(Date.now() - h * 3600e3).toISOString();
}
function diasAFrente(d, hora = 14) {
  const x = new Date();
  x.setDate(x.getDate() + d);
  x.setHours(hora, 0, 0, 0);
  return x.toISOString();
}

function novoEstado() {
  const leads = {
    lead_maria: {
      lead: {
        id: "lead_maria", nome: "Maria Souza", telefone: "5562999998888", empresa: "Ateliê Maria Bordados",
        email: "maria@atelie.com.br", faturamentoMensal: 45000, icpQualificado: true, anuncio: "Consultoria grátis — outubro",
      },
      coluna: "reuniao", tentativa: null, diasNaEtapa: 3,
      acao: { texto: "Consultoria foi ontem: confirme se aconteceu", tom: "parado", quem: "VOCE", urgente: true },
      alerta: { texto: "O lead escreveu há 2 dias e ninguém respondeu", desde: horasAtras(48) },
      oportunidade: null,
      qualificacao: {
        lojaFisica: "Sim, em Goiânia", cnpj: "12.345.678/0001-90", segmento: "Moda e bordados", faturamento: "R$ 30 a 50 mil/mês",
        canais: ["Instagram", "Loja física"], jaVendeMarketplace: false, produtoIndicado: "Gestão de Mercado Livre",
        dor: "Não sabe precificar com as taxas", tipoEstoque: null,
      },
      consultorias: [{ id: "c1", inicio: horasAtras(26), meet: "https://meet.google.com/abc-defg-hij", status: "SCHEDULED" }],
      tarefas: {
        abertas: [
          { id: "t1", titulo: "Ligar para confirmar a consultoria", prazoEm: horasAtras(20), status: "ABERTA", concluidaEm: null, atrasada: true },
          { id: "t2", titulo: "Mandar exemplo de relatório", prazoEm: diasAFrente(2, 10), status: "ABERTA", concluidaEm: null, atrasada: false },
        ],
        concluidasHoje: [{ id: "t0", titulo: "Responder dúvida sobre preço", prazoEm: null, status: "CONCLUIDA", concluidaEm: horasAtras(2), atrasada: false }],
      },
      notas: [
        { id: "n1", texto: "Quer começar pelo Mercado Livre. Tem 120 produtos.", autor: "Pedro", em: horasAtras(30), origem: "extensao" },
        { id: "n2", texto: "Resumo IA: lead pediu consultoria após anúncio; dúvida principal é frete.", autor: null, em: horasAtras(50), origem: "ia" },
      ],
      modelos: [
        { id: "retomada_consultoria", grupo: "retomada", titulo: "Retomar após consultoria", texto: "Oi, Maria! Tudo bem? Ficou alguma dúvida da nossa consultoria de ontem? Posso te mandar a proposta hoje.", sugerido: true, faltando: [] },
        { id: "retomada_sumiu", grupo: "retomada", titulo: "Lead sumiu", texto: "Oi, Maria! Passando para saber se ainda faz sentido conversarmos sobre o Mercado Livre.", sugerido: false, faltando: [] },
        { id: "meta_horarios", grupo: "meta", titulo: "Oferecer horários (Meta)", texto: "Olá Maria, tenho estes horários: {horario_1} ou amanhã às 15h. Qual fica melhor?", sugerido: false, faltando: ["horario_1"] },
      ],
    },
    lead_carla: {
      lead: { id: "lead_carla", nome: "Carla Mendes", telefone: "5562988881111", empresa: null, email: null, faturamentoMensal: null, icpQualificado: false, anuncio: null },
      coluna: "qualificacao", tentativa: 2, diasNaEtapa: 0,
      acao: { texto: "Lead quente: marque a consultoria agora", tom: "quente", quem: "VOCE", urgente: false },
      alerta: null, oportunidade: null,
      qualificacao: { lojaFisica: null, cnpj: null, segmento: "Cosméticos", faturamento: null, canais: [], jaVendeMarketplace: true, produtoIndicado: null, dor: null, tipoEstoque: null },
      consultorias: [], tarefas: { abertas: [], concluidasHoje: [] }, notas: [], modelos: [],
    },
    lead_numero: {
      lead: { id: "lead_numero", nome: "Contato 7777", telefone: "5562988887777", empresa: "Loja do Zé", email: null, faturamentoMensal: null, icpQualificado: false, anuncio: null },
      coluna: "proposta", tentativa: null, diasNaEtapa: 12,
      acao: { texto: "Proposta enviada, aguardando o lead", tom: "atencao", quem: "LEAD", urgente: false },
      alerta: null, oportunidade: { id: "op1", valor: 4800, link: "https://app.avanteza.com.br/comercial/oportunidades/op1" },
      qualificacao: {}, consultorias: [], tarefas: { abertas: [], concluidasHoje: [] }, notas: [], modelos: [],
    },
  };
  return { leads, seq: 100, resumoIndisponivel: true, tokenRevogado: false, horarioOcupado: null };
}

function acoesPara(coluna) {
  if (coluna === "reuniao") {
    return [
      { id: "aconteceu", rotulo: "Aconteceu → Proposta", para: "proposta", tipo: "mover" },
      { id: "nao_compareceu", rotulo: "Não compareceu", para: "perdido", motivoSugerido: "Não compareceu", pedeMotivo: true, tipo: "mover" },
      PERDIDO,
    ];
  }
  if (coluna === "qualificacao") return [{ id: "marcar_consultoria", rotulo: "Marcar consultoria", tipo: "consultoria" }, PERDIDO];
  if (coluna === "proposta") return [{ id: "aceita", rotulo: "Aceitou → Contrato", para: "contrato", tipo: "mover" }, PERDIDO];
  if (coluna === "perdido") return [];
  return [PERDIDO];
}

function painelDe(l) {
  const nome = COLUNAS.find((c) => c.chave === l.coluna)?.nome;
  return {
    encontrado: true,
    lead: l.lead,
    cartao: {
      coluna: l.coluna, colunaNome: nome, tentativa: l.tentativa, diasNaEtapa: l.diasNaEtapa, etapaDesdeEm: horasAtras(l.diasNaEtapa * 24),
      reuniaoEm: null, meet: null, acao: l.acao, alerta: l.alerta, oportunidade: l.oportunidade,
      linkFunil: `https://app.avanteza.com.br/comercial/funil?lead=${l.lead.id}`, motivo: l.motivo || null,
    },
    acoes: acoesPara(l.coluna),
    colunas: COLUNAS,
    qualificacao: l.qualificacao,
    consultorias: l.consultorias,
    tarefas: l.tarefas,
    notas: l.notas,
    modelos: l.modelos,
  };
}

function digitos(t) {
  return String(t || "").replace(/\D/g, "");
}

export function criarApiFalsa() {
  const api = { estado: novoEstado(), chamadas: [] };

  api.reiniciar = () => { api.estado = novoEstado(); api.chamadas.length = 0; };
  api.chamadasDe = (metodo, caminho) => api.chamadas.filter((c) => c.metodo === metodo && c.caminho === caminho);

  /** Trata uma requisição: retorna { status, json }. */
  api.tratar = ({ metodo, url, corpo, auth }) => {
    const u = new URL(url);
    const m = /\/(?:comercial\/)?api\/ext(\/.*)$/.exec(u.pathname);
    const caminho = m ? m[1] : u.pathname;
    let json = null;
    try { json = corpo ? JSON.parse(corpo) : null; } catch { json = "INVALIDO"; }
    api.chamadas.push({ metodo, caminho, query: Object.fromEntries(u.searchParams), corpo: json, auth, base: u.origin + u.pathname.slice(0, u.pathname.length - caminho.length) });

    const e = api.estado;
    if (auth !== `Bearer ${TOKEN_BOM}` || e.tokenRevogado) return { status: 401, json: { erro: "Token inválido." } };
    const leadPorTel = (tel) => Object.values(e.leads).find((l) => digitos(l.lead.telefone) === digitos(tel));
    const lead = (id) => e.leads[id];

    if (metodo === "GET" && caminho === "/me") return { status: 200, json: { usuario: { id: "u1", nome: "Pedro Vendedor", email: "pedro@avanteza.com.br" }, versaoApi: 1 } };
    if (metodo === "GET" && caminho === "/painel") {
      const tel = digitos(u.searchParams.get("telefone"));
      const l = leadPorTel(tel);
      return { status: 200, json: l ? painelDe(l) : { encontrado: false, telefone: tel } };
    }
    if (metodo === "GET" && caminho === "/motivos") {
      if (!lead(u.searchParams.get("leadId"))) return { status: 404, json: { erro: "Lead não encontrado." } };
      return { status: 200, json: { motivos: [{ id: "m1", nome: "Sem orçamento" }, { id: "m2", nome: "Não compareceu" }, { id: "m3", nome: "Fechou com concorrente" }] } };
    }
    if (metodo === "GET" && caminho === "/consultorias/horarios") {
      return { status: 200, json: { horarios: [
        { inicio: diasAFrente(1, 13), rotulo: "amanhã às 13h" },
        { inicio: diasAFrente(1, 16), rotulo: "amanhã às 16h" },
        { inicio: diasAFrente(2, 10), rotulo: "depois de amanhã às 10h" },
        { inicio: diasAFrente(3, 9), rotulo: "sex. às 9h" },
      ] } };
    }
    const etapa = /^\/oportunidades\/([^/]+)\/etapa$/.exec(caminho);
    if (metodo === "PATCH" && etapa) {
      const l = lead(decodeURIComponent(etapa[1]));
      if (!l) return { status: 404, json: { erro: "Lead não encontrado." } };
      if (!COLUNAS.some((c) => c.chave === json?.para)) return { status: 400, json: { erro: "Etapa inválida." } };
      if (json.para === "perdido" && !json.motivoId) return { status: 400, json: { erro: "Perdido exige motivoId." } };
      l.coluna = json.para;
      l.diasNaEtapa = 0;
      l.alerta = null;
      if (json.para === "perdido") l.motivo = { m1: "Sem orçamento", m2: "Não compareceu", m3: "Fechou com concorrente" }[json.motivoId];
      if (json.para === "proposta") l.oportunidade = { id: "op_" + l.lead.id, valor: 3600, link: "https://app.avanteza.com.br/comercial/oportunidades/x" };
      l.acao = { texto: "Etapa atualizada: siga o próximo passo", tom: "ok", quem: "VOCE", urgente: false };
      return { status: 200, json: { ok: true } };
    }
    if (metodo === "POST" && caminho === "/oportunidades") {
      const existente = leadPorTel(json?.telefone);
      if (existente) return { status: 200, json: { leadId: existente.lead.id, existente: true } };
      if (!json?.nome) return { status: 400, json: { erro: "Nome obrigatório." } };
      const id = "lead_" + ++e.seq;
      e.leads[id] = {
        lead: { id, nome: json.nome, telefone: digitos(json.telefone), empresa: json.empresa || null, email: null, faturamentoMensal: null, icpQualificado: false, anuncio: null },
        coluna: "leads", tentativa: null, diasNaEtapa: 0,
        acao: { texto: "Lead novo: a Júlia vai puxar a conversa", tom: "neutro", quem: "IA", urgente: false },
        alerta: null, oportunidade: null, qualificacao: {}, consultorias: [], tarefas: { abertas: [], concluidasHoje: [] }, notas: [], modelos: [],
      };
      return { status: 201, json: { leadId: id } };
    }
    if (metodo === "POST" && caminho === "/tarefas") {
      const l = lead(json?.leadId);
      if (!l) return { status: 404, json: { erro: "Lead não encontrado." } };
      if (!json.titulo) return { status: 400, json: { erro: "Título obrigatório." } };
      const tarefa = { id: "t" + ++e.seq, titulo: json.titulo, prazoEm: json.prazoEm || null, status: "ABERTA", concluidaEm: null, atrasada: false };
      l.tarefas.abertas.push(tarefa);
      return { status: 201, json: { tarefa } };
    }
    const tarefaM = /^\/tarefas\/([^/]+)$/.exec(caminho);
    if (metodo === "PATCH" && tarefaM) {
      const id = decodeURIComponent(tarefaM[1]);
      for (const l of Object.values(e.leads)) {
        const todas = [...l.tarefas.abertas, ...l.tarefas.concluidasHoje];
        const t = todas.find((x) => x.id === id);
        if (!t) continue;
        t.status = json.status;
        t.concluidaEm = json.status === "CONCLUIDA" ? new Date().toISOString() : null;
        l.tarefas.abertas = todas.filter((x) => x.status === "ABERTA");
        l.tarefas.concluidasHoje = todas.filter((x) => x.status === "CONCLUIDA");
        return { status: 200, json: { tarefa: t } };
      }
      return { status: 404, json: { erro: "Tarefa não encontrada." } };
    }
    if (metodo === "POST" && caminho === "/notas") {
      const l = lead(json?.leadId);
      if (!l) return { status: 404, json: { erro: "Lead não encontrado." } };
      const nota = { id: "n" + ++e.seq, texto: json.texto, autor: "Pedro Vendedor", em: new Date().toISOString(), origem: "extensao" };
      l.notas.unshift(nota);
      return { status: 201, json: { nota } };
    }
    if (metodo === "POST" && caminho === "/notas/resumo") {
      if (e.resumoIndisponivel) return { status: 503, json: { erro: "IA não configurada." } };
      const l = lead(json?.leadId);
      const nota = { id: "n" + ++e.seq, texto: "Resumo IA: conversa sobre consultoria.", autor: null, em: new Date().toISOString(), origem: "ia" };
      l.notas.unshift(nota);
      return { status: 201, json: { nota } };
    }
    if (metodo === "POST" && caminho === "/consultorias") {
      const l = lead(json?.leadId);
      if (!l) return { status: 404, json: { erro: "Lead não encontrado." } };
      if (e.horarioOcupado && e.horarioOcupado === json.inicio) return { status: 409, json: { erro: "Horário ocupado." } };
      const consultoria = { id: "c" + ++e.seq, inicio: json.inicio, meet: "https://meet.google.com/xyz-abcd-efg", rotulo: "amanhã às 16h" };
      l.consultorias.push({ id: consultoria.id, inicio: json.inicio, meet: consultoria.meet, status: "SCHEDULED" });
      l.coluna = "reuniao";
      return { status: 201, json: { consultoria } };
    }
    return { status: 404, json: { erro: `Rota falsa não existe: ${metodo} ${caminho}` } };
  };

  return api;
}
