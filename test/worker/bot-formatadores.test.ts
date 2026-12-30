import { describe, expect, it } from 'vitest';
import { reais } from '../../src/lib/emPalavras';
import { caminhoDa, formatar, graficoDaFerramenta, NOMES_FERRAMENTAS, TOOLS } from '../../src/worker/bot/ferramentas';
import { resolverCategoria } from '../../src/worker/bot/locais';
import { CATEGORIAS_PAINEL, traduzCategoria } from '../../src/lib/format';
import { CATEGORIAS_GASTO } from '../../src/lib/grupos';

const brl = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

describe('ferramentas', () => {
  it('8 ferramentas, schema com nome e parâmetros', () => {
    expect(NOMES_FERRAMENTAS).toEqual(['situacao_mes', 'gasto_periodo', 'maiores_gastos', 'comparar', 'faturas', 'contas_do_mes', 'trilha', 'simular_compra', 'investimentos',
      'buscar_lancamentos', 'propor_categoria', 'propor_conta_avulsa', 'propor_gasto_dinheiro', 'consultar', 'calcular', 'mensagens_do_zeca']);
    expect(TOOLS.every((t: any) => t.type === 'function' && t.function.parameters)).toBe(true);
  });
  it('caminho: query com período, pessoa ("eu" vira quem perguntou) e grupo; nome desconhecido → null', () => {
    expect(caminhoDa('gasto_periodo', { periodo: 'este_mes', pessoa: 'eu', grupo: 'Mercado' }, 'Ariane')).toBe('/api/bot/gasto?periodo=este_mes&pessoa=Ariane&grupo=Mercado');
    expect(caminhoDa('comparar', { periodo_a: 'este_mes', periodo_b: 'mes_passado', grupo: 'Mercado' }, 'Matheus')).toBe('/api/bot/comparar?periodo=este_mes&periodo_b=mes_passado&pessoa=casal&grupo=Mercado');
    expect(caminhoDa('comparar', { periodo_a: 'este_mes', periodo_b: 'mes_passado' }, 'Matheus')).toBe('/api/bot/comparar?periodo=este_mes&periodo_b=mes_passado&pessoa=casal');
    expect(caminhoDa('simular_compra', { valor_total: 3000, parcelas: 10 }, 'Matheus')).toBe('/api/bot/simular?valor_total=3000&parcelas=10');
    expect(caminhoDa('trilha', {}, 'Matheus')).toBe('/api/bot/trilha');
    expect(caminhoDa('apagar_tudo', {}, 'Matheus')).toBeNull();
  });
});

