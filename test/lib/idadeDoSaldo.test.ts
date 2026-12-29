import { describe, expect, it } from 'vitest';
import { saldoVelho } from '../../src/lib/idadeDoSaldo';

// 29/12 (item 5): saldo de banco sem atualizar há mais de 24 h vai com a data; em dezembro foram 1 em 29 dias às 8h
const agora = new Date('2026-12-29T11:00:00Z'); // 8h em São Paulo
const c = (banco: string, horas: number) => ({ banco, responsavel: 'X', horas });
describe('saldoVelho', () => {
  it('tudo em dia: nada', () => { expect(saldoVelho([c('A', 23.9), c('B', 2)], agora)).toBeNull(); });
  it('o mais velho, com a data em São Paulo', () => {
    // 33 h antes das 8h do dia 29: 23h do dia 27
    expect(saldoVelho([c('A', 25), c('B', 33)], agora)).toBe('B (X) de 27/12');
  });
  it('nunca atualizou: diz isso, sem inventar data', () => { expect(saldoVelho([c('A', 99999)], agora)).toBe('A (X), que nunca atualizou'); });
});
