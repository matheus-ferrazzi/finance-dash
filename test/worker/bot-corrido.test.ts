import { describe, expect, it } from 'vitest';
import { explicacaoCorrida, frasePuxou } from '../../src/worker/bot/corrido';
import { explicacaoDaConta, type ContaDoMes } from '../../src/lib/previsao';

const conta: ContaDoMes = {
  saldoNasContas: 2000, aindaEntra: 5000, saiContas: 3000, saiCasa: 100, saiFaturas: 3000, sobraDiaADia: 900,
  diasContandoHoje: 25, dapraGastar: 36, gastoDoRitmo: 500, diasDoRitmo: 5, ritmoPorDia: 100, gastoNessePasso: 2500,
  nessePassoFechaEm: -1600, diaADiaPelaMedia: 3000, pelaMediaFechaEm: -2100,
};
const nbsp = (t: string) => t.replace(/\u00a0/g, ' ');
const explica = (c: Partial<ContaDoMes>, puxou: string | null = null) => nbsp(explicacaoCorrida(explicacaoDaConta({ ...conta, ...c }), puxou));

// 29/12: quem lê tem dificuldade com número. A conta inteira (15 valores) vira o que importa, em frases
describe('explicação do diário em texto corrido', () => {
  it('pela conta: quanto tem, quanto sobra, para onde vai e o que pesou; sem rótulo e sem centavos', () => {
    const puxou = frasePuxou({ linhas: [{ chave: 'LOJA A', valor: 300 }, { chave: 'LOJA B', valor: 120.4 }, { chave: 'LOJA C', valor: 80 }] });
    expect(explica({}, puxou)).toBe([
      'Juntando as contas, vocês têm R$ 2.000. Contando o que ainda entra e tirando o que falta pagar este mês, sobram R$ 900 para o dia a dia. Por isso dá pra gastar até *R$ 36* por dia.',
      'Se os gastos continuarem como estão, devem faltar R$ 1.600 na conta no fim do mês.',
      'O que mais pesou até agora: LOJA A (R$ 300), LOJA B (R$ 120) e LOJA C (R$ 80).',
    ].join('\n\n'));
  });
  it('pelo combinado: diz quanto era, quanto já foi e quanto resta por dia', () => {
    expect(explica({ meta: { meta: 3000, gasto: 2000, comprometido: 400, porDia: 24.9 } as any }).split('\n\n')[0])
      .toBe('O combinado é gastar até R$ 3.000 no mês, e já foram R$ 2.000. Tirando as contas que ainda vão chegar, dá pra gastar até *R$ 24* por dia.');
  });
  it('combinado já passado ou todo reservado: melhor não gastar', () => {
    expect(explica({ meta: { meta: 3000, gasto: 3100, comprometido: 0, porDia: 0 } as any })).toContain('já foram R$ 3.100. Passou do combinado, por isso é melhor não gastar.');
    expect(explica({ meta: { meta: 3000, gasto: 2900, comprometido: 400, porDia: 0 } as any })).toContain('já foram R$ 2.900. O que resta já está reservado para contas que ainda vão chegar, por isso é melhor não gastar.');
  });
  it('último dia e sobra negativa', () => {
    expect(explica({ aindaEntra: 0, sobraDiaADia: -50, diasContandoHoje: 1 }).split('\n\n')[0])
      .toBe('Juntando as contas, vocês têm R$ 2.000. Tirando o que falta pagar este mês, faltam R$ 50. Por isso é melhor não gastar.');
    expect(explica({ diasContandoHoje: 1, dapraGastar: 900 })).toContain('Por isso dá pra gastar até *R$ 900* hoje.');
  });
  it('frase de formato desconhecido (diário antigo) perde só o rótulo', () => {
    expect(explicacaoCorrida(['Origem: nas contas tem R$ 1,00.', 'Outra coisa: algo.'])).toBe('Nas contas tem R$ 1,00. Algo.');
  });
});
