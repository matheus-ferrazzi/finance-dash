// Mensagens do D (WhatsApp): diário, semanal e mensal no grupo do casal; técnico no privado do Matheus.
// Tom contido, Markdown do WhatsApp (*negrito*), um emoji por linha (D2), link na última linha. Funções puras.
import { emBlocos, linhasBackup, linhasSaude, titulo, type BackupDados, type Bloco, type SaudeDados } from './textos';
import type { Aviso } from '../../lib/avisos';
import type { Desafio } from '../../lib/desafio';
import { mesLabel } from '../../lib/format';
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
  /** E1: saúde do bot de perguntas */
  bot?: { falhas24h: number; modelosSumidos: string[] };
  /** 20/11: saldo pré-pago da Serverspace (a VPS); `dias` = saldo ÷ custo diário; sem leitura, `saldo` nulo e `erro` */
  servidor?: { saldo: number | null; dias: number | null; limiteDias: number; erro?: string };
}

const brl = (v: unknown) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const ddmm = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;

const sinal = (v: number) => (v < 0 ? '🔴' : '🟢');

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
  const x = limiteDe(r), pelaMeta = x.limitadoPor === 'meta';
  const topo = x.valor < 0.01
    ? titulo('ruim', 'Hoje não cabe gasto novo', pelaMeta ? ((r.meta?.estado.falta ?? 0) > 0 ? 'o que resta da meta já está comprometido' : 'a meta do mês já foi usada') : 'o dinheiro em conta já está comprometido')
    : titulo(x.acima ? 'atencao' : 'bom', `Hoje dá pra gastar ${brl(x.valor)}`, pelaMeta ? 'pela meta do mês' : 'pelo dinheiro em conta');
  const hoje = r.contas.filter((c) => c.quando === 'hoje');
  const total = hoje.reduce((s, c) => s + c.valor, 0);
  return emBlocos([
    topo,
    x.ritmo >= 0.01 ? `O ritmo está em ${brl(x.ritmo)} por dia, ${x.acima ? 'acima' : 'dentro'} do que cabe.` : null,
    hoje.length === 1 ? `🧾 Vence hoje: ${hoje[0].nome}, ${brl(total)}`
      : hoje.length ? `🧾 Vencem hoje: ${nomes(hoje.map((c) => c.nome))}, ${brl(total)} no total` : null,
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
    case 'negativo': return [titulo('ruim', 'Conta no negativo', `${a.banco} (${a.responsavel}), ${brl(a.valor)}`), 'O cheque especial cobra juros por dia. Cobrir hoje resolve.'];
    case 'juros': return [titulo('ruim', 'Juros de atraso', `${a.banco} (${a.responsavel}), ${brl(a.valor)}`)];
    case 'orcamento': return [titulo(a.pct === 100 ? 'ruim' : 'atencao', `${a.item} passou de ${a.pct}% do teto`), `${brl(a.gasto)} de ${brl(a.teto)}`];
    case 'fora_do_padrao': return [titulo('info', 'Compra fora do padrão', a.descricao), `Foi ${brl(a.valor)}; nessa categoria costuma ser ${brl(a.mediana)}.`];
    case 'fatura_parcial': return [
      titulo('ruim', 'Fatura com saldo em aberto', `${a.banco} (${a.responsavel}), faltam ${brl(a.falta)}`),
      `${a.pago > 0.01 ? `Foram pagos ${brl(a.pago)} de ${brl(a.total)}` : `Nada foi pago dos ${brl(a.total)}`}; ${a.venceu ? 'venceu' : 'vence'} em ${ddmm(a.vencimento)}.`,
      'O que ficar sem pagar o banco parcela com juros.',
    ];
    case 'fatura_nao_cabe': return [
      titulo('atencao', 'A fatura não cabe no saldo', `${a.banco} (${a.responsavel}), faltam ${brl(a.falta)}`),
      `São ${brl(a.fatura)} em ${ddmm(a.vencimento)}, e o previsto nas contas até lá é ${brl(a.disponivel)}.`, 'Parcelar no banco tem juros.',
    ];
    case 'limite': return [titulo('atencao', 'Limite do cartão estourado', `${a.banco} (${a.responsavel})`), `Usados ${brl(a.usado)} de ${brl(a.limite)}.`];
    case 'falta_classificar': return [
      `🏷️ *Falta classificar ${a.qtd} gasto${a.qtd === 1 ? '' : 's'}* · ${brl(a.total)}`,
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
  const assunto = r.contas.length === 1 ? `Amanhã vence ${r.contas[0].nome}` : `Amanhã vencem ${r.contas.length} contas`;
  return emBlocos([
    `${falta > 0.005 ? '🔴' : '🧾'} *${assunto}* · ${brl(total)}`,
    r.contas.length > 1 ? nomes(r.contas.map((c) => c.nome), 3) : null,
    falta > 0.005 ? `Nas contas tem ${brl(r.saldo)}: faltam ${brl(falta)}.` : null,
    linhaSaldoVelho(r.saldoVelho),
    `👉 ${link}`,
  ]);
}

/** Segunda, 12h: a semana contra a média e o grupo que mais subiu. A trilha e o desafio vão na quarta (montarTrilha). */
export function montarSemanal(r: ResumoSemanal, link: string): string {
  // E3-M4: o % usa a base comparável com a média (sem o dinheiro enquanto não há 4 semanas dele)
  const base = r.totalComparado ?? r.total;
  const pct = r.mediaTotal > 0 ? Math.round((Math.abs(base - r.mediaTotal) / r.mediaTotal) * 100) : 0;
  const topo = r.total <= 0 ? titulo('bom', 'Semana sem gastos no dia a dia')
    : pct > 0 ? titulo(base > r.mediaTotal ? 'ruim' : 'bom', `Semana ${pct}% ${base > r.mediaTotal ? 'acima' : 'abaixo'} da média`, brl(r.total))
      : titulo('info', r.mediaTotal > 0 ? 'Semana na média' : 'Resumo da semana', brl(r.total));
  const subiu = [...(r.todosGrupos ?? r.grupos)].filter((g) => g.semana > g.media).sort((a, b) => (b.semana - b.media) - (a.semana - a.media))[0];
  return emBlocos([
    topo,
    r.total > 0 && subiu ? `Quem mais subiu: ${subiu.emoji} ${subiu.nome}, ${brl(subiu.semana)} (${subiu.media >= 0.01 ? `média ${brl(subiu.media)}` : 'nada nas 4 semanas antes'})` : null,
    `👉 ${link}`,
  ]);
}

/** Quarta, 12h: o desafio do mês e o próximo passo da trilha (eram o fim do semanal). */
export function montarTrilha(r: Pick<ResumoSemanal, 'trilha' | 'desafio'>, link: string): string {
  const d = r.desafio, passo = `➡️ ${r.trilha.proximoPasso}`;
  if (!d) return emBlocos(['🧭 *Próximo passo da trilha*', passo, `👉 ${link}`]);
  return emBlocos([
    `${d.gasto > d.meta ? '🔴' : '🎯'} *Desafio de ${mesLabel(d.mes)}: ${d.grupo} em ${d.pct}%*`,
    `${brl(d.gasto)} de ${brl(d.meta)}${d.gasto > d.meta ? ', passou da meta' : ''}`, passo, `👉 ${link}`,
  ]);
}

/** Dia 1, 12h: como o mês fechou. O mês que começa vai no dia 2 (montarMesNovo). */
export function montarMensal(r: ResumoMensal, link: string): string {
  const a = r.desafio?.anterior;
  return emBlocos([
    r.sobraReal >= 0
      ? titulo('bom', `${r.mesLabel} fechou com sobra`, brl(r.sobraReal))
      : titulo('ruim', `${r.mesLabel} fechou no vermelho`, `faltou ${brl(-r.sobraReal)}`),
    `O previsto era ${r.sobraPrevista >= 0 ? 'sobrar' : 'faltar'} ${brl(Math.abs(r.sobraPrevista))}. O mês terminou com ${brl(r.saldoFim)} em conta.`,
    r.trilha.mudou && r.trilha.faseAntes !== null ? `🚀 Passaram da fase ${r.trilha.faseAntes} para a ${r.trilha.fase} da trilha: ${r.trilha.titulo}` : null,
    a ? (a.cumpriu ? `🏅 Desafio cumprido: ${a.grupo} ficou na meta` : `Desafio não cumprido: ${a.grupo} passou da meta`) : null,
    `👉 ${link}`,
  ]);
}

/** Dia 2, 12h: a meta e o desafio do mês que começou. Sem nenhum dos dois: nada. */
export function montarMesNovo(r: { mesLabel: string; meta: number | null; porDia: number | null; desafio: Desafio | null }, link: string): string | null {
  const d = r.desafio;
  if (r.meta === null && !d) return null;
  return emBlocos([
    r.meta === null ? `🗓️ *Começou ${r.mesLabel}*` : `🗓️ *${r.mesLabel}: meta de ${brl(r.meta)}*`,
    r.porDia === null ? null : `Hoje dá pra gastar ${brl(r.porDia)}.`,
    d ? `🎯 Desafio: ${d.emoji} ${d.grupo} até ${brl(d.meta)}` : null,
    `👉 ${link}`,
  ]);
}

/** Terça, 12h: quanto já foi, quanto falta e onde fecha. Os grupos vão na sexta (montarTetos). Sem meta: nada. */
export function montarMeta(r: { mesLabel: string; estado: EstadoMeta | null; [k: string]: unknown }, link: string): string | null {
  const e = r.estado;
  if (!e) return null;
  const estourou = e.situacao === 'estourou';
  const faltam = e.diasRestantes === 0 ? 'último dia do mês' : `falta${e.diasRestantes === 1 ? '' : 'm'} ${e.diasRestantes} dia${e.diasRestantes === 1 ? '' : 's'}`;
  return emBlocos([
    estourou ? titulo('ruim', `Meta de ${r.mesLabel} estourada`, `${brl(e.gasto - e.meta)} acima`)
      : titulo(e.situacao === 'dentro' ? 'bom' : 'atencao', `Meta de ${r.mesLabel}: ${e.pct}% usados`, faltam),
    `Já foram ${brl(e.gasto)} de ${brl(e.meta)}.`,
    estourou ? null : e.acimaNoRitmo > 0 ? `No ritmo atual passa ${brl(e.acimaNoRitmo)} da meta.` : 'No ritmo atual fecha dentro da meta.',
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
      ? `${k} grupo${k === 1 ? ' passou' : 's passaram'} do teto em ${r.mesLabel}`
      : `${k} grupo${k === 1 ? ' está' : 's estão'} perto do teto em ${r.mesLabel}`),
    gs.slice(0, 3).map((g) => `${g.emoji} ${g.item}: ${g.gasto > g.teto ? `${brl(g.gasto - g.teto)} acima` : `faltam ${brl(g.teto - g.gasto)} para o teto`}`),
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
      case '80': return `🟡 Já foram 80% da meta de gastos: ${brl(a.gasto)} de ${brl(a.meta)}, faltam ${a.diasRestantes} dia${a.diasRestantes === 1 ? '' : 's'}`;
      case '100': return `🔴 Passaram da meta de gastos de ${r.mesLabel}: ${brl(a.gasto)} de ${brl(a.meta)}`;
      case 'ritmo': return `⚠️ No ritmo atual, os gastos de ${r.mesLabel} fecham em ${brl(a.previstoFim)}: ${brl(a.acima)} acima da meta`;
      case 'orcamento': return `${a.emoji || '🧾'} ${a.item} passou de ${a.pct}% do teto: ${brl(a.gasto)} de ${brl(a.teto)}`;
    }
  };
  // 16/10: com aviso da meta, o gráfico é a linha do mês; só teto do orçamento, as barras
  const temMeta = alertas.some((a) => a.tipo !== 'orcamento');
  if (!alertas.length) return { texto: null, estado: memoria, temMeta };
  // 29/12: a frase inteira só do mais grave; os outros, uma linha sem valores
  const [grave, ...resto] = [...alertas].sort((x, y) => peso(x) - peso(y));
  const curto = (a: Alerta) => (a.tipo === 'orcamento' ? (a.pct === 100 ? `${a.item} passou do teto` : `${a.item} em 80% do teto`)
    : a.tipo === 'ritmo' ? 'o ritmo passa da meta' : `a meta em ${a.tipo}%`);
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
  const junta = (...xs: (string | null)[]) => xs.filter(Boolean).join(' · ') || null;
  switch (p.tipo) {
    case '100': return titulo('ruim', 'Meta de gastos estourada', mais);
    case '80': return titulo('atencao', 'Meta de gastos quase no limite', junta(`${Math.round((p.gasto / p.meta) * 100)}% usados`, mais));
    case 'ritmo': return titulo('atencao', 'Meta de gastos: o ritmo passa da meta', mais);
    case 'orcamento': return p.pct === 100 ? titulo('ruim', `Teto estourado: ${p.item}`, mais) : titulo('atencao', `Teto quase no limite: ${p.item}`, mais);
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
  if (!linhas.length) return null;
  // 19/10: o primeiro problema no título, sem a instrução (o que vem depois da primeira vírgula)
  const primeiro = linhas[0].replace(/^\S+\s/, '').split(', ')[0];
  const topo = titulo(linhas.some((x) => x.startsWith('🔴')) ? 'ruim' : 'atencao', 'Aviso técnico',
    `${primeiro}${linhas.length > 1 ? `, e mais ${linhas.length - 1}` : ''}`);
  return emBlocos([topo, linhas]);
}
