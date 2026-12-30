import { readFileSync } from 'node:fs';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// Roda só com TEST_DATABASE_URL (Postgres descartável). Ver README, seção do worker.
const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)('getProjecaoBase com hoje no passado (integração)', () => {
  let pool: Pool;
  let queries: typeof import('../../src/lib/queries');

  beforeAll(async () => {
    const u = new URL(url!);
    // o painel lê a conexão das variáveis de ambiente na importação
    Object.assign(process.env, {
      DB_HOST: u.hostname, DB_PORT: u.port, DB_NAME: u.pathname.slice(1),
      DB_USER: u.username, DB_PASSWORD: u.password, DB_WRITER_USER: u.username, DB_WRITER_PASSWORD: u.password,
    });
    pool = new Pool({ connectionString: url });
    await pool.query(readFileSync('test/integracao/base.sql', 'utf8'));
    await pool.query(readFileSync('db/migrations/001_c1_ingestao.sql', 'utf8'));
    await pool.query(readFileSync('db/migrations/006_categorias_painel.sql', 'utf8'));
    await pool.query(readFileSync('db/migrations/007_trilha_ajustes.sql', 'utf8'));
    await pool.query(readFileSync('db/migrations/019_dividas_externas.sql', 'utf8'));
    await pool.query(readFileSync('db/migrations/020_plano.sql', 'utf8'));
    await pool.query(readFileSync('db/migrations/013_previsto_foto.sql', 'utf8'));
    queries = await import('../../src/lib/queries');
  });
  afterAll(async () => {
    await pool?.end();
    const db = await import('../../src/lib/db');
    await db.pool.end();
  });

  it('não enxerga lançamento posterior a hoje como já gasto nem como agendado no mês', async () => {
    // criado_em = quando a linha passou a existir no banco (é isso que diz se era "conhecida" em hoje)
    await pool.query(`INSERT INTO financas_lancamentos (id_transacao, data_lancamento, valor, descricao, categoria, forma_pagamento, banco, responsavel, classe, tipo_movimento, criado_em)
      VALUES ('jul', '2026-07-10', 100, 'mercado', 'Groceries', 'Débito', 'Nubank', 'Matheus', 'despesa', 'Saída', '2026-07-11'),
             ('set', '2026-09-10', 999, 'mercado', 'Groceries', 'Débito', 'Nubank', 'Matheus', 'despesa', 'Saída', '2026-09-11'),
             ('ago-agendado', '2026-08-20', 50, 'boleto', 'Groceries', 'Débito', 'Nubank', 'Matheus', 'despesa', 'Saída', '2026-08-05'),
             ('ago-depois', '2026-08-25', 70, 'mercado', 'Groceries', 'Débito', 'Nubank', 'Matheus', 'despesa', 'Saída', '2026-08-26')`);
    const base = await queries.getProjecaoBase('casal', '2026-08-15');
    // em 15/08: o de 20/08 já estava agendado (gravado em 05/08); o de 25/08 e o de setembro ainda não existiam
    expect(base.mesCorrente.variavelJaGasto).toBe(0);
    expect(base.mesCorrente.agendadoRestante).toBe(50);
    const cedo = await queries.getProjecaoBase('casal', '2026-07-31');
    expect(cedo.mesCorrente.variavelJaGasto).toBe(100);
  });

  it('crédito por vencimento: fatura_id exato; fatura_prevista + deslocamento aprendido da conta; senão mês seguinte', async () => {
    // conta "neon": fatura_prevista é o mês ANTERIOR ao vencimento (aprende +1 pelo lançamento ligado à fatura)
    await pool.query(`INSERT INTO financas_faturas_historico (id, account_id, vencimento, total) VALUES ('fat-ago', 'neon', '2026-08-05', 300)`);
    await pool.query(`INSERT INTO financas_lancamentos (id_transacao, data_lancamento, valor, descricao, forma_pagamento, banco, responsavel, classe, tipo_movimento, criado_em, account_id, fatura_id, fatura_prevista)
      VALUES ('c1', '2026-07-10', 100, 'loja', 'Crédito', 'Neon', 'Ariane', 'despesa', 'Saída', '2026-07-10', 'neon', 'fat-ago', '2026-07'),
             ('c2', '2026-08-10', 40, 'loja', 'Crédito', 'Neon', 'Ariane', 'despesa', 'Saída', '2026-08-10', 'neon', NULL, '2026-08'),
             ('c3', '2026-08-12', 25, 'loja', 'Crédito', 'Nubank', 'Ariane', 'despesa', 'Saída', '2026-08-12', 'nu', NULL, NULL),
             ('c-pg', '2026-08-05', 300, 'Pagamento recebido', 'Crédito', 'Neon', 'Ariane', 'pagamento_fatura', 'Entrada', '2026-08-05', 'neon', NULL, NULL)`);
    const base = await queries.getProjecaoBase('casal', '2026-08-15');
    expect(base.creditoPorVencimento['2026-08']).toBe(100);  // pelo fatura_id
    expect(base.creditoPorVencimento['2026-09']).toBe(65);   // 40 (prevista ago + 1) + 25 (sem nada: mês seguinte)
    expect(base.faturaReal).toEqual({ '2026-08': 300 });
  });

  it('N9: estorno de compra e desconto de antecipação abatem a fatura do vencimento; sem fatura no histórico, crédito de parcelamento não', async () => {
    // medido contra financas_faturas_historico (18/10): fatura real = compras − estorno de compra;
    // jul e ago/26 do Matheus fecharam iguais ao previsto mesmo com "Crédito de parcelamento" no ciclo
    await pool.query(`INSERT INTO financas_lancamentos (id_transacao, data_lancamento, valor, descricao, forma_pagamento, banco, responsavel, classe, tipo_movimento, criado_em, account_id, fatura_prevista)
      VALUES ('n9-c', '2041-03-03', 200, 'loja', 'Crédito', 'Nubank', 'Ariane', 'despesa', 'Saída', '2041-03-03', 'n9', '2041-04'),
             ('n9-e', '2041-03-05', 20, 'Estorno de compra', 'Crédito', 'Nubank', 'Ariane', 'estorno', 'Entrada', '2041-03-05', 'n9', '2041-04'),
             ('n9-q', '2041-03-06', 30, 'Crédito de "LOJA X"', 'Crédito', 'Nubank', 'Ariane', 'estorno', 'Entrada', '2041-03-06', 'n9', '2041-04'),
             ('n9-d', '2041-03-07', 10, 'Desconto de antecipação', 'Crédito', 'Nubank', 'Ariane', 'estorno', 'Entrada', '2041-03-07', 'n9', '2041-04'),
             ('n9-p', '2041-03-08', 500, 'Crédito de parcelamento', 'Crédito', 'Nubank', 'Ariane', 'estorno', 'Entrada', '2041-03-08', 'n9', '2041-04'),
             ('n9-x', '2041-03-09', 999, 'CRED RENEG DIVIDA', 'Crédito', 'Bradesco', 'Matheus', 'estorno', 'Entrada', '2041-03-09', 'n9b', '2041-04')`);
    const base = await queries.getProjecaoBase('casal', '2041-03-20');
    expect(base.creditoPorVencimento['2041-04']).toBeCloseTo(140, 2);
  });

  it('auditoria 11/11: em cartão com fatura no histórico, a prevista = saldo não pago da anterior + compras − todos os créditos', async () => {
    // fatura de março (900) paga em parte (400): 500 de saldo; no ciclo de abril o banco encerra um plano antigo —
    // as parcelas antecipadas vêm como compra e o "Crédito de parcelamento" as anula junto com o saldo
    await pool.query(`INSERT INTO financas_faturas_historico (id, account_id, vencimento, total) VALUES ('a11-mar', 'a11', '2043-03-06', 900)`);
    await pool.query(`INSERT INTO financas_lancamentos (id_transacao, data_lancamento, valor, descricao, forma_pagamento, banco, responsavel, classe, tipo_movimento, criado_em, account_id, fatura_prevista)
      VALUES ('a11-pg', '2043-03-05', 400, 'Pagamento recebido', 'Crédito', 'Nubank', 'Ariane', 'pagamento_fatura', 'Entrada', '2043-03-05', 'a11', '2043-04'),
             ('a11-c', '2043-03-10', 2100, 'Renegociação de pendências', 'Crédito', 'Nubank', 'Ariane', 'despesa', 'Saída', '2043-03-10', 'a11', '2043-04'),
             ('a11-d', '2043-03-10', 60, 'Desconto de antecipação', 'Crédito', 'Nubank', 'Ariane', 'estorno', 'Entrada', '2043-03-10', 'a11', '2043-04'),
             ('a11-p', '2043-03-10', 2400, 'Crédito de parcelamento', 'Crédito', 'Nubank', 'Ariane', 'estorno', 'Entrada', '2043-03-10', 'a11', '2043-04')`);
    const base = await queries.getProjecaoBase('casal', '2043-03-20');
    expect(base.creditoPorVencimento['2043-04']).toBeCloseTo(140, 2); // 500 + 2100 − 60 − 2400
    // antes de a fatura de março vencer, o saldo ainda não conta (ela pode ser paga inteira)
    const antes = await queries.getProjecaoBase('casal', '2043-03-05');
    expect(antes.creditoPorVencimento['2043-04'] ?? 0).toBe(0);
    expect((await queries.getProjecaoBase('Matheus', '2043-03-20')).creditoPorVencimento['2043-04'] ?? 0).toBe(0);
  });

  it('auditoria 11/11: renegociação que encerra um plano antigo — a parcela que sobrou na Pluggy sai do mês seguinte e da trilha', async () => {
    // fatura de março (900) paga em parte (400); em 10/03 o banco junta os 500 com as 2 parcelas que faltavam do plano
    // de 3 × 200 num plano novo de 6 × 210: crédito de 895 + desconto de 5
    await pool.query(`INSERT INTO financas_faturas_historico (id, account_id, vencimento, total) VALUES ('rn-mar', 'rn', '2053-03-06', 900)`);
    const linha = (id: string, data: string, valor: number, desc: string, classe: string, mov: string, criado: string, fp: string, n: number | null, t: number | null) =>
      `('${id}', '${data}', ${valor}, '${desc}', 'Loans and financing', 'Crédito', 'Nubank', 'Ariane', '${classe}', '${mov}', '${criado}', 'rn', '${fp}', ${n ?? 'NULL'}, ${t ?? 'NULL'})`;
    const reneg = 'Renegociação de pendências';
    await pool.query(`INSERT INTO financas_lancamentos (id_transacao, data_lancamento, valor, descricao, categoria, forma_pagamento, banco, responsavel, classe, tipo_movimento, criado_em, account_id, fatura_prevista, parcela_numero, parcela_total) VALUES ${[
      linha('rn-pg', '2053-03-05', 400, 'Pagamento recebido', 'pagamento_fatura', 'Entrada', '2053-03-05', '2053-04', null, null),
      linha('rn-v1', '2053-02-12', 200, reneg, 'despesa', 'Saída', '2053-02-12', '2053-03', 1, 3),
      linha('rn-v2', '2053-03-12', 200, reneg, 'despesa', 'Saída', '2053-02-12', '2053-04', 2, 3),
      linha('rn-v3', '2053-04-12', 200, reneg, 'despesa', 'Saída', '2053-02-12', '2053-05', 3, 3),
      linha('rn-cr', '2053-03-10', 895, 'Crédito de parcelamento', 'estorno', 'Entrada', '2053-03-10', '2053-04', null, null),
      linha('rn-ds', '2053-03-10', 5, 'Desconto (NuFinanceira)', 'estorno', 'Entrada', '2053-03-10', '2053-04', null, null),
      ...[1, 2, 3, 4, 5, 6].map((n) => linha(`rn-n${n}`, n === 1 ? '2053-03-10' : `2053-0${n + 2}-10`, 210, reneg, 'despesa', 'Saída', '2053-03-10', `2053-0${n + 3}`, n, 6)),
    ].join(',')}`);
    const base = await queries.getProjecaoBase('casal', '2053-03-20');
    // abril: 500 de saldo + parcela 2 e 3 do plano velho (400) + 1ª do novo (210) − desconto 5 − crédito 895
    expect(base.creditoPorVencimento['2053-04']).toBeCloseTo(210, 2);
    // maio: só a 2ª do plano novo — a parcela 3 do plano velho não vai ser cobrada lá
    expect(base.creditoPorVencimento['2053-05']).toBeCloseTo(210, 2);
    expect(base.renegociacoes).toHaveLength(1);
    const t = await queries.getTrilhaDados('2053-03-20');
    const dividas = t.dividas.filter((d) => d.nome.startsWith('renegocia'));
    expect(dividas.map((d) => d.plano)).toEqual([6]);
    expect(dividas[0].refin).toEqual({ data: '2053-03-10', refinanciado: 900, total: 1260, custo: 360 });
    // a pessoa que não tem o cartão não vê nada disso
    expect((await queries.getProjecaoBase('Matheus', '2053-03-20')).renegociacoes).toEqual([]);
  });

  it('auditoria 11/11: os extras de sempre ficam fora da receita prevista e vêm à parte, pela mediana', async () => {
    const mesesBase = ['2054-01', '2054-02', '2054-03', '2054-04', '2054-05', '2054-06'];
    const linhas = mesesBase.flatMap((m, k) => [
      `('ex-s${k}', '${m}-05', 5000, 'SALARIO EMPRESA X', 'Salary', 'Débito', 'Itaú', 'Matheus', 'receita', 'Entrada', '${m}-05')`,
      ...(k % 2 ? [`('ex-p${k}', '${m}-20', ${400 + k * 100}, 'PIX RECEBIDO PESSOA ${'ABCDEF'[k]}', 'Transfers', 'Débito', 'Itaú', 'Matheus', 'receita', 'Entrada', '${m}-20')`] : []),
    ]);
    await pool.query(`INSERT INTO financas_lancamentos (id_transacao, data_lancamento, valor, descricao, categoria, forma_pagamento, banco, responsavel, classe, tipo_movimento, criado_em) VALUES ${linhas.join(',')}`);
    const b = await queries.getProjecaoBase('casal', '2054-07-10');
    expect(b.fontesReceita.reduce((s, f) => s + f.valor, 0)).toBe(5000);
    // cada PIX vem de uma pessoa diferente (o mesmo pagador em 2+ meses viraria fonte recorrente)
    // extras por mês: 0, 500, 0, 700, 0, 900 → mediana (0 + 500) / 2
    expect(b.receitaExtraMediana).toBe(250);
  });

  it('auditoria 11/11: parcelas de compra — média dos meses-base (sem dívida, mês vazio = 0) e o já lançado por vencimento', async () => {
    const l = (id: string, data: string, valor: number, desc: string, cat: string, criado: string, fp: string | null, n: number, t: number) =>
      `('${id}', '${data}', ${valor}, '${desc}', '${cat}', 'Crédito', 'Nubank', 'Ariane', 'despesa', 'Saída', '${criado}', 'pf', ${fp ? `'${fp}'` : 'NULL'}, ${n}, ${t})`;
    await pool.query(`INSERT INTO financas_lancamentos (id_transacao, data_lancamento, valor, descricao, categoria, forma_pagamento, banco, responsavel, classe, tipo_movimento, criado_em, account_id, fatura_prevista, parcela_numero, parcela_total) VALUES ${[
      l('pf-abr', '2055-04-10', 300, 'LOJA A', 'Shopping', '2055-04-10', null, 2, 3),
      l('pf-mai', '2055-05-10', 300, 'LOJA A', 'Shopping', '2055-05-10', null, 3, 3),
      // dívida antiga parcelada não é compra: fica fora da média
      l('pf-div', '2055-05-12', 500, 'Renegociação de pendências', 'Loans and financing', '2055-05-12', null, 1, 4),
      // parcela já lançada para agosto, conhecida desde junho
      l('pf-ago', '2055-07-20', 90, 'LOJA B', 'Shopping', '2055-06-01', '2055-08', 2, 2),
    ].join(',')}`);
    const b = await queries.getProjecaoBase('casal', '2055-07-10');
    expect(b.parcelasCompraMedia).toBe(200); // (300 + 300 + 0) / 3 meses-base
    expect(b.parcelasCompraPorVencimento?.['2055-08']).toBe(90);
  });

  it('13/11: dívidas fora do banco — cadastro, quitar, apagar, e a fase "nome limpo" da trilha', async () => {
    // sem nenhum registro: nada informado (não saber não é estar limpo)
    expect(await queries.getDividasExternas()).toEqual({ informado: false, abertas: [] });
    expect((await queries.getTrilhaDados('2056-03-20')).externas).toEqual({ informado: false, abertas: [] });
    const a = await queries.criarDividaExterna({ credor: 'Banco X', responsavel: 'Matheus', valor: 900, negativada: true, observacao: null });
    const b = await queries.criarDividaExterna({ credor: 'Loja Y', responsavel: 'Ariane', valor: 300, negativada: false, observacao: 'acordo' });
    const lista = await queries.getDividasExternas();
    expect(lista.informado).toBe(true);
    expect(lista.abertas.map((x) => [x.credor, x.valor, x.negativada, x.origem])).toEqual([['Banco X', 900, true, 'manual'], ['Loja Y', 300, false, 'manual']]);
    expect(lista.abertas[0].referencia).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect((await queries.getTrilhaDados('2056-03-20')).externas?.abertas).toEqual([
      { credor: 'Banco X', responsavel: 'Matheus', valor: 900, negativada: true }, { credor: 'Loja Y', responsavel: 'Ariane', valor: 300, negativada: false },
    ]);
    // quitada sai das abertas, mas continua "informado"; reabrir volta; apagar some
    expect(await queries.quitarDividaExterna(a, true)).toBe(true);
    expect((await queries.getDividasExternas()).abertas.map((x) => x.credor)).toEqual(['Loja Y']);
    expect(await queries.quitarDividaExterna(a, false)).toBe(true);
    expect(await queries.apagarDividaExterna(b)).toBe(true);
    expect(await queries.apagarDividaExterna(b)).toBe(false);
    expect(await queries.quitarDividaExterna(999999, true)).toBe(false);
    expect((await queries.getDividasExternas()).abertas.map((x) => x.credor)).toEqual(['Banco X']);
    await pool.query('DELETE FROM financas_dividas_externas');
  });

  it('13/11: o plano — criar (início no mês seguinte, bases pela média de 3 meses), o mês do plano, a meta do mês e a conta', async () => {
    const l = (id: string, data: string, valor: number, cat: string, forma: string) =>
      `('${id}', '${data}', ${valor}, 'COMPRA ${id}', '${cat}', '${forma}', 'X', 'Ariane', 'despesa', 'Saída', '${data}')`;
    await pool.query(`INSERT INTO financas_lancamentos (id_transacao, data_lancamento, valor, descricao, categoria, forma_pagamento, banco, responsavel, classe, tipo_movimento, criado_em) VALUES ${[
      l('pl-m1', '2057-01-10', 1200, 'Groceries', 'Débito'), l('pl-m2', '2057-02-10', 1500, 'Groceries', 'Débito'), l('pl-m3', '2057-03-10', 1200, 'Groceries', 'Débito'),
      l('pl-c1', '2057-01-12', 600, 'Shopping', 'Crédito'), l('pl-c2', '2057-02-12', 600, 'Shopping', 'Crédito'), l('pl-c3', '2057-03-12', 600, 'Shopping', 'Crédito'),
      l('pl-s1', '2057-01-15', 300, 'Healthcare', 'Débito'), l('pl-s2', '2057-02-15', 300, 'Healthcare', 'Débito'), l('pl-s3', '2057-03-15', 300, 'Healthcare', 'Débito'),
      // casa e dívida antiga não são dia a dia: ficam fora das médias
      l('pl-h1', '2057-02-05', 2000, 'Housing', 'Débito'), l('pl-d1', '2057-02-06', 500, 'Loans and financing', 'Crédito'),
      l('pl-m5', '2057-05-05', 250, 'Groceries', 'Crédito'),
    ].join(',')}`);
    expect(await queries.getPlano()).toBeNull();
    expect(await queries.getPlanoDoMes('2057-04-10')).toBeNull();
    const ref = await queries.getReferenciaDoPlano('2057-04-10');
    expect(ref.media).toMatchObject({ Mercado: 1300, Compras: 600, Saúde: 300 });
    expect(ref.menor.Mercado).toBe(1200);
    expect(ref.media.Casa).toBeUndefined();

    const tetos = { Mercado: 1000, Compras: 600, 'Lazer e digital': 400, 'Comer fora': 500 };
    const p = await queries.salvarPlano({ tetos, degraus: 3 }, { hoje: '2057-04-10' });
    expect(p).toEqual({ inicio: '2057-05', degraus: 3, tetos: {
      Mercado: { teto: 1000, base: 1300 }, Compras: { teto: 600, base: 600 }, 'Lazer e digital': { teto: 400, base: 0 }, 'Comer fora': { teto: 500, base: 0 },
    } });
    expect(await queries.getPlano()).toEqual(p);
    // em abril o plano ainda não começou: a meta do mês segue a regra antiga
    expect(await queries.getPlanoDoMes('2057-04-10')).toBeNull();
    expect((await queries.getMetaMes('2057-04-10')).peloPlano).toBe(false);

    // maio, 1º degrau do mercado (1300 → 1200); saúde pela média de fev–abr (300, 300, 0)
    const maio = (await queries.getPlanoDoMes('2057-05-10'))!;
    expect(maio.grupos.map((g) => [g.grupo, g.meta, g.gasto])).toEqual([['Mercado', 1200, 250], ['Compras', 600, 0], ['Lazer e digital', 400, 0], ['Comer fora', 500, 0]]);
    expect(maio.semTeto).toBe(200);
    expect(maio.diaADia).toBe(2900);
    const meta = await queries.getMetaMes('2057-05-10');
    expect(meta.peloPlano).toBe(true);
    expect(meta.estado?.meta).toBe(2900);
    expect(meta.orcamento.map((o) => [o.item, o.teto, o.gasto])).toEqual([['Mercado', 1200, 250], ['Compras', 600, 0], ['Lazer e digital', 400, 0], ['Comer fora', 500, 0]]);

    // mudar um teto mantém o início e a base (os degraus não recomeçam); recomeçar refaz os dois
    const editado = await queries.salvarPlano({ tetos: { ...tetos, Mercado: 900 }, degraus: 2 }, { hoje: '2057-05-10' });
    expect(editado).toMatchObject({ inicio: '2057-05', degraus: 2, tetos: { Mercado: { teto: 900, base: 1300 } } });
    const refeito = await queries.salvarPlano({ tetos, degraus: 3 }, { hoje: '2057-05-10', recomecar: true });
    expect(refeito.inicio).toBe('2057-06');
    expect(refeito.tetos.Mercado.base).toBe(900); // fev 1500, mar 1200, abr 0

    const conta = (await queries.getContaDoPlano('2057-05-10'))!;
    expect(conta.plano.inicio).toBe('2057-06');
    expect(conta.conta.meses[0].mes).toBe('2057-06');
    expect(conta.entrada.semTeto).toBe(200);
    expect(conta.conta.meses[0].diaADia).toBe(conta.conta.meses[0].sobra * -1 + conta.entrada.piso - conta.entrada.casa - conta.entrada.travados - conta.conta.meses[0].parcelas);

    expect(await queries.apagarPlano()).toBe(true);
    expect(await queries.apagarPlano()).toBe(false);
    expect(await queries.getPlano()).toBeNull();
  });

  it('auditoria 11/11: média da casa conta como zero o mês-base sem a conta (gás de um mês em três)', async () => {
    await pool.query(`INSERT INTO financas_lancamentos (id_transacao, data_lancamento, valor, descricao, categoria, forma_pagamento, banco, responsavel, classe, tipo_movimento, criado_em) VALUES
      ('gas-1', '2051-03-10', 120, 'ULTRAGAZ', 'Gas', 'Débito', 'X', 'Ariane', 'despesa', 'Saída', '2051-03-10')`);
    const b = await queries.getProjecaoBase('casal', '2051-05-10');
    expect(b.despesaCasaPorCategoria.Gas).toBe(40);
  });

  it('N6/L3: cartão com compras faltando (Neon) põe na próxima fatura o limite usado que nenhuma compra explica', async () => {
    // 4 faturas fechadas; em 2 delas o total passou das compras gravadas → cartão incompleto
    await pool.query(`INSERT INTO financas_faturas_historico (id, account_id, vencimento, total) VALUES
      ('n6-1', 'n6', '2042-06-05', 100), ('n6-2', 'n6', '2042-07-05', 300), ('n6-3', 'n6', '2042-08-05', 250), ('n6-4', 'n6', '2042-09-05', 80),
      ('n6c-1', 'n6c', '2042-08-10', 50), ('n6c-2', 'n6c', '2042-09-10', 60)`);
    await pool.query(`INSERT INTO financas_faturas (id_conta, banco, responsavel, limite_total, limite_disponivel, valor_fatura_atual)
      VALUES ('n6', 'Neon', 'Ariane', 500, 100, 400), ('n6c', 'Nubank', 'Ariane', 500, 400, 100)`);
    await pool.query(`INSERT INTO financas_lancamentos (id_transacao, data_lancamento, valor, descricao, forma_pagamento, banco, responsavel, classe, tipo_movimento, criado_em, account_id, fatura_id)
      VALUES ('n6-a', '2042-05-10', 100, 'loja', 'Crédito', 'Neon', 'Ariane', 'despesa', 'Saída', '2042-05-10', 'n6', 'n6-1'),
             ('n6-b', '2042-06-10', 90, 'loja', 'Crédito', 'Neon', 'Ariane', 'despesa', 'Saída', '2042-06-10', 'n6', 'n6-2'),
             ('n6-c', '2042-07-10', 80, 'loja', 'Crédito', 'Neon', 'Ariane', 'despesa', 'Saída', '2042-07-10', 'n6', 'n6-3'),
             ('n6-d', '2042-08-10', 80, 'loja', 'Crédito', 'Neon', 'Ariane', 'despesa', 'Saída', '2042-08-10', 'n6', 'n6-4'),
             ('n6c-a', '2042-07-15', 50, 'loja', 'Crédito', 'Nubank', 'Ariane', 'despesa', 'Saída', '2042-07-15', 'n6c', 'n6c-1'),
             ('n6c-b', '2042-08-15', 60, 'loja', 'Crédito', 'Nubank', 'Ariane', 'despesa', 'Saída', '2042-08-15', 'n6c', 'n6c-2'),
             ('n6c-c', '2042-09-15', 30, 'loja', 'Crédito', 'Nubank', 'Ariane', 'despesa', 'Saída', '2042-09-15', 'n6c', NULL),
             ('n6c-pg', '2042-09-10', 60, 'Pagamento recebido', 'Crédito', 'Nubank', 'Ariane', 'pagamento_fatura', 'Entrada', '2042-09-10', 'n6c', NULL)`);
    const base = await queries.getProjecaoBase('casal', '2042-09-20');
    // Neon: usado 400, nenhuma compra a vencer conhecida → 400 na fatura de out; Nubank (completo): só a compra de 30.
    // Auditoria 11/11: a última fatura do Neon (80) não tem pagamento — o saldo não pago já está dentro do limite
    // usado, não soma por cima (80 de saldo + 320 que nada explica = 400)
    expect(base.creditoPorVencimento['2042-10']).toBeCloseTo(430, 2);
    const ari = await queries.getProjecaoBase('Matheus', '2042-09-20');
    expect(ari.creditoPorVencimento['2042-10'] ?? 0).toBe(0);
  });

  it('receita sem documento agrupa pela descrição sem dígitos e com espaços normalizados', async () => {
    await pool.query(`INSERT INTO financas_lancamentos (id_transacao, data_lancamento, valor, descricao, forma_pagamento, banco, responsavel, classe, tipo_movimento, criado_em)
      VALUES ('r1', '2026-05-05', 3000, 'PIX RECEBIDO  SILVA 0501', 'Débito', 'Itaú', 'Matheus', 'receita', 'Entrada', '2026-05-05'),
             ('r2', '2026-06-05', 3000, 'PIX RECEBIDO SILVA 0602', 'Débito', 'Itaú', 'Matheus', 'receita', 'Entrada', '2026-06-05')`);
    const base = await queries.getProjecaoBase('casal', '2026-07-01');
    expect(base.fontesReceita.map((f) => [f.nome, f.valor])).toEqual([['pix recebido silva', 3000]]);
  });

  it('fechamento da linha do mês (home) = fechaCom da previsão', async () => {
    const { serieDoMes } = await import('../../src/lib/linhaDoMes');
    const hoje = '2026-08-15';
    const b = await queries.getProjecaoBase('casal', hoje);
    const m0 = queries.computeProjecao(b, 1, hoje)[0];
    const r = queries.computeRitmo(b, m0, hoje);
    const entra = b.mesCorrente.receitasAReceber.reduce((s, x) => s + x.valor, 0);
    const s = serieDoMes({ mes: '2026-08', hoje, saldoHoje: b.saldoContasAtual, movimentos: {},
      receitas: b.mesCorrente.receitasAReceber.map((x) => ({ dia: x.diaTipico, valor: x.valor })),
      aindaSai: b.saldoContasAtual + entra - r.fechaCom });
    expect(s.fechamento).toBeCloseTo(r.fechaCom, 2);
  });

  it('conta travada no débito fica fora do ritmo (fixoJaGasto) e o perfil mede o que sai depois de hoje', async () => {
    await pool.query(`INSERT INTO financas_lancamentos (id_transacao, data_lancamento, valor, descricao, categoria, forma_pagamento, banco, responsavel, classe, tipo_movimento, criado_em)
      VALUES ('p-ini', '2026-10-03', 300, 'mercado', 'Groceries', 'Débito', 'Nubank', 'Ariane', 'despesa', 'Saída', '2026-10-03'),
             ('p-fim', '2026-10-25', 100, 'mercado', 'Groceries', 'Débito', 'Nubank', 'Ariane', 'despesa', 'Saída', '2026-10-25'),
             ('cons', '2026-11-02', 575, 'BOLETO CONSORCIO', 'Consortium', 'Débito', 'Santander', 'Ariane', 'despesa', 'Saída', '2026-11-02'),
             ('livre', '2026-11-05', 40, 'padaria', 'Groceries', 'Débito', 'Santander', 'Ariane', 'despesa', 'Saída', '2026-11-05')`);
    const base = await queries.getProjecaoBase('Ariane', '2026-11-10');
    expect(base.mesCorrente.fixoJaGasto).toBe(575);
    expect(base.mesCorrente.variavelJaGasto).toBe(40);
    expect(base.fracaoRestanteDebito).toBeCloseTo(0.25); // em out: 100 de 400 saiu depois do dia 10
  });

  it('débito mensal: 6 meses fechados, mês vazio = 0, livre × travado, sem espelho; a regra muda a média', async () => {
    await pool.query(`INSERT INTO financas_lancamentos (id_transacao, data_lancamento, valor, descricao, categoria, forma_pagamento, banco, responsavel, classe, tipo_movimento, criado_em) VALUES
      ('dm-1', '2029-04-10', 600, 'mercado', 'Groceries', 'Débito', 'X', 'Ariane', 'despesa', 'Saída', '2029-04-10'),
      ('dm-2', '2029-06-10', 300, 'mercado', 'Groceries', 'Débito', 'X', 'Ariane', 'despesa', 'Saída', '2029-06-10'),
      ('dm-3', '2029-06-11', 50, 'seguro', 'Insurance', 'Débito', 'X', 'Ariane', 'despesa', 'Saída', '2029-06-11'),
      ('dm-4', '2029-07-10', 900, 'MORA CARTAO DE CREDITO', 'Groceries', 'Débito', 'X', 'Ariane', 'despesa', 'Saída', '2029-07-10'),
      ('dm-5', '2029-08-10', 100, 'mercado', 'Groceries', 'Crédito', 'X', 'Ariane', 'despesa', 'Saída', '2029-08-10'),
      ('dm-6', '2029-09-10', 150, 'mercado', 'Groceries', 'Débito', 'X', 'Ariane', 'despesa', 'Saída', '2029-09-10')`);
    const meses = await queries.getDebitoMensal('Ariane', '2029-10-15');
    expect(meses).toEqual([
      { mes: '2029-04', livre: 600, fixo: 0 }, { mes: '2029-05', livre: 0, fixo: 0 }, { mes: '2029-06', livre: 300, fixo: 50 },
      { mes: '2029-07', livre: 0, fixo: 0 }, { mes: '2029-08', livre: 0, fixo: 0 }, { mes: '2029-09', livre: 150, fixo: 0 },
    ]);
    const b = await queries.getProjecaoBase('Ariane', '2029-10-15', { regraDebito: 'media3' });
    expect(b.despesaVariavelMediaMensal).toBe(50); // (0 + 0 + 150) / 3
  });

  it('realizado do mês filtra pela pessoa', async () => {
    await pool.query(`INSERT INTO financas_lancamentos (id_transacao, data_lancamento, valor, descricao, categoria, forma_pagamento, banco, responsavel, classe, tipo_movimento, criado_em) VALUES
      ('rz-1', '2033-03-05', 1000, 'salario', 'Salary', 'Débito', 'X', 'Ariane', 'receita', 'Entrada', '2033-03-05'),
      ('rz-2', '2033-03-06', 300, 'mercado', 'Groceries', 'Débito', 'X', 'Ariane', 'despesa', 'Saída', '2033-03-06'),
      ('rz-3', '2033-03-07', 500, 'mercado', 'Groceries', 'Débito', 'X', 'Matheus', 'despesa', 'Saída', '2033-03-07')`);
    expect(await queries.getRealizado('2033-03', 'Ariane')).toMatchObject({ receita: 1000, debito: 300, saldo: 700 });
    expect(await queries.getRealizado('2033-03')).toMatchObject({ receita: 1000, debito: 800, saldo: 200 });
  });

  it('coerência: a linha do mês atual na lista fecha com o mesmo valor da home; o detalhe futuro fecha com a lista', async () => {
    const { linhasDaLista, detalheMesFuturo } = await import('../../src/lib/mesAMes');
    const hoje = '2026-08-15';
    const b = await queries.getProjecaoBase('casal', hoje);
    const proj = queries.computeProjecao(b, 24, hoje);
    const r = queries.computeRitmo(b, proj[0], hoje);
    const l = linhasDaLista(proj, [], null, r.diasRestantes, 31);
    expect(l[0]).toMatchObject({ tipo: 'atual', saldoFim: r.fechaCom });
    for (const k of [1, 2, 12]) {
      const d = detalheMesFuturo(b, proj[k], []);
      const t = Object.fromEntries(d.linhas.map((x) => [x.chave, x.total]));
      expect(t.entra - t.casa - t.debito - t.cartao).toBeCloseTo(l[k].sobra, 2);
    }
  });

  it('meses passados: previsto na véspera, real e saldo no fim reconstruído, por pessoa', async () => {
    await pool.query(`INSERT INTO financas_saldos (id_conta, banco, responsavel, tipo, saldo) VALUES ('mp-c', 'X', 'Ariane', 'checking', 900)`);
    await pool.query(`INSERT INTO financas_lancamentos (id_transacao, data_lancamento, valor, descricao, categoria, forma_pagamento, banco, responsavel, classe, tipo_movimento, criado_em) VALUES
      ('mp-1', '2034-02-10', 200, 'mercado', 'Groceries', 'Débito', 'X', 'Ariane', 'despesa', 'Saída', '2034-02-10'),
      ('mp-2', '2034-03-10', 100, 'mercado', 'Groceries', 'Débito', 'X', 'Ariane', 'despesa', 'Saída', '2034-03-10'),
      ('mp-3', '2034-03-11', 70, 'mercado', 'Groceries', 'Débito', 'X', 'Matheus', 'despesa', 'Saída', '2034-03-11')`);
    const r = await queries.getMesesPassados('Ariane', '2034-04-15');
    expect(r.map((m) => m.mes)).toEqual(['2034-01', '2034-02', '2034-03']);
    expect(r[1].real.debito).toBe(200);
    expect(r[2].saldoFim).toBe(900);       // nada depois de março
    expect(r[1].saldoFim).toBe(1000);      // desfaz os 100 de março (os 70 são de outra pessoa)
    expect(r[0].saldoFim).toBe(1200);
    expect(r[0].real).toMatchObject({ receita: 0, debito: 0, saldo: 0 }); // mês sem lançamento
    expect(typeof r[0].previsto.saldo).toBe('number');
    // cache: mesma pessoa e mês devolve o mesmo resultado; outra pessoa no mesmo mês não apaga
    expect((await queries.getMesesPassados('Ariane', '2034-04-15'))[0].previsto).toBe(r[0].previsto);
    await queries.getMesesPassados('Matheus', '2034-04-15');
    expect((await queries.getMesesPassados('Ariane', '2034-04-20'))[1].previsto).toBe(r[1].previsto);
  });

  it('meses passados: saldo no início + sobra + transferências e aplicações = saldo no fim', async () => {
    await pool.query(`INSERT INTO financas_saldos (id_conta, banco, responsavel, tipo, saldo) VALUES ('ct-c', 'X', 'Matheus', 'checking', 0)
      ON CONFLICT (id_conta) DO NOTHING`);
    await pool.query(`INSERT INTO financas_lancamentos (id_transacao, data_lancamento, valor, descricao, categoria, forma_pagamento, banco, responsavel, classe, tipo_movimento, criado_em) VALUES
      ('ct-1', '2036-02-05', 1000, 'salario', 'Salary', 'Débito', 'X', 'Matheus', 'receita', 'Entrada', '2036-02-05'),
      ('ct-2', '2036-02-06', 300, 'mercado', 'Groceries', 'Débito', 'X', 'Matheus', 'despesa', 'Saída', '2036-02-06'),
      ('ct-3', '2036-02-07', 250, 'pix da outra conta', 'Transfers', 'Débito', 'X', 'Matheus', 'transferencia_interna', 'Entrada', '2036-02-07')`);
    const r = await queries.getMesesPassados('Matheus', '2036-04-10');
    const fev = r[1];
    expect(fev.mes).toBe('2036-02');
    expect(fev.real.saldo).toBe(700);
    expect(fev.saldoInicio).toBe(r[0].saldoFim);
    expect(fev.saldoFim - fev.saldoInicio).toBe(950);
  });

  it('meses passados: o real e o saldo no fim acompanham lançamento que chega depois (só o previsto fica em cache)', async () => {
    await pool.query(`INSERT INTO financas_lancamentos (id_transacao, data_lancamento, valor, descricao, categoria, forma_pagamento, banco, responsavel, classe, tipo_movimento, criado_em) VALUES
      ('mc-1', '2035-02-10', 100, 'mercado', 'Groceries', 'Débito', 'X', 'Matheus', 'despesa', 'Saída', '2035-02-10')`);
    const antes = await queries.getMesesPassados('Matheus', '2035-04-01');
    expect(antes[2].real.debito).toBe(0);
    // sincronização atrasada: o lançamento de 31/03 chega depois do primeiro acesso do mês
    await pool.query(`INSERT INTO financas_lancamentos (id_transacao, data_lancamento, valor, descricao, categoria, forma_pagamento, banco, responsavel, classe, tipo_movimento, criado_em) VALUES
      ('mc-2', '2035-03-31', 40, 'mercado', 'Groceries', 'Débito', 'X', 'Matheus', 'despesa', 'Saída', '2035-04-01')`);
    const depois = await queries.getMesesPassados('Matheus', '2035-04-01');
    expect(depois[2].real.debito).toBe(40);
    expect(depois[1].saldoFim - antes[1].saldoFim).toBe(40); // desfaz a saída de março no saldo do fim de fevereiro
    expect(depois[2].previsto).toBe(antes[2].previsto);
  });
  it('visão individual: compromisso do casal entra com a parte que a pessoa paga (6 meses); as duas somam o casal', async () => {
    await pool.query(`INSERT INTO financas_compromissos (nome, categoria, valor, responsavel, data_inicio) VALUES
      ('aluguel teste', 'Housing', 1000, 'casal', '2037-01-01'), ('agua teste', 'Water', 100, 'casal', '2037-01-01'),
      ('gas teste', 'Gas', 60, 'casal', '2037-01-01'), ('emprestimo teste', 'Loans and financing', 400, 'casal', '2037-01-01')`);
    await pool.query(`INSERT INTO financas_lancamentos (id_transacao, data_lancamento, valor, descricao, categoria, forma_pagamento, banco, responsavel, classe, tipo_movimento, criado_em) VALUES
      ('pc-1', '2037-04-05', 1000, 'aluguel', 'Housing', 'Débito', 'X', 'Matheus', 'despesa', 'Saída', '2037-04-05'),
      ('pc-2', '2037-05-05', 1000, 'aluguel', 'Housing', 'Débito', 'X', 'Matheus', 'despesa', 'Saída', '2037-05-05'),
      ('pc-3', '2037-05-08', 90, 'agua', 'Water', 'Débito', 'X', 'Ariane', 'despesa', 'Saída', '2037-05-08'),
      ('pc-4', '2037-05-09', 30, 'agua', 'Water', 'Débito', 'X', 'Matheus', 'despesa', 'Saída', '2037-05-09'),
      ('pc-5', '2036-01-05', 999, 'aluguel antigo', 'Housing', 'Débito', 'X', 'Ariane', 'despesa', 'Saída', '2036-01-05'),
      ('pc-6', '2037-05-12', 700, 'emprestimo pessoal', 'Loans and financing', 'Débito', 'X', 'Matheus', 'despesa', 'Saída', '2037-05-12'),
      ('pc-7', '2037-07-05', 1000, 'aluguel do mes', 'Housing', 'Débito', 'X', 'Matheus', 'despesa', 'Saída', '2037-07-05')`);
    try {
      const hoje = '2037-07-10';
      const [a, m, c] = await Promise.all(['Ariane', 'Matheus', 'casal'].map((r) => queries.getProjecaoBase(r as any, hoje)));
      const v = (b: any, cat: string) => b.compromissosManuais.find((x: any) => x.categoria === cat)?.valor;
      expect([v(a, 'Housing'), v(a, 'Water'), v(a, 'Gas')]).toEqual([0, 75, 30]); // fora da janela de 6 meses não conta; Gas sem histórico: meio a meio
      expect([v(m, 'Housing'), v(m, 'Water'), v(m, 'Gas')]).toEqual([1000, 25, 30]);
      for (const cat of ['Housing', 'Water', 'Gas', 'Loans and financing']) expect(v(a, cat) + v(m, cat)).toBe(v(c, cat));
      // fora das contas da casa, gasto pessoal da categoria não decide a parte: meio a meio
      expect(v(a, 'Loans and financing')).toBe(200);
      // o aluguel do mês que o Matheus pagou aparece no "pago pelo casal" da visão da Ariane
      expect(a.mesCorrente.casaNoMesCasalPorCategoria).toMatchObject({ Housing: 1000 });
      // o cadastro continua com o valor cheio
      expect(a.compromissosCadastrados.find((x) => x.categoria === 'Housing')!.valor).toBe(1000);
    } finally {
      await pool.query(`UPDATE financas_compromissos SET ativo = false WHERE nome LIKE '% teste'`);
    }
  });
  it('dados da trilha: dívida futura, atraso, aplicação líquida e aplicado', async () => {
    await pool.query(`INSERT INTO financas_lancamentos (id_transacao, data_lancamento, valor, descricao, categoria, forma_pagamento, banco, responsavel, classe, tipo_movimento, criado_em) VALUES
      ('tr-1', '2038-05-10', 100, 'RENEGOCIAÇÃO DE PENDÊNCIAS 5/7', 'Loans and financing', 'Crédito', 'B1', 'Matheus', 'despesa', 'Saída', '2038-04-01'),
      ('tr-2', '2038-06-10', 100, 'RENEGOCIAÇÃO DE PENDÊNCIAS 6/7', 'Loans and financing', 'Crédito', 'B1', 'Matheus', 'despesa', 'Saída', '2038-04-01'),
      ('tr-3', '2038-03-20', 30, 'JUROS DE MORA', 'Late payment and overdraft costs', 'Crédito', 'B1', 'Matheus', 'despesa', 'Saída', '2038-03-20'),
      ('tr-4', '2038-02-05', 200, 'APLICAÇÃO RDB', 'Investments', 'Débito', 'B1', 'Ariane', 'transferencia_interna', 'Saída', '2038-02-05'),
      ('tr-5', '2038-03-05', 50, 'RESGATE RDB', 'Investments', 'Débito', 'B1', 'Ariane', 'transferencia_interna', 'Entrada', '2038-03-05'),
      ('tr-6', '2038-03-06', 1, 'REND PAGO APLIC AUT', 'Proceeds interests and dividends', 'Débito', 'B1', 'Ariane', 'receita', 'Entrada', '2038-03-06'),
      ('tr-7', '2038-03-07', 80, 'PIX APLICACAO', 'Transfers', 'Débito', 'B1', 'Ariane', 'aporte', 'Saída', '2038-03-07'),
      ('tr-8', '2038-02-11', 40, 'LOJA X 2/5', 'Shopping', 'Crédito', 'B1', 'Ariane', 'despesa', 'Saída', '2038-02-11')`);
    const d = await queries.getTrilhaDados('2038-04-15');
    expect(d.dividas).toEqual([{ chave: 'renegociação de pendências|B1', nome: 'renegociação de pendências', banco: 'B1', plano: null, valorParcela: 100, restantes: 2, fim: '2038-06' }]);
    expect(d.atrasos).toContainEqual({ mes: '2038-03', motivo: 'juros' });
    expect(d.aplicacaoMensal).toEqual([{ mes: '2038-01', valor: 0 }, { mes: '2038-02', valor: 200 }, { mes: '2038-03', valor: 30 }]);
    expect(d.passados.map((p) => p.mes)).toEqual(['2038-01', '2038-02', '2038-03']);
    expect(d.sobraPrevista).toHaveLength(24);
    expect(typeof d.textoMeta).toBe('string');
    expect(d.aplicado).toBeGreaterThanOrEqual(0);
    expect(d.metas).toEqual({ mesesReserva: 6, metaPatrimonio: 0.1 });
    // F4b: marcar "não é dívida" tira a renegociação da trilha
    await queries.marcarDivida({ tipo: 'nao_divida', chave: 'renegociação de pendências|B1', nome: 'renegociação de pendências' });
    expect((await queries.getTrilhaDados('2038-04-15')).dividas).toEqual([]);
  });
  it('dados da trilha: parcelamento de fatura e encargo vêm como pagamento_fatura no cartão; pagar a fatura pelo débito não é dívida', async () => {
    await pool.query(`INSERT INTO financas_lancamentos (id_transacao, data_lancamento, valor, descricao, categoria, forma_pagamento, banco, responsavel, classe, tipo_movimento, criado_em) VALUES
      ('tf-1', '2039-05-08', 70, 'PARCELAMENTO DE FATURA 4/6', 'Credit card payment', 'Crédito', 'B3', 'Ariane', 'pagamento_fatura', 'Saída', '2039-04-01'),
      ('tf-2', '2039-03-09', 12, 'ENC ATRASO PARC FATURA', 'Credit card fees', 'Crédito', 'B3', 'Ariane', 'pagamento_fatura', 'Saída', '2039-03-09'),
      ('tf-3', '2039-04-05', 900, 'PAGAMENTO FATURA PARC CARTAO', 'Credit card payment', 'Débito', 'B3', 'Ariane', 'pagamento_fatura', 'Saída', '2039-04-05')`);
    const d = await queries.getTrilhaDados('2039-04-15');
    expect(d.dividas).toEqual([{ chave: 'parcelamento de fatura|B3', nome: 'parcelamento de fatura', banco: 'B3', plano: null, valorParcela: 70, restantes: 1, fim: '2039-05' }]);
    expect(d.atrasos).toContainEqual({ mes: '2039-03', motivo: 'juros' });
  });
  // W2 (22/10): plano sem número de parcela com data antiga (cartão Bradesco repete a data da operação) ficava fora da
  // janela de 2 meses da trilha e a dívida sumia. Entra o plano ainda no prazo; o juro antigo não vira atraso de agora
  it('W2: plano ainda no prazo com data antiga entra na trilha; juro fora da janela não', async () => {
    await pool.query(`INSERT INTO financas_lancamentos (id_transacao, data_lancamento, valor, descricao, categoria, forma_pagamento, banco, responsavel, classe, tipo_movimento, criado_em, parcela_total) VALUES
      ('w2-1', '2049-07-15', 120, 'RENEGOCIACAO  DE DIVIDA', 'Loans', 'Crédito', 'BW', 'Matheus', 'despesa', 'Saída', '2049-10-09', 30),
      ('w2-2', '2049-07-15', 120, 'RENEGOCIACAO  DE DIVIDA', 'Loans', 'Crédito', 'BW', 'Matheus', 'despesa', 'Saída', '2049-10-09', 30),
      ('w2-3', '2049-06-20', 15, 'JUROS DE MORA', 'Interests charged', 'Crédito', 'BW', 'Matheus', 'despesa', 'Saída', '2049-06-20', 2)`);
    const d = await queries.getTrilhaDados('2049-10-22');
    expect(d.dividas).toContainEqual({ chave: 'renegociacao de divida|BW', nome: 'renegociacao de divida', banco: 'BW', plano: 30, valorParcela: 120, restantes: 26, fim: '2051-12' });
    expect(d.atrasos).not.toContainEqual({ mes: '2049-06', motivo: 'juros' });
  });
  // auditoria 13/10 (N1): "GASTOS CARTAO" no débito é o pagamento da fatura de um cartão sem histórico
  // de fatura na Pluggy (Bradesco) — dinheiro que sai de verdade, não espelho como "MORA CARTAO"
  it('N1: pagamento de cartão sem histórico entra no realizado; MORA CARTAO continua fora', async () => {
    await pool.query(`INSERT INTO financas_lancamentos (id_transacao, data_lancamento, valor, descricao, categoria, forma_pagamento, banco, responsavel, classe, tipo_movimento, criado_em) VALUES
      ('n1-1', '2041-03-07', 200, 'GASTOS CARTAO DE CREDITO - DOCTO: 1', 'Credit card payment', 'Débito', 'BX', 'Matheus', 'pagamento_fatura', 'Saída', '2041-03-07'),
      ('n1-2', '2041-03-12', 900, 'MORA CARTAO DE CREDITO - DOCTO: 2', 'Credit card payment', 'Débito', 'BX', 'Matheus', 'pagamento_fatura', 'Saída', '2041-03-12')`);
    expect(await queries.getRealizado('2041-03')).toMatchObject({ fatura: 200 });
  });

  it('N1: pagamento repetido de cartão sem histórico vira fatura mensal prevista; valor que mudou não', async () => {
    await pool.query(`INSERT INTO financas_lancamentos (id_transacao, data_lancamento, valor, descricao, categoria, forma_pagamento, banco, responsavel, classe, tipo_movimento, criado_em) VALUES
      ('n1-a', '2042-01-07', 123.45, 'GASTOS CARTAO DE CREDITO - DOCTO: 3', 'Credit card payment', 'Débito', 'BX', 'Matheus', 'pagamento_fatura', 'Saída', '2042-01-07'),
      ('n1-b', '2042-02-09', 123.45, 'GASTOS CARTAO DE CREDITO - DOCTO: 4', 'Credit card payment', 'Débito', 'BX', 'Matheus', 'pagamento_fatura', 'Saída', '2042-02-09'),
      ('n1-c', '2042-03-08', 123.45, 'GASTOS CARTAO DE CREDITO - DOCTO: 5', 'Credit card payment', 'Débito', 'BX', 'Matheus', 'pagamento_fatura', 'Saída', '2042-03-08')`);
    const abr = await queries.getProjecaoBase('casal', '2042-04-03');
    expect(abr.cartaoSemFatura).toEqual({ mensal: 123.45, pagoNoMes: 0 });
    // o mês de abril já pago: nada mais a sair nele
    await pool.query(`INSERT INTO financas_lancamentos (id_transacao, data_lancamento, valor, descricao, categoria, forma_pagamento, banco, responsavel, classe, tipo_movimento, criado_em) VALUES
      ('n1-d', '2042-04-07', 123.45, 'GASTOS CARTAO DE CREDITO - DOCTO: 6', 'Credit card payment', 'Débito', 'BX', 'Matheus', 'pagamento_fatura', 'Saída', '2042-04-07')`);
    expect((await queries.getProjecaoBase('casal', '2042-04-10')).cartaoSemFatura).toEqual({ mensal: 123.45, pagoNoMes: 123.45 });
    // pela pessoa: a Ariane não tem esse cartão
    expect((await queries.getProjecaoBase('Ariane', '2042-04-10')).cartaoSemFatura).toEqual({ mensal: 0, pagoNoMes: 0 });
    // valores diferentes (fatura comum, não parcelada): não dá para prever
    await pool.query(`INSERT INTO financas_lancamentos (id_transacao, data_lancamento, valor, descricao, categoria, forma_pagamento, banco, responsavel, classe, tipo_movimento, criado_em) VALUES
      ('n1-e', '2043-01-07', 1200, 'GASTOS CARTAO DE CREDITO - DOCTO: 7', 'Credit card payment', 'Débito', 'BX', 'Matheus', 'pagamento_fatura', 'Saída', '2043-01-07'),
      ('n1-f', '2043-02-07', 1700, 'GASTOS CARTAO DE CREDITO - DOCTO: 8', 'Credit card payment', 'Débito', 'BX', 'Matheus', 'pagamento_fatura', 'Saída', '2043-02-07'),
      ('n1-g', '2043-03-07', 1400, 'GASTOS CARTAO DE CREDITO - DOCTO: 9', 'Credit card payment', 'Débito', 'BX', 'Matheus', 'pagamento_fatura', 'Saída', '2043-03-07')`);
    expect((await queries.getProjecaoBase('casal', '2043-04-03')).cartaoSemFatura?.mensal).toBe(0);
  });

  // auditoria 13/10 (N3): a fatura do mês em andamento é vista por cartão — vencida já não sai mais
  // (o que não foi pago virou parcelamento/rotativo e aparece nas próximas); a vencer = total − o que o
  // cartão já recebeu (o Nubank grava o mesmo pagamento duas vezes: conta uma)
  it('N3: fatura que falta no mês, por cartão; parcelamento de fatura entra no vencimento', async () => {
    await pool.query(`INSERT INTO financas_faturas_historico (id, account_id, vencimento, total) VALUES
      ('n3-a', 'n3-cartao-a', '2044-05-02', 480), ('n3-b', 'n3-cartao-b', '2044-05-20', 800)`);
    await pool.query(`INSERT INTO financas_lancamentos (id_transacao, data_lancamento, valor, descricao, categoria, forma_pagamento, banco, responsavel, classe, tipo_movimento, criado_em, account_id) VALUES
      ('n3-1', '2044-05-02', 200, 'Pagamento recebido', 'Credit card payment', 'Crédito', 'NA', 'Ariane', 'pagamento_fatura', 'Entrada', '2044-05-02', 'n3-cartao-a'),
      ('n3-2', '2044-05-15', 300, 'Pagamento recebido', 'Credit card payment', 'Crédito', 'NB', 'Matheus', 'pagamento_fatura', 'Entrada', '2044-05-15', 'n3-cartao-b'),
      ('n3-3', '2044-05-15', 300, 'Pagamento recebido', 'Credit card payment', 'Crédito', 'NB', 'Matheus', 'pagamento_fatura', 'Entrada', '2044-05-15', 'n3-cartao-b')`);
    await pool.query(`INSERT INTO financas_lancamentos (id_transacao, data_lancamento, valor, descricao, categoria, forma_pagamento, banco, responsavel, classe, tipo_movimento, criado_em, account_id, fatura_prevista) VALUES
      ('n3-4', '2044-05-26', 120, 'Parcelamento de Fatura', 'Credit card payment', 'Crédito', 'NA', 'Ariane', 'pagamento_fatura', 'Saída', '2044-05-02', 'n3-cartao-a', '2044-06'),
      ('n3-5', '2044-05-03', 280, 'Crédito de parcelamento', 'Cashback', 'Crédito', 'NA', 'Ariane', 'estorno', 'Entrada', '2044-05-03', 'n3-cartao-a', '2044-06')`);
    const b = await queries.getProjecaoBase('casal', '2044-05-16');
    // cartão A venceu em 02/05 (o resto foi parcelado): 0; cartão B: 800 − 300 − 300. 19/10: dois pagamentos iguais
    // no mesmo dia são dois — a cópia "só data" do Nubank já sai na ingestão (semGemeosDePagamento, #42)
    expect(b.mesCorrente.faturaRestante).toBe(200);
    // a parcela do parcelamento de fatura vence com a fatura de junho; os 280 não pagos de maio vêm junto e o
    // "Crédito de parcelamento" os anula (auditoria 11/11)
    expect(b.creditoPorVencimento['2044-06']).toBeCloseTo(120, 2);
    // mês sem nenhuma fatura no histórico: indefinido (a previsão volta à conta antiga)
    expect((await queries.getProjecaoBase('casal', '2045-05-16')).mesCorrente.faturaRestante).toBeUndefined();
  });

  it('N4: fatura = última fechada do histórico, com situação; o saldo devedor do cartão vira "limite usado"', async () => {
    await pool.query(`INSERT INTO financas_faturas (id_conta, banco, responsavel, limite_total, limite_disponivel, valor_fatura_atual, data_vencimento) VALUES
      ('n4-nu', 'Nubank', 'Ariane', 600, 190, 410, '2047-10-02'),
      ('n4-neon', 'Neon', 'Ariane', 500, 200, 300, '2047-10-05'),
      ('n4-sem', 'Inter', 'Matheus', 0, 0, 0, '2047-11-10')`);
    await pool.query(`INSERT INTO financas_faturas_historico (id, account_id, vencimento, total) VALUES
      ('n4-h1', 'n4-nu', '2047-09-02', 150), ('n4-h2', 'n4-nu', '2047-10-02', 480),
      ('n4-h3', 'n4-neon', '2047-10-05', 170)`);
    await pool.query(`INSERT INTO financas_lancamentos (id_transacao, data_lancamento, valor, descricao, categoria, forma_pagamento, banco, responsavel, classe, tipo_movimento, criado_em, account_id) VALUES
      ('n4-1', '2047-10-02', 200, 'Pagamento recebido', 'Credit card payment', 'Crédito', 'Nubank', 'Ariane', 'pagamento_fatura', 'Entrada', '2047-10-02', 'n4-nu'),
      ('n4-3', '2047-10-02', 280, 'Crédito de parcelamento', 'Credit card payment', 'Crédito', 'Nubank', 'Ariane', 'estorno', 'Entrada', '2047-10-02', 'n4-nu'),
      ('n4-4', '2047-10-02', 170, 'Pagamento Fatura', 'Credit card payment', 'Crédito', 'Neon', 'Ariane', 'pagamento_fatura', 'Entrada', '2047-10-02', 'n4-neon')`);
    const fs = await queries.getFaturas('casal', '2047-10-13');
    const nu = fs.find((f) => f.id === 'n4-nu')!;
    expect(nu).toMatchObject({ usado: 410, limite: 600, ultima: { vencimento: '2047-10-02', total: 480, pago: 200, parcelado: 280, situacao: 'parcelada', falta: 0 } });
    expect(fs.find((f) => f.id === 'n4-neon')!.ultima).toMatchObject({ vencimento: '2047-10-05', situacao: 'paga' });
    expect(fs.find((f) => f.id === 'n4-sem')!.ultima).toBeNull();
    // filtro por pessoa
    expect((await queries.getFaturas('Matheus', '2047-10-13')).map((f) => f.id)).toEqual(['n4-sem']);
    // 19/10: dois pagamentos iguais no mesmo dia são dois (a cópia do Nubank sai na ingestão)
    await pool.query(`INSERT INTO financas_faturas (id_conta, banco, responsavel, limite_total, limite_disponivel, valor_fatura_atual, data_vencimento) VALUES
      ('n4-dois', 'Nubank', 'Matheus', 900, 900, 0, '2047-10-02')`);
    await pool.query(`INSERT INTO financas_faturas_historico (id, account_id, vencimento, total) VALUES ('n4-h4', 'n4-dois', '2047-10-02', 500)`);
    await pool.query(`INSERT INTO financas_lancamentos (id_transacao, data_lancamento, valor, descricao, categoria, forma_pagamento, banco, responsavel, classe, tipo_movimento, criado_em, account_id) VALUES
      ('n4-5', '2047-10-01', 250, 'Pagamento recebido', 'Credit card payment', 'Crédito', 'Nubank', 'Matheus', 'pagamento_fatura', 'Entrada', '2047-10-01', 'n4-dois'),
      ('n4-6', '2047-10-01', 250, 'Pagamento recebido', 'Credit card payment', 'Crédito', 'Nubank', 'Matheus', 'pagamento_fatura', 'Entrada', '2047-10-01', 'n4-dois')`);
    expect((await queries.getFaturas('Matheus', '2047-10-13')).find((f) => f.id === 'n4-dois')!.ultima).toMatchObject({ pago: 500, situacao: 'paga' });
  });

  it('29/12: pagamento que saiu da conta e o cartão ainda não registrou já conta na fatura', async () => {
    await pool.query(`INSERT INTO financas_faturas (id_conta, banco, responsavel, limite_total, limite_disponivel, valor_fatura_atual, data_vencimento) VALUES
      ('et-st', 'Santander', 'Matheus', 600, 190, 410, '2047-03-04')`);
    await pool.query(`INSERT INTO financas_faturas_historico (id, account_id, vencimento, total) VALUES ('et-h1', 'et-st', '2047-03-04', 150)`);
    await pool.query(`INSERT INTO financas_lancamentos (id_transacao, data_lancamento, valor, descricao, categoria, forma_pagamento, banco, responsavel, classe, tipo_movimento, criado_em) VALUES
      ('et-1', '2047-03-04', 160, 'Pagamento de Pix QR Code BANCO SANTANDER (BRASIL) S.A.', 'Transfer - PIX', 'Débito', 'Itaú', 'Matheus', 'pagamento_fatura', 'Saída', '2047-03-04')`);
    const et = async (hoje: string) => (await queries.getFaturas('casal', hoje)).find((f) => f.id === 'et-st')!.ultima;
    expect(await et('2047-03-05')).toMatchObject({ pago: 160, situacao: 'paga', falta: 0 });
    // o cartão registrou: conta uma vez só
    await pool.query(`INSERT INTO financas_lancamentos (id_transacao, data_lancamento, valor, descricao, categoria, forma_pagamento, banco, responsavel, classe, tipo_movimento, criado_em, account_id) VALUES
      ('et-2', '2047-03-04', 160, 'PAGAMENTO DE FATURA', 'Credit card payment', 'Crédito', 'Santander', 'Matheus', 'pagamento_fatura', 'Entrada', '2047-03-06', 'et-st')`);
    expect(await et('2047-03-06')).toMatchObject({ pago: 160 });
  });

  it('N9: compromissos parcelados separam os planos da mesma dívida; parcela atual vem do campo', async () => {
    await pool.query(`INSERT INTO financas_lancamentos (id_transacao, data_lancamento, valor, descricao, categoria, forma_pagamento, banco, responsavel, classe, tipo_movimento, criado_em, parcela_numero, parcela_total) VALUES
      ('n9-1', '2048-11-07', 800.5, 'Renegociação de pendências n9', 'Loans and financing', 'Crédito', 'N9', 'Matheus', 'despesa', 'Saída', '2026-10-05', 2, 3),
      ('n9-2', '2048-12-06', 800.5, 'Renegociação de pendências n9', 'Loans and financing', 'Crédito', 'N9', 'Matheus', 'despesa', 'Saída', '2026-10-05', 3, 3),
      ('n9-3', '2048-11-07', 350.5, 'Renegociação de pendências n9', 'Loans and financing', 'Crédito', 'N9', 'Matheus', 'despesa', 'Saída', '2026-10-05', 4, 8),
      ('n9-4', '2048-12-06', 350.5, 'Renegociação de pendências n9', 'Loans and financing', 'Crédito', 'N9', 'Matheus', 'despesa', 'Saída', '2026-10-05', 5, 8)`);
    const ps = (await queries.getCompromissosParcelados('casal')).filter((p) => p.banco === 'N9');
    expect(ps.map((p) => [p.valorParcela, p.restantes, p.parcelaAtual, p.parcelaTotal]).sort()).toEqual([[350.5, 2, 4, 8], [800.5, 2, 2, 3]]);
  });

  // N10: conta da casa paga no crédito sai do caixa pela fatura; contada também como "casa", saía duas vezes
  it('N10: casa paga no crédito não entra na casa (realizado, mês em andamento e média)', async () => {
    await pool.query(`INSERT INTO financas_lancamentos (id_transacao, data_lancamento, valor, descricao, categoria, forma_pagamento, banco, responsavel, classe, tipo_movimento, criado_em) VALUES
      ('n10-1', '2049-03-05', 100, 'TELEFONICA', 'Telecommunications', 'Débito', 'X', 'Ariane', 'despesa', 'Saída', '2049-03-05'),
      ('n10-2', '2049-03-06', 35, 'VIVO NO CARTAO', 'Telecommunications', 'Crédito', 'X', 'Ariane', 'despesa', 'Saída', '2049-03-06'),
      ('n10-3', '2049-04-05', 100, 'TELEFONICA', 'Telecommunications', 'Débito', 'X', 'Ariane', 'despesa', 'Saída', '2049-04-05'),
      ('n10-4', '2049-04-06', 35, 'VIVO NO CARTAO', 'Telecommunications', 'Crédito', 'X', 'Ariane', 'despesa', 'Saída', '2049-04-06')`);
    expect((await queries.getRealizado('2049-03')).casa).toBe(100);
    const b = await queries.getProjecaoBase('casal', '2049-04-10');
    expect(b.mesCorrente.casaNoMesPorCategoria.Telecommunications).toBe(100);
  });

  it('N12: travadas por categoria: o que já saiu no mês e a média de cada uma (a soma das médias = a média do travado)', async () => {
    await pool.query(`INSERT INTO financas_lancamentos (id_transacao, data_lancamento, valor, descricao, categoria, forma_pagamento, banco, responsavel, classe, tipo_movimento, criado_em) VALUES
      ('n12-1', '2050-04-02', 500, 'BOLETO CONSORCIO', 'Consortium', 'Débito', 'X', 'Ariane', 'despesa', 'Saída', '2050-04-02'),
      ('n12-2', '2050-03-02', 500, 'BOLETO CONSORCIO', 'Consortium', 'Débito', 'X', 'Ariane', 'despesa', 'Saída', '2050-03-02'),
      ('n12-3', '2050-03-03', 330, 'SUHAI', 'Insurance', 'Débito', 'X', 'Ariane', 'despesa', 'Saída', '2050-03-03')`);
    const b = await queries.getProjecaoBase('Ariane', '2050-04-10');
    expect(b.mesCorrente.fixoPorCategoria?.Consortium?.pago).toBe(500);
    expect(b.mesCorrente.fixoPorCategoria?.Insurance).toMatchObject({ pago: 0, ativa: true });
    // em junho o seguro não aparece em maio: acabou
    expect((await queries.getProjecaoBase('Ariane', '2050-06-10')).mesCorrente.fixoPorCategoria?.Insurance?.ativa ?? false).toBe(false);
    const somaMedias = Object.values(b.mesCorrente.fixoPorCategoria ?? {}).reduce((s, c) => s + c.media, 0);
    expect(somaMedias).toBeCloseTo(b.despesaFixaDebitoMedia ?? 0, 2);
  });

  it('N15: a foto do previsto (tirada no começo do mês) manda no previsto × real; fotografar não sobrescreve', async () => {
    const foto = { receita: 1, debito: 2, casa: 3, fatura: 4, saldo: -8 };
    await pool.query(`INSERT INTO financas_previsto_foto (resp, mes, componentes) VALUES ('casal', '2051-02', $1)`, [JSON.stringify(foto)]);
    const [p] = await queries.getMesesPassados('casal', '2051-03-15', 1);
    expect(p.previsto).toEqual(foto);
    const a = await queries.fotografarPrevisto('casal', '2051-04');
    await pool.query(`INSERT INTO financas_lancamentos (id_transacao, data_lancamento, valor, descricao, categoria, forma_pagamento, banco, responsavel, classe, tipo_movimento, criado_em) VALUES
      ('n15-1', '2051-03-10', 900, 'salario', 'Salary', 'Débito', 'X', 'Ariane', 'receita', 'Entrada', '2051-03-10')`);
    expect(await queries.fotografarPrevisto('casal', '2051-04')).toEqual(a);
    expect((await pool.query(`SELECT count(*)::int AS n FROM financas_previsto_foto WHERE mes = '2051-04'`)).rows[0].n).toBe(1);
  });

  it('Onda 2: dados dos avisos — conta negativa, juros recentes, orçamento até ontem/anteontem e compra fora do padrão', async () => {
    await pool.query(`INSERT INTO financas_saldos (id_conta, banco, responsavel, tipo, saldo) VALUES ('av-c1', 'AV', 'Ariane', 'CHECKING_ACCOUNT', -42.5)`);
    await pool.query(`INSERT INTO financas_orcamento (item, emoji, categorias, teto) VALUES ('Delivery av', '🛵', '{"Food delivery"}', 600)`);
    const ins = (id: string, data: string, valor: number, descricao: string, categoria: string, forma = 'Débito', classe = 'despesa') =>
      pool.query(`INSERT INTO financas_lancamentos (id_transacao, data_lancamento, valor, descricao, categoria, forma_pagamento, banco, responsavel, classe, tipo_movimento, criado_em)
        VALUES ($1, $2::date, $3, $4, $5, $6, 'AV', 'Matheus', $7, 'Saída', $2::date)`, [id, data, valor, descricao, categoria, forma, classe]);
    await ins('av-1', '2052-05-14', 6.5, 'JUROS DE MORA', 'Late payment and overdraft costs', 'Crédito');
    await ins('av-9', '2052-05-14', 333, 'Saldo em atraso', 'Late payment and overdraft costs', 'Crédito'); // saldo rolado não é juros
    await ins('av-2', '2052-05-01', 9.99, 'JUROS DE MORA', 'Late payment and overdraft costs', 'Crédito'); // velho: fora
    await ins('av-3', '2052-05-13', 400, 'IFD*X', 'Food delivery');
    await ins('av-4', '2052-05-15', 100, 'IFD*Y', 'Food delivery');
    for (let i = 1; i <= 6; i++) await ins(`av-m${i}`, `2052-04-${String(10 + i).padStart(2, '0')}`, 60, 'LOJA', 'Shopping');
    await ins('av-5', '2052-05-15', 900, 'LOJA GRANDE', 'Shopping');
    // Z5 (23/10): "fora do padrão" pela chegada no banco — 24 h antes das 8h de hoje (SP), data dos últimos 15 dias.
    // Chegou atrasada (compra de 12/05 gravada em 15/05): agora avisa; chegou depois das 8h de hoje: fica pro diário de amanhã
    const quando = (id: string, criado: string) => pool.query(`UPDATE financas_lancamentos SET criado_em = $2::timestamp WHERE id_transacao = $1`, [id, criado]);
    await quando('av-5', '2052-05-15 23:00');
    await ins('av-6', '2052-05-12', 700, 'LOJA ATRASADA', 'Shopping'); await quando('av-6', '2052-05-15 22:00');
    await ins('av-7', '2052-05-15', 800, 'LOJA DEPOIS DAS 8H', 'Shopping'); await quando('av-7', '2052-05-16 12:00');
    await ins('av-8', '2052-04-01', 650, 'LOJA CARGA ANTIGA', 'Shopping'); await quando('av-8', '2052-05-15 21:00');
    const d = await queries.getDadosAvisos('2052-05-16');
    expect(d.saldos).toContainEqual({ banco: 'AV', responsavel: 'Ariane', saldo: -42.5 });
    expect(d.encargos).toEqual([{ banco: 'AV', responsavel: 'Matheus', valor: 6.5 }]);
    expect(d.orcamento.find((o) => o.item === 'Delivery av')).toMatchObject({ teto: 600, ateAnteontem: 400, ateOntem: 500 });
    expect(d.foraDoPadrao).toEqual([
      { descricao: 'LOJA ATRASADA', valor: 700, categoria: 'Shopping', mediana: 60 },
      { descricao: 'LOJA GRANDE', valor: 900, categoria: 'Shopping', mediana: 60 },
    ]);
  });

  // D2-M10: o gráfico do diário (gasto livre por dia) e o ritmo (variavelJaGasto) têm que somar o mesmo
  it('D2-M10: soma do gasto livre por dia = variavelJaGasto da previsão', async () => {
    const ins = (id: string, data: string, valor: number, categoria: string, forma = 'Débito') =>
      pool.query(`INSERT INTO financas_lancamentos (id_transacao, data_lancamento, valor, descricao, categoria, forma_pagamento, banco, responsavel, classe, tipo_movimento, criado_em)
        VALUES ($1, $2::date, $3, 'x', $4, $5, 'M10', 'Ariane', 'despesa', 'Saída', $2::date)`, [id, data, valor, categoria, forma]);
    await ins('m10-1', '2053-07-02', 40, 'Groceries');
    await ins('m10-2', '2053-07-03', 25.5, 'Eating out');
    await ins('m10-3', '2053-07-03', 900, 'Housing');            // casa: fora do livre
    await ins('m10-4', '2053-07-04', 300, 'Insurance');          // travada: fora do livre
    await ins('m10-5', '2053-07-04', 70, 'Shopping', 'Crédito'); // crédito: fora (caixa)
    await ins('m10-6', '2053-07-05', 12, 'Groceries');
    const porDia = await queries.getGastoLivrePorDia('casal', '2053-07-05');
    const soma = porDia.reduce((s, d) => s + d.valor, 0);
    const b = await queries.getProjecaoBase('casal', '2053-07-05');
    expect(soma).toBeCloseTo(77.5, 2);
    expect(soma).toBeCloseTo(b.mesCorrente.variavelJaGasto, 2);
  });

  // F1: a receita já agendada (lançamento com data futura no mês) aparece no dia dela na linha do mês da home,
  // não espalhada como "menos saída" todo dia
  it('F1: receitas agendadas do mês por dia (conhecidas em hoje); a soma = receitaAgendada', async () => {
    await pool.query(`INSERT INTO financas_lancamentos (id_transacao, data_lancamento, valor, descricao, categoria, forma_pagamento, banco, responsavel, classe, tipo_movimento, criado_em) VALUES
      ('ra1', '2054-03-20', 700, 'PIX RECEBIDO', 'Transfers', 'Débito', 'RA', 'Ariane', 'receita', 'Entrada', '2054-03-05'),
      ('ra2', '2054-03-25', 300, 'REEMBOLSO', 'Transfers', 'Débito', 'RA', 'Ariane', 'receita', 'Entrada', '2054-03-05'),
      ('ra3', '2054-03-26', 50, 'NAO SABIDO', 'Transfers', 'Débito', 'RA', 'Ariane', 'receita', 'Entrada', '2054-03-15')`);
    const b = await queries.getProjecaoBase('casal', '2054-03-10');
    expect(b.mesCorrente.receitasAgendadas).toEqual([{ dia: 20, valor: 700 }, { dia: 25, valor: 300 }]);
    expect(b.mesCorrente.receitaAgendada).toBe(1000);
  });

  // auditoria 17/10 (N3 e M2): dois planos de renegociação com a mesma descrição; pagamento de fatura com
  // categoria Investments (a Pluggy marca assim o Pix do Itaú para a NU PAGAMENTOS)
  it('dados da trilha: dois planos da mesma renegociação não se fundem; pagamento de fatura não é aplicação', async () => {
    const l = (id: string, data: string, valor: number, descricao: string, n: number, t: number) =>
      `('${id}', '${data}', ${valor}, '${descricao}', 'Loans and financing', 'Crédito', 'Nubank', 'Matheus', 'despesa', 'Saída', '2043-04-01', ${n}, ${t})`;
    await pool.query(`INSERT INTO financas_lancamentos (id_transacao, data_lancamento, valor, descricao, categoria, forma_pagamento, banco, responsavel, classe, tipo_movimento, criado_em, parcela_numero, parcela_total) VALUES
      ${[
        l('rn-a1', '2043-04-07', 731.18, 'Renegociação de pendências 1/3', 1, 3),
        l('rn-a2', '2043-05-07', 731.18, 'Renegociação de pendências 2/3', 2, 3),
        l('rn-a3', '2043-06-06', 731.18, 'Renegociação de pendências 3/3', 3, 3),
        l('rn-b3', '2043-04-07', 417.42, 'Renegociação de pendências 3/8', 3, 8),
        ...[4, 5, 6, 7, 8].map((n) => l(`rn-b${n}`, `2043-${String(n + 1).padStart(2, '0')}-07`, 417.42, `Renegociação de pendências ${n}/8`, n, 8)),
      ].join(',')}`);
    await pool.query(`INSERT INTO financas_lancamentos (id_transacao, data_lancamento, valor, descricao, categoria, forma_pagamento, banco, responsavel, classe, tipo_movimento, criado_em) VALUES
      ('ap-1', '2043-03-04', 2000, 'Pagamento de Pix QR Code NU PAGAMENTOS S/A', 'Investments', 'Débito', 'Itau', 'Matheus', 'pagamento_fatura', 'Saída', '2043-03-04'),
      ('ap-2', '2043-03-10', 300, 'TED APLICACAO', 'Investments', 'Débito', 'Itau', 'Matheus', 'transferencia_interna', 'Saída', '2043-03-10')`);
    const d = await queries.getTrilhaDados('2043-04-15');
    const nubank = d.dividas.filter((x) => x.banco === 'Nubank').sort((a, b) => (a.plano ?? 0) - (b.plano ?? 0));
    expect(nubank.map((x) => [x.plano, x.valorParcela, x.restantes, x.fim])).toEqual([[3, 731.18, 2, '2043-06'], [8, 417.42, 5, '2043-09']]);
    expect(d.aplicacaoMensal.find((m) => m.mes === '2043-03')).toEqual({ mes: '2043-03', valor: 300 });
  });

  it('dados da trilha: reaproveitar a base do casal já carregada dá o mesmo resultado', async () => {
    const base = await queries.getProjecaoBase('casal', '2038-04-15');
    expect(await queries.getTrilhaDados('2038-04-15', base)).toEqual(await queries.getTrilhaDados('2038-04-15'));
  });
  it('29/12: conta da casa já paga abaixo do cadastro não reserva o resto; telefone são dois pagamentos', async () => {
    const lanc = (id: string, dia: string, valor: number, cat: string, resp = 'Matheus') => pool.query(
      `INSERT INTO financas_lancamentos (id_transacao, data_lancamento, valor, descricao, categoria, forma_pagamento, banco, responsavel, classe, tipo_movimento, criado_em)
       VALUES ($1, $2::date, $3, 'conta', $4, 'Débito', 'X', $5, 'despesa', 'Saída', $2::date)`, [id, dia, valor, cat, resp]);
    await pool.query(`INSERT INTO financas_compromissos (nome, categoria, valor, responsavel, data_inicio) VALUES
      ('luz quitada', 'Electricity', 280, 'casal', '2060-01-01'), ('fones quitada', 'Telecommunications', 360, 'casal', '2060-01-01')`);
    for (const m of ['04', '05', '06']) {
      await lanc(`cq-luz-${m}`, `2060-${m}-10`, 270, 'Electricity');
      await lanc(`cq-fone1-${m}`, `2060-${m}-08`, 160, 'Telecommunications');
      await lanc(`cq-fone2-${m}`, `2060-${m}-12`, 200, 'Telecommunications', 'Ariane');
    }
    await lanc('cq-luz-07', '2060-07-10', 230, 'Electricity');
    await lanc('cq-fone1-07', '2060-07-08', 200, 'Telecommunications');
    try {
      const { computeProjecao, avisosDeCadastro } = await import('../../src/lib/previsao');
      const hoje = '2060-07-15';
      const falta = async (r: 'casal' | 'Matheus' | 'Ariane') => {
        const b = await queries.getProjecaoBase(r as any, hoje);
        const so = { ...b, compromissosManuais: b.compromissosManuais.filter((c: any) => / quitada$/.test(c.nome)) };
        return Math.round(computeProjecao(so, 1, hoje)[0].despesaManual * 100) / 100;
      };
      const b = await queries.getProjecaoBase('casal' as any, hoje);
      expect(b.mesCorrente.casaPagamentosPorCategoria).toMatchObject({ Electricity: { feitos: 1, usuais: 1 }, Telecommunications: { feitos: 1, usuais: 2 } });
      expect(await falta('casal')).toBe(160); // a luz fechou em 230; do telefone falta a segunda conta
      await lanc('cq-fone2-07', '2060-07-12', 110, 'Telecommunications', 'Ariane');
      expect(await falta('casal')).toBe(0);
      expect(await falta('Matheus') + await falta('Ariane')).toBe(0);
      const c = await queries.getProjecaoBase('casal' as any, hoje);
      expect(avisosDeCadastro(c.compromissosCadastrados, c.mesCorrente.casaNoMesPorCategoria, '2060-07', c.mesCorrente.casaPagamentosPorCategoria)
        .map((a) => [a.categoria, a.cadastro, a.realizado])).toEqual(expect.arrayContaining([['Electricity', 280, 230], ['Telecommunications', 360, 310]]));
    } finally {
      await pool.query(`UPDATE financas_compromissos SET ativo = false WHERE nome LIKE '% quitada'`);
    }
  });
});
