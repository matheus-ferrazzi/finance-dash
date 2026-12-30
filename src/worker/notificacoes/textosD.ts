// Mensagens do D (WhatsApp): diário, semanal e mensal no grupo do casal; técnico no privado do Matheus.
// Tom contido, Markdown do WhatsApp (*negrito*), um emoji por linha (D2), link na última linha. Funções puras.
import { emBlocos, linhasBackup, linhasSaude, titulo, type BackupDados, type Bloco, type SaudeDados } from './textos';
import type { Aviso } from '../../lib/avisos';
import type { Desafio } from '../../lib/desafio';
import { ateOLimite, combinadoEmPalavras, faltamDias, hojeEmPalavras, reais, reaisAte } from '../../lib/emPalavras';
import { mesLabel, mesLongo } from '../../lib/format';
import type { LimiteDoDia } from '../../lib/limiteDoDia';
import { alertasDaMeta, type Alerta, type EstadoMeta, type MemoriaAlertas } from '../../lib/metaMes';

// os mesmos JSON das rotas /api/resumo/* do painel (o worker não importa do painel)
export interface ResumoDiario {
  mesLabel: string; fechaCom: number; diasRestantes: number; ritmoSeguroDia: number; ritmoAtualDia: number;
  /** 29/12: o "dá pra gastar" único (o menor entre a conta e a meta), com o ritmo da mesma base */
  limite?: LimiteDoDia; hoje?: string;
  /** a meta do mês, para o gráfico e para a frase quando é ela que limita */
  meta?: { mesLabel: string; estado: EstadoMeta; serie: { dia: number; acumulado: number }[]; diasNoMes: number };
  /** 19/10: o que sobra para o dia a dia até o fim do mês (o "nesse passo fecha em"); painel antigo não manda */
  sobraParaODiaADia?: number;
  contas: { nome: string; valor: number; quando: 'hoje' | 'amanhã' }[];
  /** D2: gráfico (opcional: painel antigo não manda) */
  serie?: { dia: number; acumulado: number }[]; cabeNoMes?: number; diasNoMes?: number;
  /** Onda 2: avisos por exceção (cheque especial, juros, orçamento, fora do padrão) */
  avisos?: Aviso[];
  /** 29/12: "Banco (Pessoa) de 27/12" quando uma conta do saldo está há mais de 24 h sem atualizar */
  saldoVelho?: string | null;
}
export interface ResumoSemanal {
  semana: { inicio: string; fim: string }; total: number; mediaTotal: number;
  grupos: { nome: string; emoji: string; semana: number; media: number }[];
  trilha: { fase: number; titulo: string; proximoPasso: string };
  /** E3: quanto do total da semana foi em dinheiro vivo */
  totalDinheiro?: number;
  todosGrupos?: { nome: string; emoji: string; semana: number; media: number }[];
  /** E3-M4: total na mesma base da média (sem dinheiro se ainda não há 4 semanas dele); ausente = total */
  totalComparado?: number;
  /** S7: faturas fechadas a pagar (a vencer + em atraso) e o próximo vencimento (dd/mm) */
  faturas?: { aPagar: number; proximoVencimento: string | null };
  /** P7: andamento do desafio do mês (gasto do grupo no mês até agora) */
  desafio?: Desafio & { gasto: number; pct: number };
}
export interface ResumoMensal {
  mes: string; mesLabel: string; sobraReal: number; sobraPrevista: number; saldoFim: number;
  trilha: { fase: number; titulo: string; mudou: boolean; faseAntes: number | null };
  /** S6: total da carteira hoje e aplicação líquida do mês fechado (resgate negativo) */
  investimentos?: { total: number; aplicadoNoMes: number };
  mesNovo: { mesLabel: string; fechaCom: number };
  historico?: { mes: string; mesLabel: string; sobra: number }[];
  /** P7: o desafio do mês que fechou (com o resultado) e o do mês novo */
  desafio?: { anterior: (Desafio & { gasto: number; cumpriu: boolean }) | null; novo: Desafio | null };
}
export interface DadosTecnico {
  saude: SaudeDados; backup: BackupDados; consentimentos: { banco: string; responsavel: string; dias: number }[];
  /** 29/12: investimentos que o banco parou de informar, por banco; `dias` desde a última leitura boa */
  parados?: { banco: string; responsavel: string; nomes: string; valor: number; desde: string; dias: number }[];
  /** E1: saúde do bot de perguntas */
  bot?: { falhas24h: number; modelosSumidos: string[] };
  /** 20/11: saldo pré-pago da Serverspace (a VPS); `dias` = saldo ÷ custo diário; sem leitura, `saldo` nulo e `erro` */
  servidor?: { saldo: number | null; dias: number | null; limiteDias: number; erro?: string };
  /** 29/12: atualizações da VPS (financas_servidor); null = nunca medido ou não deu para ler */
  atualizacoes?: AtualizacoesVps | null;
}
export interface AtualizacoesVps {
  h_verificado: number | null; h_listas: number | null; seguranca: number;
  dias_seguranca: number | null; dias_reinicio: number | null; imagens: string[]; dia: number;
}

