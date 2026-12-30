import { describe, expect, it } from 'vitest';
import { PluggyRoteado } from '../../src/worker/pluggy';
import { TAREFAS, type Contexto } from '../../src/worker/tarefas';
import type { Modo } from '../../src/worker/tipos';
import { PluggyFake, RepoFake, contaFake, linhaBancoFake, txFake } from './fakes';

function ctx(modo: Modo, pluggy = new PluggyFake(), repo = new RepoFake()): Contexto & { pluggy: PluggyFake; repo: RepoFake } {
  return { pluggy, repo, modo, agora: () => new Date('2026-10-09T19:05:00Z'), log: () => {} };
}

describe('transacoes', () => {
  function cenario(modo: Modo) {
    const c = ctx(modo);
    // banco tem a, b (sumiu da Pluggy), x1..x3 e "borda" (no dia exato de "desde": nunca é candidata)
    for (const id of ['a', 'b', 'x1', 'x2', 'x3']) c.repo.banco.set(id, linhaBancoFake(id));
    c.repo.banco.set('borda', linhaBancoFake('borda', '2026-08-10'));
    c.pluggy.txs.set('acc-1', [txFake('a'), txFake('x1'), txFake('x2'), txFake('x3'), txFake('novo')]);
    return c;
  }

  it('sombra: grava cru, não toca financas_*, conta o que faria', async () => {
    const c = cenario('sombra');
    const ex = await TAREFAS.transacoes(c, {});
    expect(c.repo.chamadas).toEqual(['gravarCruas 5']);
    expect(ex.ok).toBe(true);
    expect(ex.contagens.contas).toEqual({
      'Nubank/Matheus/Crédito': { pluggy: 5, novos: 1, alterados: 0, iguais: 4, porCampo: {}, remover: 1, abortado: null },
    });
    expect(c.repo.execucoes).toHaveLength(1);
  });

  it('--so-existentes (13/11): reaplica as regras só no que já está no banco — não insere o novo nem remove o que sumiu', async () => {
    const c = cenario('real');
    const ex = await TAREFAS.transacoes(c, { soExistentes: true });
    expect(c.repo.aplicado).toEqual([{ linhas: ['a', 'x1', 'x2', 'x3'], remover: [] }]);
    expect((ex.contagens.contas as any)['Nubank/Matheus/Crédito']).toMatchObject({ novos: 0, remover: 0 });
  });

  it('real: aplica linhas e remove o que sumiu, sem tocar a linha da borda', async () => {
    const c = cenario('real');
    await TAREFAS.transacoes(c, {});
    expect(c.repo.aplicado).toEqual([{ linhas: ['a', 'x1', 'x2', 'x3', 'novo'], remover: ['b'] }]);
  });

  it('N2: real pareia as transferências do casal depois de gravar todas as contas (sombra/dry-run não)', async () => {
    const c = cenario('real');
    c.repo.pareadas = 2;
    const ex = await TAREFAS.transacoes(c, {});
    expect(c.repo.chamadas.at(-1)).toBe('parear 2026-08-10');
    expect(ex.contagens.pareadas).toBe(2);
  });

  it('auditoria 18/10: cópia "só data" do pagamento do Nubank não vira linha e a que já estava no banco sai', async () => {
    const c = ctx('real');
    // 5 linhas boas + a seca: a remoção fica abaixo da trava de 20%
    const boas = ['a', 'x1', 'x2', 'x3', 'x4'];
    for (const id of [...boas, 'seca']) c.repo.banco.set(id, linhaBancoFake(id));
    const pag = { description: 'Pagamento recebido', amount: -1234 };
    c.pluggy.txs.set('acc-1', [...boas.map((id) => txFake(id)), txFake('seca', '2026-09-20', pag), txFake('hora', '2026-09-20', { ...pag, date: '2026-09-20T14:15:12.514Z' })]);
    await TAREFAS.transacoes(c, {});
    expect(c.repo.aplicado).toEqual([{ linhas: [...boas, 'hora'], remover: ['seca'] }]);
    expect(c.repo.chamadas[0]).toBe('gravarCruas 7');
  });

  it('não remove o que é mais antigo que o histórico que o banco expõe (Itaú só devolve 12 meses)', async () => {
    const c = ctx('real');
    // pedido de 24 meses, mas a Pluggy só tem transações a partir de 2025-10-15
    for (const id of ['velha1', 'velha2']) c.repo.banco.set(id, linhaBancoFake(id, '2025-03-01'));
    for (const id of ['r1', 'r2', 'r3', 'r4', 'r5', 'r6', 'r7', 'r8', 'r9', 'r10']) c.repo.banco.set(id, linhaBancoFake(id, '2026-01-10'));
    c.pluggy.txs.set('acc-1', ['r1', 'r2', 'r3', 'r4', 'r5', 'r6', 'r7', 'r8', 'r9', 'r10'].map((id) => txFake(id, '2026-01-10'))
      .concat([txFake('mais-antiga', '2025-10-15')]));
    await TAREFAS.transacoes(c, { desde: '2024-10-09' });
    expect(c.repo.aplicado[0].remover).toEqual([]);
  });

  it('dry-run: não grava nada além da execução', async () => {
    const c = cenario('dry-run');
    await TAREFAS.transacoes(c, {});
    expect(c.repo.chamadas).toEqual([]);
    expect(c.repo.execucoes[0].modo).toBe('dry-run');
  });

  it('janela padrão é 60 dias antes de hoje em São Paulo', async () => {
    const c = cenario('dry-run');
    const ex = await TAREFAS.transacoes(c, {});
    expect(ex.contagens.desde).toBe('2026-08-10');
  });

  it('regras do painel relidas a cada conta: uma regra salva no meio da execução já vale para a conta seguinte', async () => {
    const c = ctx('real');
    c.repo.contas = [contaFake(), contaFake({ account_id: 'acc-2', forma: 'Débito' })];
    c.pluggy.txs.set('acc-1', [txFake('a', '2026-09-20')]);
    c.pluggy.txs.set('acc-2', [txFake('b', '2026-09-20', { accountId: 'acc-2' })]);
    const aplicar = c.repo.aplicarConta.bind(c.repo);
    const vistas: string[] = [];
    c.repo.aplicarConta = async (l: any, r: any) => {
      vistas.push(...l.map((x: any) => x.categoria));
      c.repo.regras = [{ id: 1, tipo: 'lancamento', chave: 'b', categoria: 'Gifts' }]; // salva no painel durante a execução
      return aplicar(l, r);
    };
    await TAREFAS.transacoes(c, {});
    expect(c.repo.regrasLidas).toBe(2);
    expect(vistas[1]).toBe('Gifts');
  });

  it('falha numa conta não derruba a outra', async () => {
    const c = ctx('real');
    c.repo.contas = [contaFake(), contaFake({ account_id: 'acc-2', forma: 'Débito' })];
    c.pluggy.txs.set('acc-1', new Error('Pluggy HTTP 500'));
    c.pluggy.txs.set('acc-2', [txFake('z', '2026-09-20', { accountId: 'acc-2' })]);
    const ex = await TAREFAS.transacoes(c, {});
    expect(ex.ok).toBe(false);
    expect(ex.contagens.falhas).toEqual(['Nubank/Matheus/Crédito: Pluggy HTTP 500']);
    expect(c.repo.aplicado).toHaveLength(1);
  });

  it('conta sem item_id é resolvida pela Pluggy; em sombra o item é gravado em pluggy_contas', async () => {
    const c = ctx('sombra');
    c.repo.contas = [contaFake({ item_id: null })];
    await TAREFAS.transacoes(c, {});
    expect(c.repo.chamadas[0]).toBe('definirItem acc-1 item-1');
  });
});

