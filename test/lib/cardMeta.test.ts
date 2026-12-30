import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { CardMeta } from '../../src/app/components/CardMeta';
import { estadoMeta, type EstadoMeta } from '../../src/lib/metaMes';

// 15/10: o card da meta na home (de gastos, débito + crédito, desde 17/10) (valores inventados)
const e = (gasto: number, previstoFim: number) => estadoMeta({ meta: 4000, gasto, previstoFim, diaHoje: 15, diasNoMes: 30 }) as EstadoMeta;

describe('CardMeta', () => {
  it('dentro: gasto de meta e quanto falta, sem um segundo "por dia" (29/12); barra verde; sem aviso de ritmo; link dos Gastos', () => {
    const h = renderToStaticMarkup(createElement(CardMeta, { estado: e(2000, 3800), mesLabel: 'out/26', href: '/gastos' }));
    expect(h).toContain('Os gastos de out/26 estão dentro do combinado');
    expect(h).toMatch(/gastar até <span class="tnum money">R\$\s4\.000<\/span> no mês, e já foram <span class="tnum money">/);
    expect(h).not.toContain('/dia');
    expect(h).toContain('bg-accent');
    expect(h).not.toContain('vai passar');
    expect(h).toContain('href="/gastos"');
    expect((h.match(/money/g) ?? []).length).toBeGreaterThanOrEqual(2);
  });
  it('ritmo passa: avisa onde fecha; 80%: barra âmbar', () => {
    expect(renderToStaticMarkup(createElement(CardMeta, { estado: e(1500, 4300), mesLabel: 'out/26', href: '/p' }))).toContain('Se continuar assim, vai passar');
    expect(renderToStaticMarkup(createElement(CardMeta, { estado: e(3300, 3900), mesLabel: 'out/26', href: '/p' }))).toContain('bg-warn');
  });
  it('estourou: diz quanto passou, em vermelho', () => {
    const h = renderToStaticMarkup(createElement(CardMeta, { estado: e(4200, 4500), mesLabel: 'out/26', href: '/p' }));
    expect(h).toContain('passaram do combinado');
    expect(h).toContain('bg-despesa');
  });
});