/** 29/12: a VPS está sendo atualizada? Segurança parada, reinício esquecido e, no começo do mês, imagens com versão nova. */
export function linhasAtualizacoes(a: AtualizacoesVps | null): string[] {
  if (!a || (a.h_verificado ?? 999) > 50) return ['🔴 Atualizações da VPS: a checagem diária parou, ver /root/checar_atualizacoes.sh'];
  const l: string[] = [];
  const dias = (n: number) => `${n} dia${n === 1 ? '' : 's'}`;
  if ((a.h_listas ?? 999) > 72) l.push('🔴 Atualizações da VPS: a lista de pacotes não é renovada há mais de 3 dias, a atualização automática parou');
  if (a.seguranca > 0 && (a.dias_seguranca ?? 0) >= 3) {
    l.push(`🔴 VPS com ${a.seguranca} correç${a.seguranca === 1 ? 'ão' : 'ões'} de segurança pendente${a.seguranca === 1 ? '' : 's'} há ${dias(a.dias_seguranca!)}, a atualização automática não instalou`);
  }
  // o reinício é manual: uma semana de folga e depois uma vez por semana
  if (a.dias_reinicio !== null && a.dias_reinicio >= 7 && a.dias_reinicio % 7 === 0) l.push(`🟡 VPS precisa reiniciar para usar a atualização instalada há ${dias(a.dias_reinicio)}`);
  if (a.dia <= 3 && a.imagens.length) l.push(`🟡 Versão nova de ${juntar(a.imagens)}, atualizar as imagens (Runbook)`);
  return l;
}

const brl = (v: unknown) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const ddmm = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;

/** ▰ por fase alcançada, ▱ pelas que faltam (4 fases). */
export function barraTrilha(fase: number): string {
  const f = Math.max(1, Math.min(4, fase));
  return '▰'.repeat(f) + '▱'.repeat(4 - f);
}

const juntar = (xs: string[]) => (xs.length > 1 ? `${xs.slice(0, -1).join(', ')} e ${xs[xs.length - 1]}` : xs[0]);
/** "Luz, Internet e mais 2": até `n` nomes, o resto contado */
const nomes = (xs: string[], n = 2) => (xs.length > n + 1 ? `${xs.slice(0, n).join(', ')} e mais ${xs.length - n}` : juntar(xs));

/** 29/12: painel antigo não manda o limite único: vale o do dinheiro em conta */
const limiteDe = (r: ResumoDiario): LimiteDoDia => r.limite ?? {
  valor: r.ritmoSeguroDia, limitadoPor: 'conta', ritmo: r.ritmoAtualDia, acima: r.ritmoAtualDia > r.ritmoSeguroDia,
};

/**
 * 29/12: uma ideia só — quanto dá pra gastar hoje. Os avisos saem em mensagens próprias (montarAviso), a conta de amanhã
 * vai às 17h (montarVence) e o "pela média dos outros meses" saiu: eram três números diferentes para a mesma pergunta.
 */
/** 29/12: de quando é o saldo, quando o banco está atrasado. */
const linhaSaldoVelho = (v?: string | null) => (!v ? null : v.includes(', que nunca') ? `O saldo do ${v.replace(', que', '')}.` : `O saldo do ${v.replace(/ de (\S+)$/, ' é de $1')}.`);

