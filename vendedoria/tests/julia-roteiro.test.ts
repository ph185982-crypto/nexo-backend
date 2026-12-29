// Testes de aceite do roteiro da Júlia (SDR Avanteza, 24/11/2026). Simulam as conversas inteiras pelo motor do roteiro
// (src/lib/ai/sdr/julia/motor.ts) com respostas do modelo ROTEIRIZADAS — o que é decidido no código (rota, perguntas,
// horários, passagem, follow-up, resposta automática) é testado de verdade; o texto livre do modelo é simulado.
// JULIA_MOSTRAR=1 imprime as conversas.
import test from "node:test";
import assert from "node:assert/strict";
import { SDR_EMPTY_SESSION, type SDRSession, type SDRLLMResponse } from "@/lib/ai/sdr/types";
import { turnoAbertura, turnoJulia, turnoPosPassagem, turnoRespostaAutomatica, planoFollowup, limparMensagensDoModelo, MOTIVO_SEM_RESPOSTA } from "@/lib/ai/sdr/julia/motor";
import { gerarSlotsLigacao, deBRT, rotuloSlot, type Slot } from "@/lib/agenda/slots";
import { textosConfirmacao, ROTEIRO_JULIA, PROIBIDO, ABERTURAS } from "@/lib/ai/sdr/julia/roteiro";
import { faturamentoParaLead, lerFaixa, ehPrioridade, classificar } from "@/lib/ai/sdr/julia/icp";
import { ehRespostaAutomatica, escolherSlot } from "@/lib/ai/sdr/julia/sinais";
import { momentoDaConfirmacao } from "@/lib/ai/sdr/julia/lembretes";
import { eventoDaColuna } from "@/lib/crm/funil-config";

// Terça 24/11/2026 9h em Brasília
const AGORA = deBRT(2026, 11, 24, 9, 0);
const SLOTS: Slot[] = gerarSlotsLigacao({ agora: AGORA, horarios: [[12, 15], [18, 30]] });
const llm = (texto: string[] = [], update: Record<string, unknown> = {}): SDRLLMResponse => ({ messages: texto.map((t) => ({ text: t, delay: 0 })), updateSession: update as Partial<SDRSession>, action: "continue" });

type Passo = { lead: string; llm?: SDRLLMResponse | null };
interface Resultado { conversa: string[]; sessao: SDRSession; acoes: string[]; todasDaJulia: string[] }

/** Roda a conversa: abertura → turnos → passagem (simulada como em efeitos.ts) → pós-passagem. */
function simular(nome: string, passos: Passo[]): Resultado {
  let s: SDRSession = { ...SDR_EMPTY_SESSION };
  const conversa: string[] = []; const acoes: string[] = []; const todasDaJulia: string[] = [];
  const julia = (t: string) => { conversa.push(`  Júlia: ${t.replace(/\n/g, "\n         ")}`); todasDaJulia.push(t); };
  passos.forEach((p, i) => {
    conversa.push(`  Lead:  ${p.lead}`);
    if (s.etapa === "ligacao_marcada" || s.etapa === "remarcando") {
      const o = turnoPosPassagem({ sessao: s, mensagem: p.lead, slotsLivres: SLOTS, agora: AGORA });
      acoes.push(o.acao); o.mensagens.forEach(julia); s = o.sessao;
      if (!o.mensagens.length) conversa.push("  (Júlia em silêncio)");
      return;
    }
    const auto = turnoRespostaAutomatica(s, p.lead, i > 0 ? passos[i - 1].lead : null, AGORA);
    if (auto) { acoes.push(auto.acao); s = auto.sessao; conversa.push(`  (resposta automática → ${auto.acao})`); return; }
    const o = i === 0 ? turnoAbertura(s, p.lead) : turnoJulia({ sessao: s, mensagem: p.lead, llm: p.llm ?? null, slotsLivres: SLOTS, agora: AGORA, nomePerfil: "Marcos Teste" });
    acoes.push(o.acao); s = o.sessao;
    if (o.acao === "marcar_ligacao") {
      const rotulo = rotuloSlot(new Date(o.slotEscolhido!), AGORA);
      textosConfirmacao(rotulo, "https://meet.google.com/abc-defg-hij").forEach(julia); julia("[vídeo de depoimentos]");
      s = { ...s, status: "handoff_enviado", etapa: "ligacao_marcada" };
      conversa.push("  (sistema: humanTakeover=true · card → Ligação marcada · aviso ao Pedro · LeadSubmitted)");
    } else o.mensagens.forEach(julia);
  });
  if (process.env.JULIA_MOSTRAR) console.log(`\n── ${nome} ──\n${conversa.join("\n")}\n`);
  return { conversa, sessao: s, acoes, todasDaJulia };
}

