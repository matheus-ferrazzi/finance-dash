import { describe, expect, it } from 'vitest';
import { compraCabe, mancheteSaida, saiDoVermelho, sobraPorMes } from '../../src/lib/decisoes';

const proj = (saldos: number[]) => saldos.map((s, i) => ({ mes: `2027-${String(i + 1).padStart(2, '0')}`, saldoProjetado: s, saldo: i ? s - saldos[i - 1] : s }) as any);
const c = { p10: -100, p90: 100, n: 12, calculadaEm: 'x' };

describe('saiDoVermelho', () => {
  it('primeiro mês que fica ≥ 0 e continua; pior caso mais tarde', () => {
    expect(saiDoVermelho(proj([-500, -200, 50, 300, 600]), c)).toEqual({ provavel: '2027-03', piorCaso: '2027-04' });
  });
  it('sai e volta a entrar não conta; nunca sai = null', () => {
    expect(saiDoVermelho(proj([-100, 50, -20, 80, 90]), null).provavel).toBe('2027-04');
    expect(saiDoVermelho(proj([-500, -400, -300]), c)).toEqual({ provavel: null, piorCaso: null });
  });
  it('já está positivo desde o mês 0', () => {
    expect(saiDoVermelho(proj([100, 200]), null).provavel).toBe('2027-01');
  });
});

describe('compraCabe', () => {
  it('cabe quando nenhum mês fica negativo pelo pior caso', () => {
    expect(compraCabe(proj([500, 2000, 4000]), c, 100, 2)).toMatchObject({ cabe: true, mesQueFura: null });
  });
  it('fura no primeiro mês que estava ≥ 0 e passa a < 0', () => {
    expect(compraCabe(proj([500, 300, 900]), c, 300, 3)).toMatchObject({ cabe: false, mesQueFura: '2027-02' });
  });
  it('mês já negativo sem a compra não é culpa da compra; informa o mais negativo', () => {
    const r = compraCabe(proj([500, -800, -300, 2000]), c, 50, 1);
    expect(r).toMatchObject({ cabe: true, mesQueFura: null, maisNegativo: '2027-02' });
  });
});

describe('sobraPorMes', () => {
  it('sobra provável e pior caso de cada mês futuro (sem o mês 0)', () => {
    expect(sobraPorMes(proj([0, 300, 500]), c)).toEqual([
      { mes: '2027-02', provavel: 300, piorCaso: 200 }, { mes: '2027-03', provavel: 200, piorCaso: 100 },
    ]);
  });
});

describe('textoVeredito', () => {
  it('texto do veredito do simulador', async () => {
    const { textoVeredito } = await import('../../src/lib/decisoes');
    const ml = (m: string) => m;
    expect(textoVeredito({ cabe: true, mesQueFura: null, maisNegativo: null }, ml)).toBe('Cabe: nenhum mês vai para o vermelho por causa dela, nem se as coisas apertarem.');
    expect(textoVeredito({ cabe: false, mesQueFura: '2027-02', maisNegativo: '2027-02' }, ml)).toBe('Não cabe: se as coisas apertarem, 2027-02 vai para o vermelho por causa dela.');
  });
});

describe('revisão final F2a', () => {
  it('cenário já no vermelho: não diz "Cabe"; diz quanto a compra aprofunda', async () => {
    const { textoVeredito } = await import('../../src/lib/decisoes');
    const r = compraCabe(proj([500, -800, -300, 2000]), c, 50, 1);
    expect(r.aprofunda).toBe(50);
    const t = textoVeredito(r, (m) => m, (v) => `R$ ${v}`);
    expect(t.startsWith('Cabe')).toBe(false);
    expect(t).toBe('Atenção: já falta dinheiro mesmo sem ela. No pior mês (2027-02), a compra faz faltar mais R$ 50.');
  });
});

describe('manchete da saída do vermelho (auditoria 18/10)', () => {
  const passados = [{ previsto: -2000, real: -1400 }, { previsto: -1500, real: -500 }, { previsto: -2500, real: -100 }];
  it('com calibração: afirma o mês (ou que não sai)', () => {
    expect(mancheteSaida({ provavel: '2027-05', piorCaso: '2027-08' }, true, [], 24)).toMatchObject({ valor: 'Em mai/27', tom: 'bom' });
    expect(mancheteSaida({ provavel: null, piorCaso: null }, true, [], 24)).toMatchObject({ valor: 'Não sai nos próximos 24 meses', tom: 'ruim' });
  });
  it('sem calibração: diz que é pela média, não pinta de vermelho e mostra quanto a previsão errou', () => {
    const m = mancheteSaida({ provavel: null, piorCaso: null }, false, passados, 24);
    expect(m.valor).toBe('Se nada mudar, não sai nos próximos 24 meses');
    expect(m.tom).toBe('atencao');
    // erros (real − previsto): 600, 1000, 2400 → média 1333, todos para cima (a previsão foi pessimista)
    expect(m.erro).toEqual({ medio: 1333, n: 3, lado: 'pessimista' });
    expect(mancheteSaida({ provavel: '2027-05', piorCaso: '2027-05' }, false, passados, 24).valor).toBe('Se nada mudar, em mai/27');
  });
  it('erro para os dois lados = misto; sem meses fechados = sem erro', () => {
    expect(mancheteSaida({ provavel: null, piorCaso: null }, false, [{ previsto: 0, real: 100 }, { previsto: 0, real: -300 }], 24).erro)
      .toEqual({ medio: 200, n: 2, lado: 'misto' });
    expect(mancheteSaida({ provavel: null, piorCaso: null }, false, [], 24).erro).toBeNull();
  });
});