export function montarDiario(r: ResumoDiario, link: string): string {
  const x = limiteDe(r), h = hojeEmPalavras(x, r.meta?.estado.falta);
  const topo = `${titulo(!h.cabe ? 'ruim' : x.acima ? 'atencao' : 'bom', h.titulo)} ${h.motivo}`;
  const hoje = r.contas.filter((c) => c.quando === 'hoje');
  const total = hoje.reduce((s, c) => s + c.valor, 0);
  return emBlocos([
    topo,
    h.ritmo,
    hoje.length ? `🧾 Hoje vence${hoje.length > 1 ? 'm' : ''} ${nomes(hoje.map((c) => c.nome))}: ${brl(total)}${hoje.length > 1 ? ' somando tudo' : ''}.` : null,
    linhaSaldoVelho(r.saldoVelho),
    `👉 ${link}`,
  ]);
}

/** 29/12: os avisos já mandados: a chave, o valor daquela hora e o dia. `fixo` = um fato (compra), que não se repete. */
export interface MemoriaAvisos { avisos: Record<string, { valor: number; em: string; fixo?: boolean }> }
const DIAS_REPETIR = 3;
const GRAVIDADE: Aviso['tipo'][] = ['negativo', 'juros', 'fatura_parcial', 'fatura_nao_cabe', 'limite', 'orcamento', 'fora_do_padrao', 'falta_classificar'];

function chaveDoAviso(a: Aviso): { chave: string; valor: number; fixo?: boolean } {
  switch (a.tipo) {
    case 'negativo': case 'juros': return { chave: `${a.tipo}|${a.banco}|${a.responsavel}`, valor: a.valor };
    case 'fatura_parcial': case 'fatura_nao_cabe': return { chave: `${a.tipo}|${a.banco}|${a.responsavel}|${a.vencimento}`, valor: a.falta };
    // o usado do cartão muda a cada compra: só repete pelo prazo
    case 'limite': return { chave: `limite|${a.banco}|${a.responsavel}`, valor: 0 };
    case 'orcamento': return { chave: `orcamento|${a.item}|${a.pct}`, valor: 0 };
    case 'fora_do_padrao': return { chave: `fora|${a.descricao}|${a.valor}`, valor: a.valor, fixo: true };
    case 'falta_classificar': return { chave: 'falta_classificar', valor: a.total };
  }
}

function textoAviso(a: Aviso): Bloco[] {
  switch (a.tipo) {
    case 'negativo': return [titulo('ruim', `A conta do ${a.banco} (${a.responsavel}) está no vermelho`), `Faltam ${brl(Math.abs(a.valor))} para ela voltar ao zero. O banco cobra juros por cada dia assim.`];
    case 'juros': return [titulo('ruim', `O ${a.banco} (${a.responsavel}) cobrou juros por atraso`), `Foram ${brl(a.valor)} a mais, só por pagar depois do prazo.`];
    case 'orcamento': return [
      titulo(a.pct === 100 ? 'ruim' : 'atencao', a.pct === 100 ? `${a.item} passou do combinado do mês` : `${a.item} está quase no limite do combinado`),
      `O combinado é gastar até ${reais(a.teto)} no mês, e já foram ${reais(a.gasto)}.`,
    ];
    case 'fora_do_padrao': return [titulo('info', 'Uma compra bem maior que o normal'), `${a.descricao}: ${brl(a.valor)}. Nesse tipo de gasto, o normal de vocês é uns ${reais(a.mediana)}.`];
    case 'fatura_parcial': return [
      titulo('ruim', a.pago > 0.01 ? `Falta pagar parte da fatura do ${a.banco} (${a.responsavel})` : `Falta pagar a fatura do ${a.banco} (${a.responsavel})`),
      a.pago > 0.01 ? `Faltam ${brl(a.falta)}. A fatura era de ${brl(a.total)}, e já foram pagos ${brl(a.pago)}.` : `São ${brl(a.total)}.`,
      `Ela ${a.venceu ? 'venceu' : 'vence'} em ${ddmm(a.vencimento)}. No que ficar sem pagar, o banco cobra juros.`,
    ];
    case 'fatura_nao_cabe': return [
      titulo('atencao', `Vai faltar dinheiro para a fatura do ${a.banco} (${a.responsavel})`),
      `Ela é de ${brl(a.fatura)} e vence em ${ddmm(a.vencimento)}. Até lá deve ter ${brl(a.disponivel)} na conta: faltam ${brl(a.falta)}.`, 'Se parcelar no banco, tem juros.',
    ];
    case 'limite': return [titulo('atencao', `O limite do cartão do ${a.banco} (${a.responsavel}) acabou`), `O limite é ${brl(a.limite)}, e já foram usados ${brl(a.usado)}. Uma compra nova pode ser recusada.`];
    case 'falta_classificar': return [
      `🏷️ *Falta classificar ${a.qtd} gasto${a.qtd === 1 ? '*, de' : 's*, que somam'} ${brl(a.total)}`,
      a.itens.slice(0, 2).map((i) => (i.pix ? `Pix de ${brl(i.valor)} para ${i.descricao}` : `${brl(i.valor)} em ${i.descricao}`)),
      'Respondam aqui o que foi que eu acerto a categoria.',
    ];
  }
}

