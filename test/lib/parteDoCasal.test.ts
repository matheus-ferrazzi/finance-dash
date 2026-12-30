import { describe, expect, it } from 'vitest';
import { aplicarParteDoCasal, type CompromissoManual } from '../../src/lib/previsao';

const c = (id: number, categoria: string, valor: number, responsavel = 'casal'): CompromissoManual =>
  ({ id, nome: `c${id}`, categoria, valor, responsavel, dataInicio: '2026-01-01', mesesTotais: null, observacao: null, dataFim: null });

describe('parte do casal na visão individual', () => {
  const lista = [c(1, 'Housing', 2000), c(2, 'Water', 100), c(3, 'Telecommunications', 300), c(4, 'Gym', 80, 'Ariane')];
  const partes = { Housing: 0, Water: 1, Telecommunications: 0.5 };

  it('compromisso do casal entra com a parte que a pessoa paga da categoria; o da própria pessoa entra inteiro', () => {
    const r = aplicarParteDoCasal(lista, 'Ariane', partes);
    expect(r.map((x) => [x.categoria, x.valor, x.parte])).toEqual([
      ['Housing', 0, 0], ['Water', 100, 1], ['Telecommunications', 150, 0.5], ['Gym', 80, undefined],
    ]);
  });
  it('categoria sem histórico de ninguém: meio a meio', () => {
    expect(aplicarParteDoCasal([c(5, 'Gas', 90)], 'Matheus', {})[0]).toMatchObject({ valor: 45, parte: 0.5 });
  });
  it('visão do casal não muda nada', () => {
    expect(aplicarParteDoCasal(lista, 'casal', partes)).toEqual(lista);
  });
  it('não altera a lista original (o cadastro continua com o valor cheio)', () => {
    aplicarParteDoCasal(lista, 'Ariane', partes);
    expect(lista[0].valor).toBe(2000);
  });
});

describe('mês em andamento na visão individual', () => {
  it('quem paga a conta inteira não deixa a outra pessoa "devendo" a parte dela: as duas somam o casal', async () => {
    const { computeProjecao } = await import('../../src/lib/previsao');
    const { baseFake } = await import('./baseFake');
    const aluguel = c(1, 'Housing', 1000);
    const hoje = '2026-08-15';
    const mc = (casa: Record<string, number>, casal?: Record<string, number>) =>
      ({ recebidoPorFonte: {}, receitaAgendada: 0, receitasAReceber: [], variavelJaGasto: 0, agendadoRestante: 0, faturaJaPaga: 0, casaNoMesPorCategoria: casa, casaNoMesCasalPorCategoria: casal });
    const falta = (b: any) => computeProjecao(baseFake(b), 0, hoje)[0].despesaManual;
    const casal = falta({ compromissosManuais: [aluguel], mesCorrente: mc({ Housing: 1000 }) });
    const m = falta({ compromissosManuais: aplicarParteDoCasal([aluguel], 'Matheus', { Housing: 0.5 }), mesCorrente: mc({ Housing: 1000 }, { Housing: 1000 }) });
    const a = falta({ compromissosManuais: aplicarParteDoCasal([aluguel], 'Ariane', { Housing: 0.5 }), mesCorrente: mc({}, { Housing: 1000 }) });
    expect(casal).toBe(0);
    expect(m + a).toBe(casal);
  });
  it('conta do casal já paga abaixo do cadastro não deixa resto para ninguém', async () => {
    const { computeProjecao } = await import('../../src/lib/previsao');
    const { baseFake } = await import('./baseFake');
    const mc = { recebidoPorFonte: {}, receitaAgendada: 0, receitasAReceber: [], variavelJaGasto: 0, agendadoRestante: 0, faturaJaPaga: 0,
      casaNoMesPorCategoria: {}, casaPagamentosPorCategoria: {}, casaNoMesCasalPorCategoria: { Electricity: 80 }, casaPagamentosCasalPorCategoria: { Electricity: { feitos: 1, usuais: 1 } } };
    const b = baseFake({ compromissosManuais: aplicarParteDoCasal([c(1, 'Electricity', 100)], 'Ariane', { Electricity: 0.5 }), mesCorrente: mc as any });
    expect(computeProjecao(b, 0, '2026-08-15')[0].despesaManual).toBe(0);
  });
  it('conta ainda não paga: cada um espera a sua parte', async () => {
    const { computeProjecao } = await import('../../src/lib/previsao');
    const { baseFake } = await import('./baseFake');
    const mc = { recebidoPorFonte: {}, receitaAgendada: 0, receitasAReceber: [], variavelJaGasto: 0, agendadoRestante: 0, faturaJaPaga: 0, casaNoMesPorCategoria: {}, casaNoMesCasalPorCategoria: {} };
    const b = baseFake({ compromissosManuais: aplicarParteDoCasal([c(1, 'Housing', 1000)], 'Ariane', { Housing: 0.3 }), mesCorrente: mc as any });
    expect(computeProjecao(b, 0, '2026-08-15')[0].despesaManual).toBe(300);
  });
});