describe('faturas, saldos, investimentos', () => {
  it('real grava; sombra só conta', async () => {
    const real = ctx('real');
    real.repo.contas = [contaFake({ coleta_saldo: true, coleta_investimentos: true })];
    await TAREFAS.faturas(real, {});
    await TAREFAS.saldos(real, {});
    await TAREFAS.investimentos(real, {});
    expect(real.repo.chamadas).toEqual(['upsertFatura', 'upsertFaturasHistorico', 'upsertSaldo', 'upsertInvestimento']);

    const sombra = ctx('sombra');
    sombra.repo.contas = real.repo.contas;
    await TAREFAS.faturas(sombra, {});
    await TAREFAS.saldos(sombra, {});
    await TAREFAS.investimentos(sombra, {});
    expect(sombra.repo.chamadas).toEqual([]);
    expect(sombra.repo.execucoes.map((e) => e.ok)).toEqual([true, true, true]);
  });
});

describe('itens', () => {
  it('real atualiza pluggy_itens e o selo; sombra só pluggy_itens', async () => {
    const real = ctx('real');
    await TAREFAS.itens(real, {});
    expect(real.repo.chamadas).toEqual(['upsertItem item-1', 'registrarSync Nubank Matheus']);
    const sombra = ctx('sombra');
    await TAREFAS.itens(sombra, {});
    expect(sombra.repo.chamadas).toEqual(['upsertItem item-1']);
  });

  it('descobre conta nova de item conhecido', async () => {
    const c = ctx('sombra');
    c.pluggy.contasPorItem.set('item-1', [
      { id: 'acc-1', itemId: 'item-1', type: 'CREDIT' },
      { id: 'acc-nova', itemId: 'item-1', type: 'BANK' },
    ]);
    const ex = await TAREFAS.itens(c, {});
    expect(c.repo.chamadas).toContain('inserirConta acc-nova Débito');
    expect(ex.contagens.contasNovas).toEqual(['Nubank/Matheus/Débito']);
  });

  it('conta já registrada, mesmo desligada, não é redescoberta', async () => {
    const c = ctx('sombra');
    c.repo.desligadas = ['acc-poupanca'];
    c.pluggy.contasPorItem.set('item-1', [{ id: 'acc-poupanca', itemId: 'item-1', type: 'BANK' }]);
    const ex = await TAREFAS.itens(c, {});
    expect(c.repo.chamadas.filter((x) => x.startsWith('inserirConta'))).toEqual([]);
    expect(ex.contagens.contasNovas).toBeUndefined();
  });
});