/**
 * 29/12: um aviso por mensagem — o mais grave que ainda não foi dito. O mesmo aviso só volta se o valor mudou ou depois
 * de 3 dias; resolvido, sai da memória. Cada rodada da manhã manda no máximo um.
 */
export function montarAviso(r: { hoje: string; avisos?: Aviso[]; saldoVelho?: string | null }, anterior: MemoriaAvisos | null, link: string | ((a: Aviso) => string)): { texto: string | null; estado: MemoriaAvisos } {
  const dias = (de: string) => Math.round((Date.parse(`${r.hoje}T00:00:00Z`) - Date.parse(`${de}T00:00:00Z`)) / 86400000);
  const atuais = [...(r.avisos ?? [])].sort((a, b) => GRAVIDADE.indexOf(a.tipo) - GRAVIDADE.indexOf(b.tipo));
  const chaves = new Set(atuais.map((a) => chaveDoAviso(a).chave));
  const mem = Object.fromEntries(Object.entries(anterior?.avisos ?? {}).filter(([k, v]) => (v.fixo ? dias(v.em) <= 30 : chaves.has(k))));
  const novo = atuais.find((a) => {
    const { chave, valor, fixo } = chaveDoAviso(a), ja = mem[chave];
    return !ja || (!fixo && (Math.abs(ja.valor - valor) > 0.005 || dias(ja.em) >= DIAS_REPETIR));
  });
  if (!novo) return { texto: null, estado: { avisos: mem } };
  const { chave, valor, fixo } = chaveDoAviso(novo);
  return { texto: emBlocos([...textoAviso(novo), novo.tipo === 'negativo' || novo.tipo === 'fatura_nao_cabe' ? linhaSaldoVelho(r.saldoVelho) : null, `👉 ${typeof link === 'function' ? link(novo) : link}`]), estado: { avisos: { ...mem, [chave]: { valor, em: r.hoje, ...(fixo ? { fixo } : {}) } } } };
}

/** 29/12: 17h, só quando algo vence no dia seguinte — ainda dá tempo de separar o dinheiro. */
export function montarVence(r: { contas: { nome: string; valor: number }[]; saldo: number; saldoVelho?: string | null }, link: string): string | null {
  if (!r.contas.length) return null;
  const total = r.contas.reduce((s, c) => s + c.valor, 0), falta = total - r.saldo;
  const um = r.contas.length === 1;
  return emBlocos([
    `${falta > 0.005 ? '🔴' : '🧾'} *Amanhã ${um ? `vence ${r.contas[0].nome}` : `vencem ${r.contas.length} contas`}: ${brl(total)}*`,
    um ? null : `São ${nomes(r.contas.map((c) => c.nome), 3)}.`,
    `Juntando as contas de vocês, tem ${falta > 0.005 ? `${brl(r.saldo)}: faltam ${brl(falta)} para pagar ${um ? 'essa conta' : 'tudo'}.` : 'dinheiro para pagar.'}`,
    linhaSaldoVelho(r.saldoVelho),
    `👉 ${link}`,
  ]);
}

