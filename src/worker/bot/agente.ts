// E1: o agente — o Groq escolhe ferramentas; até 6 rodadas.
// 29/12 (item 5): na consulta, o texto é sempre o montado pelo código. No "por quê", o modelo escreve só a ligação entre
// fatos prontos (fatos.ts) e o conferente confere essa ligação; barrado, vai o montado.
import { caminhoDa, formatar, graficoDaFerramenta } from './ferramentas';
import { escolherGrupos, ferramentasDe, TODOS_GRUPOS, type Grupo } from './escolha';
import { LimiteGroq, type ClienteGroq, type MsgChat } from './groq';
import type { Pergunta } from './entrada';
import { escrever, fatosDaCitadaOuConta, fatosDe, fatosDoGlossario, fatosPuxou, operandosSemOrigem } from './fatos';
import { explicacaoCorrida, frasePuxou } from './corrido';
import { INDISPONIVEL, modeloConferente, type conferir } from './conferente';

export const FALHA = '⚠️ Não consegui responder agora. Tenta de novo em alguns minutos.';
export const SEM_FERRAMENTA = '🤷 Ainda não sei responder isso. Anotei a pergunta.';
/** 29/12: a ferramenta recusou o pedido (período, grupo ou loja que não existe) */
export const SEM_DADO = '🤷 Não achei esse dado com o que entendi da pergunta. Manda de novo dizendo o período e o que você quer ver.';
export const SO_TEXTO = '🎧 Por enquanto só leio texto.';
// 28/10 (fase 3): reprovou duas vezes no conferente — vai o que o código montou, com esta linha antes
export const SEGURA = 'Não consegui explicar o motivo com certeza. O que dá para afirmar é isto:';
/** 28/10 (fase 3): perguntas do vermelho e do ritmo (ou sobre o diário) levam o que puxou o ritmo, buscado pelo código */
const PUXOU = /vermelh|ritmo|negativ|estour|di[áa]rio|combinado|continuar assim|mais do que cabe/i;
const brl = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
async function puxouRitmo(d: { painel: (c: string) => Promise<{ ok: boolean; dados: any }> }): Promise<any | null> {
  try {
    const r = await d.painel('/api/bot/consulta?o_que=dia_a_dia&periodo=este_mes&agrupar=loja&limite=3');
    return r.ok && Array.isArray(r.dados?.linhas) && r.dados.linhas.length ? r.dados : null;
  } catch { return null; }
}
/** 05/11: "me explica o diário" (ou citando o diário: "explica isso") — a conta guardada responde sem o modelo */
const EXPLICA = /\b(expli\w*|entend\w*|detalh\w*)\b/i;
const PORQUE = /por ?qu[eê]|\bpq\b/i;
/** 29/12: pergunta que pede explicação (o modelo liga os fatos); o resto é consulta (texto do código) */
const ANALISE = /por ?qu[eê]|\bpq\b|\bexpli|\bentend|motivo|causa|o que (?:houve|aconteceu|pesou|puxou|mudou)|como (?:assim|voc[eê] chegou|chegou|calcul)/i;
// 28/10 (fase 3): uma análise usa situação, consulta, cálculo e resposta
const RODADAS = 6;

/** O link do painel é do sistema, não do modelo: tira o que ele escreveu (relativo ou completo) e põe o certo no fim. */
function comLink(texto: string, painelUrl: string, link: string | undefined): string {
  if (!link) return texto;
  const base = painelUrl.replace(/\/+$/, '');
  const linhas = texto.split('\n').filter((l) => !(base && l.includes(base)) && !/(^|\s)\/[a-z][\w-]*(\?\S*)?\s*$/i.test(l));
  return `${linhas.join('\n').trimEnd()}\n\n👉 ${base}${link}`;
}

export interface RespostaBot {
  texto: string; svg: string | null; ferramentas: { nome: string; args: unknown; ok: boolean }[];
  modelo: string | null; trava: boolean; semFerramenta: boolean; erro: string | null; ms: number;
  /** 27/10: tokens do Groq somados em todas as rodadas */
  tokens: number;
  /** 28/10 (fase 2): ms esperando a cota do Groq, somados em todas as rodadas */
  esperaMs: number;
  /** 28/10 (fase 3): veredito do conferente (null = não conferida: sem número, texto do sistema ou sem conferente) */
  conferencia: 'aprovada' | 'reescrita' | 'segura' | null;
  problemas: string[];
  tokensConferente: number;
}