describe('formatar (texto montado da trava)', () => {
  it('gasto_periodo', () => {
    expect(formatar('gasto_periodo', { periodo: 'out/26', pessoa: 'casal', grupo: null, total: 450, itens: [{ nome: 'Mercado', valor: 400 }, { nome: 'Comer fora', valor: 50 }], link: '/gastos' }, 'https://p'))
      .toBe([`💰 Gasto em out/26 (casal): *${brl(450)}*`, `• Mercado: ${brl(400)}`, `• Comer fora: ${brl(50)}`, '', '👉 https://p/gastos'].join('\n'));
    // 20/10 (L2): a dívida antiga vem fora do total e o Zeca diz quanto foi, à parte
    expect(formatar('gasto_periodo', { periodo: 'out/26', pessoa: 'casal', grupo: null, total: 450, divida: 640, itens: [{ nome: 'Mercado', valor: 450 }], link: '/gastos' }, 'https://p'))
      .toContain(`• Mercado: ${brl(450)}\n🏦 Fora do total: ${brl(640)} pagando dívida antiga`);
  });
  it('situacao_mes, simular_compra (cabe e não cabe), trilha', () => {
    expect(formatar('situacao_mes', { mesLabel: 'out/26', dapraGastarHoje: 50, ritmoAtualDia: 80, diasRestantes: 10, fechaCom: -500, saiDoVermelho: null, link: '/' }, 'https://p'))
      .toContain(`💸 out/26 (casal): *hoje dá pra gastar ${reais(50)}*`);
    // 29/12: um número só; a resposta diz qual limite vale, o saldo (com a data, se velho) e a meta
    const t = formatar('situacao_mes', { mesLabel: 'out/26', dapraGastarHoje: 50, limitadoPor: 'meta', ritmoAtualDia: 80, diasRestantes: 10, fechaCom: 500, nessePassoFechaEm: -20,
      saldoNasContas: 900, saldoVelho: 'B (X) de 27/12', meta: { meta: 4000, gasto: 3000 }, saiDoVermelho: null, link: '/' }, 'https://p');
    expect(t).toContain(`*hoje dá pra gastar ${reais(50)}* sem passar do combinado do mês.`);
    expect(t).toContain(`🏦 Juntando as contas, tem ${brl(900)}\n⏱️ Saldo do B (X) de 27/12`);
    expect(t).toContain(`🎯 O combinado é gastar até ${reais(4000)} no mês, e já foram ${reais(3000)}`);
    expect(t).toContain(`📈 No fim do mês deve ter ${reais(500)} na conta, pelo jeito que vocês costumam gastar`);
    expect(t).not.toContain('Se continuar como nestes dias'); // 29/12: dois finais opostos na mesma resposta confundiam
    // auditoria 18/10: sem faixa calibrada é "pela média"; calibrada afirma
    const sit = { mesLabel: 'out/26', dapraGastarHoje: 50, ritmoAtualDia: 80, diasRestantes: 10, fechaCom: -500, link: '/' };
    expect(formatar('situacao_mes', { ...sit, saiDoVermelho: null }, 'https://p')).toContain('🗓️ Se nada mudar, não sai do vermelho nos próximos 24 meses');
    expect(formatar('situacao_mes', { ...sit, saiDoVermelho: 'mai/27', calibrada: false }, 'https://p')).toContain('🗓️ Se nada mudar, sai do vermelho em mai/27');
    expect(formatar('situacao_mes', { ...sit, saiDoVermelho: null, calibrada: true }, 'https://p')).toContain('🗓️ Não sai do vermelho nos próximos 24 meses');
    // N11: no último dia também (era sempre 0 e sumia); sem a linha do ritmo
    const ult = formatar('situacao_mes', { mesLabel: 'out/26', dapraGastarHoje: 70, ritmoAtualDia: 80, diasRestantes: 0, fechaCom: 100, saiDoVermelho: null, link: '/' }, 'https://p');
    expect(ult).toContain(`*hoje dá pra gastar ${reais(70)}*`);
    expect(ult).not.toContain('por dia');
    expect(formatar('simular_compra', { valorTotal: 3000, parcelas: 10, parcela: 300, cabe: true, mesQueFura: null, aprofunda: 0, link: '/simulador' }, 'https://p'))
      .toContain('✅ Cabe');
    expect(formatar('simular_compra', { valorTotal: 3000, parcelas: 10, parcela: 300, cabe: false, mesQueFura: 'jan/27', aprofunda: 900, link: '/simulador' }, 'https://p'))
      .toContain('❌ Não cabe: jan/27 vai para o vermelho');
    expect(formatar('trilha', { fase: 1, titulo: 'Sair das dívidas', proximoPasso: 'Pagar a fatura.', reserva: { aplicado: 100, meta: 1000 }, link: '/trilha' }, 'https://p'))
      .toContain('🧭 Fase 1 de 4 ▰▱▱▱: Sair das dívidas');
  });
  it('todo formatador termina com o link e não tem NaN', () => {
    const exemplos: Record<string, any> = {
      maiores_gastos: { periodo: 'hoje', pessoa: 'casal', grupo: null, itens: [{ data: '11/10', valor: 10, descricao: 'X', pessoa: 'Ariane' }], link: '/buscar' },
      comparar: { a: 'out/26', b: 'set/26', pessoa: 'casal', totalA: 10, totalB: 20, diferenca: -10, pct: -50, grupos: [{ nome: 'Mercado', a: 10, b: 20, diferenca: -10 }], link: '/gastos' },
      faturas: { itens: [{ banco: 'B', pessoa: 'Ariane', total: 100, vencimento: '15/10', situacao: 'a_vencer', falta: 100 }], total: 100, link: '/faturas' },
      contas_do_mes: { mesLabel: 'out/26', pagas: [{ nome: 'Luz', valor: 100 }], falta: [{ nome: 'Água', valor: 80, vence: 20 }], aConfirmar: [], totalFalta: 80, link: '/contas' },
    };
    for (const [n, d] of Object.entries(exemplos)) {
      const t = formatar(n, d, 'https://p');
      expect(t.endsWith(`👉 https://p${d.link}`)).toBe(true);
      expect(t).not.toMatch(/NaN|undefined/);
    }
  });
});

