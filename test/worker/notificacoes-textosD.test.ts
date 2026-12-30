import { describe, expect, it } from 'vitest';
import { reais } from '../../src/lib/emPalavras';
import { barraTrilha, montarAlertasMeta, montarTecnico } from '../../src/worker/notificacoes/textosD';
import { estadoMeta } from '../../src/lib/metaMes';

const brl = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

const saudeOk = { h_lancamentos: 5, h_investimentos: 5, h_faturas: 5, h_worker_ok: 3, worker_falhas_24h: 0, ultimo_lancamento: 'x' };
const backupOk = { h_desde_ok: 5, h_desde_offsite: 1, tamanho: 1, tabelas: 1, falhas_24h: 0, ultimo_erro: null };

describe('técnico', () => {
  it('tudo bem: null', () => {
    expect(montarTecnico({ saude: saudeOk as any, backup: backupOk as any, consentimentos: [] })).toBeNull();
  });
  it('auditoria 11/11: teste de restore que falhou ou que não roda há mais de 9 dias entra no aviso técnico', () => {
    const tec = (b: object) => montarTecnico({ saude: saudeOk as any, backup: { ...backupOk, ...b } as any, consentimentos: [] });
    expect(tec({ restore_ok: true, h_desde_restore: 50 })).toBeNull();
    expect(tec({ restore_ok: false, h_desde_restore: 50 })).toContain('🔴 Teste de restore do backup falhou (há 50h)');
    expect(tec({ restore_ok: true, h_desde_restore: 240 })).toContain('🔴 Teste de restore do backup não roda há 10 dias');
    expect(tec({ restore_ok: null, h_desde_restore: null })).toContain('🔴 Teste de restore do backup nunca rodou');
  });
  it('🔴 para o que quebrou, 🟡 para consentimento a vencer, 🔴 para vencido', () => {
    const t = montarTecnico({ saude: { ...saudeOk, worker_falhas_24h: 1 } as any, backup: backupOk as any, consentimentos: [{ banco: 'B1', responsavel: 'R', dias: 10 }, { banco: 'B2', responsavel: 'R', dias: -1 }] })!;
    expect(t).toBe([
      '🔴 *Aviso técnico* · Ingestão (worker): 1 rodada(s) com falha nas últimas 24h, e mais 2', '',
      '🔴 Ingestão (worker): 1 rodada(s) com falha nas últimas 24h',
      '🟡 Consentimento do B1 (R) na Pluggy vence em 10 dias',
      '🔴 Consentimento do B2 (R) na Pluggy venceu',
    ].join('\n'));
  });
  // 20/11: saldo pré-pago da Serverspace (sem saldo a VPS para); valores inventados
  it('saldo da Serverspace: nada com folga; 🟡 abaixo do limite; 🔴 com menos de 3 dias ou sem conseguir ler', () => {
    const tec = (servidor: object) => montarTecnico({ saude: saudeOk as any, backup: backupOk as any, consentimentos: [], servidor: servidor as any });
    expect(tec({ saldo: 80, dias: 48, limiteDias: 15 })).toBeNull();
    const amarelo = tec({ saldo: 20, dias: 12, limiteDias: 15 })!;
    expect(amarelo).toContain(`🟡 Saldo da Serverspace: ${brl(20)} (~12 dias), recarregar no painel antes que a máquina pare`);
    expect(amarelo.split('\n')[0]).toBe(`🟡 *Aviso técnico* · Saldo da Serverspace: ${brl(20)} (~12 dias)`);
    expect(tec({ saldo: 3.1, dias: 1.9, limiteDias: 15 })).toContain(`🔴 Saldo da Serverspace: ${brl(3.1)} (~1 dia), recarregar já: sem saldo a máquina para`);
    expect(tec({ saldo: null, dias: null, limiteDias: 15, erro: 'HTTP 401' })).toContain('🔴 Saldo da Serverspace: não consegui ler (HTTP 401)');
  });
  it('D-M3: consentimento que vence hoje ou amanhã diz isso (não "em 0 dias")', () => {
    const t = montarTecnico({ saude: saudeOk as any, backup: backupOk as any, consentimentos: [{ banco: 'B1', responsavel: 'R', dias: 0 }, { banco: 'B2', responsavel: 'R', dias: 1 }] })!;
    expect(t).toContain('🟡 Consentimento do B1 (R) na Pluggy vence hoje');
    expect(t).toContain('🟡 Consentimento do B2 (R) na Pluggy vence amanhã');
  });
  it('S2/17/10: conexão parada vem da saúde, uma linha 🔴 por banco com o que fazer', () => {
    const t = montarTecnico({ saude: { ...saudeOk, conexoes: [{ banco: 'B1', responsavel: 'R', horas: 94.5 }, { banco: 'B2', responsavel: 'R', horas: 37 }] } as any, backup: backupOk as any, consentimentos: [] })!;
    expect(t).toContain('🔴 B1 (R): sem atualizar há 3 dias, abrir o Meu Pluggy e atualizar a conexão');
    expect(t).toContain('🔴 B2 (R): sem atualizar há 37 h, abrir o Meu Pluggy e atualizar a conexão');
    // B1 aparece no título (19/10) e na linha dele
    expect(t.match(/B1/g)).toHaveLength(2);
    expect(montarTecnico({ saude: { ...saudeOk, conexoes: [] } as any, backup: backupOk as any, consentimentos: [] })).toBeNull();
  });
  it('bot: falhas e modelo sumido viram linhas 🔴; zerado não aparece', () => {
    const t = montarTecnico({ saude: saudeOk as any, backup: backupOk as any, consentimentos: [], bot: { falhas24h: 2, modelosSumidos: ['m-velho'] } })!;
    expect(t).toContain('🔴 Bot: 2 pergunta(s) com falha nas últimas 24h');
    expect(t).toContain('🔴 Bot: modelo m-velho não existe mais na Groq');
    expect(montarTecnico({ saude: saudeOk as any, backup: backupOk as any, consentimentos: [], bot: { falhas24h: 0, modelosSumidos: [] } })).toBeNull();
  });
});