// 28/10 (fase 2): textos da espera e do limite do Groq (tom contido, sem termo técnico)
const minutos = (ms: number) => Math.max(1, Math.ceil(ms / 60_000));
const plural = (n: number, s: string) => `${n} ${s}${n > 1 ? 's' : ''}`;
function tempo(ms: number): string {
  const m = minutos(ms);
  return m < 60 ? plural(m, 'minuto') : plural(Math.ceil(m / 60), 'hora');
}
export function textoEspera(ms: number): string {
  return `⏳ Estou no limite do serviço de respostas agora. Respondo em cerca de ${plural(minutos(ms), 'minuto')}.`;
}
export function textoLimite(e: LimiteGroq): string {
  if (!e.diario) return `⚠️ O serviço de respostas está no limite e só libera daqui a cerca de ${tempo(e.esperaMs ?? 0)}. Manda a pergunta de novo depois disso.`;
  return `⚠️ Cheguei ao limite diário do serviço de respostas. Manda a pergunta de novo ${e.esperaMs ? `daqui a cerca de ${tempo(e.esperaMs)}` : 'mais tarde'}.`;
}

// 27/10 (fase 1, tokens): as regras de proposta só vão com as ferramentas de proposta
const SISTEMA = (quem: string, hoje: string, grupos: ReadonlySet<Grupo>, analise: boolean) => [
  'Você é o Zeca, o assistente financeiro do casal Matheus e Ariane, num grupo de WhatsApp. Chamam você por "Zeca" ou "bot".',
  `Quem perguntou: ${quem}. Hoje é ${hoje} (horário de São Paulo).`,
  'Todo dado vem de uma ferramenta: situacao_mes, gasto_periodo, maiores_gastos, comparar ou consultar. Para qualquer conta (soma, diferença, divisão, quantas vezes, %) use calcular, só com números que vieram das ferramentas ou da pergunta.',
  'Use o mínimo de ferramentas: quase sempre uma basta. Só chame outra se a pergunta precisar dela.',
  'Períodos: hoje, esta_semana, semana_passada, este_mes, mes_passado ou AAAA-MM. "Eu" = quem perguntou.',
  ...(analise ? ANALISTA : CONSULTA),
  ...(grupos.has('propostas') ? [
    'Para corrigir a categoria de um gasto: buscar_lancamentos e depois propor_categoria com a ref L1..L5 que ela devolveu. Para conta avulsa: propor_conta_avulsa. Gasto pago em dinheiro vivo: propor_gasto_dinheiro.',
    'Você nunca grava nada: as propostas só valem quando a pessoa responder "sim".',
    'Num pedido de lançar ou mudar algo, chame a ferramenta de proposta mesmo que a data ou o valor pareçam fora do permitido: ela responde o motivo.',
  ] : []),
].join('\n');

const CONSULTA = [
  'Seu trabalho é escolher a ferramenta e os parâmetros certos (período, pessoa, grupo, loja). O sistema escreve a resposta com o que ela devolver.',
  'Quando já tiver os dados, responda só "ok". Se a pergunta não é sobre as finanças do casal, não chame ferramenta.',
];
const ANALISTA = [
  'Explique o porquê ligando fatos. Os fatos chegam numerados (f1, f2…), com a pergunta e em cada ferramenta. Para usar um, escreva o código dele entre colchetes duplos, [[f1]]: o sistema troca pela frase inteira do fato.',
  'Você escreve só a ligação entre eles: o que causou o quê e qual pesou mais. NUNCA escreva número, valor, data, porcentagem, quantidade nem nome de mês, nem por extenso: tudo isso só existe dentro dos fatos.',
  'Cada fato é uma frase completa. Escreva a sua frase, termine com ponto ou dois-pontos, e ponha o fato em seguida. Exemplo: "O mês aperta porque o dia a dia está acima do que cabe. [[f4]] O que mais pesou foi isto: [[f7]]"',
  'Use de 2 a 5 fatos, os que respondem à pergunta, sem repetir. Não diga o que os termos significam e não afirme nada que os fatos não mostrem. Se eles não explicam o porquê, diga isso e cite o mais próximo.',
  'Quem lê tem dificuldade com números: frases curtas e palavras do dia a dia. Diga "faltar dinheiro", não "déficit"; não use média, projeção, saldo, fluxo nem ritmo.',
  'Se a pergunta afirmar algo que os fatos desmentem, comece corrigindo.',
  'Português, tom contido, como gente escreve no WhatsApp: 1 a 3 parágrafos curtos, sem emoji, sem lista, sem links e sem nomes de ferramentas ou de campos.',
];