describe('gráfico da ferramenta', () => {
  it('gasto_periodo e comparar têm barras; o resto não', () => {
    expect(graficoDaFerramenta('gasto_periodo', { periodo: 'out/26', itens: [{ nome: 'Mercado', valor: 400 }] })).toContain('class="barra"');
    expect(graficoDaFerramenta('comparar', { a: 'out/26', b: 'set/26', grupos: [{ nome: 'Mercado', a: 10, b: 20, diferenca: -10 }] })).toContain('class="media"');
    expect(graficoDaFerramenta('trilha', {})).toBeNull();
  });
});

describe('faturas (N4: a última fechada de cada cartão, com situação)', () => {
  it('a pagar = o que falta das a vencer e em atraso; parcelada e paga aparecem com o rótulo', () => {
    const t = formatar('faturas', { itens: [
      { banco: 'A', pessoa: 'Ariane', total: 480, vencimento: '02/10', situacao: 'parcelada', falta: 0 },
      { banco: 'B', pessoa: 'Matheus', total: 800, vencimento: '20/10', situacao: 'a_vencer', falta: 500 },
      { banco: 'C', pessoa: 'Matheus', total: 300, vencimento: '04/10', situacao: 'atrasada', falta: 200 },
      { banco: 'D', pessoa: 'Ariane', total: 170, vencimento: '05/10', situacao: 'paga', falta: 0 },
    ], total: 700, link: '/faturas' }, 'https://p');
    expect(t).toContain(`💳 Faturas a pagar (casal): *${brl(700)}*`);
    expect(t).toContain(`🔸 B (Matheus): falta ${brl(500)} de ${brl(800)}, vence 20/10`);
    expect(t).toContain(`🔴 C (Matheus): falta ${brl(200)} de ${brl(300)}, venceu 04/10 (em atraso)`);
    expect(t).toContain(`🧩 A (Ariane): ${brl(480)} de 02/10, parcelada`);
    expect(t).toContain(`✅ D (Ariane): ${brl(170)} de 05/10, paga`);
  });
  it('nada a pagar: frase própria', () => {
    expect(formatar('faturas', { itens: [{ banco: 'D', pessoa: 'Ariane', total: 10, vencimento: '05/10', situacao: 'paga', falta: 0 }], total: 0, link: '/faturas' }, 'https://p'))
      .toContain('💳 Nenhuma fatura a pagar agora');
  });
});

describe('percentual em pt-BR (E1)', () => {
  it('comparar diz quanto a mais, em reais', () => {
    const t = formatar('comparar', { a: 'out/26', b: 'set/26', pessoa: 'casal', totalA: 135.2, totalB: 100, diferenca: 35.2, pct: 35.2, grupos: [], link: '/gastos' }, 'https://p');
    expect(t).toContain(' a mais');
  });
});

describe('ferramentas de ação (E2)', () => {
  it('schema tem as 3 novas; nenhuma ferramenta grava (nomes)', () => {
    expect(NOMES_FERRAMENTAS).toEqual(expect.arrayContaining(['buscar_lancamentos', 'propor_categoria', 'propor_conta_avulsa']));
    expect(NOMES_FERRAMENTAS.some((n) => /executar|gravar|salvar|desfaz/i.test(n))).toBe(false);
  });
  // 27/10: a categoria deixou de ser enum (a lista era 40% dos tokens); quem só aceita a da lista é o código
  it('propor_categoria: escopo este|pessoa|texto; categoria pelo nome, validada no código', () => {
    const t: any = TOOLS.find((x: any) => x.function.name === 'propor_categoria');
    expect(t.function.parameters.properties.escopo.enum).toEqual(['este', 'pessoa', 'texto']);
    expect(t.function.parameters.properties.categoria).toMatchObject({ type: 'string' });
    expect(resolverCategoria('Mercado', CATEGORIAS_PAINEL)).toBe('Groceries');
    expect(resolverCategoria('Inexistente', CATEGORIAS_PAINEL)).toBeNull();
  });
});

