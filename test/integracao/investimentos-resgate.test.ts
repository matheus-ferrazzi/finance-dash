import { readFileSync } from 'node:fs';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SQL_PARADOS } from '../../src/worker/notificacoes/fontes';
import { PgRepo } from '../../src/worker/repositorio';

// 29/12: resgate só com prova. Valores inventados.
const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)('investimentos sem informação (integração)', () => {
  let pool: Pool; let repo: PgRepo;
  beforeAll(async () => {
    pool = new Pool({ connectionString: url });
    await pool.query(readFileSync('test/integracao/base.sql', 'utf8'));
    await pool.query(readFileSync('db/migrations/001_c1_ingestao.sql', 'utf8'));
    repo = new PgRepo(pool);
    await pool.query(`INSERT INTO financas_investimentos (id_investimento, item_id, nome, valor_atual, banco, responsavel, status, atualizado_em) VALUES
      ('a', 'it', 'Título A', 100, 'B1', 'Matheus', 'ACTIVE', '2026-10-20 01:25:00'),
      ('b', 'it', 'Título B', 0, 'B1', 'Matheus', 'TOTAL_WITHDRAWAL', '2026-10-20 01:25:00'),
      ('c', 'outro', 'Título C', 70, 'B1', 'Matheus', 'ACTIVE', '2026-10-20 01:25:00')`);
    await pool.query(`INSERT INTO financas_lancamentos (id_transacao, data_lancamento, valor, descricao, categoria, tipo_movimento, forma_pagamento, banco, responsavel) VALUES
      ('r1', '2026-10-18', 60, 'Resgate CDB', 'Transfers', 'Entrada', 'Débito', 'B1', 'Matheus'),
      ('r2', '2026-10-19', 15, 'Crédito', 'Investments', 'Entrada', 'Débito', 'B1', 'Matheus'),
      ('x1', '2026-10-01', 500, 'Resgate CDB', 'Investments', 'Entrada', 'Débito', 'B1', 'Matheus'),
      ('x2', '2026-10-19', 500, 'Salário', 'Salary', 'Entrada', 'Débito', 'B1', 'Matheus'),
      ('x3', '2026-10-19', 500, 'Resgate CDB', 'Investments', 'Entrada', 'Débito', 'B2', 'Matheus'),
      ('x4', '2026-10-19', 500, 'Aplicação', 'Investments', 'Saída', 'Débito', 'B1', 'Matheus')`);
  });
  afterAll(async () => pool?.end());

  it('só os ativos da conexão, com a data (SP) da última leitura boa', async () => {
    expect(await repo.investimentosAtivos('it')).toEqual([{ id: 'a', nome: 'Título A', valor: 100, visto: '2026-10-19' }]);
  });
  it('soma só entrada de resgate do mesmo banco e pessoa, na janela', async () => {
    expect(await repo.creditosDeResgate('B1', 'Matheus', '2026-10-09')).toBe(75);
    expect(await repo.creditosDeResgate('B1', 'Ariane', '2026-10-09')).toBe(0);
  });
  it('marcar muda só o status: valor e data ficam, segue ativo e aparece no aviso técnico', async () => {
    await repo.marcarInvestimento('a', 'SEM_INFORMACAO');
    expect(await repo.investimentosAtivos('it')).toHaveLength(1);
    const r = (await pool.query(`SELECT status, valor_atual::float AS v, atualizado_em::text AS q FROM financas_investimentos WHERE id_investimento = 'a'`)).rows[0];
    expect(r).toEqual({ status: 'SEM_INFORMACAO', v: 100, q: '2026-10-20 01:25:00' });
    expect((await pool.query(SQL_PARADOS)).rows).toMatchObject([{ banco: 'B1', responsavel: 'Matheus', nomes: 'Título A', valor: 100, desde: '19/10' }]);
  });
});