describe('barra da trilha', () => {
  it('quatro fases', () => {
    expect([1, 2, 3, 4].map(barraTrilha)).toEqual(['▰▱▱▱', '▰▰▱▱', '▰▰▰▱', '▰▰▰▰']);
  });
});

// 15/10: meta (de gastos desde 17/10) — mensagem 2×/semana e alertas na hora (valores inventados)
describe('meta de gastos', () => {
  const est = (gasto: number, previstoFim: number) => estadoMeta({ meta: 4000, gasto, previstoFim, diaHoje: 15, diasNoMes: 30 });
  it('alertas: texto de cada um, tudo numa mensagem; guarda a memória; nada novo = sem mensagem', () => {
    const d = { mes: '2026-10', mesLabel: 'out/26', estado: est(3300, 4300), orcamento: [{ item: 'Mercado', emoji: '🛒', teto: 1000, gasto: 820 }] };
    const r = montarAlertasMeta(d, null, 'L');
    // 29/12: a frase inteira só do mais grave; os outros, numa linha
    expect(r.texto).toBe([
      '🟡 *O combinado do mês está quase no fim* · e mais 2 avisos',
      `O combinado é gastar até ${reais(4000)} no mês, e já foram ${reais(3300)}. Faltam 15 dias para o mês acabar.`,
      'Também: os gastos do mês vão passar do combinado e Mercado está quase no limite',
      '👉 L',
    ].join('\n\n'));
    expect(r.temMeta).toBe(true);
    expect(montarAlertasMeta(d, r.estado, 'L')).toEqual({ texto: null, estado: r.estado, temMeta: false });
    // 16/10: só teto do orçamento → o gráfico é o das barras, não a linha da meta
    expect(montarAlertasMeta({ ...d, estado: null }, null, 'L').temMeta).toBe(false);
    expect(montarAlertasMeta({ ...d, estado: est(4100, 4400) }, r.estado, 'L').texto).toContain(`O combinado era gastar até ${reais(4000)}, e já foram ${reais(4100)}: ${reais(100)} a mais.`);
  });
});

