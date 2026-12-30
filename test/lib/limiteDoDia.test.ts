import { describe, expect, it } from 'vitest';
import { limiteDoDia } from '../../src/lib/limiteDoDia';
import { estadoMeta, fixosQueFaltam, ritmoLivre } from '../../src/lib/metaMes';
import { explicacaoDaConta, type ContaDoMes } from '../../src/lib/previsao';

// 29/12 (decisão do casal): "dá pra gastar" é um número só — o menor entre o dinheiro em conta e a meta.
const conta = (seguro: number, ritmo: number) => ({ ritmoSeguroDia: seguro, ritmoAtualDia: ritmo });
const meta = (o: { gasto?: number; comprometido?: number; ritmoDia?: number; diaHoje?: number } = {}) =>
  estadoMeta({ meta: 3000, gasto: o.gasto ?? 2000, previstoFim: 2900, diaHoje: o.diaHoje ?? 21, diasNoMes: 30, comprometido: o.comprometido, ritmoDia: o.ritmoDia });

describe('limiteDoDia', () => {
  it('a meta é menor: vale a meta, com o ritmo da base dela', () => {
    expect(limiteDoDia(conta(180, 90), meta({ ritmoDia: 120 }))).toEqual({ valor: 100, limitadoPor: 'meta', ritmo: 120, acima: true });
  });
  it('o dinheiro em conta é menor: vale a conta, com o ritmo do débito', () => {
    expect(limiteDoDia(conta(40, 30), meta({ ritmoDia: 120 }))).toEqual({ valor: 40, limitadoPor: 'conta', ritmo: 30, acima: false });
  });
  it('sem meta (menos de 3 meses, ou uma pessoa só): vale a conta', () => {
    expect(limiteDoDia(conta(40, 60), null)).toEqual({ valor: 40, limitadoPor: 'conta', ritmo: 60, acima: true });
  });
  it('empate: a conta, que é o dinheiro que existe', () => {
    expect(limiteDoDia(conta(100, 10), meta()).limitadoPor).toBe('conta');
  });
  it('meta estourada: zero, nunca negativo', () => {
    expect(limiteDoDia(conta(180, 90), meta({ gasto: 3500 }))).toMatchObject({ valor: 0, limitadoPor: 'meta' });
  });
});

describe('meta: o que já está comprometido sai antes de dividir pelos dias', () => {
  it('parcela e conta fixa que ainda caem no mês não são dinheiro livre', () => {
    expect(meta()!.porDia).toBe(100);
    expect(meta({ comprometido: 400 })!.porDia).toBe(60);
    expect(meta({ comprometido: 1500 })!.porDia).toBe(0);
  });
  it('quem gasta exatamente o "dá pra gastar" fecha na meta', () => {
    const e = meta({ comprometido: 400 })!;
    expect(e.gasto + 400 + e.porDia * (e.diasRestantes + 1)).toBeCloseTo(e.meta, 2);
  });
  it('o comprometido não muda o gasto, o % nem a situação', () => {
    const { porDia: _a, ...sem } = meta()!, { porDia: _b, ...com } = meta({ comprometido: 400 })!;
    expect(com).toEqual(sem);
  });
  // 29/12: "média − o que saiu" dizia que ainda faltava pagar conta que já caiu, só porque veio abaixo da média
  it('fixo que já caiu tantas vezes quanto no mês passado não falta mais, mesmo abaixo da média', () => {
    expect(fixosQueFaltam([{ media: 156, pago: 86, vezes: 1, vezesMesPassado: 1 }, { media: 500, pago: 510, vezes: 1, vezesMesPassado: 1 }])).toBe(0);
  });
  it('ainda não caiu, ou caiu só um de dois: falta o resto da média', () => {
    expect(fixosQueFaltam([{ media: 500, pago: 0, vezes: 0, vezesMesPassado: 1 }, { media: 340, pago: 100, vezes: 1, vezesMesPassado: 2 }])).toBe(740);
  });
  it('não veio no mês passado: não é esperado neste', () => {
    expect(fixosQueFaltam([{ media: 60, pago: 0, vezes: 0, vezesMesPassado: 0 }])).toBe(0);
  });
  it('ritmo livre: pelos dias já fechados; no dia 1, o que há', () => {
    expect(ritmoLivre({ livre: 1100, livreHoje: 100, diaHoje: 11 })).toBe(100);
    expect(ritmoLivre({ livre: 50, livreHoje: 50, diaHoje: 1 })).toBe(50);
    expect(ritmoLivre({ livre: 300, diaHoje: 10 })).toBe(30);
  });
});

describe('a explicação diz qual dos dois limites valeu', () => {
  const c: ContaDoMes = {
    saldoNasContas: 3000, aindaEntra: 0, saiContas: 0, saiCasa: 0, saiFaturas: 1200, sobraDiaADia: 1800, diasContandoHoje: 10, dapraGastar: 180,
    gastoDoRitmo: 1800, diasDoRitmo: 20, ritmoPorDia: 90, gastoNessePasso: 900, nessePassoFechaEm: 900, diaADiaPelaMedia: 1000, pelaMediaFechaEm: 800,
  };
  const comMeta = { ...c, meta: { meta: 3000, gasto: 2000, comprometido: 400, porDia: 60 } };
  const nb = (s: string) => s.replace(/\u00a0/g, ' ');
  it('meta menor: a conta da meta aparece logo depois da do dinheiro e diz que é ela que vale', () => {
    const l = explicacaoDaConta(comMeta).map(nb);
    expect(l[3]).toContain('R$ 180,00 por dia');
    expect(l[4]).toBe('Meta: de R$ 3.000,00 já foram R$ 2.000,00 e R$ 400,00 ainda vão ser cobrados até o fim do mês (parcelas e contas fixas); o que resta por 10 dias (contando hoje) dá R$ 60,00 por dia. É menor que o que cabe na conta, então é esse que vale.');
    expect(l).toHaveLength(explicacaoDaConta(c).length + 1);
  });
  it('conta menor ou sem meta: a explicação de sempre', () => {
    expect(explicacaoDaConta({ ...comMeta, meta: { ...comMeta.meta, porDia: 200 } })).toEqual(explicacaoDaConta(c));
  });
});
