import { describe, expect, it } from 'vitest';
import {
  montarAlertasMeta, montarAviso, montarDiario, montarMensal, montarMesNovo, montarMeta, montarResumoMes, montarSemanal, montarTetos, montarTrilha, montarVence,
} from '../../src/worker/notificacoes/textosD';
import { estadoMeta } from '../../src/lib/metaMes';
import type { Aviso } from '../../src/lib/avisos';
import { GRUPOS_VALIDOS } from '../../src/lib/grupos';

// 29/12 (pedido do Matheus: "muito grandes, muito difícil de entender"): uma ideia por mensagem. Valores inventados.
const nb = (s: string | null) => (s ?? '').replace(/\u00a0/g, ' ');
const linhas = (s: string | null) => nb(s).split('\n').filter((l) => l.trim());
const valores = (s: string | null) => (nb(s).match(/R\$ /g) ?? []).length;
const curta = (s: string | null) => {
  expect(linhas(s).length, `linhas:\n${s}`).toBeLessThanOrEqual(5);
  expect(valores(s), `valores:\n${s}`).toBeLessThanOrEqual(3);
};
const L = 'https://painel/';

const dia = {
  mesLabel: 'out/26', fechaCom: -500, diasRestantes: 10, ritmoSeguroDia: 180, ritmoAtualDia: 80,
  limite: { valor: 60, limitadoPor: 'meta' as const, ritmo: 110, acima: true }, contas: [] as { nome: string; valor: number; quando: 'hoje' | 'amanhã' }[],
};

describe('diário curto', () => {
  it('a primeira linha é a conclusão; a segunda, o ritmo; e o link', () => {
    expect(linhas(montarDiario(dia, L))).toEqual([
      '🟡 *Hoje dá pra gastar R$ 60* sem passar do combinado do mês.',
      'O gasto tem sido de uns R$ 110 por dia, mais do que cabe.',
      '👉 https://painel/',
    ]);
  });
  it('dentro do que cabe, pela conta; conta de hoje entra, a de amanhã não (vai às 17h)', () => {
    const t = montarDiario({ ...dia, limite: { valor: 60, limitadoPor: 'conta', ritmo: 40, acima: false },
      contas: [{ nome: 'Luz', valor: 120, quando: 'hoje' }, { nome: 'Água', valor: 90, quando: 'amanhã' }] }, L);
    expect(linhas(t)[0]).toBe('🟢 *Hoje dá pra gastar R$ 60* sem faltar dinheiro para as contas do mês.');
    expect(nb(t)).toContain('dentro do que cabe');
    expect(nb(t)).toContain('🧾 Hoje vence Luz: R$ 120,00.');
    expect(t).not.toContain('Água');
    curta(t);
  });
  it('várias contas hoje: os nomes e um total só', () => {
    const t = montarDiario({ ...dia, contas: ['Luz', 'Internet', 'Água', 'Gás'].map((nome) => ({ nome, valor: 50, quando: 'hoje' as const })) }, L);
    expect(nb(t)).toContain('🧾 Hoje vencem Luz, Internet e mais 2: R$ 200,00 somando tudo.');
    curta(t);
  });
  it('não cabe nada: diz isso, sem "dá pra gastar R$ 0,00"', () => {
    const t = montarDiario({ ...dia, limite: { valor: 0, limitadoPor: 'meta', ritmo: 110, acima: true } }, L);
    expect(linhas(t)[0]).toBe('🔴 *Hoje é melhor não gastar.* O combinado do mês já foi todo usado.');
    // 29/12: ainda resta meta, mas é de parcela e conta fixa que vão cair — dizer "toda usada" seria falso
    const resta = montarDiario({ ...dia, limite: { valor: 0, limitadoPor: 'meta', ritmo: 110, acima: true }, meta: { estado: { falta: 61 } } } as any, L);
    expect(linhas(resta)[0]).toBe('🔴 *Hoje é melhor não gastar.* O que resta do combinado já está reservado para contas que ainda vão chegar.');
  });
  it('começo do mês, sem ritmo ainda: a linha do ritmo some', () => {
    expect(linhas(montarDiario({ ...dia, limite: { valor: 60, limitadoPor: 'meta', ritmo: 0, acima: false } }, L))).toHaveLength(2);
  });
  it('não traz mais aviso, "pela média" nem bom dia', () => {
    const t = montarDiario({ ...dia, avisos: [{ tipo: 'negativo', banco: 'B', responsavel: 'X', valor: -10 }] } as any, L);
    expect(t).not.toMatch(/média|Atenção|Bom dia|negativo/);
  });
});