test("1. Tenho loja + moda + CNPJ + faixa 3 → 2 horários, escolhe, confirmação + convite por e-mail + vídeo; depois só 'Recebi!' uma vez", () => {
  const r = simular("Cenário 1 — qualificado", [
    { lead: "Tenho loja e quero vender no Mercado Livre e na Shopee" },
    { lead: "Vendo moda feminina, tenho uma loja no centro", llm: llm(["Boa, moda feminina sai muito no marketplace."], { segmento: "moda feminina", frase_chave: "loja de moda feminina no centro" }) },
    { lead: "Sim, tenho", llm: llm(["Perfeito."]) },
    { lead: "3" },
    { lead: "Pode ser às 18h30" },
    { lead: "11222333000181" },
    { lead: "[Imagem recebida]" },
    { lead: "[Imagem recebida]" },
    { lead: "valeu" },
  ]);
  assert.deepEqual(r.acoes.slice(0, 6), ["abertura", "perguntar", "perguntar", "oferecer_horarios", "pedir_cnpj", "marcar_ligacao"]);
  assert.equal(r.sessao.cnpj_numero, "11222333000181");
  assert.equal(r.sessao.faixa_faturamento, 3);
  assert.equal(faturamentoParaLead(r.sessao), 75_000);
  assert.ok(ehPrioridade(r.sessao), "≥ 50 mil → tag Prioridade");
  assert.equal(classificar(r.sessao), "QUALIFICADO");
  assert.match(r.todasDaJulia.join("\n"), /consultoria gratuita com o Pedro: 45 minutos por vídeo/);
  assert.match(r.todasDaJulia.join("\n"), /Tenho hoje às 12h15 ou hoje às 18h30\. Qual fica melhor pra você\?/);
  assert.match(r.todasDaJulia.join("\n"), /Fechado: hoje às 18h30, consultoria por vídeo 🎥\nLink pra entrar: https:\/\/meet\.google\.com\/abc-defg-hij/);
  assert.match(r.todasDaJulia.join("\n"), /Quem vai te atender é o Pedro, fundador da Avanteza/);
  assert.doesNotMatch(r.todasDaJulia.join("\n"), /foto|3 produtos|preço de venda/i, "27/12: não pede mais foto dos produtos");
  assert.match(r.todasDaJulia.join("\n"), /me passa seu e-mail/);
  assert.deepEqual(r.acoes.slice(6), ["recebi_foto", "silencio", "silencio"]);
  assert.equal(r.todasDaJulia.filter((t) => t === "Recebi! 🙂").length, 1);
  // "Ligação marcada" (ESCALATED) dispara LeadSubmitted; "Ganho" dispara Purchase
  assert.equal(eventoDaColuna({ type: "ESCALATED", name: "Ligação marcada" }), "LeadSubmitted");
  assert.equal(eventoDaColuna({ type: "CUSTOM", name: "Qualificados" }), "LeadSubmitted");
  assert.equal(eventoDaColuna({ type: "GANHO", name: "Ganho" }), "Purchase");
});

test("2. Loja + CNPJ + faixa 1 (até 20 mil) também é QUALIFICADO (faturamento não elimina)", () => {
  const r = simular("Cenário 2 — faixa 1", [
    { lead: "Tenho loja e quero vender no Mercado Livre e na Shopee" },
    { lead: "calçados", llm: llm(["Boa!"], { segmento: "calçados" }) },
    { lead: "tenho cnpj sim" },
    { lead: "1" },
  ]);
  assert.equal(r.acoes.at(-1), "oferecer_horarios");
  assert.equal(r.sessao.icp, "QUALIFICADO");
  assert.equal(faturamentoParaLead(r.sessao), 10_000);
  assert.ok(!ehPrioridade(r.sessao));
});