describe('💵 nas respostas de gasto (E3)', () => {
  it('gasto_periodo mostra quanto foi em dinheiro', () => {
    const t = formatar('gasto_periodo', { periodo: 'out/26', pessoa: 'casal', grupo: null, total: 370, totalDinheiro: 70, itens: [{ nome: 'Mercado', valor: 350, dinheiro: 50 }, { nome: 'Lazer', valor: 20, dinheiro: 0 }], link: '/gastos' }, 'https://p');
    expect(t).toContain(`💰 Gasto em out/26 (casal): *${brl(370)}* (💵 ${brl(70)})`);
    expect(t).toContain(`• Mercado: ${brl(350)} (💵 ${brl(50)})`);
    expect(t).toContain(`• Lazer: ${brl(20)}\n`);
  });
  it('schema tem propor_gasto_dinheiro com categoria (pelo nome do painel) obrigatória', () => {
    const t: any = TOOLS.find((x: any) => x.function.name === 'propor_gasto_dinheiro');
    expect(t.function.parameters.properties.categoria).toMatchObject({ type: 'string' });
    expect(t.function.parameters.required).toEqual(['valor', 'descricao', 'categoria']);
  });
});

describe('revisão E3: categorias do gasto em dinheiro', () => {
  it('só categorias de gasto (sem fatura, salário, investimento), pelo código ou pelo nome', () => {
    expect(resolverCategoria('Mercado', CATEGORIAS_GASTO)).toBe('Groceries');
    for (const c of ['Credit card payment', 'Salary', 'Investments', 'Income']) {
      expect(resolverCategoria(c, CATEGORIAS_GASTO)).toBeNull();
      expect(resolverCategoria(traduzCategoria(c), CATEGORIAS_GASTO)).toBeNull();
    }
  });
});

describe('investimentos (S6: substitui o Bot 04)', () => {
  it('total, por tipo e maiores, com link', () => {
    const t = formatar('investimentos', { total: 2216, porTipo: [{ tipo: 'Renda fixa', total: 1500 }, { tipo: 'Ações', total: 716 }],
      maiores: [{ nome: 'CDB X', valor: 1000 }], link: '/investimentos' }, 'https://p');
    expect(t).toContain(`💼 Investimentos: *${brl(2216)}*`);
    expect(t).toContain(`• Renda fixa: ${brl(1500)}`);
    expect(t).toContain(`🔝 CDB X: ${brl(1000)}`);
    expect(t.endsWith('👉 https://p/investimentos')).toBe(true);
  });
  it('29/12: banco parou de informar: diz quanto e desde quando; sem isso, nenhuma linha', () => {
    const d = { total: 300, porTipo: [], maiores: [], link: '/investimentos' };
    expect(formatar('investimentos', { ...d, semInformacao: { total: 100, desde: '2026-10-19' } }, 'https://p'))
      .toContain(`⚠️ O banco parou de informar ${brl(100)} disso desde 19/10. Este é o último valor que ele passou.`);
    expect(formatar('investimentos', { ...d, semInformacao: null }, 'https://p')).not.toContain('parou de informar');
  });
  it('a ferramenta existe e chama a rota', () => {
    expect(NOMES_FERRAMENTAS).toContain('investimentos');
    expect(caminhoDa('investimentos', {}, 'Matheus')).toBe('/api/bot/investimentos');
  });
});

// E1-M8: o simular dizia só o pior caso; quando provável e pior caso discordam, a resposta diz os dois
describe('simular com os dois cenários', () => {
  it('provável cabe e pior caso não: as duas linhas', () => {
    const t = formatar('simular_compra', { valorTotal: 3000, parcelas: 10, parcela: 300, cabe: false, mesQueFura: 'jan/27', aprofunda: 0, cabeProvavel: true, link: '/simulador' }, 'https://p');
    expect(t).toContain('✅ Pelo mais provável, cabe');
    expect(t).toContain('❌ Se as coisas apertarem, jan/27 vai para o vermelho');
  });
  it('os dois concordam: uma linha só, como antes', () => {
    const t = formatar('simular_compra', { valorTotal: 3000, parcelas: 10, parcela: 300, cabe: true, mesQueFura: null, aprofunda: 0, cabeProvavel: true, link: '/simulador' }, 'https://p');
    expect(t).toContain('✅ Cabe');
    expect(t).not.toContain('provável');
  });
});