const neg: Aviso = { tipo: 'negativo', banco: 'Banco A', responsavel: 'Fulano', valor: -120 };
const parcial: Aviso = { tipo: 'fatura_parcial', banco: 'Banco B', responsavel: 'Fulana', total: 900, pago: 300, falta: 600, vencimento: '2026-12-10', venceu: true };
const fora: Aviso = { tipo: 'fora_do_padrao', descricao: 'LOJA X', valor: 800, categoria: 'Shopping', mediana: 90 };

describe('aviso: um por mensagem, o mais grave primeiro', () => {
  const r = (avisos: Aviso[], hoje = '2026-12-20') => ({ hoje, avisos });
  it('manda o mais grave; na rodada seguinte, o próximo; depois, nada', () => {
    const a = montarAviso(r([fora, parcial, neg]), null, L);
    expect(linhas(a.texto)[0]).toBe('🔴 *A conta do Banco A (Fulano) está no vermelho*');
    const b = montarAviso(r([fora, parcial, neg]), a.estado, L);
    expect(linhas(b.texto)[0]).toContain('Falta pagar parte da fatura do Banco B (Fulana)');
    const c = montarAviso(r([fora, parcial, neg]), b.estado, L);
    expect(c.texto).toContain('LOJA X');
    expect(montarAviso(r([fora, parcial, neg]), c.estado, L).texto).toBeNull();
    [a, b, c].forEach((x) => curta(x.texto));
  });
  it('não repete o mesmo aviso no dia seguinte; repete se o valor mudou ou depois de 3 dias', () => {
    const a = montarAviso(r([neg]), null, L);
    expect(montarAviso(r([neg], '2026-12-21'), a.estado, L).texto).toBeNull();
    expect(montarAviso(r([{ ...neg, valor: -200 }], '2026-12-21'), a.estado, L).texto).toContain('200,00');
    expect(montarAviso(r([neg], '2026-12-23'), a.estado, L).texto).toContain('vermelho');
  });
  it('compra fora do padrão é um fato, não um estado: nunca repete', () => {
    const a = montarAviso(r([fora]), null, L);
    expect(montarAviso(r([fora], '2026-12-24'), a.estado, L).texto).toBeNull();
  });
  it('aviso resolvido sai da memória: se voltar, avisa de novo', () => {
    const a = montarAviso(r([neg]), null, L);
    const b = montarAviso(r([], '2026-12-21'), a.estado, L);
    expect(b.texto).toBeNull();
    expect(montarAviso(r([neg], '2026-12-22'), b.estado, L).texto).not.toBeNull();
  });
  it('falta classificar: diz para quem foi e como responder', () => {
    const t = montarAviso(r([{ tipo: 'falta_classificar', itens: [{ descricao: 'Fulana Exemplo', valor: 80, pix: true }, { descricao: 'LOJA Y', valor: 20, pix: false }], total: 100, qtd: 5 }]), null, L).texto;
    expect(linhas(t)).toEqual([
      '🏷️ *Falta classificar 5 gastos*, que somam R$ 100,00',
      'Pix de R$ 80,00 para Fulana Exemplo',
      'R$ 20,00 em LOJA Y',
      'Respondam aqui o que foi que eu acerto a categoria.',
      '👉 https://painel/',
    ]);
  });
});