// Regra do dono (26/12/2026): a IA não encerra ninguém pelo perfil. As respostas ficam gravadas e todos vão à consultoria.
const RECUSA = /ainda não é o momento|precisa de CNPJ|quando regularizar|quando a operação|não atendemos/i;

test("3. Começando agora, sem loja, sem CNPJ → mesmas perguntas, horários e consultoria marcada", () => {
  const r = simular("Cenário 3 — começando", [
    { lead: "Estou começando agora" },
    { lead: "Não tenho nenhum dos dois ainda", llm: llm(["Tranquilo!"]) },
    { lead: "Pretendo sim" }, // estoque: tem ou pretende ter
    { lead: "Ainda não" },
    { lead: "1" },
    { lead: "Pode ser às 18h30" },
  ]);
  assert.deepEqual(r.acoes, ["abertura", "perguntar", "perguntar", "perguntar", "oferecer_horarios", "marcar_ligacao"]);
  assert.doesNotMatch(r.todasDaJulia.join("\n"), RECUSA);
  assert.match(r.todasDaJulia.join("\n"), /olhando o seu caso\. Você sai com um plano de 3 ações/);
  assert.equal(r.sessao.icp, "FORA", "o perfil continua gravado para comparar quem compra");
  assert.equal(r.sessao.qualificado_em, undefined, "não ganha a marca de qualificado");
});

test("4. Loja sem CNPJ, com faturamento → horários e consultoria; prioridade pelo faturamento", () => {
  const r = simular("Cenário 4 — sem CNPJ", [
    { lead: "Tenho loja e quero vender no Mercado Livre e na Shopee" },
    { lead: "Bolsas", llm: llm(["Legal!"], { segmento: "bolsas" }) },
    { lead: "Não tenho CNPJ" },
    { lead: "4" },
    { lead: "Pode ser às 18h30" },
  ]);
  assert.deepEqual(r.acoes, ["abertura", "perguntar", "perguntar", "oferecer_horarios", "marcar_ligacao"]);
  assert.doesNotMatch(r.todasDaJulia.join("\n"), RECUSA);
  assert.match(r.todasDaJulia.join("\n"), /olhando a sua loja/);
  assert.equal(r.sessao.icp, "MORNO");
  assert.ok(ehPrioridade(r.sessao));
});

test("4b. Follow-up de quem não tem CNPJ ou loja: pergunta só o que falta, ou oferece os horários", () => {
  const base: SDRSession = { ...SDR_EMPTY_SESSION, abertura: "comecando", status: "em_qualificacao", loja_fisica: "nao", estoque_proprio: "sim" };
  const f1 = planoFollowup({ ...base, ultima_pergunta: "cnpj" }, 1, SLOTS, "Ana");
  assert.equal(f1.acao, "enviar");
  assert.match(f1.texto!, /só falta me responder:\nE você já tem CNPJ ativo\?/);
  assert.equal(f1.sessao.ultima_pergunta, "cnpj");
  const f2 = planoFollowup({ ...base, cnpj: "nao tem", faixa_faturamento: 1, faturamento_perguntado: true }, 1, SLOTS, "Ana");
  assert.match(f2.texto!, /Sua consultoria gratuita ainda pode ser/);
  // conversa encerrada pela regra antiga: não recebe follow-up do nada
  assert.equal(planoFollowup({ ...base, status: "fora" }, 1, SLOTS).acao, "pular");
});

test("roteiro: nenhuma rota de recusa no texto que vai para o modelo", () => {
  assert.doesNotMatch(ROTEIRO_JULIA, /ROTA (MORNO|FORA)|Se não tiver, encerrar|precisa de CNPJ ativo/);
  assert.match(ROTEIRO_JULIA, /Sem CNPJ, sem loja, só online, revendendo, começando ou faturando pouco NÃO elimina/);
  assert.match(ROTEIRO_JULIA, /Só quem quer vender SEM estoque/);
});