// 22/10: reserva de mensagens_do_zeca (quando a explicação do modelo não passa na trava): a lista do que ele mandou
describe('mensagens_do_zeca (texto montado)', () => {
  it('uma linha por mensagem: quando, tipo e a primeira linha (o título)', () => {
    expect(formatar('mensagens_do_zeca', { mensagens: [
      { tipo: 'diario', quando: '22/10 08:00', texto: '🔴 *Ritmo acima do que cabe* · nesse passo out/26 fecha no vermelho\n\n☀️ *Bom dia!*' },
      { tipo: 'gasto', quando: '22/10 16:45', texto: '🟡 *Gasto grande* · R$ 600,00 no B (X)' },
    ] }, 'https://p')).toBe([
      '📨 O que mandei nas últimas 36 horas:',
      '• 22/10 08:00 (diário): 🔴 *Ritmo acima do que cabe* · nesse passo out/26 fecha no vermelho',
      '• 22/10 16:45 (gasto grande): 🟡 *Gasto grande* · R$ 600,00 no B (X)',
      '', '👉 https://p/',
    ].join('\n'));
    expect(formatar('mensagens_do_zeca', { mensagens: [] }, 'https://p')).toContain('Nenhuma mensagem');
  });
});

// 28/10 (fase 3): consulta livre e calculadora
describe('consultar e calcular', () => {
  it('estão nas ferramentas, no grupo base; calcular roda no worker', async () => {
    expect(NOMES_FERRAMENTAS).toEqual(expect.arrayContaining(['consultar', 'calcular']));
    const { GRUPO_DA } = await import('../../src/worker/bot/escolha');
    expect([GRUPO_DA.consultar, GRUPO_DA.calcular]).toEqual(['base', 'base']);
    const { LOCAIS } = await import('../../src/worker/bot/ferramentas');
    expect(LOCAIS).toContain('calcular');
    expect(LOCAIS).not.toContain('consultar');
  });
  it('caminhoDa da consulta: "eu" vira quem perguntou, vazios ficam de fora', () => {
    expect(caminhoDa('consultar', { o_que: 'gastos', periodo: 'mes_passado', pessoa: 'eu', texto: 'padaria', grupo: '' }, 'Ariane'))
      .toBe('/api/bot/consulta?o_que=gastos&periodo=mes_passado&pessoa=Ariane&texto=padaria');
    expect(caminhoDa('consultar', { o_que: 'dia_a_dia', periodo: 'este_mes', agrupar: 'loja', limite: 3 }, 'Matheus'))
      .toBe('/api/bot/consulta?o_que=dia_a_dia&periodo=este_mes&pessoa=casal&agrupar=loja&limite=3');
  });
  it('texto montado: o que foi entendido, regra, total e até 10 linhas', () => {
    const d = { oQue: 'gastos', filtro: 'Comer fora, "padaria"', regra: 'gasto: débito, crédito e dinheiro vivo; sem dívida antiga', periodo: 'set/26', pessoa: 'casal', total: 450, totalDinheiro: 50, qtd: 3,
      linhas: Array.from({ length: 12 }, (_, i) => ({ chave: `LOJA ${i}`, valor: 10 + i, qtd: 1 })), cortadas: 0, link: '/gastos' };
    const t = formatar('consultar', d, 'https://p');
    expect(t.split('\n')[0]).toBe(`📊 Gastos em set/26 (casal, Comer fora, "padaria"): *${brl(450)}* em 3 lançamentos (💵 ${brl(50)})`);
    expect(t).toContain('sem dívida antiga');
    expect(t.split('\n').filter((x) => x.startsWith('•'))).toHaveLength(10);
    expect(t).toContain('… e mais 2');
    expect(t).toContain('👉 https://p/gastos');
  });
});