describe('vence amanhã (17h)', () => {
  it('nada vence: sem mensagem', () => expect(montarVence({ contas: [], saldo: 500 }, L)).toBeNull());
  it('uma conta', () => {
    expect(linhas(montarVence({ contas: [{ nome: 'Luz', valor: 120 }], saldo: 500 }, L))).toEqual(['🧾 *Amanhã vence Luz: R$ 120,00*', 'Juntando as contas de vocês, tem dinheiro para pagar.', '👉 https://painel/']);
  });
  it('várias, e o saldo não cobre: diz quanto falta', () => {
    const t = montarVence({ contas: [{ nome: 'Luz', valor: 120 }, { nome: 'Fatura Banco A (Fulano)', valor: 900 }], saldo: 500 }, L);
    expect(linhas(t)).toEqual([
      '🔴 *Amanhã vencem 2 contas: R$ 1.020,00*', 'São Luz e Fatura Banco A (Fulano).',
      'Juntando as contas de vocês, tem R$ 500,00: faltam R$ 520,00 para pagar tudo.', '👉 https://painel/',
    ]);
  });
});

const est = (gasto: number, previstoFim: number) => estadoMeta({ meta: 4000, gasto, previstoFim, diaHoje: 20, diasNoMes: 30 });
const tetos = [
  { item: 'Mercado', emoji: '🛒', teto: 1000, gasto: 1200 }, { item: 'Lazer', emoji: '🎮', teto: 500, gasto: 450 },
  { item: 'Compras', emoji: '🛍️', teto: 800, gasto: 100 }, { item: 'Comer fora', emoji: '🍔', teto: 600, gasto: 700 }, { item: 'Pets', emoji: '🐶', teto: 100, gasto: 95 },
];

describe('meta (terça) e tetos (sexta)', () => {
  it('meta: quanto já foi, quanto falta e onde fecha, sem a lista de grupos', () => {
    const t = montarMeta({ mesLabel: 'out/26', estado: est(3000, 4500), peloPlano: true, orcamento: tetos }, L);
    expect(linhas(t)).toEqual([
      '🟡 *Os gastos de out/26 vão passar do combinado se continuar assim*', 'O combinado é gastar até R$ 4.000 no mês, e já foram R$ 3.000.',
      'Se continuar assim, vai passar R$ 500. Faltam 10 dias para o mês acabar.', '👉 https://painel/',
    ]);
    expect(linhas(montarMeta({ mesLabel: 'out/26', estado: est(1000, 3000) }, L))[2]).toContain('o mês termina dentro do combinado');
    expect(linhas(montarMeta({ mesLabel: 'out/26', estado: est(4300, 5000) }, L))[0]).toBe('🔴 *Os gastos de out/26 passaram do combinado*');
    expect(montarMeta({ mesLabel: 'out/26', estado: null }, L)).toBeNull();
  });
  it('tetos: só quem passou ou está perto, o pior primeiro, até 3; ninguém: sem mensagem', () => {
    const t = montarTetos({ mesLabel: 'out/26', orcamento: tetos }, L);
    expect(linhas(t)).toEqual([
      '🔴 *2 tipos de gasto passaram do combinado em out/26*', '🛒 Mercado: passou R$ 200 do limite', '🍔 Comer fora: passou R$ 100 do limite', '🐶 Pets: faltam R$ 5 para chegar no limite', '👉 https://painel/',
    ]);
    expect(montarTetos({ mesLabel: 'out/26', orcamento: [tetos[2]] }, L)).toBeNull();
  });
  it('alerta: a frase inteira só do mais grave; os outros, numa linha', () => {
    const t = montarAlertasMeta({ mes: '2026-10', mesLabel: 'out/26', estado: est(4300, 5000), orcamento: tetos }, null, L).texto;
    expect(nb(t)).toContain('Também: ');
    curta(t);
  });
});