test("5. Some depois da 1ª pergunta → follow-up em 24 h e 72 h, depois 'Perdido' 24 h após o último (sem resposta)", () => {
  const r = simular("Cenário 5 — sumiu", [{ lead: "Já vendo nos marketplaces e quero crescer" }]);
  const f1 = planoFollowup(r.sessao, 1, SLOTS);
  assert.equal(f1.acao, "enviar"); assert.match(f1.texto!, /me responde só com o número: 1\) tenho loja ou estoque 2\) vendo só online 3\) estou começando/);
  assert.equal(f1.encerrar, false);
  const f2 = planoFollowup(f1.sessao, 2, SLOTS);
  // Funil único: o 2º follow-up vai e o lead fica na 3ª tentativa; 24 h depois, sem resposta, vira 'Perdido' (sem nova mensagem).
  assert.equal(f2.acao, "enviar"); assert.match(f2.texto!, /Vou encerrar por aqui/); assert.equal(f2.encerrar, false); assert.equal(f2.perdido, undefined);
  const f3 = planoFollowup(f2.sessao, 3, SLOTS);
  assert.equal(f3.acao, "perder"); assert.equal(f3.texto, undefined); assert.equal(f3.encerrar, true); assert.equal(f3.perdido, MOTIVO_SEM_RESPOSTA);
  // e a resposta "1" ao 1º follow-up vale como "tenho loja ou estoque"
  const volta = turnoJulia({ sessao: f1.sessao, mensagem: "1", llm: null, slotsLivres: SLOTS, agora: AGORA });
  assert.equal(volta.sessao.loja_fisica, "sim");
});

test("6. Resposta automática repetida (com U+200E) → não responde, retoma 1 vez, e para na 2ª", () => {
  const auto = "‎Iharla Closet agradece seu contato. Como podemos ajudar?";
  assert.ok(ehRespostaAutomatica(auto));
  assert.ok(ehRespostaAutomatica("Olá, recebemos sua mensagem e em breve retornaremos"));
  assert.ok(!ehRespostaAutomatica("Sim, tenho loja no setor Campinas"));
  let s: SDRSession = { ...SDR_EMPTY_SESSION, etapa: "descoberta" };
  const a1 = turnoRespostaAutomatica(s, auto, null, AGORA)!; assert.equal(a1.acao, "auto_resposta_pausa"); s = a1.sessao;
  const a2 = turnoRespostaAutomatica(s, auto, auto, AGORA)!; assert.equal(a2.acao, "silencio");
  const retomada = planoFollowup(s, 1, SLOTS);
  assert.equal(retomada.texto, "Oi! Acho que caiu na resposta automática 🙂 Quem cuida da loja pode me responder por aqui?");
  assert.equal(retomada.encerrar, true); s = retomada.sessao;
  const a3 = turnoRespostaAutomatica(s, auto, null, AGORA)!; assert.equal(a3.acao, "auto_resposta_parar");
});

test("7. 'Quanto custa?' → a partir de R$ 2.499,99 (outro preço do modelo é barrado) e volta ao roteiro", () => {
  const r = simular("Cenário 7 — preço", [
    { lead: "Tenho loja e quero vender no Mercado Livre e na Shopee" },
    { lead: "Quanto custa?", llm: llm(["Depende do tamanho.", "A mensalidade é R$ 2.500 por mês."]) },
  ]);
  const saida = r.todasDaJulia.slice(-2).join("\n");
  assert.match(saida, /a partir de R\$ 2\.499,99/);
  assert.doesNotMatch(saida, /2\.500/);
  assert.match(saida, /CNPJ ativo\?/);
});

test("8 e 11. 'Você é robô?' / 'Quem é o Pedro?' → resposta honesta do time do Pedro, e o roteiro segue", () => {
  const robo = "Aqui quem responde primeiro é o assistente virtual do time do Pedro 🙂 A consultoria é com o próprio Pedro, por vídeo.";
  const pedro = "O Pedro é o fundador da Avanteza, e é ele que faz a consultoria com você, por vídeo 🙂";
  assert.ok(ROTEIRO_JULIA.includes(robo) && ROTEIRO_JULIA.includes(pedro));
  const r = simular("Cenário 8/11 — robô e Pedro", [
    { lead: "Olá! Vi o anúncio da Nexo e quero saber como estruturar minha loja na Shopee" },
    { lead: "Você é robô?", llm: llm([robo]) },
    { lead: "E quem é o Pedro?", llm: llm([pedro]) },
  ]);
  assert.ok(r.todasDaJulia.includes(robo) && r.todasDaJulia.includes(pedro));
  assert.match(r.todasDaJulia.at(-1)!, /hoje você já tem uma loja ou estoque montado\?/, "segue na mesma pergunta, com outras palavras");
});

