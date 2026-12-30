import { describe, expect, it } from 'vitest';
import { AGENDA_NOTIF } from '../../src/worker/cli';
import { destinoDe, rodarNotificacao, vagasParaAviso, type Fontes, type LinhaNotif } from '../../src/worker/notificacoes/motor';
import { BOTS, type Bot } from '../../src/worker/notificacoes/textos';

// 29/12: até 4 mensagens por dia no grupo. As programadas (8h, 12h, 17h) sempre saem; os avisos usam as vagas que sobram.
const sp = (s: string) => new Date(`${s}:00-03:00`);

describe('vagas do dia para avisos', () => {
  it('de manhã guarda a do meio-dia (se houver) e a das 17h', () => {
    expect(vagasParaAviso(sp('2026-10-06T08:10'))).toBe(2); // terça: tem a meta às 12h
    expect(vagasParaAviso(sp('2026-10-08T08:10'))).toBe(2); // quinta: tem o resumo do mês às 12h
    expect(vagasParaAviso(sp('2026-10-10T08:10'))).toBe(3); // sábado: nada às 12h
    expect(vagasParaAviso(sp('2026-12-03T08:10'))).toBe(3); // quinta, dia 3: cedo demais para resumir o mês
    expect(vagasParaAviso(sp('2026-06-01T08:10'))).toBe(1); // segunda, dia 1: semanal e mensal
  });
  it('depois do meio-dia guarda só a das 17h; depois das 17h, nenhuma', () => {
    expect(vagasParaAviso(sp('2026-10-06T16:50'))).toBe(3);
    expect(vagasParaAviso(sp('2026-10-06T22:45'))).toBe(4);
  });
});

const aviso = { hoje: '2026-10-06', avisos: [{ tipo: 'negativo', banco: 'B', responsavel: 'X', valor: -10 }] };
const vence = { contas: [{ nome: 'Luz', valor: 10 }], saldo: 100 };
function cenario(enviadosHoje: number) {
  const gravadas: LinhaNotif[] = [], enviadas: string[] = [];
  const canal = { enviar: async (t: string) => { enviadas.push(t); } };
  const rodar = (bot: Bot, modo: 'real' | 'sombra' | 'dry-run' = 'real') => rodarNotificacao(bot, {
    fontes: { aviso: async () => aviso, vence: async () => vence } as unknown as Fontes, modo, agora: () => sp('2026-10-06T08:10'),
    registro: { ultimoEstado: async () => null, gravar: async (l) => { gravadas.push(l); }, enviadosHoje: async () => enviadosHoje },
    canais: { grupo: canal as any, matheus: null, telegram: null },
  });
  return { gravadas, enviadas, rodar };
}

describe('motor com o limite do dia', () => {
  it('aviso com vaga sai; sem vaga fica guardado, sem avançar a memória (a próxima rodada tenta de novo)', async () => {
    const a = cenario(1); await a.rodar('aviso');
    expect(a.enviadas).toHaveLength(1);
    const b = cenario(2); const r = await b.rodar('aviso');
    expect(b.enviadas).toHaveLength(0);
    expect(r.erro).toContain('limite do dia');
    expect(b.gravadas).toEqual([expect.objectContaining({ enviado: false, estado: null })]);
  });
  it('a programada sai mesmo com o dia cheio', async () => {
    const c = cenario(9); await c.rodar('vence');
    expect(c.enviadas).toHaveLength(1);
  });
});

describe('agenda nova', () => {
  const de = (b: Bot) => AGENDA_NOTIF.filter(([, x]) => x === b).map(([e]) => e);
  it('8h, 12h e 17h; nada no grupo antes das 8h', () => {
    expect(de('diario')).toEqual(['0 8 * * *']);
    expect(de('aviso')).toEqual(['10 8 * * *', '25 8 * * *']);
    expect(de('vence')).toEqual(['0 17 * * *']);
    expect([de('semanal'), de('meta'), de('trilha'), de('tetos')]).toEqual([['0 12 * * 1'], ['0 12 * * 2'], ['0 12 * * 3'], ['0 12 * * 5']]);
    expect(de('resumo-mes')).toEqual(['0 12 * * 4']);
    expect([de('mensal'), de('mes-novo')]).toEqual([['0 12 1 * *'], ['0 12 2 * *']]);
    for (const [expr, bot] of AGENDA_NOTIF) if (destinoDe(bot) === 'grupo') for (const h of expr.split(' ')[1].split(',')) expect(Number(h)).toBeGreaterThanOrEqual(8);
  });
  it('as novas vão para o grupo e existem na linha de comando', () => {
    for (const b of ['aviso', 'vence', 'tetos', 'trilha', 'mes-novo', 'resumo-mes'] as Bot[]) { expect(destinoDe(b)).toBe('grupo'); expect(BOTS).toContain(b); }
  });
});