// 19/10: toda mensagem abre com um título — bolinha do tom (🟢 bom, 🟡 atenção, 🔴 ruim) + assunto em negrito —
// para a primeira linha da notificação já dizer do que se trata e se é bom ou ruim. Bolinha sempre no começo da
// linha (no fim, o WhatsApp a jogava sozinha para a linha de baixo).
describe('títulos (19/10)', () => {
  const primeira = (t: string | null) => (t ?? '').split('\n')[0];
  it('alertas: o título é o aviso mais grave; os outros contam no detalhe', () => {
    const est = (gasto: number, previstoFim: number) => estadoMeta({ meta: 4000, gasto, previstoFim, diaHoje: 15, diasNoMes: 30 });
    const orc = (gasto: number) => [{ item: 'Mercado', emoji: '🛒', teto: 1000, gasto }];
    const a = (e: any, o: any[]) => primeira(montarAlertasMeta({ mes: '2026-10', mesLabel: 'out/26', estado: e, orcamento: o }, null, 'L').texto);
    expect(a(est(4100, 4600), orc(850))).toBe('🔴 *Os gastos do mês passaram do combinado* · e mais 1 aviso');
    expect(a(null, orc(1100))).toBe('🔴 *Mercado passou do combinado*');
    expect(a(est(3300, 3900), [])).toBe('🟡 *O combinado do mês está quase no fim*');
    expect(a(est(1500, 4300), [])).toBe('🟡 *Se continuar assim, vai passar do combinado*');
    expect(a(null, orc(850))).toBe('🟡 *Mercado está quase no limite*');
  });
  it('técnico: o primeiro problema no título, sem a instrução', () => {
    const ok = { h_lancamentos: 5, h_investimentos: 5, h_faturas: 5, h_worker_ok: 5, worker_falhas_24h: 0, ultimo_lancamento: 'x' };
    const bk = { h_desde_ok: 5, h_desde_offsite: 5, tamanho: 1048576, tabelas: 30, falhas_24h: 0, ultimo_erro: null };
    const t = montarTecnico({ saude: { ...ok, conexoes: [{ banco: 'Inter', responsavel: 'Matheus', horas: 80 }] }, backup: bk, consentimentos: [{ banco: 'Neon', responsavel: 'Ariane', dias: 5 }] });
    expect(primeira(t)).toBe('🔴 *Aviso técnico* · Inter (Matheus): sem atualizar há 3 dias, e mais 1');
    expect(primeira(montarTecnico({ saude: ok, backup: bk, consentimentos: [{ banco: 'Neon', responsavel: 'Ariane', dias: 5 }] })))
      .toBe('🟡 *Aviso técnico* · Consentimento do Neon (Ariane) na Pluggy vence em 5 dias');
  });
});

// 29/12: o banco parou de devolver um investimento — o valor fica, e o Matheus é avisado (sem repetir todo dia)
describe('técnico: investimento que o banco parou de informar', () => {
  const com = (dias: number) => montarTecnico({ saude: saudeOk as any, backup: backupOk as any, consentimentos: [],
    parados: [{ banco: 'B1', responsavel: 'R', nomes: 'T1 e T2', valor: 100, desde: '19/10', dias }] });
  it('diz o banco, os nomes, desde quando, o valor mantido e o que fazer', () => {
    const t = com(1)!;
    expect(t).toContain('🟡 B1 (R) parou de informar T1 e T2 desde 19/10');
    expect(t).toContain('Mantive o último valor');
    expect(t).toContain('Meu Pluggy');
  });
  it('avisa nos 3 primeiros dias e depois uma vez por semana', () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8, 13, 14].filter((d) => com(d) !== null)).toEqual([1, 2, 3, 7, 14]);
  });
});

// Revisão 29/12: a atualização automática da VPS ficou meses desligada sem ninguém saber
describe('técnico: atualizações da VPS', () => {
  const ok = { h_verificado: 5, h_listas: 10, seguranca: 0, dias_seguranca: null, dias_reinicio: null, imagens: [], dia: 15 };
  const com = (a: object | null | undefined) => montarTecnico({ saude: saudeOk as any, backup: backupOk as any, consentimentos: [], atualizacoes: a as any });
  it('tudo em dia, ou fonte antiga sem o campo: calado', () => {
    expect(com(ok)).toBeNull();
    expect(com(undefined)).toBeNull();
  });
  it('sem medição, ou medição parada, avisa: silêncio não prova que está em dia', () => {
    expect(com(null)).toContain('a checagem diária parou');
    expect(com({ ...ok, h_verificado: 51 })).toContain('a checagem diária parou');
  });
  it('lista de pacotes velha e correção de segurança parada há 3 dias', () => {
    expect(com({ ...ok, h_listas: 80 })).toContain('a atualização automática parou');
    expect(com({ ...ok, seguranca: 4, dias_seguranca: 2 })).toBeNull();
    expect(com({ ...ok, seguranca: 4, dias_seguranca: 3 })).toContain('VPS com 4 correções de segurança pendentes há 3 dias');
    expect(com({ ...ok, seguranca: 1, dias_seguranca: 5 })).toContain('VPS com 1 correção de segurança pendente há 5 dias');
  });
  it('reinício pendente: depois de uma semana, uma vez por semana', () => {
    expect([0, 6, 7, 8, 14].filter((d) => com({ ...ok, dias_reinicio: d }) !== null)).toEqual([7, 14]);
  });
  it('imagens com versão nova só nos 3 primeiros dias do mês', () => {
    const im = { ...ok, imagens: ['postgres', 'cloudflared'] };
    expect(com({ ...im, dia: 2 })).toContain('Versão nova de postgres e cloudflared');
    expect(com({ ...im, dia: 4 })).toBeNull();
  });
});