/** Segunda, 12h: a semana contra a média e o grupo que mais subiu. A trilha e o desafio vão na quarta (montarTrilha). */
export function montarSemanal(r: ResumoSemanal, link: string): string {
  // E3-M4: o % usa a base comparável com a média (sem o dinheiro enquanto não há 4 semanas dele)
  const base = r.totalComparado ?? r.total;
  const semDinheiro = base !== r.total ? ', sem contar o dinheiro vivo' : '';
  const dif = r.mediaTotal > 0 ? Math.round(((base - r.mediaTotal) / r.mediaTotal) * 100) : 0;
  const topo = r.total <= 0 ? titulo('bom', 'Na semana passada não teve gasto no dia a dia')
    : titulo(dif > 0 ? 'ruim' : dif < 0 ? 'bom' : 'info', `Na semana passada o dia a dia custou ${reais(r.total)}`);
  const subiu = [...(r.todosGrupos ?? r.grupos)].filter((g) => g.semana > g.media).sort((a, b) => (b.semana - b.media) - (a.semana - a.media))[0];
  return emBlocos([
    topo,
    r.total <= 0 || r.mediaTotal <= 0 ? null
      : dif === 0 ? `É o normal de vocês${semDinheiro}.` : `É ${dif > 0 ? 'mais' : 'menos'} do que o normal${semDinheiro}: uma semana comum custa uns ${reais(r.mediaTotal)}.`,
    r.total > 0 && subiu ? `O que mais subiu: ${subiu.emoji} ${subiu.nome}, ${subiu.media >= 0.01 ? `${reais(subiu.semana - subiu.media)} a mais que o normal` : `${reais(subiu.semana)}. Nas 4 semanas antes não teve nada`}.` : null,
    `👉 ${link}`,
  ]);
}

/** Quarta, 12h: o desafio do mês e o próximo passo da trilha (eram o fim do semanal). */
export function montarTrilha(r: Pick<ResumoSemanal, 'trilha' | 'desafio'>, link: string): string {
  const d = r.desafio, passo = `➡️ Próximo passo: ${r.trilha.proximoPasso}`;
  if (!d) return emBlocos(['🧭 *Próximo passo da trilha*', `➡️ ${r.trilha.proximoPasso}`, `👉 ${link}`]);
  return emBlocos([
    `${d.gasto > d.meta ? '🔴' : '🎯'} *Desafio de ${mesLabel(d.mes)}: gastar até ${reais(d.meta)} com ${d.grupo}*`,
    `${ateOLimite(d.meta, d.gasto).replace(/^./, (l) => l.toUpperCase())}.`, passo, `👉 ${link}`,
  ]);
}

/** Dia 1, 12h: como o mês fechou. O mês que começa vai no dia 2 (montarMesNovo). */
export function montarMensal(r: ResumoMensal, link: string): string {
  const a = r.desafio?.anterior;
  return emBlocos([
    r.sobraReal >= 0 ? titulo('bom', `Em ${r.mesLabel} sobraram ${reais(r.sobraReal)}`) : titulo('ruim', `Em ${r.mesLabel} faltaram ${reais(-r.sobraReal)}`),
    `${r.sobraReal >= 0 ? 'Entrou mais dinheiro do que saiu' : 'Saiu mais dinheiro do que entrou'}. A gente esperava ${r.sobraPrevista >= 0 ? 'sobrar' : 'faltar'} ${reais(Math.abs(r.sobraPrevista))}. ${r.saldoFim < 0 ? `O mês terminou com a conta ${reais(-r.saldoFim)} no vermelho` : `O mês terminou com ${reais(r.saldoFim)} na conta`}.`,
    r.trilha.mudou && r.trilha.faseAntes !== null ? `🚀 Passaram da fase ${r.trilha.faseAntes} para a ${r.trilha.fase} da trilha: ${r.trilha.titulo}` : null,
    a ? (a.cumpriu ? `🏅 Desafio cumprido: ${a.grupo} ficou dentro do combinado` : `Desafio não cumprido: ${a.grupo} passou do combinado`) : null,
    `👉 ${link}`,
  ]);
}

