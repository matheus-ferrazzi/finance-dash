import { readFileSync } from 'node:fs';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { criarFontes } from '../../src/worker/notificacoes/fontes';
import { PgRegistroNotif } from '../../src/worker/notificacoes/registro';

// Roda só com TEST_DATABASE_URL (Postgres descartável).
const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)('notificações no worker (integração)', () => {
  let pool: Pool;

  beforeAll(async () => {
    pool = new Pool({ connectionString: url });
    await pool.query(readFileSync('test/integracao/base.sql', 'utf8'));
    await pool.query(readFileSync('db/migrations/001_c1_ingestao.sql', 'utf8'));
    // financas_backup é criada pelo script de backup da VPS (fora das migrações): só as colunas que o bot lê
    await pool.query(`CREATE TABLE financas_backup (feito_em timestamptz, ok boolean, n8n_ok boolean, n8n_workflows int,
      puxado_em timestamptz, tamanho_bytes bigint, tabelas int, erro text, restore_ok boolean, restore_em timestamptz, r2_ok boolean)`);
    await pool.query(readFileSync('db/migrations/008_notificacoes.sql', 'utf8'));
    await pool.query(readFileSync('db/migrations/025_servidor_atualizacoes.sql', 'utf8'));
  });
  afterAll(async () => { await pool?.end(); });

  it('registro: grava e lê o último estado do bot, em qualquer modo; erro sem estado não apaga o estado', async () => {
    const reg = new PgRegistroNotif(pool);
    expect(await reg.ultimoEstado('gasto')).toBeNull();
    await reg.gravar({ bot: 'gasto', modo: 'sombra', texto: null, enviado: false, erro: null, estado: { lastCriadoEm: '2040-01-01T00:00:00' } });
    await reg.gravar({ bot: 'gasto', modo: 'real', texto: 'x', enviado: true, erro: null, estado: { lastCriadoEm: '2040-01-02T00:00:00' } });
    await reg.gravar({ bot: 'gasto', modo: 'real', texto: null, enviado: false, erro: 'falhou', estado: null });
    expect(await reg.ultimoEstado('gasto')).toEqual({ lastCriadoEm: '2040-01-02T00:00:00' });
    expect(await reg.ultimoEstado('fatura')).toBeNull();
  });

  // C2 (pendências da auditoria 13/10): trava entre comando manual e agendado; dry-run com o registro real
  it('C2: enviadoRecente só vê envio real com sucesso do mesmo bot nos últimos minutos', async () => {
    const reg = new PgRegistroNotif(pool);
    await reg.gravar({ bot: 'diario', modo: 'sombra', texto: 'x', enviado: false, erro: null, estado: null });
    expect(await reg.enviadoRecente('diario', 10)).toBe(false);
    await reg.gravar({ bot: 'diario', modo: 'real', texto: 'x', enviado: true, erro: null, estado: null });
    expect(await reg.enviadoRecente('diario', 10)).toBe(true);
    expect(await reg.enviadoRecente('semanal', 10)).toBe(false);
    await pool.query(`UPDATE financas_notificacoes SET criado_em = now() - interval '11 minutes' WHERE bot = 'diario'`);
    expect(await reg.enviadoRecente('diario', 10)).toBe(false);
  });
  it('29/12: enviadosHoje conta só o que saiu de verdade para o grupo, no dia de São Paulo', async () => {
    const reg = new PgRegistroNotif(pool);
    await pool.query(`DELETE FROM financas_notificacoes`);
    const g = (bot: any, modo: any, enviado: boolean) => reg.gravar({ bot, modo, texto: 'x', enviado, erro: null, estado: null });
    await g('diario', 'real', true); await g('aviso', 'real', true);
    await g('aviso', 'real', false); await g('meta', 'sombra', false); await g('tecnico', 'real', true);
    expect(await reg.enviadosHoje()).toBe(2);
    await pool.query(`UPDATE financas_notificacoes SET criado_em = now() - interval '25 hours' WHERE bot = 'diario'`);
    expect(await reg.enviadosHoje()).toBe(1);
    await pool.query(`DELETE FROM financas_notificacoes`);
  });
  it('C2: dry-run com o registro real não grava nada nem envia', async () => {
    const { rodarNotificacao } = await import('../../src/worker/notificacoes/motor');
    const reg = new PgRegistroNotif(pool);
    const antes = (await pool.query(`SELECT count(*)::int n FROM financas_notificacoes`)).rows[0].n;
    const enviados: string[] = [];
    const canal = { enviar: async (t: string) => { enviados.push(t); } };
    const fontes: any = { ritmo: async () => ({ mesLabel: 'out/26', fechaCom: 1, diasRestantes: 5, ritmoSeguroDia: 10, ritmoAtualDia: 5, receitasAReceber: [] }) };
    const r = await rodarNotificacao('ritmo', { fontes, registro: reg, canais: { grupo: canal, matheus: canal, telegram: canal }, modo: 'dry-run' });
    expect(r.texto).toContain('Ritmo');
    expect(enviados).toEqual([]);
    expect((await pool.query(`SELECT count(*)::int n FROM financas_notificacoes`)).rows[0].n).toBe(antes);
  });

  it('fontes: faturas na janela 0–3 dias, gastos ≥ 500 dos últimos 7 dias, saúde, backup e o painel', async () => {
    await pool.query(`INSERT INTO financas_faturas (id_conta, banco, responsavel, valor_fatura_atual, data_vencimento) VALUES
      ('fx1','B1','X',100,(now() AT TIME ZONE 'America/Sao_Paulo')::date + 2), ('fx2','B2','X',100,(now() AT TIME ZONE 'America/Sao_Paulo')::date + 9)`);
    // 19/10: gasto grande no recorte da meta — conta da casa, travado (consórcio), dívida antiga e espelho não avisam
    const hoje = "(now() AT TIME ZONE 'America/Sao_Paulo')::date";
    await pool.query(`INSERT INTO financas_lancamentos (id_transacao, data_lancamento, valor, descricao, categoria, forma_pagamento, classe, banco, responsavel, criado_em) VALUES
      ('gx1', ${hoje}, 700, 'COMPRA', 'Groceries', 'Débito', 'despesa', 'B', 'X', now()),
      ('gx2', ${hoje}, 100, 'PEQUENA', 'Groceries', 'Débito', 'despesa', 'B', 'X', now()),
      ('gx3', ${hoje}, 1900, 'ALUGUEL', 'Housing', 'Débito', 'despesa', 'B', 'X', now()),
      ('gx4', ${hoje}, 800, 'BOLETO', 'Consortium', 'Débito', 'despesa', 'B', 'X', now()),
      ('gx5', ${hoje}, 640, 'Renegociação de pendências 1/3', 'Loans and financing', 'Crédito', 'despesa', 'B', 'X', now()),
      ('gx6', ${hoje}, 950, 'MORA CARTAO', 'Groceries', 'Débito', 'despesa', 'B', 'X', now()),
      ('gx7', ${hoje}, 620, 'LOJA', 'Shopping', 'Crédito', 'despesa', 'B', 'X', now()),
      -- 23/10: janela de 7 dias pela chegada (com 3, uma queda da VPS fez o alerta de uma compra sair da janela antes
      -- da primeira rodada que conseguiria mandá-lo); a marca d'água continua impedindo repetir
      ('gx8', ${hoje} - 5, 710, 'LOJA ATRASADA', 'Shopping', 'Débito', 'despesa', 'B', 'X', now() - interval '5 days'),
      ('gx9', ${hoje} - 8, 730, 'LOJA ANTIGA', 'Shopping', 'Débito', 'despesa', 'B', 'X', now() - interval '8 days')`);
    // 20/11: a cópia fora da máquina é o envio ao R2 (r2_ok), não mais o PC (puxado_em, de 5 h atrás, é ignorado)
    await pool.query(`INSERT INTO financas_backup (feito_em, ok, n8n_ok, n8n_workflows, puxado_em, tamanho_bytes, tabelas, restore_ok, restore_em, r2_ok)
      VALUES (now() - interval '2 hours', true, false, NULL, now() - interval '5 hours', 1048576, 30, NULL, NULL, false),
             (now() - interval '50 hours', true, true, 20, now() - interval '49 hours', 1048576, 30, true, now() - interval '49 hours', true),
             (now() - interval '74 hours', true, true, 20, now() - interval '73 hours', 1048576, 30, false, now() - interval '25 hours', NULL)`);
    const f = criarFontes(pool, 'http://painel', (async (u: string) => ({ ok: u.endsWith('/api/previsao'), status: 200, json: async () => ({ mesLabel: 'm' }) })) as any);
    expect(((await f.fatura()) as any[]).map((x) => [x.banco, x.dias])).toEqual([['B1', 2]]);
    expect(((await f.gasto()) as any[]).map((x) => x.id_transacao)).toEqual(['gx8', 'gx1', 'gx7']);
    expect(await f.ritmo()).toEqual({ mesLabel: 'm' });
    expect(await f.saude()).toHaveProperty('h_lancamentos');
    // auditoria 11/11: o técnico lê o teste de restore mais recente (o de 25 h atrás, que falhou), não o do backup mais novo
    expect(await f.backup()).toMatchObject({ restore_ok: false, h_desde_restore: 25, h_desde_offsite: 50 });
    // 29/12: o n8n saiu do backup — n8n_ok = false (linha de 2 h atrás) não conta como falha e a consulta não o lê mais
    const bk = (await f.backup()) as any;
    expect(Number(bk.falhas_24h)).toBe(0);
    expect(bk).not.toHaveProperty('h_desde_n8n');
    expect(bk).not.toHaveProperty('n8n_workflows');
    // 20/11: saldo da Serverspace no técnico — dias = saldo ÷ (custo mensal ÷ 30); erro na leitura não derruba o aviso
    const comSaldo = (ler: () => Promise<{ saldo: number; moeda: string }>) => criarFontes(pool, 'http://painel', undefined, undefined, undefined,
      { ler, custoMensal: 60, limiteDias: 15 });
    expect((await (comSaldo(async () => ({ saldo: 20, moeda: 'BRL' })) as any).tecnico()).servidor).toEqual({ saldo: 20, dias: 10, limiteDias: 15 });
    expect((await (comSaldo(async () => { throw new Error('HTTP 401'); }) as any).tecnico()).servidor)
      .toEqual({ saldo: null, dias: null, limiteDias: 15, erro: 'HTTP 401' });
    expect((await (f as any).tecnico()).servidor).toBeUndefined();
    // 22/10: a saúde traz qual tarefa falhou, quando e o erro (o aviso dizia só "Ingestão (worker)")
    await pool.query(`INSERT INTO pluggy_execucoes (tarefa, modo, inicio, fim, ok, erro) VALUES
      ('tesouro', 'real', now() - interval '2 hours', now() - interval '2 hours', false, 'fetch failed'),
      ('transacoes', 'dry-run', now() - interval '1 hours', now() - interval '1 hours', false, 'x')`);
    const falhas = ((await f.saude()) as any).falhas;
    expect(falhas).toHaveLength(1);
    expect(falhas[0]).toMatchObject({ tarefa: 'tesouro', erro: 'fetch failed' });
    expect(falhas[0].quando).toMatch(/^\d{2}\/\d{2} às \d{2}h\d{2}$/);
    // 23/10: falha que uma rodada seguinte da mesma tarefa resolveu não é mais aviso (nem na lista nem na contagem)
    await pool.query(`INSERT INTO pluggy_execucoes (tarefa, modo, inicio, fim, ok) VALUES ('tesouro', 'real', now() - interval '30 minutes', now() - interval '30 minutes', true)`);
    const depois = (await f.saude()) as any;
    expect(depois.falhas).toEqual([]);
    expect(Number(depois.worker_falhas_24h)).toBe(0);
    // 17/10: conexão parada pela Pluggy — sem auto-sync: aviso depois de 20 h; com auto-sync, só depois de 30 h
    await pool.query(`INSERT INTO pluggy_itens (item_id, banco, responsavel, last_updated_at, next_auto_sync_at) VALUES
      ('i1', 'Inter', 'M', now() - interval '77 hours', NULL),
      ('i2', 'Neon', 'A', now() - interval '21 hours', NULL),
      ('i3', 'Itau', 'M', now() - interval '25 hours', now() + interval '1 hour'),
      ('i4', 'Nubank', 'M', now() - interval '31 hours', now() + interval '1 hour'),
      ('i5', 'Bradesco', 'M', now() - interval '2 hours', NULL),
      ('i6', 'Velho', 'M', now() - interval '200 hours', NULL)`);
    // 17/10: conexão com todas as contas desligadas (ex.: apagada no Meu Pluggy) não é aviso
    await pool.query(`INSERT INTO pluggy_contas (account_id, item_id, banco, responsavel, forma, ativo) VALUES
      ('a1', 'i1', 'Inter', 'M', 'Débito', true), ('a2', 'i2', 'Neon', 'A', 'Crédito', true), ('a3', 'i3', 'Itau', 'M', 'Débito', true),
      ('a4', 'i4', 'Nubank', 'M', 'Crédito', true), ('a5', 'i5', 'Bradesco', 'M', 'Débito', true),
      ('a6', 'i6', 'Velho', 'M', 'Débito', false), ('a7', 'i6', 'Velho', 'M', 'Crédito', false)`);
    expect(((await f.saude()) as any).conexoes.map((c: any) => [c.banco, Math.round(c.horas)])).toEqual([['Inter', 77], ['Nubank', 31], ['Neon', 21]]);
    expect(await f.backup()).toMatchObject({ tamanho: 1048576, tabelas: 30, falhas_24h: 0 });
    const fora = criarFontes(pool, 'http://painel', (async () => ({ ok: false, status: 502, json: async () => ({}) })) as any);
    await expect(fora.ritmo()).rejects.toThrow('painel HTTP 502');
  });

  it('29/12: falha de um banco só chega ao aviso com o motivo; e as atualizações da VPS', async () => {
    const f = criarFontes(pool, 'http://x', (async () => ({ ok: true, json: async () => ({}) })) as any);
    await pool.query(`DELETE FROM pluggy_execucoes`);
    const nova = (tarefa: string, erro: string | null, contagens: object) => pool.query(
      `INSERT INTO pluggy_execucoes (tarefa, modo, inicio, fim, ok, contagens, erro) VALUES ($1, 'real', now() - interval '1 hour', now(), false, $2, $3)`,
      [tarefa, JSON.stringify(contagens), erro]);
    await nova('saldos', null, { falhas: ['B1/R/Débito: Pluggy HTTP 504 em /auth', 'B1/R/Débito: Pluggy HTTP 504 em /auth'] });
    await nova('itens', 'caiu tudo', {});
    await nova('faturas', null, {});
    let t = await (f as any).tecnico();
    const motivo = Object.fromEntries(t.saude.falhas.map((x: any) => [x.tarefa, x.erro]));
    expect(motivo).toEqual({ saldos: 'B1/R/Débito: Pluggy HTTP 504 em /auth', itens: 'caiu tudo', faturas: null });
    await pool.query(`DELETE FROM pluggy_execucoes`);

    expect(t.atualizacoes).toBeNull(); // nunca medido
    await pool.query(`INSERT INTO financas_servidor (verificado_em, listas_em, seguranca, seguranca_desde, imagens)
      VALUES (now() - interval '2 hours', now() - interval '30 hours', 4, now() - interval '3 days 1 hour', '["postgres"]')`);
    t = await (f as any).tecnico();
    expect(t.atualizacoes).toMatchObject({ h_verificado: 2, h_listas: 30, seguranca: 4, dias_seguranca: 3, dias_reinicio: null, imagens: ['postgres'] });
    expect(typeof t.atualizacoes.dia).toBe('number');
  });
});