const semana = {
  semana: { inicio: '2026-10-05', fim: '2026-10-11' }, total: 1120, mediaTotal: 1000, faturas: { aPagar: 900, proximoVencimento: '12/10' },
  grupos: [{ nome: 'Mercado', emoji: '🛒', semana: 100, media: 400 }, { nome: 'Comer fora', emoji: '🍔', semana: 500, media: 200 }],
  trilha: { fase: 1, titulo: 'Quitar dívidas', proximoPasso: 'Pagar R$ 291,00 da menor dívida' },
  desafio: { mes: '2026-10', grupo: 'Comer fora', emoji: '🍔', meta: 800, media: 1000, gasto: 640, pct: 80 },
};

describe('semanal (segunda) e trilha (quarta)', () => {
  it('semanal: total contra a média e o grupo que mais subiu', () => {
    const t = montarSemanal(semana as any, L);
    expect(linhas(t)).toEqual([
      '🔴 *Na semana passada o dia a dia custou R$ 1.120*', 'É mais do que o normal: uma semana comum custa uns R$ 1.000.', 'O que mais subiu: 🍔 Comer fora, R$ 300 a mais que o normal.', '👉 https://painel/']);
  });
  it('semanal: grupo sem gasto nas semanas antes não vira "média R$ 0,00"', () => {
    const t = montarSemanal({ ...semana, grupos: [{ nome: 'Pet', emoji: '🐾', semana: 300, media: 0 }] } as any, L);
    expect(linhas(t)[2]).toBe('O que mais subiu: 🐾 Pet, R$ 300. Nas 4 semanas antes não teve nada.');
  });
  it('semanal sem gasto, e sem grupo que subiu', () => {
    expect(linhas(montarSemanal({ ...semana, total: 0 } as any, L))[0]).toBe('🟢 *Na semana passada não teve gasto no dia a dia*');
    expect(montarSemanal({ ...semana, total: 800, grupos: [semana.grupos[0]] } as any, L)).not.toContain('subiu');
  });
  it('trilha: o desafio e o próximo passo', () => {
    const t = montarTrilha(semana as any, L);
    expect(linhas(t)).toEqual(['🎯 *Desafio de out/26: gastar até R$ 800 com Comer fora*', 'Faltam R$ 160 para chegar no limite.', '➡️ Próximo passo: Pagar R$ 291,00 da menor dívida', '👉 https://painel/']);
    expect(linhas(montarTrilha({ ...semana, desafio: undefined } as any, L))[0]).toBe('🧭 *Próximo passo da trilha*');
  });
});

describe('mensal (dia 1) e mês novo (dia 2)', () => {
  const mensal = {
    mes: '2026-09', mesLabel: 'set/26', sobraReal: -300, sobraPrevista: 200, saldoFim: 50, trilha: { fase: 1, titulo: 'X', mudou: false, faseAntes: 1 },
    investimentos: { total: 9000, aplicadoNoMes: 100 }, mesNovo: { mesLabel: 'out/26', fechaCom: 10 },
    desafio: { anterior: { mes: '2026-09', grupo: 'Mercado', emoji: '🛒', meta: 900, media: 1000, gasto: 800, cumpriu: true }, novo: null },
  };
  it('mensal: como fechou, o previsto, o saldo e o desafio', () => {
    const t = montarMensal(mensal as any, L);
    expect(linhas(t)).toEqual([
      '🔴 *Em set/26 faltaram R$ 300*', 'Saiu mais dinheiro do que entrou. A gente esperava sobrar R$ 200. O mês terminou com R$ 50 na conta.', '🏅 Desafio cumprido: Mercado ficou dentro do combinado', '👉 https://painel/',
    ]);
  });
  it('mês novo: a meta, o por dia e o desafio', () => {
    const t = montarMesNovo({ mesLabel: 'out/26', meta: 4000, porDia: 120, desafio: { mes: '2026-10', grupo: 'Comer fora', emoji: '🍔', meta: 800, media: 1000 } }, L);
    expect(linhas(t)).toEqual(['🗓️ *Combinado de out/26: gastar até R$ 4.000*', 'Vale para o dia a dia, no débito e no cartão. As contas da casa ficam de fora.',
      'Hoje dá pra gastar R$ 120.', '🎯 Desafio: gastar até R$ 800 com Comer fora', '👉 https://painel/']);
    expect(montarMesNovo({ mesLabel: 'out/26', meta: null, porDia: null, desafio: null }, L)).toBeNull();
  });
});

