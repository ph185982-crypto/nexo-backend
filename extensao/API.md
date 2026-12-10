# API da extensão "Avanteza no WhatsApp" (v1)

Base: `https://app.avanteza.com.br/comercial/api/ext` (a Central repassa `/comercial/*` ao Vendedor IA).
Também funciona direto em `https://nexo-vendedoria.vercel.app/api/ext` (útil para teste).

Autenticação: `Authorization: Bearer avz_ext_<48 hex>` (token pessoal gerado em Comercial → Configurações →
Extensão do WhatsApp; só o hash fica no banco; revogável). Sem token, token errado, revogado ou usuário desativado:
`401 {"erro": "..."}`. Erros de validação: `400 {"erro": "..."}`. Lead/tarefa inexistente: `404 {"erro": "..."}`.
Todas as respostas são JSON. Toda alteração fica em `LeadActivity` com `origem = "extensao"` e o e-mail do usuário.

A extensão NUNCA envia mensagem: só lê a API e escreve texto na caixa de digitação do WhatsApp Web.

## Leitura

### `GET /me`
`{ "usuario": { "id", "nome", "email" }, "versaoApi": 1 }`

### `GET /painel?telefone=5562999998888`  (chamada principal do painel; 1 ida e volta)
Telefone: qualquer formato; o servidor normaliza para dígitos com 55 e casa com e sem o 9º dígito.
- Sem lead: `{ "encontrado": false, "telefone": "5562999998888" }`
- Com lead: `{ "encontrado": true, ...Painel }`

```ts
Painel = {
  lead: { id, nome, telefone, empresa: string|null, email: string|null, faturamentoMensal: number|null,
          icpQualificado: boolean, anuncio: string|null },
  cartao: {
    coluna: "leads"|"followup"|"qualificacao"|"reuniao"|"proposta"|"contrato"|"ganho"|"perdido",
    colunaNome: string,              // "Novos", "Em follow-up", "Qualificação", "Consultoria", ...
    tentativa: 1|2|3|null,
    diasNaEtapa: number, etapaDesdeEm: string /* ISO */,
    reuniaoEm: string|null, meet: string|null,
    acao: { texto: string, tom: "parado"|"atencao"|"quente"|"ok"|"neutro", quem: "IA"|"VOCE"|"LEAD"|"FIM", urgente: boolean },
    alerta: { texto: string /* "O lead escreveu há 2 dias e ninguém respondeu" */, desde: string } | null,
    oportunidade: { id, valor: number, link: string } | null,   // existe a partir de Proposta
    linkFunil: string,                                           // abre o lead no Funil da Central
    motivo: string|null,                                         // motivo da perda, se perdido
  },
  acoes: Array<{ id: string, rotulo: string, para?: Coluna, motivoSugerido?: string, pedeMotivo?: boolean, tipo: "mover"|"consultoria" }>,
  // ex.: consultoria passada → [{id:"aconteceu", rotulo:"Aconteceu → Proposta", para:"proposta", tipo:"mover"},
  //                            {id:"nao_compareceu", rotulo:"Não compareceu", para:"perdido", motivoSugerido:"Não compareceu", pedeMotivo:true, tipo:"mover"}]
  // qualificação → [{id:"marcar_consultoria", rotulo:"Marcar consultoria", tipo:"consultoria"}, ...]; sempre inclui Perdido (pedeMotivo).
  colunas: Array<{ chave: Coluna, nome: string }>,           // para o "Mover para"
  qualificacao: { lojaFisica: string|null, cnpj: string|null, segmento: string|null, faturamento: string|null,
                  canais: string[], jaVendeMarketplace: boolean|null, produtoIndicado: string|null, dor: string|null,
                  tipoEstoque: string|null },                // o que a Júlia coletou
  consultorias: Array<{ id, inicio: string, meet: string|null, status: "SCHEDULED"|"COMPLETED"|"CANCELLED" }>,
  tarefas: { abertas: Tarefa[], concluidasHoje: Tarefa[] },   // abertas = vencidas, de hoje e futuras (até 20)
  notas: Array<{ id, texto, autor: string|null, em: string, origem: string|null }>,  // últimas 10
  modelos: Modelo[],
}
Tarefa = { id, titulo, prazoEm: string|null, status: "ABERTA"|"CONCLUIDA", concluidaEm: string|null, atrasada: boolean }
Modelo = { id: string, grupo: "retomada"|"meta", titulo: string, texto: string /* já preenchido */,
           sugerido: boolean /* o indicado para a situação do lead */, faltando: string[] /* placeholders sem valor */ }
```

### Rotas avulsas (mesmos dados, por partes)
- `GET /contato?telefone=` → `{ encontrado, telefone, lead? }`
- `GET /oportunidades?leadId=` → `{ cartao, acoes, colunas }`
- `GET /tarefas?leadId=` → `{ abertas, concluidasHoje }`
- `GET /qualificacao?leadId=` → `{ qualificacao }`
- `GET /modelos?leadId=` → `{ modelos }`
- `GET /motivos?leadId=` → `{ motivos: [{ id, nome }] }`  (motivos de perda da etapa atual)
- `GET /consultorias/horarios?leadId=` → `{ horarios: [{ inicio: ISO, rotulo: "amanhã às 13h" }] }` (os 2 que a Júlia ofereceria + mais 4 livres)

## Escrita (sempre por clique do usuário)
- `POST /oportunidades` `{ telefone, nome, empresa? }` → `201 { leadId }` (cria o lead em Novos; se já existe, `200 { leadId, existente: true }`)
- `PATCH /oportunidades/:leadId/etapa` `{ para: Coluna, motivoId?, motivoDetalhe? }` → `{ ok: true }` (Perdido exige `motivoId`)
- `POST /tarefas` `{ leadId, titulo, prazoEm? }` → `201 { tarefa }`
- `PATCH /tarefas/:id` `{ status: "CONCLUIDA"|"ABERTA" }` → `{ tarefa }`
- `POST /notas` `{ leadId, texto }` → `201 { nota }`
- `POST /notas/resumo` `{ leadId }` → `201 { nota }` (resumo da conversa pela IA, salvo como nota; 503 sem IA configurada)
- `POST /consultorias` `{ leadId, inicio: ISO, email? }` → `201 { consultoria: { id, inicio, meet, rotulo } }`
  (cria no Google Agenda via Central com Meet, move o lead para Consultoria; o lembrete de 1 h sai pelo modelo
  `lembrete_consultoria` como nas marcadas pela Júlia). `409` se o horário acabou de ser ocupado.

## CORS
Só a origem `chrome-extension://bkoocmelfjpdpjdhmnhcjgfdmcdpkcjh` (ID fixo pela `key` do manifest) recebe
`Access-Control-Allow-Origin`. As chamadas saem do service worker (com `host_permissions`), então o navegador não
bloqueia; o CORS só impede que outro site use o token.