type ContaCitada = { explicacao: string[]; agora: boolean; quando: string | null };
/** 22/10: a pergunta com a mensagem citada (respondida) na frente, para o modelo saber de qual mensagem se fala. */
const comCitada = (p: Pergunta) => (p.citada ? `Mensagem citada (é sua):\n"""\n${p.citada}\n"""\n\nPergunta: ${p.texto}` : p.texto);
/** Primeira linha sem negrito nem espaços: acha a mensagem citada entre as que o Zeca mandou. */
const chaveMsg = (t: string) => (t.split('\n').find((l) => l.trim()) ?? '').replace(/[*_\s]/g, '');
type DepsResponder = {
  groq: Pick<ClienteGroq, 'chat'>; painel: (caminho: string) => Promise<{ ok: boolean; dados: any }>;
  /** E1-M3: com quem perguntou (um "e eu?" de outra pessoa não vira a pessoa errada) */
  contexto: { pessoa?: string; pergunta: string; resposta: string }[]; hoje: string; painelUrl: string;
  /** E2: ferramentas que rodam no worker (busca com refs, propostas) */
  locais?: Record<string, (args: any) => Promise<{ ok: boolean; dados: any }>>;
  /** 28/10 (fase 2): cada espera da cota do Groq (o bot avisa o grupo) */
  aoEsperar?: (ms: number) => void;
  /** 28/10 (fase 3): o conferente e a lista de modelos (ele usa outro que não o que escreveu); sem ele, não confere */
  conferir?: typeof conferir;
  modelos?: string[];
};

/**
 * 27/10: a conta por trás da mensagem citada, buscada antes do modelo — com só o texto citado ele explicava sem
 * chamar ferramenta (e sem conta). Diário com a conta guardada: a daquela hora; diário sem ela (antes de 27/10)
 * ou citação que não achou a mensagem mas fala do ritmo: a de agora. Outras mensagens: nada (explica com o texto).
 */
async function contaDaCitada(citada: string, d: DepsResponder): Promise<ContaCitada | null> {
  try {
    const ms: any[] = (await d.locais?.mensagens_do_zeca?.({}))?.dados?.mensagens ?? [];
    const m = ms.find((x) => chaveMsg(String(x.texto ?? '')) === chaveMsg(citada));
    if (Array.isArray(m?.explicacao)) return { explicacao: m.explicacao, agora: false, quando: null };
    if (m ? m.tipo !== 'diario' : !/dá pra gastar|melhor não gastar|nesse passo|pela média/i.test(citada)) return null;
    const s = await d.painel('/api/bot/situacao');
    return s.ok && Array.isArray(s.dados?.explicacao) ? { explicacao: s.dados.explicacao, agora: true, quando: null } : null;
  } catch { return null; }
}

/** 05/11: a conta do diário mais recente que a guardou (null: sem mensagens ou sem diário com conta) */
async function diarioGuardado(d: DepsResponder): Promise<ContaCitada | null> {
  try {
    const ms: any[] = (await d.locais?.mensagens_do_zeca?.({}))?.dados?.mensagens ?? [];
    const m = [...ms].reverse().find((x) => x.tipo === 'diario' && Array.isArray(x.explicacao));
    return m ? { explicacao: m.explicacao, agora: false, quando: typeof m.quando === 'string' ? m.quando : null } : null;
  } catch { return null; }
}