// 14/11: o Inter voltou numa segunda conta da Pluggy; o item dele não tem conta ativa até ser ligado
describe('itens extras (segunda conta da Pluggy)', () => {
  it('descobre as contas do item extra com o banco e a pessoa configurados, mesmo sem conta ativa nele', async () => {
    const c = ctx('real');
    c.itensExtras = [{ itemId: 'item-x', banco: 'Inter', responsavel: 'Matheus' }];
    c.pluggy.contasPorItem.set('item-x', [{ id: 'x-cc', itemId: 'item-x', type: 'BANK' }, { id: 'x-pp', itemId: 'item-x', type: 'BANK' }]);
    const ex = await TAREFAS.itens(c, {});
    expect(c.repo.chamadas).toContain('upsertItem item-x');
    expect(c.repo.chamadas).toContain('registrarSync Inter Matheus');
    expect(c.repo.chamadas.filter((x) => x.startsWith('inserirConta'))).toEqual(['inserirConta x-cc Débito', 'inserirConta x-pp Débito']);
    expect(ex.contagens.contasNovas).toEqual(['Inter/Matheus/Débito', 'Inter/Matheus/Débito']);
  });

  it('item extra que já tem conta ativa não é visitado duas vezes', async () => {
    const c = ctx('real');
    c.repo.contas = [contaFake({ account_id: 'x-cc', item_id: 'item-x', banco: 'Inter', forma: 'Débito' })];
    c.itensExtras = [{ itemId: 'item-x', banco: 'Inter', responsavel: 'Matheus' }];
    await TAREFAS.itens(c, {});
    expect(c.repo.chamadas.filter((x) => x === 'upsertItem item-x')).toHaveLength(1);
  });
});

describe('PluggyRoteado', () => {
  class Marcada extends PluggyFake {
    constructor(public readonly nome: string, public log: string[]) { super(); }
    override async conta(id: string) { this.log.push(`${this.nome}.conta ${id}`); return super.conta(id); }
    override async transacoes(id: string) { this.log.push(`${this.nome}.transacoes ${id}`); return []; }
    override async investimentos(item: string) { this.log.push(`${this.nome}.investimentos ${item}`); return []; }
    override async movimentosInvestimento(item: string, id: string) { this.log.push(`${this.nome}.movimentos ${item} ${id}`); return []; }
  }
  it('conta e item do Inter vão para a segunda chave; o resto, para a principal; o item da conta é lido uma vez', async () => {
    const log: string[] = [];
    let leituras = 0;
    const r = new PluggyRoteado(new Marcada('principal', log), [{ itemId: 'item-x', banco: 'Inter', responsavel: 'Matheus', api: new Marcada('inter', log) }],
      async (acc) => { leituras++; return acc === 'x-cc' ? 'item-x' : acc === 'nu' ? 'item-1' : null; });
    await r.transacoes('x-cc', '2026-11-01');
    await r.conta('x-cc');
    await r.conta('nu');
    await r.conta('sem-item');
    await r.investimentos('item-x');
    await r.investimentos('item-1');
    await r.movimentosInvestimento('item-x', 'inv-1');
    expect(log).toEqual([
      'inter.transacoes x-cc', 'inter.conta x-cc', 'principal.conta nu', 'principal.conta sem-item',
      'inter.investimentos item-x', 'principal.investimentos item-1', 'inter.movimentos item-x inv-1',
    ]);
    expect(leituras).toBe(3);
  });
});

// W3 (23/10): a reconciliação abortada era só uma contagem — a rodada ficava ok e ninguém era avisado
describe('W3: reconciliação abortada vira falha', () => {
  it('a conta que abortou entra nas falhas da rodada, com quantas e de quantas', async () => {
    const c = ctx('real');
    for (const id of ['k1', 'k2', 'k3', 'k4', 'k5']) c.repo.banco.set(id, linhaBancoFake(id));
    c.pluggy.txs.set('acc-1', [txFake('novo')]);
    const ex = await TAREFAS.transacoes(c, {});
    expect(ex.ok).toBe(false);
    expect(ex.contagens.falhas).toEqual(['Nubank/Matheus/Crédito: conferência abortada (acima_do_limite): sumiriam 5 de 5 lançamentos']);
  });
});
