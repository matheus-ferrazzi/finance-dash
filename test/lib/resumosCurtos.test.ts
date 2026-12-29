import { describe, expect, it } from 'vitest';
import { contasDeAmanha, faltaClassificar } from '../../src/lib/resumos';

const conta = (nome: string, vence: number | null, status = 'falta') => ({ nome, vence, status, previsto: 10 }) as any;

describe('contasDeAmanha (mensagem das 17h)', () => {
  it('só o que vence amanhã e está em falta', () => {
    expect(contasDeAmanha([conta('Luz', 11), conta('Água', 10), conta('Gás', 11, 'pago'), conta('Sem dia', null)], [], '2026-10-10')).toEqual([{ nome: 'Luz', valor: 10 }]);
  });
  it('no último dia do mês, olha o dia 1 do mês que vem (antes ninguém avisava)', () => {
    expect(contasDeAmanha([conta('Luz', 31)], [conta('Aluguel', 1), conta('Net', 2)], '2026-10-31')).toEqual([{ nome: 'Aluguel', valor: 10 }]);
  });
  it('conta de dia 31 num mês de 30 dias vence no 30', () => {
    expect(contasDeAmanha([conta('Luz', 31)], [], '2026-11-29')).toEqual([{ nome: 'Luz', valor: 10 }]);
  });
});

describe('faltaClassificar (aviso de segunda)', () => {
  const g = (descricao: string, valor: number, categoria: string) => ({ data: '01/10', pessoa: 'X', descricao, valor, categoria });
  it('Pix: só o nome da pessoa; compra: a loja; total e quantidade de todos', () => {
    expect(faltaClassificar([g('PIX ENVIADO - DES  FULANA EXEMPLO 01/10 - DOCTO: 1', 80, 'Transfer - PIX'), g('LOJA Y', 20, 'Outros')])).toEqual({
      tipo: 'falta_classificar', total: 100, qtd: 2,
      itens: [{ descricao: 'Fulana Exemplo', valor: 80, pix: true }, { descricao: 'LOJA Y', valor: 20, pix: false }],
    });
  });
  it('nada sem categoria: sem aviso', () => expect(faltaClassificar([])).toBeNull());
});