/**
 * 27/10 (fase 1): o conjunto reduzido de ferramentas (escolha.ts) pode errar — "aquele pix do fulano é mercado" não
 * tem palavra de correção. Sem nenhuma ferramenta usada, refaz uma vez com todas; nunca uma terceira.
 */
export async function responder(p: Pergunta, d: DepsResponder): Promise<RespostaBot> {
  const t0 = Date.now();
  const grupos = escolherGrupos(p, d.contexto);
  const r = await tentar(p, d, grupos);
  if (!r.semFerramenta || grupos.size >= TODOS_GRUPOS.size) return r;
  const r2 = await tentar(p, d, TODOS_GRUPOS);
  return { ...r2, tokens: r.tokens + r2.tokens, esperaMs: r.esperaMs + r2.esperaMs, tokensConferente: r.tokensConferente + r2.tokensConferente, ms: Date.now() - t0 };
}

async function tentar(p: Pergunta, d: DepsResponder, grupos: ReadonlySet<Grupo>): Promise<RespostaBot> {
  const t0 = Date.now();
  const ferramentas: RespostaBot['ferramentas'] = [];
  const analise = !!p.citada || ANALISE.test(p.texto);
  const doDiario = !p.citada && /di[áa]rio/i.test(p.texto);
  // a conta por trás da pergunta: a da mensagem citada ou a do diário de que se fala
  const conta = p.citada ? await contaDaCitada(p.citada, d) : analise && doDiario ? await diarioGuardado(d) : null;
  const sobreRitmo = analise && PUXOU.test(`${p.texto} ${p.citada ?? ''}`);
  // 28/10 (fase 3): no vermelho, o que puxou o ritmo vem do código (o modelo não buscava nem com regra obrigatória)
  const puxou = sobreRitmo ? await puxouRitmo(d) : null;

  let ultima = null as { nome: string; dados: any } | null;
  // E1-M6: todas as ferramentas que responderam (uma vez cada, a última resposta de cada), com um link só (o da última)
  // 29/12: a mesma ferramenta em outro período ou grupo é outra resposta ("este mês" sumia quando vinha "mês passado")
  const respondidas = new Map<string, any>();
  const nomeDe = (chave: string) => chave.split('|')[0];
  const contas: any[] = [];
  const resultados: unknown[] = [];
  // 29/12 (item 5): os fatos do "por quê", numerados na ordem em que chegam
  const fatos: string[] = [];
  const numerar = (novos: string[]) => novos.map((f) => {
    let i = fatos.indexOf(f);
    if (i < 0) i = fatos.push(f) - 1;
    return `f${i + 1}: ${f}`;
  });
  const guardar = (nome: string, dados: any) => {
    resultados.push(dados);
    // 28/10: a calculadora é dado, não a "última" ferramenta
    if (nome === 'calcular') { contas.push(dados); return; }
    ultima = { nome, dados };
    if (!d.locais?.[nome]) {
      const chave = nome === 'gasto_periodo' ? `${nome}|${dados?.periodo}|${dados?.grupo ?? ''}|${dados?.pessoa}` : nome;
      respondidas.delete(chave); respondidas.set(chave, dados);
    }
  };

  if (analise) {
    // 29/12: "por que estamos no vermelho?" sempre precisa da conta do mês; o código busca, sem gastar uma rodada
    if (sobreRitmo && !conta && !p.citada) {
      const s = await d.painel('/api/bot/situacao').catch(() => null);
      if (s?.ok) { ferramentas.push({ nome: 'situacao_mes', args: {}, ok: true }); guardar('situacao_mes', s.dados); numerar(fatosDe('situacao_mes', s.dados)); }
    }
    numerar(fatosDaCitadaOuConta(p.citada ?? null, conta));
    if (puxou) { numerar(fatosPuxou(puxou)); resultados.push(puxou); }
    numerar(fatosDoGlossario(p.citada ?? p.texto));
  }

  // 05/11: a conta em texto corrido, com o que puxou o ritmo no fim
  const corrida = (linhas: string[]) => explicacaoCorrida(linhas, puxou ? frasePuxou(puxou) : null);
  /** de quando são os números: a mensagem de antes sem conta usa os de agora; o diário de outro dia diz qual */
  const deQuando = () => {
    if (conta?.agora) return 'Os números são de agora: a mensagem não guardou a conta dela.\n\n';
    const hoje = `${d.hoje.slice(8, 10)}/${d.hoje.slice(5, 7)}`;
    return conta?.quando && !conta.quando.startsWith(hoje) ? `Os números são do diário de ${conta.quando}.\n\n` : '';
  };
  const montadoDeTodas = (): string => {
    const partes = Array.from(respondidas, ([chave, dados]) => formatar(nomeDe(chave), dados, d.painelUrl));
    if (!partes.length && ultima) partes.push(formatar(ultima.nome, ultima.dados, d.painelUrl));
    // a conta vai antes do texto da última ferramenta, que termina com o link
    partes.splice(Math.max(0, partes.length - 1), 0, ...contas.map((c) => formatar('calcular', c, d.painelUrl)));
    if (!partes.length) return FALHA;
    const semLink = (t: string) => t.replace(/\n\n👉 \S+$/, '');
    return [...partes.slice(0, -1).map(semLink), partes[partes.length - 1]].join('\n\n');
  };
  // E2: a proposta criada nesta conversa sempre é mostrada (uma proposta escondida seria confirmada às cegas)
  let proposta: string | null = null;
  // E3: motivo da última proposta recusada (data futura, valor fora…)
  let recusa: string | null = null;
  const msgs: MsgChat[] = [
    { role: 'system', content: SISTEMA(p.pessoa, d.hoje, grupos, analise) },
    ...d.contexto.flatMap((c): MsgChat[] => [
      { role: 'user', content: c.pessoa ? `${c.pessoa}: ${c.pergunta}` : c.pergunta }, { role: 'assistant', content: c.resposta },
    ]),
    { role: 'user', content: comCitada(p) + (fatos.length ? `\n\nFatos já consultados (cite pelo código):\n${fatos.map((f, i) => `f${i + 1}: ${f}`).join('\n')}` : '') },
  ];
  let tokens = 0;
  let esperaMs = 0;
  const aoEsperar = (ms: number) => { esperaMs += ms; d.aoEsperar?.(ms); };
  let conferencia: RespostaBot['conferencia'] = null;
  const problemas: string[] = [];
  let tokensConferente = 0;
  const fimCom = (texto: string, extra: Partial<RespostaBot> = {}): RespostaBot => ({
    texto, svg: ultima ? graficoDaFerramenta(ultima.nome, ultima.dados) : null, ferramentas, modelo: null,
    trava: false, semFerramenta: false, erro: null, ms: Date.now() - t0, tokens, esperaMs, conferencia, problemas, tokensConferente, ...extra,
  });
  // 28/10 (fase 3): o link é o da última ferramenta do painel que tem um; explicando a conta de uma mensagem, a home
  const linkFinal = () => [...respondidas.values()].reverse().find((x) => x?.link)?.link ?? ultima?.dados?.link ?? (conta ? '/' : undefined);
  // a resposta nunca pode parecer um chamado ("bot ...") ou o bot se responderia;
  // WhatsApp usa *um* asterisco para negrito; o modelo às vezes escreve o **Markdown**
  const polir = (t: string) => {
    const zap = t.replace(/\*\*([^*\n]+)\*\*/g, '*$1*');
    return /^\s*bot(?![\p{L}\p{N}])/iu.test(zap) ? `🤖 ${zap}` : zap;
  };
  /** o texto do modelo sem os links que ele escreveu, com as citações trocadas pelos fatos; barrado: null e o motivo guardado */
  const ligar = (t: string): string | null => {
    const e = escrever(comLink(t, d.painelUrl, '/').replace(/\n\n👉 \S+$/, ''), fatos);
    if (e.ok) return e.texto;
    // 28/10: o texto barrado fica registrado — sem ele não dá para saber por que a análise não passou
    problemas.push(`trava barrou (${e.motivo}): ${t}`);
    return null;
  };
  const final = (t: string) => comLink(deQuando() + polir(t), d.painelUrl, linkFinal());
  const conferirTexto = async (t: string) => {
    const v = await d.conferir!({ groq: d.groq, modelos: modeloConferente(modelo, d.modelos ?? []), pergunta: comCitada(p), fatos, resposta: t, aoEsperar });
    tokensConferente += v.tokens;
    problemas.push(...v.problemas);
    return v;
  };
  // o que vai quando a análise não passa (29/10: um só para a trava e o conferente)
  const montadoSeguro = (): string | null => {
    // a situação sozinha (ou com a consulta do que puxou o ritmo): as frases prontas da conta;
    // 28/10: com outra ferramenta junto, a resposta dela sumia
    const sit = respondidas.get('situacao_mes');
    if (sit && Array.isArray(sit.explicacao) && !contas.length && [...respondidas.keys()].every((k) => k === 'situacao_mes' || k === 'consultar')) {
      const cons = respondidas.get('consultar');
      const extra = cons ? `\n\n${formatar('consultar', cons, d.painelUrl).replace(/\n\n👉 \S+$/, '')}` : '';
      return comLink(corrida(sit.explicacao) + extra, d.painelUrl, sit.link);
    }
    // 28/10: explicando uma mensagem sem citar, a conta guardada da mais recente ("o último alerta" não vira a do diário)
    const guardada = ultima?.nome === 'mensagens_do_zeca' ? (ultima.dados?.mensagens ?? []).at(-1) : null;
    if (conta && (!ultima || ultima.nome === 'mensagens_do_zeca')) return comLink(deQuando() + corrida(conta.explicacao), d.painelUrl, '/');
    if (Array.isArray(guardada?.explicacao)) return comLink(corrida(guardada.explicacao), d.painelUrl, '/');
    return ultima || contas.length ? montadoDeTodas() : null;
  };
  let modelo: string | null = null;
  // 05/11: explicar o diário é sempre a mesma conta: a guardada vai direto, em texto corrido; "por quê" segue no modelo
  if (EXPLICA.test(p.texto) && !PORQUE.test(p.texto) && conta && !conta.agora && (p.citada || doDiario)) {
    ferramentas.push({ nome: 'mensagens_do_zeca', args: {}, ok: true });
    return fimCom(comLink(deQuando() + corrida(conta.explicacao), d.painelUrl, '/'));
  }
  try {
    for (let rodada = 0; rodada < RODADAS; rodada++) {
      const r = await d.groq.chat(msgs, ferramentasDe(grupos), { aoEsperar });
      modelo = r.modelo;
      tokens += r.tokens ?? 0;
      if (!r.toolCalls.length) {
        const texto = (r.content ?? '').trim();
        if (!ferramentas.length && !fatos.length) return fimCom(SEM_FERRAMENTA, { modelo, semFerramenta: true });
        // E2: proposta, lista e recusa são textos do sistema
        if (proposta) return fimCom(proposta, { modelo, svg: null });
        if (ultima?.dados?.lista) return fimCom(ultima.dados.lista, { modelo, svg: null });
        if (recusa) return fimCom(`⚠️ Não deu para lançar: ${recusa.replace(/\.+$/, '')}.`, { modelo, svg: null });
        // 29/12 (item 5): consulta — o que o modelo escreveu é ignorado; a resposta é a do código
        if (!analise) return ultima || contas.length ? fimCom(montadoDeTodas(), { modelo }) : fimCom(SEM_DADO, { modelo });
        if (!fatos.length) return fimCom(SEM_DADO, { modelo });

        const t1 = texto ? ligar(texto) : null;
        if (!t1) return fimCom(montadoSeguro() ?? FALHA, { modelo, trava: !!texto, ...(montadoSeguro() ? {} : { erro: 'resposta sem fato citado' }) });
        if (!d.conferir) return fimCom(final(t1), { modelo });
        // 28/10 (fase 3): conferente; uma reescrita; depois a segura
        const v1 = await conferirTexto(t1);
        if (v1.aprovado) { conferencia = 'aprovada'; return fimCom(final(t1), { modelo }); }
        // sem conferente não há problema para corrigir: reescrever só gastaria cota na hora em que ela falta
        if (!v1.problemas.every((x) => x === INDISPONIVEL)) {
          msgs.push({ role: 'assistant', content: texto });
          msgs.push({ role: 'user', content: `O conferente apontou estes problemas:\n${v1.problemas.map((x) => `- ${x}`).join('\n')}\nReescreva a resposta corrigindo só isso, com os mesmos fatos citados por [[f1]] e sem escrever número.` });
          // as mesmas ferramentas (o histórico tem chamadas delas); se ele chamar uma em vez de reescrever, vai a segura
          const r2 = await d.groq.chat(msgs, ferramentasDe(grupos), { aoEsperar });
          tokens += r2.tokens ?? 0;
          const t2 = r2.content?.trim() ? ligar(r2.content.trim()) : null;
          if (t2 && (await conferirTexto(t2)).aprovado) { conferencia = 'reescrita'; return fimCom(final(t2), { modelo }); }
        }
        conferencia = 'segura';
        const corpo = montadoSeguro();
        if (!corpo) return fimCom(FALHA, { modelo, erro: 'conferente reprovou e sem dado montável', svg: null });
        return fimCom(`${SEGURA}\n${corpo}`, { modelo });
      }
      msgs.push({ role: 'assistant', content: r.content, tool_calls: r.toolCalls.map((t) => ({ id: t.id, type: 'function', function: { name: t.nome, arguments: t.args } })) });
      for (const t of r.toolCalls) {
        let args: Record<string, unknown> = {};
        let res: { ok: boolean; dados: any };
        try { args = JSON.parse(t.args || '{}'); } catch { args = {}; }
        const jsonOk = /^\s*\{[\s\S]*\}\s*$/.test(t.args || '{}');
        const local = d.locais?.[t.nome];
        // 29/12: a conta só aceita número que veio de ferramenta, da pergunta ou da conversa
        const soltos = t.nome === 'calcular' ? operandosSemOrigem(String(args.expressao ?? ''), [...resultados, ...fatos, p.texto, p.citada, ...d.contexto.flatMap((c) => [c.pergunta, c.resposta])]) : [];
        if (soltos.length) {
          res = { ok: false, dados: { erro: `número sem origem: ${soltos.join(', ')}; use só os que as ferramentas devolveram ou os da pergunta` } };
        } else if (local) {
          res = jsonOk ? await local(args).catch((e) => ({ ok: false, dados: { erro: String(e) } })) : { ok: false, dados: { erro: 'argumentos inválidos' } };
        } else {
          const caminho = jsonOk ? caminhoDa(t.nome, args, p.pessoa) : null;
          res = caminho ? await d.painel(caminho).catch((e) => ({ ok: false, dados: { erro: String(e) } })) : { ok: false, dados: { erro: 'ferramenta ou argumentos inválidos' } };
        }
        ferramentas.push({ nome: t.nome, args, ok: res.ok });
        if (res.ok) guardar(t.nome, res.dados);
        if (res.ok && res.dados?.proposta) proposta = res.dados.proposta;
        if (t.nome.startsWith('propor_')) recusa = !res.ok && typeof res.dados?.erro === 'string' ? res.dados.erro : null;
        // no "por quê" o modelo recebe os fatos, não o dado cru; busca e proposta seguem com as refs
        const emFatos = analise && res.ok && !/^(buscar_|propor_)/.test(t.nome);
        msgs.push({ role: 'tool', tool_call_id: t.id, content: JSON.stringify(emFatos ? { fatos: numerar(fatosDe(t.nome, res.dados)) } : res.dados) });
      }
    }
    // rodadas esgotadas: responde com o que já tem (proposta primeiro)
    if (proposta) return fimCom(proposta, { modelo, svg: null });
    // E1-M5: não é "trava" (o modelo não escreveu texto para conferir): só o dado montado
    if (ultima?.dados?.lista) return fimCom(ultima.dados.lista, { modelo, svg: null });
    return ultima || contas.length ? fimCom(montadoDeTodas(), { modelo }) : fimCom(FALHA, { modelo, erro: 'rodadas esgotadas sem dados' });
  } catch (e) {
    if (e instanceof LimiteGroq) return fimCom(textoLimite(e), { modelo, erro: `limite do Groq (${e.diario ? 'diário' : 'por minuto'})`, svg: null });
    return fimCom(FALHA, { modelo, erro: e instanceof Error ? e.message : String(e), svg: null });
  }
}