/** Dia 2, 12h: a meta e o desafio do mês que começou. Sem nenhum dos dois: nada. */
export function montarMesNovo(r: { mesLabel: string; meta: number | null; porDia: number | null; desafio: Desafio | null }, link: string): string | null {
  const d = r.desafio;
  if (r.meta === null && !d) return null;
  return emBlocos([
    r.meta === null ? `🗓️ *Começou ${r.mesLabel}*` : `🗓️ *Combinado de ${r.mesLabel}: gastar até ${reais(r.meta)}*`,
    r.meta === null ? null : 'Vale para o dia a dia, no débito e no cartão. As contas da casa ficam de fora.',
    r.porDia === null || r.porDia < 1 ? null : `Hoje dá pra gastar ${reaisAte(r.porDia)}.`,
    d ? `🎯 Desafio: gastar até ${reais(d.meta)} com ${d.grupo}` : null,
    `👉 ${link}`,
  ]);
}

/** Terça, 12h: quanto já foi, quanto falta e onde fecha. Os grupos vão na sexta (montarTetos). Sem meta: nada. */
export function montarMeta(r: { mesLabel: string; estado: EstadoMeta | null; [k: string]: unknown }, link: string): string | null {
  const e = r.estado;
  if (!e) return null;
  const x = combinadoEmPalavras(e, r.mesLabel);
  return emBlocos([titulo(x.tom, x.titulo), x.quanto, x.rumo, `👉 ${link}`]);
}

/** 29/12: os grupos como se fala em casa (o nome do painel junta coisas que quem lê não adivinha) */
const COMO_SE_FALA: Record<string, string> = {
  Casa: 'contas da casa', 'Dívida e seguro': 'consórcio, seguro e impostos', Mercado: 'mercado', 'Comer fora': 'comer fora e delivery',
  'Lazer e digital': 'lazer, jogos e assinaturas', Saúde: 'farmácia e saúde', Pet: 'os bichos', Transporte: 'transporte',
  Compras: 'compras em lojas, presentes e serviços', Educação: 'cursos e escola', 'Falta classificar': 'gastos que ainda não sabemos o que foram',
};
const DIAS_PARA_RESUMIR = 3;

/**
 * Quinta, 12h (29/12, pedido da Ariane): o mês em três respostas — quanto já foi, para onde foi e o que fazer. No mesmo
 * recorte da meta, para o total ser o que a terça e o início do painel mostram. Até o dia 3 não há o que resumir.
 */
export function montarResumoMes(
  r: { mes: string; dia: number; estado: EstadoMeta | null; total: number; grupos: { nome: string; emoji: string; total: number }[] }, link: string,
): string | null {
  if (r.dia <= DIAS_PARA_RESUMIR || r.total <= 0) return null;
  const e = r.estado, nome = `Resumo de ${mesLongo(r.mes).split(' ')[0].toLowerCase()}`;
  const fala = (g: { nome: string }) => COMO_SE_FALA[g.nome] ?? g.nome.toLowerCase();
  const [maior, segundo] = [...r.grupos].sort((a, b) => b.total - a.total);
  const segurar = !!e && (e.situacao === 'estourou' || e.acimaNoRitmo > 0);
  return emBlocos([
    !e ? `📋 *${nome}*` : titulo(e.situacao === 'estourou' ? 'ruim' : e.situacao === 'dentro' ? 'bom' : 'atencao', `${nome}: ${
      { estourou: 'passou do combinado', passou_80: 'quase no limite', ritmo_passa: 'o dinheiro está indo rápido demais', dentro: 'tudo dentro do combinado' }[e.situacao]}`),
    `Fora as contas da casa e as dívidas, vocês já gastaram ${reais(r.total)}.${e ? ` O combinado ${e.situacao === 'estourou' ? 'era' : 'é'} não passar de ${reais(e.meta)}.` : ''}`,
    maior ? `O que mais levou dinheiro: ${maior.emoji} ${fala(maior)}, ${reais(maior.total)}.${segundo ? ` Depois, ${fala(segundo)}.` : ''}` : null,
    !e ? null : `${faltamDias(e.diasRestantes)}${e.diasRestantes <= 0 ? '' : segurar ? ' Até lá, o melhor é comprar só o que não dá para esperar.' : ' Se continuar assim, o mês termina dentro do combinado.'}`,
    `👉 ${link}`,
  ]);
}