test("10. Nenhuma mensagem sai com 'Nexo' ou '600'; o que o modelo escrever assim é barrado", () => {
  const conversas = [
    simular("x", [{ lead: "Tenho loja e quero vender no Mercado Livre e na Shopee" }, { lead: "roupas", llm: llm(["A Nexo já ajudou 600 marcas!"]) }, { lead: "tenho cnpj" }, { lead: "2" }, { lead: "12h15" }]),
    simular("y", [{ lead: "Estou começando agora" }, { lead: "não" }]),
    simular("z", [{ lead: "Olá! Vi o anúncio da Nexo" }]),
  ];
  for (const c of conversas) for (const t of c.todasDaJulia) assert.doesNotMatch(t, PROIBIDO, t);
  assert.deepEqual(limparMensagensDoModelo([{ text: "Somos a Nexo" }, { text: "ok" }]), ["ok"]);
});

test("Nunca pergunta faturamento esperado/meta, nem repete pergunta já respondida", () => {
  const s: SDRSession = { ...SDR_EMPTY_SESSION, etapa: "descoberta", loja_fisica: "sim", tem_loja_fisica: true, ultima_pergunta: undefined };
  const o = turnoJulia({ sessao: s, mensagem: "vendo cosméticos", llm: llm(["Quanto você espera faturar no marketplace?", "Você tem loja física?"]), slotsLivres: SLOTS, agora: AGORA });
  assert.deepEqual(o.mensagens, ["E você já tem CNPJ ativo?"]);
  // faturamento só como resposta à pergunta (texto de meta em outro momento não vira faturamento)
  const meta = turnoJulia({ sessao: s, mensagem: "minha meta é faturar 100 mil", llm: null, slotsLivres: SLOTS, agora: AGORA });
  assert.equal(meta.sessao.faixa_faturamento, undefined);
});

test("Agenda: 12:15 e 18:30, dias úteis, pula passados e ocupados; escolha por hora, posição ou dia", () => {
  assert.deepEqual(SLOTS.map((x) => x.label), ["hoje às 12h15", "hoje às 18h30"]);
  const sexta18h = deBRT(2026, 11, 27, 18, 0);
  assert.deepEqual(gerarSlotsLigacao({ agora: sexta18h, horarios: [[12, 15], [18, 30]] }).map((x) => x.label), ["segunda (30/11) às 12h15", "segunda (30/11) às 18h30"]);
  const ocupado = { start: SLOTS[0].inicio.getTime(), end: SLOTS[0].fim.getTime() };
  assert.equal(gerarSlotsLigacao({ agora: AGORA, ocupados: [ocupado], horarios: [[12, 15], [18, 30]] })[0].label, "hoje às 18h30");
  const of = SLOTS.map((x) => x.iso);
  assert.equal(escolherSlot("12:15", of, AGORA), of[0]);
  assert.equal(escolherSlot("prefiro 18h30", of, AGORA), of[1]);
  assert.equal(escolherSlot("o segundo", of, AGORA), of[1]);
  assert.equal(escolherSlot("meio dia", of, AGORA), of[0]);
  assert.equal(escolherSlot("tanto faz", of, AGORA), null);
});

test("Faixas de faturamento: número, texto e valor", () => {
  assert.equal(lerFaixa("2"), 2); assert.equal(lerFaixa("uns 30 mil"), 2); assert.equal(lerFaixa("acima de 100 mil"), 4);
  assert.equal(lerFaixa("prefiro não dizer"), 0); assert.equal(lerFaixa("ainda não faturo"), 1);
});

test("Troca de horário depois da passagem → 2 próximos livres; escolheu → remarca", () => {
  const s: SDRSession = { ...SDR_EMPTY_SESSION, status: "handoff_enviado", etapa: "ligacao_marcada", horario_reuniao: SLOTS[0].iso };
  const amanha = gerarSlotsLigacao({ agora: AGORA, quantidade: 3, horarios: [[12, 15], [18, 30]] });
  const o = turnoPosPassagem({ sessao: s, mensagem: "não vou conseguir nesse horário, pode remarcar?", slotsLivres: amanha, agora: AGORA });
  assert.equal(o.acao, "oferecer_novos_horarios");
  assert.ok(!o.sessao.slots_oferecidos!.includes(SLOTS[0].iso), "não oferece o horário que já era dele");
  const r = turnoPosPassagem({ sessao: o.sessao, mensagem: "18h30", slotsLivres: amanha, agora: AGORA });
  assert.equal(r.acao, "remarcar");
});

