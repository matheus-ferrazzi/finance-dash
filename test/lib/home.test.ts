import { describe, expect, it } from 'vitest';
import { cartaoDestaque, contasResumo, textosCartoes, topGrupos } from '../../src/lib/home';

describe('blocos da home', () => {
  it('topGrupos: 3 maiores com % sobre o total', () => {
    const g = [['A', 50], ['B', 30], ['C', 15], ['D', 5]].map(([nome, total]) => ({ nome, emoji: '', total, travado: false, pctRenda: 0 })) as any;
    expect(topGrupos(g)).toEqual([{ nome: 'A', total: 50, pct: 50 }, { nome: 'B', total: 30, pct: 30 }, { nome: 'C', total: 15, pct: 15 }]);
    expect(topGrupos([])).toEqual([]);
  });

  it('cartaoDestaque: maior uso do limite; "a pagar" = o que falta das faturas fechadas (N4), não o limite usado; null sem cartão', () => {
    const ult = (situacao: any, falta: number) => ({ total: 100, pago: 0, parcelado: 0, vencimento: '2026-10-20', situacao, falta });
    const f = (banco: string, usado: number, limite: number, disponivel: number, ultima: any) =>
      ({ id: banco, banco, responsavel: 'Ariane', usado, limite, disponivel, fechamento: null, ultima });
    expect(cartaoDestaque([f('X', 100, 1000, 900, ult('a_vencer', 70)), f('Y', 160, 200, 40, ult('parcelada', 0))]))
      .toEqual({ banco: 'Y', responsavel: 'Ariane', usoPct: 80, aPagar: 70 });
    expect(cartaoDestaque([f('Z', 10, 0, 0, null)])).toEqual({ banco: 'Z', responsavel: 'Ariane', usoPct: 0, aPagar: 0 });
    expect(cartaoDestaque([])).toBeNull();
  });

  it('contasResumo: pagas pelo banco, total e quanto falta; null sem contas', () => {
    const i = (status: string, previsto: number, pago: number | null) => ({ status, previsto, pago }) as any;
    expect(contasResumo([i('pago', 100, 100), i('a_confirmar', 50, null), i('falta', 30, null)])).toEqual({ pagas: 1, total: 3, falta: 80 });
    // auditoria 11/11: conta paga em parte falta só o resto
    expect(contasResumo([i('falta', 180, 80)])).toEqual({ pagas: 0, total: 1, falta: 100 });
    expect(contasResumo([])).toBeNull();
  });
});

// 15/10: "R$ 0,00 · a pagar · Nubank 92% do limite" em vermelho parecia fatura em aberto — a pagar e limite separados
describe('textos do bloco Cartões', () => {
  const c = (aPagar: number, usoPct: number) => ({ banco: 'Nubank', responsavel: 'Ariane', usoPct, aPagar });
  it('nada a pagar: verde e diz isso; o limite é outra linha, âmbar a partir de 80%', () => {
    expect(textosCartoes(c(0, 92))).toEqual({ detalhe: 'nada a pagar agora', tom: 'bom', limite: { texto: 'o limite do Nubank (Ariane) está quase no fim', tom: 'atencao' } });
  });
  it('fatura fechada a pagar: âmbar; limite abaixo de 80% fica discreto', () => {
    expect(textosCartoes(c(250, 40))).toEqual({ detalhe: 'para pagar das faturas que já fecharam', tom: 'atencao', limite: { texto: 'ainda tem limite no Nubank (Ariane)', tom: 'neutro' } });
  });
  it('limite todo usado: diz que acabou', () => { expect(textosCartoes(c(0, 100)).limite!.texto).toBe('o limite do Nubank (Ariane) acabou'); });
  it('sem cartão', () => {
    expect(textosCartoes(null)).toEqual({ detalhe: 'sem cartão', tom: 'neutro', limite: null });
  });
});

it('cartão com um resto de limite não diz que o limite acabou', () => {
  const d = cartaoDestaque([{ id: 'X', banco: 'X', responsavel: 'Ariane', usado: 1198, limite: 1200, disponivel: 2, fechamento: null, ultima: null } as any]);
  expect(textosCartoes(d).limite!.texto).toBe('o limite do X (Ariane) está quase no fim');
});