describe('casos que já valiam nas mensagens longas', () => {
  it('último dia do mês: o número é de hoje, com a frase do ritmo', () => {
    expect(linhas(montarDiario({ ...dia, diasRestantes: 0 }, L))[0]).toBe('🟡 *Hoje dá pra gastar R$ 60* sem passar do combinado do mês.');
  });
  it('painel antigo, sem o limite único: vale o do dinheiro em conta', () => {
    const { limite: _l, ...antigo } = dia;
    expect(linhas(montarDiario(antigo, L))[0]).toBe('🟢 *Hoje dá pra gastar R$ 180* sem faltar dinheiro para as contas do mês.');
  });
  it('E3-M4: compara na base comparável quando o painel manda; sem média, sem comparação', () => {
    expect(linhas(montarSemanal({ ...semana, totalComparado: 1000 } as any, L))[1]).toBe('É o normal de vocês, sem contar o dinheiro vivo.');
    expect(montarSemanal({ ...semana, mediaTotal: 0 } as any, L)).not.toContain('normal: ');
    expect(linhas(montarSemanal({ ...semana, total: 800 } as any, L)).slice(0, 2)).toEqual(['🟢 *Na semana passada o dia a dia custou R$ 800*', 'É menos do que o normal: uma semana comum custa uns R$ 1.000.']);
  });
  it('desafio que passou da meta', () => {
    const t = montarTrilha({ ...semana, desafio: { ...semana.desafio, gasto: 832, pct: 104 } } as any, L);
    expect(linhas(t).slice(0, 2)).toEqual(['🔴 *Desafio de out/26: gastar até R$ 800 com Comer fora*', 'Passou R$ 32 do limite.']);
  });
  it('mensal: sobrou, mudou de fase e desafio não cumprido, ainda curta', () => {
    const t = montarMensal({ mes: '2026-09', mesLabel: 'set/26', sobraReal: 300, sobraPrevista: -100, saldoFim: 50, mesNovo: { mesLabel: 'out/26', fechaCom: 1 },
      trilha: { fase: 2, titulo: 'Fazer sobrar', mudou: true, faseAntes: 1 },
      desafio: { anterior: { mes: '2026-09', grupo: 'Mercado', emoji: '🛒', meta: 900, media: 1000, gasto: 950, cumpriu: false }, novo: null } } as any, L);
    expect(linhas(t)).toEqual(['🟢 *Em set/26 sobraram R$ 300*', 'Entrou mais dinheiro do que saiu. A gente esperava faltar R$ 100. O mês terminou com R$ 50 na conta.',
      '🚀 Passaram da fase 1 para a 2 da trilha: Fazer sobrar', 'Desafio não cumprido: Mercado passou do combinado', '👉 https://painel/']);
    curta(t);
  });
  it('todos os avisos cabem no tamanho', () => {
    const todos: Aviso[] = [neg, parcial, { ...parcial, pago: 0, venceu: false } as Aviso, fora, { tipo: 'juros', banco: 'B', responsavel: 'X', valor: 5 },
      { tipo: 'limite', banco: 'B', responsavel: 'X', usado: 1080, limite: 1000 }, { tipo: 'orcamento', item: 'Lazer', emoji: 'L', pct: 80, gasto: 8, teto: 10 },
      { tipo: 'fatura_nao_cabe', banco: 'B', responsavel: 'X', fatura: 700, vencimento: '2041-03-10', disponivel: 450, falta: 250 }];
    for (const a of todos) curta(montarAviso({ hoje: '2026-12-20', avisos: [a] }, null, L).texto);
  });
});