// ── Time do Pedro (pedido do dono, 28/12/2026): a IA é do time dele, a consultoria é com ele, por este número, sem grupo ──
import * as R from "@/lib/ai/sdr/julia/roteiro";
import { mensagemDeTransferencia } from "@/lib/ai/sdr/humano";

function todosOsTextosFixos(): string[] {
  const h1 = "hoje às 12h15", h2 = "amanhã às 18h30";
  return [
    ...Object.values(R.ABERTURAS).flat(), R.PERGUNTA_LOJA, R.PERGUNTA_CNPJ, R.PERGUNTA_FATURAMENTO,
    ...R.textosQualificado("Ana", h1, h2), ...R.textosQualificado("Ana", h1, null, false), R.textoFollowup1Pergunta("Ana", R.PERGUNTA_CNPJ), ...R.textosNovosHorarios(h1, h2), ...R.textosNovosHorarios(h1, null),
    ...R.textosConfirmacao(h1, "https://meet.google.com/abc-defg-hij"), ...R.textosConfirmacao(h1, null), R.TEXTO_RECEBI_FOTO,
    R.TEXTO_RESPOSTA_AUTOMATICA, R.TEXTO_OPT_OUT, R.textoFollowup1("Ana"), R.textoFollowup1Qualificado("Ana", h1, h2),
    R.textoFollowup1Qualificado("Ana", h1, null), R.TEXTO_FOLLOWUP_2, R.textoLembreteLead("Ana", "12h15"),
    R.textoLembreteConsultoria("Ana", "13h", "https://meet.google.com/abc-defg-hij"), R.textoLembreteConsultoria("Ana", "13h", null),
    R.textoConviteEmail("ana@loja.com", true), R.textoConviteEmail("ana@loja.com", false),
    ...R.textosSemHorario("Ana"), ...R.textosHorarioOcupado(h1, h2), ...R.textosHorarioOcupado(h1, null),
    mensagemDeTransferencia("frustrado", "Ana"), mensagemDeTransferencia("pediu_humano" as never, "Ana"),
  ];
}

test("textos fixos: time do Pedro, sem grupo, sem 'consultor nosso' e sem a IA se passar por ele", () => {
  for (const t of todosOsTextosFixos()) assert.doesNotMatch(t, /grupo|consultor nosso|nosso consultor|obrigad[oa]|j[uú]lia|(aqui é|sou) o pedro|comigo/i, t);
  assert.equal(R.ABERTURAS.tenho_loja[0], "Oi! Aqui é do time do Pedro, da Avanteza 👋");
  assert.deepEqual(R.textosConfirmacao("segunda (28/12) às 11h", "https://meet.google.com/abc-defg-hij").slice(0, 2), [
    "Fechado: segunda (28/12) às 11h, consultoria por vídeo 🎥\nLink pra entrar: https://meet.google.com/abc-defg-hij",
    "Quem vai te atender é o Pedro, fundador da Avanteza. Ele vai falar com você por aqui mesmo 🙂",
  ]);
  assert.match(R.textosQualificado("Ana", "hoje às 13h", "amanhã às 17h")[0], /consultoria gratuita com o Pedro: 45 minutos por vídeo/);
  assert.match(mensagemDeTransferencia("pediu_humano", "Ana"), /passar pro Pedro, que continua por aqui mesmo/);
});

test("confirmações da consultoria marcada saem na voz do Pedro", () => {
  assert.equal(R.textoConfirmarPresenca("Lúcia", "hoje às 11h"), "Oi, Lúcia! Aqui é o Pedro, da Avanteza 👋\nNossa consultoria é hoje às 11h, por vídeo. Responde 1 pra confirmar ou 2 pra trocar o horário.");
  assert.equal(R.textoPresencaConfirmada("hoje às 11h"), "Combinado! Te espero hoje às 11h 🙂");
});