const PERTO_DO_TETO = 0.8;
/** Sexta, 12h: só os grupos que passaram do teto ou estão perto, o pior primeiro, até 3. Nenhum: sem mensagem. */
export function montarTetos(r: { mesLabel: string; orcamento?: { item: string; emoji: string; teto: number; gasto: number }[] }, link: string): string | null {
  const gs = (r.orcamento ?? []).filter((g) => g.teto > 0 && g.gasto >= g.teto * PERTO_DO_TETO)
    .sort((a, b) => Number(b.gasto > b.teto) - Number(a.gasto > a.teto) || (b.gasto > b.teto ? (b.gasto - b.teto) - (a.gasto - a.teto) : b.gasto / b.teto - a.gasto / a.teto));
  if (!gs.length) return null;
  const n = gs.filter((g) => g.gasto > g.teto).length, k = n || gs.length;
  return emBlocos([
    titulo(n ? 'ruim' : 'atencao', n
      ? `${k} tipo${k === 1 ? '' : 's'} de gasto pass${k === 1 ? 'ou' : 'aram'} do combinado em ${r.mesLabel}`
      : `${k} tipo${k === 1 ? '' : 's'} de gasto ${k === 1 ? 'está' : 'estão'} quase no limite em ${r.mesLabel}`),
    gs.slice(0, 3).map((g) => `${g.emoji} ${g.item}: ${ateOLimite(g.teto, g.gasto)}`),
    `👉 ${link}`,
  ]);
}

/**
 * 15/10: alertas na hora (16h50 e 8h05): ritmo vai passar, 80%, estourou e tetos do Orçamento — cada um uma vez no
 * mês (a memória vai no `estado` do registro). Nada novo: sem mensagem, só a memória atualizada.
 */
export function montarAlertasMeta(
  r: { mes: string; mesLabel: string; estado: EstadoMeta | null; orcamento: { item: string; emoji: string; teto: number; gasto: number }[] },
  anterior: MemoriaAlertas | null, link: string | ((temMeta: boolean) => string),
): { texto: string | null; estado: MemoriaAlertas; temMeta: boolean } {
  const { alertas, memoria } = alertasDaMeta(r.estado, r.orcamento ?? [], anterior, r.mes);
  const linha = (a: Alerta) => {
    switch (a.tipo) {
      case '80': return `O combinado é gastar até ${reais(a.meta)} no mês, e já foram ${reais(a.gasto)}. ${faltamDias(a.diasRestantes)}`;
      case '100': return `O combinado era gastar até ${reais(a.meta)}, e já foram ${reais(a.gasto)}: ${reais(a.gasto - a.meta)} a mais.`;
      case 'ritmo': return `Se continuar assim, os gastos chegam a ${reais(a.previstoFim)} no fim do mês: ${reais(a.acima)} a mais que o combinado.`;
      case 'orcamento': return `${a.emoji || '🧾'} O combinado é gastar até ${reais(a.teto)} no mês, e já foram ${reais(a.gasto)}.`;
    }
  };
  // 16/10: com aviso da meta, o gráfico é a linha do mês; só teto do orçamento, as barras
  const temMeta = alertas.some((a) => a.tipo !== 'orcamento');
  if (!alertas.length) return { texto: null, estado: memoria, temMeta };
  // 29/12: a frase inteira só do mais grave; os outros, uma linha sem valores
  const [grave, ...resto] = [...alertas].sort((x, y) => peso(x) - peso(y));
  const curto = (a: Alerta) => (a.tipo === 'orcamento' ? `${a.item} ${a.pct === 100 ? 'passou do combinado' : 'está quase no limite'}`
    : a.tipo === 'ritmo' ? 'os gastos do mês vão passar do combinado' : a.tipo === '100' ? 'os gastos do mês passaram do combinado' : 'o combinado do mês está quase no fim');
  // Z4 (23/10): o link pode depender de ter aviso da meta (home) ou só de teto (orçamento)
  const destino = typeof link === 'function' ? link(temMeta) : link;
  return { texto: emBlocos([tituloAlertas(alertas), linha(grave), resto.length ? `Também: ${nomes(resto.map(curto))}` : null, `👉 ${destino}`]), estado: memoria, temMeta };
}

