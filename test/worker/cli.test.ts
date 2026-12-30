import { describe, expect, it } from 'vitest';
import { AGENDA, lerArgs, lerModo } from '../../src/worker/cli';

describe('lerModo', () => {
  it('só "real" liga o modo real; qualquer outra coisa é sombra', () => {
    expect([lerModo('real'), lerModo(undefined), lerModo('REAL'), lerModo('')]).toEqual(['real', 'sombra', 'sombra', 'sombra']);
  });
});

describe('lerArgs', () => {
  it('sem argumento é o agendador', () => {
    expect(lerArgs([])).toEqual({ tarefa: 'agendar', dryRun: false });
  });
  it('tarefa com opções', () => {
    expect(lerArgs(['transacoes', '--dry-run', '--desde', '2024-10-01', '--limite', '0.5']))
      .toEqual({ tarefa: 'transacoes', dryRun: true, desde: '2024-10-01', limite: 0.5 });
    expect(lerArgs(['transacoes', '--desde', '2026-06-01', '--so-existentes'])).toEqual({ tarefa: 'transacoes', dryRun: false, desde: '2026-06-01', soExistentes: true });
  });
  it('rejeita tarefa, data e limite inválidos', () => {
    expect(() => lerArgs(['apagar-tudo'])).toThrow(/tarefa/);
    expect(() => lerArgs(['transacoes', '--desde', '01/10/2024'])).toThrow(/desde/);
    expect(() => lerArgs(['transacoes', '--limite', '2'])).toThrow(/limite/);
  });
});

describe('AGENDA', () => {
  it('cobre as cinco tarefas; sem pedir atualização de item (17/10: item do Meu Pluggy não aceita PATCH)', () => {
    // 14/11: 'tesouro' saiu (o Inter voltou pela segunda conta da Pluggy)
    expect(new Set(AGENDA.map(([, t]) => t))).toEqual(new Set(['transacoes', 'faturas', 'investimentos', 'saldos', 'itens']));
  });
  it('as quatro ingestões rodam de manhã e terminam antes do diário das 8h', async () => {
    // 29/12: Santander, Neon e Nubank passaram a sincronizar depois das 22h05; o diário saía com o saldo da véspera
    const { AGENDA_NOTIF } = await import('../../src/worker/cli');
    const diario = AGENDA_NOTIF.find(([, b]) => b === 'diario')![0].split(' ');
    const minDiario = Number(diario[1]) * 60 + Number(diario[0]);
    for (const t of ['transacoes', 'faturas', 'investimentos', 'saldos']) {
      const [min, horas] = AGENDA.find(([, x]) => x === t)![0].split(' ');
      const deManha = horas.split(',').map((h) => Number(h) * 60 + Number(min)).filter((m) => m < minDiario);
      expect(deManha.length, t).toBe(1);
      expect(minDiario - deManha[0], t).toBeGreaterThanOrEqual(20);
      expect(minDiario - deManha[0], t).toBeLessThanOrEqual(60);
    }
  });
  it('lê o estado das conexões pouco antes do aviso técnico das 12h30', async () => {
    // 15/11: o Inter atualiza na Pluggy às 00h36; com `itens` só das 14h às 22h, o técnico das 12h30 lia o estado
    // das 22h09 da véspera e dizia "sem atualizar há 36 h" com a conexão em dia
    const { AGENDA_NOTIF } = await import('../../src/worker/cli');
    const [, minTec, horaTec] = /^(\d+) (\d+) /.exec(AGENDA_NOTIF.find(([, b]) => b === 'tecnico')![0])!.map(Number);
    const [min, horas] = AGENDA.find(([, t]) => t === 'itens')![0].split(' ');
    const lista = horas.split(',').flatMap((h) => {
      const [a, b] = h.split('-').map(Number);
      return Array.from({ length: (b ?? a) - a + 1 }, (_, i) => a + i);
    });
    const antes = lista.map((h) => (horaTec - h) * 60 + (minTec - Number(min))).filter((d) => d > 0);
    expect(Math.min(...antes)).toBeLessThanOrEqual(30);
  });
});

describe('notificações (C2)', () => {
  it('aceita notif-<bot> com --dry-run; recusa bot desconhecido e opção de ingestão', async () => {
    expect(lerArgs(['notif-ritmo', '--dry-run'])).toEqual({ tarefa: 'notif-ritmo', dryRun: true });
    expect(lerArgs(['notif-backup'])).toEqual({ tarefa: 'notif-backup', dryRun: false });
    expect(() => lerArgs(['notif-xyz'])).toThrow('tarefa desconhecida');
    expect(() => lerArgs(['notif-gasto', '--desde', '2026-01-01'])).toThrow('opção desconhecida');
  });
  it('agenda nos horários do n8n', async () => {
    const { AGENDA_NOTIF } = await import('../../src/worker/cli');
    // 17/10: o Telegram saiu (bots 02–12 desligados no n8n); os 5 do C2 em sombra saíram da agenda
    expect(AGENDA_NOTIF).toEqual([
      // 29/12: mensagens curtas às 8h, 12h e 17h
      ['0 8 * * *', 'diario'], ['10 8 * * *', 'aviso'], ['25 8 * * *', 'aviso'],
      ['0 12 * * 1', 'semanal'], ['0 12 * * 2', 'meta'], ['0 12 * * 3', 'trilha'], ['0 12 * * 4', 'resumo-mes'], ['0 12 * * 5', 'tetos'],
      ['0 12 1 * *', 'mensal'], ['0 12 2 * *', 'mes-novo'], ['0 17 * * *', 'vence'], ['30 12 * * *', 'tecnico'],
      ['50 16 * * *', 'alerta-meta'], ['16 8 * * *', 'alerta-meta'],
      ['45 16,22 * * *', 'gasto']]);
    expect(lerArgs(['notif-alerta-meta', '--dry-run'])).toEqual({ tarefa: 'notif-alerta-meta', dryRun: true });
    expect(lerArgs(['notif-diario', '--dry-run'])).toEqual({ tarefa: 'notif-diario', dryRun: true });
  });
});


describe('--png (D2)', () => {
  it('notificação aceita --png <arquivo> só com --dry-run', () => {
    expect(lerArgs(['notif-diario', '--dry-run', '--png', '/tmp/d.png'])).toEqual({ tarefa: 'notif-diario', dryRun: true, png: '/tmp/d.png' });
    expect(() => lerArgs(['notif-diario', '--png', '/tmp/d.png'])).toThrow(/--png só com --dry-run/);
    expect(() => lerArgs(['notif-diario', '--dry-run', '--png'])).toThrow(/--png precisa de um arquivo/);
    // D2-M9: o container roda como "node" e só /tmp é gravável — nome solto vai para /tmp
    expect(lerArgs(['notif-diario', '--dry-run', '--png', 'd.png']).png).toBe('/tmp/d.png');
  });
});

// 22/10: pergunta ao Zeca pela linha de comando (não manda, não grava)
describe('bot-perguntar', () => {
  it('pergunta e a mensagem citada opcional', async () => {
    const { lerArgs } = await import('../../src/worker/cli');
    expect(lerArgs(['bot-perguntar', 'por que vermelho?', '--citada', '🔴 linha'])).toEqual({ tarefa: 'bot-perguntar', dryRun: true, pergunta: 'por que vermelho?', citada: '🔴 linha' });
    expect(() => lerArgs(['bot-perguntar'])).toThrow('precisa da pergunta');
  });
});
