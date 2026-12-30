import { describe, expect, it } from 'vitest';
import { combinadoEmPalavras, fimDoMes, hojeEmPalavras, reais, reaisAte } from '../../src/lib/emPalavras';
import { estadoMeta, type EstadoMeta } from '../../src/lib/metaMes';

// 29/12 (pedido do Matheus): cada número explicado em palavras, igual nas mensagens, no Zeca e no painel. Valores inventados.
const nb = (s: string) => s.replace(/\u00a0/g, ' ');

describe('valores', () => {
  it('sem centavos; abaixo de R$ 1 mostra os centavos em vez de "R$ 0"', () => {
    expect(nb(reais(1234.56))).toBe('R$ 1.235');
    expect(nb(reais(-80.4))).toBe('-R$ 80');
    expect(nb(reais(0.4))).toBe('R$ 0,40');
    expect(nb(reais(0))).toBe('R$ 0');
  });
  it('o que dá pra gastar arredonda para baixo: nunca promete mais do que cabe', () => {
    expect(nb(reaisAte(60.99))).toBe('R$ 60');
  });
});

describe('dá pra gastar hoje', () => {
  const l = { valor: 20.7, limitadoPor: 'meta' as const, ritmo: 110, acima: true };
  it('diz o que acontece se respeitar: não passa do combinado, ou não falta dinheiro para as contas', () => {
    expect(nb(hojeEmPalavras(l).frase)).toBe('Hoje dá pra gastar R$ 20 sem passar do combinado do mês.');
    expect(nb(hojeEmPalavras({ ...l, limitadoPor: 'conta' }).frase)).toBe('Hoje dá pra gastar R$ 20 sem faltar dinheiro para as contas do mês.');
  });
  it('o gasto por dia vem com o que ele quer dizer', () => {
    expect(nb(hojeEmPalavras(l).ritmo!)).toBe('O gasto tem sido de uns R$ 110 por dia, mais do que cabe.');
    expect(nb(hojeEmPalavras({ ...l, ritmo: 15, acima: false }).ritmo!)).toBe('O gasto tem sido de uns R$ 15 por dia, dentro do que cabe.');
    expect(hojeEmPalavras({ ...l, ritmo: 0, acima: false }).ritmo).toBeNull();
  });
  it('menos de R$ 1: melhor não gastar, com o motivo certo', () => {
    const zero = { ...l, valor: 0.4 };
    expect(hojeEmPalavras(zero).frase).toBe('Hoje é melhor não gastar. O combinado do mês já foi todo usado.');
    expect(hojeEmPalavras(zero, 61).frase).toBe('Hoje é melhor não gastar. O que resta do combinado já está reservado para contas que ainda vão chegar.');
    expect(hojeEmPalavras({ ...zero, limitadoPor: 'conta' }, 61).frase).toBe('Hoje é melhor não gastar. O dinheiro que está na conta já está reservado para as contas do mês.');
  });
});

describe('combinado do mês', () => {
  const e = (gasto: number, previstoFim: number, diaHoje = 20) => combinadoEmPalavras(estadoMeta({ meta: 4000, gasto, previstoFim, diaHoje, diasNoMes: 30 }) as EstadoMeta, 'out/26');
  it('dentro, a caminho de passar, quase no fim e passou', () => {
    expect([e(1000, 3000).tom, e(1000, 3000).titulo]).toEqual(['bom', 'Os gastos de out/26 estão dentro do combinado']);
    expect([e(3000, 4500).tom, e(3000, 4500).titulo]).toEqual(['atencao', 'Os gastos de out/26 vão passar do combinado se continuar assim']);
    expect([e(3500, 3900).tom, e(3500, 3900).titulo]).toEqual(['atencao', 'O combinado de out/26 está quase no fim']);
    expect([e(4300, 5000).tom, e(4300, 5000).titulo]).toEqual(['ruim', 'Os gastos de out/26 passaram do combinado']);
  });
  it('quanto e para onde vai, em frases', () => {
    expect(nb(e(3000, 4500).quanto)).toBe('O combinado é gastar até R$ 4.000 no mês, e já foram R$ 3.000.');
    expect(nb(e(3000, 4500).rumo)).toBe('Se continuar assim, vai passar R$ 500. Faltam 10 dias para o mês acabar.');
    expect(nb(e(1000, 3000, 29).rumo)).toBe('Se continuar assim, o mês termina dentro do combinado. Falta 1 dia para o mês acabar.');
    expect(nb(e(4300, 5000, 30).rumo)).toBe('São R$ 300 a mais. Hoje é o último dia do mês.');
  });
});

describe('fim do mês', () => {
  it('sobra ou falta, nunca um valor negativo solto', () => {
    expect(nb(fimDoMes(250.4))).toBe('No fim do mês deve ter R$ 250 na conta');
    expect(nb(fimDoMes(-250.4))).toBe('No fim do mês devem faltar R$ 250 na conta');
  });
});

// 29/12: "dá pra gastar" é um número só (o de hoje). O limite de um item não pode usar a mesma frase
describe('limite de um item', () => {
  it('diz quanto falta para o limite, sem prometer que dá pra gastar', async () => {
    const { ateOLimite } = await import('../../src/lib/emPalavras');
    expect(ateOLimite(800, 640.5).replace(/\u00a0/g, ' ')).toBe('faltam R$ 159 para chegar no limite');
    expect(ateOLimite(800, 832).replace(/\u00a0/g, ' ')).toBe('passou R$ 32 do limite');
    expect(ateOLimite(800, 800)).toBe('chegou no limite');
    expect(ateOLimite(800, 100)).not.toContain('dá pra gastar');
  });
});