// 29/12 (item 5): banco sem atualizar há mais de 24 h — a mensagem que usa o saldo diz de quando ele é
describe('idade do saldo', () => {
  const velho = 'Banco B (Fulana) de 27/12';
  const frase = 'O saldo do Banco B (Fulana) é de 27/12.';
  it('diário, vence amanhã e os avisos que dependem do saldo; ainda curtas', () => {
    const d = montarDiario({ ...dia, contas: [{ nome: 'Luz', valor: 120, quando: 'hoje' }], saldoVelho: velho }, L);
    const v = montarVence({ contas: [{ nome: 'Luz', valor: 120 }, { nome: 'Gás', valor: 90 }], saldo: 100, saldoVelho: velho }, L);
    const a = montarAviso({ hoje: '2026-12-20', avisos: [neg], saldoVelho: velho }, null, L).texto;
    for (const t of [d, v, a]) { expect(linhas(t)).toContain(frase); curta(t); }
  });
  it('em dia, ou aviso que não usa saldo: sem a linha', () => {
    expect(montarDiario(dia, L)).not.toContain('O saldo do');
    expect(montarAviso({ hoje: '2026-12-20', avisos: [parcial], saldoVelho: velho }, null, L).texto).not.toContain('O saldo do');
  });
  it('banco que nunca atualizou', () => {
    expect(montarDiario({ ...dia, saldoVelho: 'Banco B (Fulana), que nunca atualizou' }, L)).toContain('O saldo do Banco B (Fulana) nunca atualizou.');
  });
});

// 29/12 (pedido do Matheus): quem lê tem dificuldade com número — nada de %, "ritmo", "teto" ou "previsto" nas mensagens
describe('palavras simples', () => {
  const dificeis = /%|ritmo|\bteto|previst|estour|comprometid|pela média|mediana|saldo em aberto/i;
  it('nenhuma mensagem do grupo usa termo difícil', () => {
    const avisos: Aviso[] = [neg, parcial, fora, { tipo: 'juros', banco: 'B', responsavel: 'X', valor: 5 }, { tipo: 'limite', banco: 'B', responsavel: 'X', usado: 1080, limite: 1000 },
      { tipo: 'orcamento', item: 'Lazer', emoji: 'L', pct: 80, gasto: 80, teto: 100 }, { tipo: 'orcamento', item: 'Lazer', emoji: 'L', pct: 100, gasto: 120, teto: 100 },
      { tipo: 'fatura_nao_cabe', banco: 'B', responsavel: 'X', fatura: 700, vencimento: '2041-03-10', disponivel: 450, falta: 250 }];
    const alerta = (gasto: number, fim: number, orcamento = tetos) => montarAlertasMeta({ mes: '2026-10', mesLabel: 'out/26', estado: est(gasto, fim), orcamento }, null, L).texto;
    const textos = [
      montarDiario(dia, L), montarDiario({ ...dia, limite: { valor: 0, limitadoPor: 'conta', ritmo: 10, acima: true } }, L),
      ...avisos.map((a) => montarAviso({ hoje: '2026-12-20', avisos: [a] }, null, L).texto),
      montarVence({ contas: [{ nome: 'Luz', valor: 120 }], saldo: 5 }, L), montarSemanal(semana as any, L), montarTrilha(semana as any, L),
      ...[est(1000, 3000), est(3000, 4500), est(3500, 3900), est(4300, 5000)].map((estado) => montarMeta({ mesLabel: 'out/26', estado }, L)),
      montarTetos({ mesLabel: 'out/26', orcamento: tetos }, L), montarTetos({ mesLabel: 'out/26', orcamento: [tetos[1]] }, L),
      alerta(4300, 5000), alerta(3500, 3900, []), alerta(3000, 4500, []), alerta(1000, 2000), alerta(1000, 2000, [tetos[1]]),
    ];
    for (const t of textos) { expect(t).toBeTruthy(); expect(t).not.toMatch(dificeis); curta(t); }
  });
});