const peso = (a: Alerta) => (a.tipo === '100' ? 0 : a.tipo === 'orcamento' && a.pct === 100 ? 1 : a.tipo === '80' ? 2 : a.tipo === 'ritmo' ? 3 : 4);

/** 19/10: o título é o aviso mais grave (estourou > teto estourado > 80% > ritmo > teto em 80%); os outros, contados. */
function tituloAlertas(alertas: Alerta[]): string {
  const p = [...alertas].sort((x, y) => peso(x) - peso(y))[0];
  const resto = alertas.length - 1;
  const mais = resto > 0 ? `e mais ${resto} aviso${resto === 1 ? '' : 's'}` : null;
  switch (p.tipo) {
    case '100': return titulo('ruim', 'Os gastos do mês passaram do combinado', mais);
    case '80': return titulo('atencao', 'O combinado do mês está quase no fim', mais);
    case 'ritmo': return titulo('atencao', 'Se continuar assim, vai passar do combinado', mais);
    case 'orcamento': return p.pct === 100 ? titulo('ruim', `${p.item} passou do combinado`, mais) : titulo('atencao', `${p.item} está quase no limite`, mais);
  }
}

/** Só quando algo quebrou; null quando está tudo bem. */
export function montarTecnico(d: DadosTecnico): string | null {
  const linhas = [
    ...[...linhasSaude(d.saude), ...linhasBackup(d.backup)].map((x) => `🔴 ${x.replace(/^• /, '')}`),
    ...d.consentimentos.map((c) => (c.dias < 0
      ? `🔴 Consentimento do ${c.banco} (${c.responsavel}) na Pluggy venceu`
      : `🟡 Consentimento do ${c.banco} (${c.responsavel}) na Pluggy vence ${c.dias === 0 ? 'hoje' : c.dias === 1 ? 'amanhã' : `em ${c.dias} dias`}`)),
  ];
  // nos 3 primeiros dias e depois uma vez por semana: só o Matheus resolve, e a conexão pode demorar
  for (const p of d.parados ?? []) {
    if (p.dias > 3 && p.dias % 7 !== 0) continue;
    linhas.push(`🟡 ${p.banco} (${p.responsavel}) parou de informar ${p.nomes} desde ${p.desde}. Mantive o último valor, ${brl(p.valor)}. Se não houve resgate, atualizar a conexão no Meu Pluggy`);
  }
  if (d.bot?.falhas24h) linhas.push(`🔴 Bot: ${d.bot.falhas24h} pergunta(s) com falha nas últimas 24h`);
  for (const m of d.bot?.modelosSumidos ?? []) linhas.push(`🔴 Bot: modelo ${m} não existe mais na Groq`);
  // 20/11: sem saldo na Serverspace a VPS para (cobrança por hora, pré-paga)
  const s = d.servidor;
  if (s) {
    if (s.saldo === null || s.dias === null) linhas.push(`🔴 Saldo da Serverspace: não consegui ler (${s.erro ?? 'sem resposta'})`);
    else if (s.dias < s.limiteDias) {
      const n = Math.floor(s.dias);
      const quanto = `${brl(s.saldo)} (~${n} dia${n === 1 ? '' : 's'})`;
      linhas.push(s.dias < 3
        ? `🔴 Saldo da Serverspace: ${quanto}, recarregar já: sem saldo a máquina para`
        : `🟡 Saldo da Serverspace: ${quanto}, recarregar no painel antes que a máquina pare`);
    }
  }
  if (d.atualizacoes !== undefined) linhas.push(...linhasAtualizacoes(d.atualizacoes));
  if (!linhas.length) return null;
  // 19/10: o primeiro problema no título, sem a instrução (o que vem depois da primeira vírgula)
  const primeiro = linhas[0].replace(/^\S+\s/, '').split(', ')[0];
  const topo = titulo(linhas.some((x) => x.startsWith('🔴')) ? 'ruim' : 'atencao', 'Aviso técnico',
    `${primeiro}${linhas.length > 1 ? `, e mais ${linhas.length - 1}` : ''}`);
  return emBlocos([topo, linhas]);
}
