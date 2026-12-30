import { describe, expect, it } from 'vitest';
import { reais } from '../../src/lib/emPalavras';
import { explicacaoDaConta } from '../../src/lib/previsao';
import { escrever, fatosDe, frasesDaConta, operandosSemOrigem } from '../../src/worker/bot/fatos';

// 29/12 (item 5): no "por quê", o modelo só escreve a ligação e cita os fatos; número, data e valor são do código
const brl = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const fatos = [`O dia a dia somou ${brl(900)} em 9 dias, ${brl(100)} por dia.`, `MERCADO A: ${brl(400)}, no dia a dia de out/26.`];

describe('escrever: troca a citação pelo fato', () => {
  it('fato como frase própria, e no meio da frase (minúscula, sem ponto dobrado)', () => {
    expect(escrever('O ritmo passou do que cabe. [[f1]] O que mais pesou: [[f2]]', fatos))
      .toEqual({ ok: true, texto: `O ritmo passou do que cabe. ${fatos[0]} O que mais pesou: ${fatos[1]}` });
    expect(escrever('Isso acontece porque [[f1]], e aí falta dinheiro.', fatos))
      .toEqual({ ok: true, texto: `Isso acontece porque o dia a dia somou ${brl(900)} em 9 dias, ${brl(100)} por dia, e aí falta dinheiro.` });
  });
  it('aceita as variações de colchete do modelo e várias citações juntas; repetida entra uma vez', () => {
    expect(escrever('Veja: 【f1】 [f2]', fatos)).toEqual({ ok: true, texto: `Veja: ${fatos[0]} ${fatos[1]}` });
    expect(escrever('Veja: [[f1, f2]]', fatos)).toEqual({ ok: true, texto: `Veja: ${fatos[0]} ${fatos[1]}` });
    const r = escrever('Veja: [[f1]] E de novo: [[f1]]', fatos);
    expect(r.ok && r.texto.split('somou')).toHaveLength(2);
  });
  it('dígito, valor, % ou número por extenso fora de citação: barrado', () => {
    for (const t of ['Foram R$ 900 no mês. [[f1]]', 'Em 9 dias. [[f1]]', 'Gastaram o dobro. [[f1]]', 'Mais de mil reais. [[f1]]', 'Subiu vinte por cento. [[f1]]', 'Faltam três dias. [[f1]]', 'Há dois meses assim. [[f1]]']) {
      expect(escrever(t, fatos).ok, t).toBe(false);
    }
    expect(escrever('Os dois gastaram mais do que cabe. [[f1]]', fatos).ok).toBe(true);
  });
  it('citação que não existe, nenhuma citação, mês que não está nos fatos, nome interno: barrado', () => {
    for (const t of ['Veja. [[f3]]', 'Veja. [[f0]]', 'Foi o mercado.', 'Em novembro foi pior. [[f1]]', 'Segundo gasto_periodo: [[f1]]']) {
      expect(escrever(t, fatos).ok, t).toBe(false);
    }
    expect(escrever('Em outubro pesou o mercado. [[f2]]', fatos).ok).toBe(true);
  });
});