test("roteiro do modelo: time do Pedro na memória, falas como exemplo (sem engessar), sem grupo e sem Júlia", () => {
  assert.match(ROTEIRO_JULIA, /^Você faz parte do time do Pedro, fundador da Avanteza/);
  assert.match(ROTEIRO_JULIA, /são exemplos do tom, não um texto para copiar/);
  assert.match(ROTEIRO_JULIA, /Quem faz a consultoria é o Pedro, nunca você/);
  assert.doesNotMatch(ROTEIRO_JULIA, /j[uú]lia|consultor nosso|grupo de diagnóstico/i);
  for (const l of ROTEIRO_JULIA.split("\n").filter((x) => /grupo/i.test(x))) assert.match(l, /Nunca fale em grupo|^- Falar em grupo/);
});

test("filtro do modelo: não se passa pelo Pedro, não faz a consultoria e não fala de grupo", () => {
  for (const t of ["Sou a Júlia 🙂", "Aqui é o Pedro", "Eu sou o Pedro, da Avanteza", "Bora marcar a consultoria comigo?", "Te mostro tudo na consultoria", "Na consultoria eu olho sua loja", "Você vai entrar no nosso grupo", "Vou te colocar num grupo de WhatsApp"]) assert.deepEqual(limparMensagensDoModelo([{ text: t }]), [], t);
  for (const t of ["Sou do time do Pedro, da Avanteza 🙂", "Na consultoria, o Pedro te mostra o passo a passo pro seu caso.", "Pode contar comigo 🙂", "O Grupo Mega Moda é bem conhecido, legal!"]) assert.deepEqual(limparMensagensDoModelo([{ text: t }]), [t], t);
});

test("resposta à confirmação: 1 confirma, 2 oferece outros horários; conversa com o Pedro não é confundida", () => {
  const s: SDRSession = { ...SDR_EMPTY_SESSION, nome: "Lúcia", status: "handoff_enviado", etapa: "ligacao_marcada", reuniao_evento_id: "e1", horario_reuniao: SLOTS[0].iso, confirmacao_pedida_em: AGORA.toISOString() };
  const t = (mensagem: string, x: Partial<Parameters<typeof turnoPosPassagem>[0]> = {}) => turnoPosPassagem({ sessao: s, mensagem, slotsLivres: SLOTS, agora: AGORA, ...x });
  for (const m of ["1", "1️⃣", " 1 ", "Sim", "confirmado!", "ok, estarei lá", "1 pra confirmar"]) {
    const o = t(m); assert.equal(o.acao, "confirmou", m); assert.equal(o.mensagens[0], `Combinado! Te espero ${rotuloSlot(new Date(SLOTS[0].iso), AGORA)} 🙂`);
    assert.ok(o.sessao.presenca_confirmada_em && !o.sessao.confirmacao_pedida_em);
  }
  for (const m of ["2", "não", "não vou conseguir", "quero trocar o horário"]) {
    const o = t(m); assert.equal(o.acao, "oferecer_novos_horarios", m); assert.equal(o.sessao.etapa, "remarcando"); assert.ok(!o.sessao.slots_oferecidos!.includes(SLOTS[0].iso));
  }
  assert.equal(t("2", { slotsLivres: [] }).acao, "trocar_sem_horario");
  // o Pedro escreveu depois: "sim" é para ele; o número ainda vale
  assert.equal(t("sim", { faleiDepois: true }).acao, "silencio"); assert.equal(t("1", { faleiDepois: true }).acao, "confirmou");
  // sem pedido em aberto, ou falando de outra coisa: silêncio
  assert.equal(t("1", { sessao: { ...s, confirmacao_pedida_em: undefined } }).acao, "silencio");
  for (const m of ["12", "vendo mais vestido", "sim, mas vendo pouco", "sim, qual o link?"]) assert.equal(t(m).acao, "silencio", m);
});

