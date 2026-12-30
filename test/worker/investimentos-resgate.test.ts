import { describe, expect, it } from 'vitest';
import { TAREFAS } from '../../src/worker/tarefas';
import type { PluggyInvestimento } from '../../src/worker/tipos';
import { contaFake, PluggyFake, RepoFake } from './fakes';

// 29/12: o banco parou de devolver dois títulos e a Pluggy os marcou como resgatados com valor zero. Aceitar isso sem
// prova zerou a tela de investimentos. Valores inventados.
const AGORA = '2026-10-20T19:25:00.000Z';
const ativo = (id: string, valor: number, visto = '2026-10-19') => ({ id, nome: `Título ${id}`, valor, visto });
const sumido = (id: string, p: Partial<PluggyInvestimento> = {}): PluggyInvestimento =>
  ({ id, itemId: 'item-1', name: `Título ${id}`, balance: 0, amountOriginal: 90, status: 'TOTAL_WITHDRAWAL', ...p });

async function rodar(p: {
  ativos: ReturnType<typeof ativo>[]; vindos: PluggyInvestimento[]; creditos?: number;
  movs?: Record<string, { type: string; date: string; amount: number }[] | Error>; modo?: 'real' | 'sombra';
}) {
  const pluggy = new PluggyFake(), repo = new RepoFake();
  repo.contas = [contaFake({ banco: 'Inter', coleta_investimentos: true })];
  repo.ativos = p.ativos;
  repo.creditos = p.creditos ?? 0;
  pluggy.investimentos = async () => p.vindos;
  pluggy.movimentosInvestimento = async (_item: string, id: string) => {
    const m = p.movs?.[id] ?? [];
    if (m instanceof Error) throw m;
    return m;
  };
  const ex = await TAREFAS.investimentos({ pluggy, repo, modo: p.modo ?? 'real', agora: () => new Date(AGORA), log: () => {} }, {});
  return { ex, repo, chamadas: repo.chamadas };
}

describe('resgate só com prova', () => {
  it('sumiu sem prova: mantém o último valor e marca "sem informação"', async () => {
    const { chamadas, ex } = await rodar({ ativos: [ativo('a', 100), ativo('b', 50)], vindos: [sumido('a'), sumido('b')] });
    expect(chamadas).toEqual(['marcarInvestimento a SEM_INFORMACAO', 'marcarInvestimento b SEM_INFORMACAO']);
    expect(ex.ok).toBe(true);
    expect(ex.contagens).toMatchObject({ sem_informacao: { 'Inter/Matheus': 2 } });
  });
  it('venda registrada na Pluggy: aceita o resgate', async () => {
    const { chamadas } = await rodar({ ativos: [ativo('a', 100)], vindos: [sumido('a')], movs: { a: [{ type: 'SELL', date: '2026-10-19T03:00:00Z', amount: 99 }] } });
    expect(chamadas).toEqual(['upsertInvestimento']);
  });
  it('venda antiga, pequena ou outro movimento não serve de prova; erro na consulta também não', async () => {
    for (const m of [[{ type: 'SELL', date: '2026-05-01T03:00:00Z', amount: 100 }], [{ type: 'SELL', date: '2026-10-19T03:00:00Z', amount: 20 }],
      [{ type: 'TAX', date: '2026-10-19T03:00:00Z', amount: 100 }], new Error('500')]) {
      const { chamadas, ex } = await rodar({ ativos: [ativo('a', 100)], vindos: [sumido('a')], movs: { a: m as any } });
      expect(chamadas).toEqual(['marcarInvestimento a SEM_INFORMACAO']);
      expect(ex.ok).toBe(true);
    }
  });
  it('título que venceu: aceita; com vencimento no futuro, não', async () => {
    expect((await rodar({ ativos: [ativo('a', 100)], vindos: [sumido('a', { dueDate: '2026-10-20T03:00:00Z' })] })).chamadas).toEqual(['upsertInvestimento']);
    expect((await rodar({ ativos: [ativo('a', 100)], vindos: [sumido('a', { dueDate: '2027-03-01T03:00:00Z' })] })).chamadas).toEqual(['marcarInvestimento a SEM_INFORMACAO']);
  });
  it('dinheiro de resgate na conta cobre o que sumiu (um crédito para dois títulos): aceita os dois', async () => {
    const { chamadas, repo } = await rodar({ ativos: [ativo('a', 100), ativo('b', 5)], vindos: [sumido('a'), sumido('b')], creditos: 105 });
    expect(chamadas).toEqual(['upsertInvestimento', 'upsertInvestimento']);
    expect(repo.creditosPedidos).toEqual([['Inter', 'Matheus', '2026-10-09']]);
  });
  it('o dinheiro da venda já provada de um título não prova o outro', async () => {
    const { chamadas } = await rodar({ ativos: [ativo('a', 100), ativo('b', 90)], vindos: [sumido('a'), sumido('b')], creditos: 100,
      movs: { a: [{ type: 'SELL', date: '2026-10-19T03:00:00Z', amount: 100 }] } });
    expect(chamadas).toEqual(['marcarInvestimento b SEM_INFORMACAO', 'upsertInvestimento']);
  });
  it('título que nem veio na resposta: mesma regra (sem prova fica; com prova encerra)', async () => {
    expect((await rodar({ ativos: [ativo('a', 100)], vindos: [] })).chamadas).toEqual(['marcarInvestimento a SEM_INFORMACAO']);
    expect((await rodar({ ativos: [ativo('a', 100)], vindos: [], creditos: 100 })).chamadas).toEqual(['marcarInvestimento a TOTAL_WITHDRAWAL']);
  });
  it('voltou a vir com valor: grava normal; já encerrado no banco: segue encerrado, sem consultar prova', async () => {
    expect((await rodar({ ativos: [ativo('a', 100)], vindos: [sumido('a', { balance: 101, status: 'ACTIVE' })] })).chamadas).toEqual(['upsertInvestimento']);
    const r = await rodar({ ativos: [], vindos: [sumido('a')] });
    expect(r.chamadas).toEqual(['upsertInvestimento']);
    expect(r.repo.creditosPedidos).toEqual([]);
  });
  it('sombra não grava nada', async () => {
    expect((await rodar({ ativos: [ativo('a', 100)], vindos: [sumido('a')], modo: 'sombra' })).chamadas).toEqual([]);
  });
});