describe('fatos prontos', () => {
  it('a conta do mês em frases que se sustentam sozinhas', () => {
    expect(frasesDaConta([
      'Origem: nas contas tem R$ 10,00 e não entra mais nada este mês.', 'Sobra para o dia a dia até o fim do mês: R$ 8,00.',
      'Dá pra gastar: R$ 8,00 divididos por 4 dias (contando hoje) dá R$ 2,00 por dia.', 'Ritmo: o dia a dia somou R$ 9,00.',
      'Nesse passo: R$ 3,00 por dia são R$ 12,00.', 'Formato: desconhecido.',
    ])).toEqual([
      `Juntando as contas, vocês têm ${reais(10)}.`, `Sobram ${reais(8)} para o dia a dia até o fim do mês.`,
      `Dá pra gastar até ${reais(2)} por dia.`, `O dia a dia somou ${reais(9)}.`,
      `Nesse passo, ${reais(3)} por dia são ${reais(12)}.`, 'Formato: desconhecido.',
    ]);
  });
  it('gasto, comparação e consulta: cada fato leva o rótulo e o período', () => {
    expect(fatosDe('gasto_periodo', { periodo: 'out/26', pessoa: 'Ariane', grupo: null, total: 450, itens: [{ nome: 'Mercado', valor: 400 }] }))
      .toEqual([`O gasto de Ariane em out/26 foi de ${brl(450)}.`, `Mercado: ${brl(400)}, em out/26.`]);
    expect(fatosDe('comparar', { a: 'out/26', b: 'set/26', pessoa: 'casal', totalA: 300, totalB: 200, diferenca: 100, pct: 50, grupos: [{ nome: 'Lazer', a: 30, b: 50, diferenca: -20 }] }))
      .toEqual([`O gasto do casal foi de ${brl(300)} em out/26 e de ${brl(200)} em set/26, ${brl(100)} a mais.`, `Lazer: ${brl(30)} em out/26 e ${brl(50)} em set/26, ${brl(20)} a menos.`]);
    expect(fatosDe('consultar', { oQue: 'gastos', filtro: '"padaria"', periodo: 'out/26', pessoa: 'casal', total: 90, qtd: 3, linhas: [{ chave: '05/10', valor: 60, qtd: 2 }] }))
      .toEqual([`Gastos em out/26 (casal, "padaria"): ${brl(90)} em 3 lançamentos.`, `05/10: ${brl(60)} (gastos em out/26).`]);
  });
  it('as outras ferramentas: as linhas do texto montado, sem emoji nem link', () => {
    const f = fatosDe('faturas', { itens: [{ banco: 'B', pessoa: 'Ariane', total: 100, vencimento: '15/10', situacao: 'a_vencer', falta: 100 }], total: 100, link: '/faturas' });
    expect(f).toEqual([`Faturas a pagar (casal): ${brl(100)}.`, `B (Ariane): falta ${brl(100)} de ${brl(100)}, vence 15/10.`]);
  });
});

describe('calculadora só com número que tem origem', () => {
  it('vale o que veio das ferramentas ou da pergunta, e inteiro pequeno (dias, parcelas)', () => {
    const origem = [{ total: 1086.14, itens: [{ valor: -50.5 }] }, 'tv de 3 mil', `sobram ${brl(2500.75)}`];
    expect(operandosSemOrigem('(1086.14 - 50.5) / 30 * 100', origem)).toEqual([]);
    expect(operandosSemOrigem('3000 / 2500.75', origem)).toEqual([]);
    expect(operandosSemOrigem('1086.41 - 950', origem)).toEqual(['1086.41', '950']);
  });
});

// 29/12: os fatos saíam com a conta inteira ("R$ 206,67 por dia em 3 dias são R$ 620,00; … menos isso fecha em …")
describe('fatos da conta em palavras simples', () => {
  const conta = { saldoNasContas: 700, aindaEntra: 0, saiContas: 100, saiCasa: 0, saiFaturas: 0, sobraDiaADia: 600, diasContandoHoje: 3, dapraGastar: 200,
    gastoDoRitmo: 5600, diasDoRitmo: 28, ritmoPorDia: 200.4, gastoNessePasso: 900, nessePassoFechaEm: -300.2, diaADiaPelaMedia: 100, pelaMediaFechaEm: 500 };
  it('cada fato é uma frase curta, sem centavos e sem a conta', () => {
    expect(frasesDaConta(explicacaoDaConta(conta as any))).toEqual([
      `Juntando as contas, vocês têm ${reais(700)}.`, `Ainda saem ${reais(100)} de contas fixas.`, `Sobram ${reais(600)} para o dia a dia até o fim do mês.`,
      `Dá pra gastar até ${reais(200)} por dia.`, `O gasto do dia a dia tem sido de uns ${reais(200)} por dia.`,
      `Se continuar assim, devem faltar ${reais(300)} na conta no fim do mês.`, `Pelo jeito que vocês costumam gastar, no fim do mês deve ter ${reais(500)} na conta.`,
    ]);
  });
  it('com o combinado valendo, só um "dá pra gastar"', () => {
    const f = frasesDaConta(explicacaoDaConta({ ...conta, meta: { meta: 7000, gasto: 6900, comprometido: 50, porDia: 16.9 } } as any));
    expect(f.filter((x) => /[Dd]á pra gastar/.test(x))).toEqual([`O combinado é gastar até ${reais(7000)} no mês, e já foram ${reais(6900)}. Outros ${reais(50)} ainda vão ser cobrados. Por isso dá pra gastar até ${reais(16)} por dia.`]);
  });
});
