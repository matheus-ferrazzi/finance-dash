import type { ProjecaoBase } from '../../src/lib/previsao';

/** Base de previsão inventada, para os testes. Fora do previsao.test.ts: o vitest 5 não deixa um teste importar outro. */
export function baseFake(p: Partial<ProjecaoBase> = {}): ProjecaoBase {
  return {
    patrimonioAtual: 0, saldoContasAtual: 1000, saldoContas: { total: 1000, contas: [] },
    fontesReceita: [{ fonte: 'empresa', nome: 'empresa', valor: 5000, diaTipico: 5, responsavel: 'Matheus' }], despesaVariavelMediaMensal: 3000, creditoNovoMedio: 1000,
    despesaCasaPorCategoria: { Housing: 1500 }, creditoPorVencimento: {}, faturaReal: {}, compromissosManuais: [],
    mesCorrente: {
      recebidoPorFonte: {}, receitaAgendada: 0, receitasAReceber: [], variavelJaGasto: 0,
      agendadoRestante: 0, faturaJaPaga: 0, casaNoMesPorCategoria: {},
    },
    ...p,
  } as ProjecaoBase;
}