test("quando pedir a confirmação: 8h do dia, véspera se for cedo, antes se a janela de 24 h fechar, nunca logo após marcar", () => {
  const q = (inicio: Date, criada: Date, ultima: Date | null = criada) => momentoDaConfirmacao(inicio, criada, ultima)?.toISOString() ?? null;
  const d = (dia: number, h: number, m = 0) => deBRT(2026, 12, dia, h, m);
  assert.equal(q(d(29, 11), d(28, 14)), d(29, 8).toISOString(), "manhã do dia");
  assert.equal(q(d(29, 9), d(28, 10)), d(28, 18).toISOString(), "9h: véspera às 18h");
  assert.equal(q(d(30, 11), d(28, 14)), d(29, 13).toISOString(), "janela fecha antes: 1 h antes de fechar");
  assert.equal(q(d(31, 11), d(28, 23)), d(29, 19, 45).toISOString(), "nunca depois das 20h");
  assert.equal(q(d(31, 11), d(28, 6)), d(28, 19, 45).toISOString(), "nunca de madrugada");
  assert.equal(q(d(28, 17), d(28, 9)), null, "marcou para hoje: o lembrete de 1 h já basta");
  assert.equal(q(d(29, 11), d(28, 14), null), null);
});

test("modelo não anuncia rota: passagem pro Pedro e desqualificação são do código; respostas de FAQ passam", () => {
  const barradas = [
    "Vou te conectar com o Pedro, fundador da Avanteza", "O consultor vai te ligar amanhã", "Já salva o contato dele aí", "O Pedro vai te ligar amanhã",
    "Maravilha, ficou combinado", "Nesse momento ainda não faz sentido eu te passar pro especialista — falta um mínimo de capital ou experiência",
    "Ainda não é o momento pra você",
  ];
  const passam = [
    "Depende do tamanho da operação e de quantos canais. O Pedro te mostra certinho na consultoria, com a conta dos seus produtos.",
    "Aqui quem responde primeiro é o assistente virtual do time do Pedro 🙂 A consultoria é com o próprio Pedro, por vídeo.",
    "O Pedro é o fundador da Avanteza, e é ele que faz a consultoria com você, por vídeo 🙂",
    "O Pedro pode te ligar hoje às 12h15 ou hoje às 18h30.", "Boa, moda feminina sai muito no marketplace.", "Entendi o seu momento",
  ];
  assert.deepEqual(limparMensagensDoModelo([...barradas, ...passam].map((text) => ({ text }))), passam.slice(0, 3));
  for (const t of passam) assert.deepEqual(limparMensagensDoModelo([{ text: t }]), [t], t);
  for (const t of barradas) assert.deepEqual(limparMensagensDoModelo([{ text: t }]), [], t);
});

test("Goiânia não aparece na conversa: só na resposta para quem pergunta de onde somos (26/12/2026)", () => {
  for (const fala of Object.values(ABERTURAS).flat()) assert.doesNotMatch(fala, /goi[âa]nia/i);
  {
    const linhas = ROTEIRO_JULIA.split("\n").filter((l) => /goi[âa]nia/i.test(l));
    assert.equal(linhas.length, 2, linhas.join("\n"));
    assert.match(linhas[0], /^- "De onde vocês são\?"/);
    assert.match(linhas[1], /^- Citar Goiânia ou outra cidade sem a pessoa perguntar/);
  }
});

test("conversas encerradas pela regra antiga (Marlene, sem CNPJ; Fora, sem loja): quem volta a escrever segue o roteiro", () => {
  const morno: SDRSession = { ...SDR_EMPTY_SESSION, abertura: "outra", loja_fisica: "sim", cnpj: "nao tem", status: "morno", etapa: "encerrado_morno", icp: "MORNO" };
  const a = turnoJulia({ sessao: morno, mensagem: "Mas eu queria muito vender online", llm: null, slotsLivres: SLOTS, agora: AGORA });
  assert.equal(a.acao, "perguntar"); assert.equal(a.sessao.ultima_pergunta, "faturamento"); assert.equal(a.sessao.status, "em_qualificacao");
  const fora: SDRSession = { ...SDR_EMPTY_SESSION, abertura: "comecando", loja_fisica: "nao", status: "fora", etapa: "encerrado_fora", icp: "FORA" };
  const b = turnoJulia({ sessao: fora, mensagem: "Quero começar do zero", llm: null, slotsLivres: SLOTS, agora: AGORA });
  assert.equal(b.acao, "perguntar"); assert.equal(b.sessao.ultima_pergunta, "estoque");
});