// 29/12 (item 5): na consulta o texto é sempre do código — a busca e a calculadora também têm o seu
describe('busca e calculadora montadas', () => {
  it('busca: nenhum, ou o gasto com a categoria', () => {
    expect(formatar('buscar_lancamentos', { itens: [] }, 'https://p')).toBe('🔎 Não achei nenhum gasto com isso.');
    expect(formatar('buscar_lancamentos', { itens: [{ ref: 'L1', data: '05/10', valor: 30, descricao: 'PADARIA', pessoa: 'Ariane', categoria: 'Mercado' }] }, 'https://p'))
      .toBe(`🔎 05/10 PADARIA: ${brl(30)} (Ariane), em Mercado\nPara mudar a categoria, diga para qual.`);
  });
  it('conta: com vírgula e os sinais de sempre', () => {
    expect(formatar('calcular', { expressao: '1086.14 / 2', resultado: 543.07 }, 'https://p')).toBe('🧮 1.086,14 ÷ 2 = 543,07');
  });
  it('mensagens novas têm nome', () => {
    const t = formatar('mensagens_do_zeca', { mensagens: [{ tipo: 'vence', quando: 'q', texto: 'x' }, { tipo: 'mes-novo', quando: 'q', texto: 'y' }] }, 'https://p');
    expect(t).toContain('(vence amanhã)');
    expect(t).toContain('(mês novo)');
  });
});

// 29/12: resposta lida por quem tem dificuldade com número
describe('comparar um grupo e contas marcadas', () => {
  it('comparar com grupo diz o grupo e não repete a linha dele', () => {
    const t = formatar('comparar', { a: 'dez/26', b: 'nov/26', pessoa: 'casal', grupo: 'Mercado', totalA: 100, totalB: 130, diferenca: -30, pct: -23.1, grupos: [{ nome: 'Mercado', a: 100, b: 130, diferenca: -30 }], link: '/gastos' }, 'https://p');
    expect(t).toContain('📊 Mercado: dez/26 comparado com nov/26 (casal)');
    expect(t).toContain(`${brl(30)} a menos`);
    expect(t).not.toContain('⬇️');
  });
  it('conta marcada que o banco não confirmou: sem ponto de interrogação', () => {
    const t = formatar('contas_do_mes', { mesLabel: 'dez/26', pagas: [{}, {}], falta: [], aConfirmar: [{ nome: 'Compra', valor: 80 }], totalFalta: 80, link: '/contas' }, 'https://p');
    expect(t).not.toMatch(/[❔❓?]/);
    expect(t).toContain('⏳ Compra');
    expect(t).toContain('✅ 2 já pagas');
  });
});

describe('respostas que podiam enganar (29/12)', () => {
  const compra = { valorTotal: 3000, parcelas: 10, parcela: 300, mesQueFura: null, link: '/simulador' };
  it('já falta dinheiro sem a compra: nunca diz que cabe', () => {
    const t = formatar('simular_compra', { ...compra, cabe: true, cabeProvavel: true, aprofunda: 3000 }, 'https://p');
    expect(t).not.toMatch(/✅|Cabe/);
    expect(t).toContain('⚠️ Já vai faltar dinheiro nos próximos meses, mesmo sem ela');
    expect(t).toContain(`No mês mais apertado, ela faz faltar mais ${brl(3000)}`);
  });
  it('"quando sai do vermelho?" com o mês atual no azul: responde', () => {
    const sit = { mesLabel: 'dez/26', dapraGastarHoje: 50, ritmoAtualDia: 80, diasRestantes: 2, fechaCom: 400, link: '/' };
    expect(formatar('situacao_mes', { ...sit, saiDoVermelho: null }, 'https://p')).toContain('🗓️ Se nada mudar, vai faltar dinheiro nos próximos meses, e a conta não sai do vermelho em 24 meses');
    expect(formatar('situacao_mes', { ...sit, saiDoVermelho: 'mai/27' }, 'https://p')).toContain('🗓️ Se nada mudar, vai faltar dinheiro nos próximos meses, e a conta só sai do vermelho em mai/27');
    expect(formatar('situacao_mes', { ...sit, saiDoVermelho: 'dez/26' }, 'https://p')).not.toContain('🗓️');
  });
});