// 29/12 (pedido da Ariane: "difícil entender todas as informações"): o mês em poucas frases, para quem não lida com número
describe('resumo do mês em palavras simples', () => {
  const g = (nome: string, emoji: string, total: number) => ({ nome, emoji, total });
  const mes = (gasto: number, previstoFim: number, diaHoje = 20) => ({
    mes: '2026-10', dia: diaHoje, estado: estadoMeta({ meta: 5000, gasto, previstoFim, diaHoje, diasNoMes: 31 }), total: gasto,
    grupos: [g('Compras', '🛍️', 1200.4), g('Mercado', '🛒', 900), g('Comer fora', '🍔', 700), g('Pet', '🐾', 100)],
  });
  it('quase no limite: o que está acontecendo, para onde foi e o que fazer', () => {
    const t = montarResumoMes(mes(4600, 5400), L);
    expect(linhas(t)).toEqual([
      '🟡 *Resumo de outubro: quase no limite*',
      'Fora as contas da casa e as dívidas, vocês já gastaram R$ 4.600. O combinado é não passar de R$ 5.000.',
      'O que mais levou dinheiro: 🛍️ compras em lojas, presentes e serviços, R$ 1.200. Depois, mercado.',
      'Faltam 11 dias para o mês acabar. Até lá, o melhor é comprar só o que não dá para esperar.',
      '👉 https://painel/',
    ]);
    curta(t);
  });
  it('dentro, indo rápido demais e passou: título e conselho mudam', () => {
    expect(linhas(montarResumoMes(mes(2000, 4000), L))[0]).toBe('🟢 *Resumo de outubro: tudo dentro do combinado*');
    expect(nb(montarResumoMes(mes(2000, 4000), L))).toContain('Se continuar assim, o mês termina dentro do combinado.');
    expect(linhas(montarResumoMes(mes(3000, 6000), L))[0]).toBe('🟡 *Resumo de outubro: o dinheiro está indo rápido demais*');
    const passou = montarResumoMes(mes(5300, 6000), L);
    expect(linhas(passou)[0]).toBe('🔴 *Resumo de outubro: passou do combinado*');
    expect(nb(passou)).toContain('O combinado era não passar de R$ 5.000.');
    expect(nb(passou)).toContain('Até lá, o melhor é comprar só o que não dá para esperar.');
  });
  it('quase no limite, mas o mês fecha dentro: não manda segurar à toa', () => {
    expect(nb(montarResumoMes(mes(4600, 4900), L))).toContain('Se continuar assim, o mês termina dentro do combinado.');
  });
  it('último dia: sem "até lá"; um grupo só: sem "depois"', () => {
    const t = montarResumoMes({ ...mes(4600, 5400, 31), grupos: [g('Mercado', '🛒', 4600)] }, L);
    expect(nb(t)).toContain('Hoje é o último dia do mês.');
    expect(t).not.toMatch(/Até lá|Depois/);
  });
  it('sem meta: resume mesmo assim; começo do mês ou nada gasto: sem mensagem', () => {
    const t = montarResumoMes({ ...mes(4600, 5400), estado: null }, L);
    expect(linhas(t)[0]).toBe('📋 *Resumo de outubro*');
    expect(t).not.toContain('combinado');
    expect(montarResumoMes({ ...mes(100, 5000), dia: 3 }, L)).toBeNull();
    expect(montarResumoMes({ ...mes(0, 0), grupos: [] }, L)).toBeNull();
  });
  it('todo grupo tem nome do dia a dia, sem palavra difícil nem %', () => {
    for (const nome of GRUPOS_VALIDOS) {
      const t = montarResumoMes({ ...mes(4600, 5400), grupos: [g(nome, '•', 500)] }, L)!;
      expect(t, nome).not.toMatch(/undefined|%|ritmo|teto|meta|previsto|média|digital|classificar/i);
    }
  });
});
