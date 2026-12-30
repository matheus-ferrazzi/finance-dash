// E1: as 8 ferramentas do bot — schema para o Groq, rota do painel, texto montado (trava) e gráfico.
import { fimDoMes, hojeEmPalavras, reais } from '../../lib/emPalavras';
import { GRUPOS_VALIDOS } from '../../lib/grupos';
import { barraTrilha } from '../notificacoes/textosD';
import { graficoBarras } from '../notificacoes/graficos';

const PERIODO = { type: 'string', description: 'hoje, esta_semana, semana_passada, este_mes, mes_passado ou AAAA-MM' };
const PESSOA = { type: 'string', enum: ['casal', 'Matheus', 'Ariane', 'eu'], description: 'padrão casal; "eu" = quem perguntou' };
// 27/10: a categoria pelo nome do painel, sem a lista (era 40% dos tokens de cada pergunta); o código resolve e recusa listando as válidas
const CATEGORIA = { type: 'string', description: 'nome da categoria como aparece no painel (ex.: Mercado)' };
const GRUPO = { type: 'string', enum: GRUPOS_VALIDOS, description: 'grupo de gasto do painel (opcional)' };
const fn = (name: string, description: string, properties: object = {}, required: string[] = []) =>
  ({ type: 'function', function: { name, description, parameters: { type: 'object', properties, required } } });

export const TOOLS = [
  fn('situacao_mes', 'Quanto dá pra gastar hoje, saldo nas contas, meta de gastos, ritmo por dia, como o mês fecha e quando sai do vermelho.'),
  fn('gasto_periodo', 'Total gasto num período, dividido por grupo (ou por categoria dentro de um grupo).', { periodo: PERIODO, pessoa: PESSOA, grupo: GRUPO }, ['periodo']),
  fn('maiores_gastos', 'Os maiores lançamentos de gasto de um período (até 10).', { periodo: PERIODO, pessoa: PESSOA, grupo: GRUPO }, ['periodo']),
  fn('comparar', 'Compara o gasto de dois períodos, de tudo ou de um grupo só, com a diferença pronta. Use sempre que a pergunta compara meses.', { periodo_a: PERIODO, periodo_b: PERIODO, pessoa: PESSOA, grupo: GRUPO }, ['periodo_a', 'periodo_b']),
  fn('faturas', 'Faturas dos cartões: valor, vencimento e se já foram pagas.'),
  fn('contas_do_mes', 'Contas fixas do mês: pagas, em falta (com vencimento) e a confirmar.'),
  fn('trilha', 'Fase atual da trilha (dívidas → sobrar → reserva → patrimônio), próximo passo e reserva.'),
  fn('simular_compra', 'Se uma compra cabe na previsão: valor total e número de parcelas.', { valor_total: { type: 'number' }, parcelas: { type: 'integer', minimum: 1, maximum: 48 } }, ['valor_total']),
  fn('investimentos', 'Carteira de investimentos do casal: total, por tipo e os maiores ativos.'),
  fn('buscar_lancamentos', 'Acha até 5 gastos para corrigir (por texto, como o nome de quem recebeu, e/ou valor). Devolve refs L1..L5.',
    { texto: { type: 'string' }, valor: { type: 'number' }, periodo: PERIODO, pessoa: PESSOA }),
  fn('propor_categoria', 'Propõe mudar a categoria de um gasto achado por buscar_lancamentos (NÃO grava: o casal confirma).',
    { ref: { type: 'string', description: 'L1..L5 da busca' }, categoria: CATEGORIA,
      escopo: { type: 'string', enum: ['este', 'pessoa', 'texto'], description: 'este = só este gasto; pessoa = todos da mesma pessoa/empresa; texto = todos com o mesmo texto' },
      texto: { type: 'string', description: 'só com escopo texto (opcional)' } }, ['ref', 'categoria', 'escopo']),
  fn('propor_conta_avulsa', 'Propõe pôr uma conta avulsa nas contas do mês (NÃO grava: o casal confirma).',
    { nome: { type: 'string' }, valor: { type: 'number' }, mes: { type: 'string', description: 'AAAA-MM; padrão este mês' }, pessoa: { type: 'string', enum: ['Matheus', 'Ariane', 'eu'] } }, ['nome', 'valor']),
  fn('propor_gasto_dinheiro', 'Propõe lançar um gasto pago em dinheiro vivo (NÃO grava: o casal confirma). Não entra no saldo do banco.',
    { valor: { type: 'number' }, descricao: { type: 'string', description: 'o que foi (ex.: feira, pastel)' }, categoria: CATEGORIA,
      data: { type: 'string', description: 'AAAA-MM-DD; padrão hoje' }, pessoa: { type: 'string', enum: ['Matheus', 'Ariane', 'eu'] } }, ['valor', 'descricao', 'categoria']),
  // 22/10: para explicar uma mensagem do Zeca que a pessoa não citou
  // 28/10 (fase 3): consulta livre (o código aplica as regras do painel; o modelo não escreve SQL) e calculadora
  fn('consultar', 'Consulta livre com as regras do painel. o_que: gastos (como a tela Gastos), dia_a_dia (o do ritmo: sem casa nem contas fixas), entradas, lancamentos. Devolve total, regra e até 20 linhas.',
    { o_que: { type: 'string', enum: ['gastos', 'dia_a_dia', 'entradas', 'lancamentos'] },
      periodo: { type: 'string', description: 'hoje, esta_semana, semana_passada, este_mes, mes_passado, AAAA-MM ou AAAA-MM-DD..AAAA-MM-DD' },
      // grupo sem enum (cabe no teto de tamanho); a rota recusa listando os válidos
      pessoa: PESSOA, grupo: { type: 'string', description: 'grupo do painel (ex.: Comer fora)' }, categoria: CATEGORIA,
      texto: { type: 'string', description: 'parte do nome da loja' },
      forma: { type: 'string', enum: ['debito', 'credito', 'dinheiro'] }, min: { type: 'number' }, max: { type: 'number' },
      agrupar: { type: 'string', enum: ['nada', 'categoria', 'grupo', 'loja', 'dia', 'semana', 'mes', 'pessoa'] },
      ordem: { type: 'string', enum: ['valor', 'data'] }, limite: { type: 'integer', minimum: 1, maximum: 20 } }, ['o_que', 'periodo']),
  fn('calcular', 'Calculadora para toda conta (soma, diferença, divisão, quantas vezes, %). Números com ponto; + - * / ( ) e %.',
    { expressao: { type: 'string', description: 'ex.: (1086.14 - 950) / 950 * 100' } }, ['expressao']),
  fn('mensagens_do_zeca', 'As mensagens que você (Zeca) mandou no grupo nas últimas 36 horas: diário, avisos, vencimentos, semanal, mensal, meta, tetos, trilha e gasto grande, com o horário. Use para explicar uma delas.'),
];
// E2/E3: rodam no worker (busca guarda refs; propostas não gravam); 22/10: mensagens do Zeca
export const LOCAIS = ['buscar_lancamentos', 'propor_categoria', 'propor_conta_avulsa', 'propor_gasto_dinheiro', 'mensagens_do_zeca', 'calcular'];
export const NOMES_FERRAMENTAS = TOOLS.map((t) => t.function.name);

const ROTA: Record<string, string> = {
  situacao_mes: 'situacao', gasto_periodo: 'gasto', maiores_gastos: 'maiores', comparar: 'comparar',
  faturas: 'faturas', contas_do_mes: 'contas', trilha: 'trilha', simular_compra: 'simular', investimentos: 'investimentos',
  consultar: 'consulta',
};
const CAMPOS_CONSULTA = ['o_que', 'periodo', 'pessoa', 'grupo', 'categoria', 'texto', 'forma', 'min', 'max', 'agrupar', 'ordem', 'limite'];

export function caminhoDa(nome: string, args: Record<string, unknown>, quem: string): string | null {
  const rota = ROTA[nome];
  if (!rota) return null;
  const q = new URLSearchParams();
  const pessoa = () => { const p = String(args.pessoa ?? 'casal'); q.set('pessoa', p === 'eu' ? quem : p); };
  if (nome === 'gasto_periodo' || nome === 'maiores_gastos') {
    q.set('periodo', String(args.periodo ?? '')); pessoa(); if (args.grupo) q.set('grupo', String(args.grupo));
  } else if (nome === 'comparar') {
    q.set('periodo', String(args.periodo_a ?? '')); q.set('periodo_b', String(args.periodo_b ?? '')); pessoa(); if (args.grupo) q.set('grupo', String(args.grupo));
  } else if (nome === 'consultar') {
    for (const c of CAMPOS_CONSULTA) {
      if (c === 'pessoa') { pessoa(); continue; }
      const v = args[c];
      if (v !== undefined && v !== null && v !== '') q.set(c, String(v));
    }
  } else if (nome === 'simular_compra') {
    q.set('valor_total', String(args.valor_total ?? '')); q.set('parcelas', String(args.parcelas ?? 1));
  }
  const s = q.toString();
  return `/api/bot/${rota}${s ? `?${s}` : ''}`;
}

const brl = (v: unknown) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const fim = (painel: string, link: string) => ['', `👉 ${painel.replace(/\/+$/, '')}${link}`];
const quem = (p: string) => (p === 'casal' ? 'casal' : p);
const LINHAS = 10;
export const O_QUE: Record<string, string> = { gastos: 'Gastos', dia_a_dia: 'Dia a dia', entradas: 'Entradas', lancamentos: 'Lançamentos' };
const NOME_MSG: Record<string, string> = {
  diario: 'diário', semanal: 'semanal', mensal: 'mensal', meta: 'meta', 'alerta-meta': 'alerta da meta', gasto: 'gasto grande',
  aviso: 'aviso', vence: 'vence amanhã', tetos: 'tetos', trilha: 'trilha', 'mes-novo': 'mês novo', 'resumo-mes': 'resumo do mês',
};
/** a conta como se escreve aqui: vírgula, × e ÷ */
const contaPt = (e: string) => e.replace(/\d+(?:\.\d+)?/g, (n) => Number(n).toLocaleString('pt-BR', { maximumFractionDigits: 4 })).replace(/\*/g, '×').replace(/\//g, '÷');

export function formatar(nome: string, d: any, painel: string): string {
  const l: string[] = [];
  switch (nome) {
    case 'situacao_mes': {
      // 29/12: um número só (o menor entre a conta e a meta), com o limite que vale
      const h = hojeEmPalavras({ valor: d.dapraGastarHoje, limitadoPor: d.limitadoPor === 'meta' ? 'meta' : 'conta', ritmo: d.diasRestantes > 0 ? d.ritmoAtualDia : 0, acima: d.ritmoAtualDia > d.dapraGastarHoje }, d.meta ? d.meta.meta - d.meta.gasto : 0);
      l.push(`💸 ${d.mesLabel} (casal): *${h.titulo.charAt(0).toLowerCase()}${h.titulo.slice(1)}* ${h.motivo}`);
      if (h.ritmo) l.push(`${d.ritmoAtualDia > d.dapraGastarHoje ? '🔥' : '🐢'} ${h.ritmo}`);
      if (typeof d.saldoNasContas === 'number') l.push(`🏦 Juntando as contas, tem ${brl(d.saldoNasContas)}`);
      if (d.saldoVelho) l.push(`⏱️ Saldo do ${d.saldoVelho}`);
      if (d.meta) l.push(`🎯 O combinado é gastar até ${reais(d.meta.meta)} no mês, e já foram ${reais(d.meta.gasto)}`);
      l.push(`${d.fechaCom < 0 ? '📉' : '📈'} ${fimDoMes(d.fechaCom)}, pelo jeito que vocês costumam gastar`);
      // auditoria 18/10: sem a faixa calibrada a projeção longa é só a média — não vira certeza
      if (d.fechaCom < 0) {
        const media = d.calibrada ? '' : 'Se nada mudar, ';
        l.push(d.saiDoVermelho ? `🗓️ ${media}${media ? 's' : 'S'}ai do vermelho em ${d.saiDoVermelho}` : `🗓️ ${media}${media ? 'n' : 'N'}ão sai do vermelho nos próximos 24 meses`);
      } else if (d.saiDoVermelho !== undefined && d.saiDoVermelho !== d.mesLabel) {
        // 29/12: com o mês atual no azul, "quando sai do vermelho?" ficava sem resposta
        l.push(`🗓️ Se nada mudar, vai faltar dinheiro nos próximos meses, e a conta ${d.saiDoVermelho ? `só sai do vermelho em ${d.saiDoVermelho}` : 'não sai do vermelho em 24 meses'}`);
      }
      break;
    }
    case 'gasto_periodo':
      l.push(`💰 Gasto em ${d.periodo} (${quem(d.pessoa)}${d.grupo ? `, ${d.grupo}` : ''}): *${brl(d.total)}*${d.totalDinheiro > 0 ? ` (💵 ${brl(d.totalDinheiro)})` : ''}`);
      for (const i of d.itens.slice(0, 6)) l.push(`• ${i.nome}: ${brl(i.valor)}${i.dinheiro > 0 ? ` (💵 ${brl(i.dinheiro)})` : ''}`);
      if (!d.itens.length) l.push('💤 Nenhum gasto no período.');
      // 20/10 (L2): a dívida antiga não entra no total; o Zeca diz quanto foi, à parte
      if (d.divida > 0) l.push(`🏦 Fora do total: ${brl(d.divida)} pagando dívida antiga`);
      break;
    case 'consultar':
      // 29/12: a primeira linha diz o que foi entendido (o quê, período, pessoa e filtros)
      l.push(`📊 ${O_QUE[d.oQue] ?? 'Total'} em ${d.periodo} (${quem(d.pessoa)}${d.filtro ? `, ${d.filtro}` : ''}): *${brl(d.total)}*${d.qtd > 0 ? ` em ${d.qtd} lançamento${d.qtd > 1 ? 's' : ''}` : ''}${d.totalDinheiro > 0 ? ` (💵 ${brl(d.totalDinheiro)})` : ''}`);
      if (d.regra) l.push(`ℹ️ ${d.regra}`);
      for (const i of (d.linhas ?? []).slice(0, LINHAS)) l.push(`• ${i.chave}: ${brl(i.valor)}`);
      if ((d.linhas?.length ?? 0) > LINHAS || d.cortadas > 0) l.push(`… e mais ${Math.max(0, d.linhas.length - LINHAS) + (d.cortadas ?? 0)}`);
      if (!d.qtd) l.push('💤 Nada encontrado no período.');
      break;
    case 'maiores_gastos':
      l.push(`🧾 Maiores gastos em ${d.periodo} (${quem(d.pessoa)}${d.grupo ? `, ${d.grupo}` : ''})`);
      for (const i of d.itens.slice(0, 8)) l.push(`• ${i.data} ${i.descricao}: ${brl(i.valor)} (${i.pessoa})`);
      if (!d.itens.length) l.push('💤 Nenhum gasto no período.');
      break;
    case 'comparar':
      l.push(`📊 ${d.grupo ? `${d.grupo}:` : 'Gasto de'} ${d.a} comparado com ${d.b} (${quem(d.pessoa)})`);
      l.push(`💰 ${brl(d.totalA)} em ${d.a} e ${brl(d.totalB)} em ${d.b}: ${d.diferenca === 0 ? 'deu igual' : `${brl(Math.abs(d.diferenca))} a ${d.diferenca > 0 ? 'mais' : 'menos'}`}`);
      if (d.totalDinheiroA > 0 || d.totalDinheiroB > 0) l.push(`💵 em dinheiro: ${brl(d.totalDinheiroA ?? 0)} × ${brl(d.totalDinheiroB ?? 0)}`);
      if (!d.grupo) for (const g of d.grupos.slice(0, 5)) l.push(`${g.diferenca > 0 ? '⬆️' : g.diferenca < 0 ? '⬇️' : '➖'} ${g.nome}: ${brl(g.a)} (em ${d.b} foram ${brl(g.b)})`);
      break;
    case 'faturas': {
      // N4: a última fatura FECHADA de cada cartão (histórico), com situação — não o limite usado
      const de = (s: string) => d.itens.filter((x: any) => x.situacao === s);
      l.push(d.total > 0 ? `💳 Faturas a pagar (casal): *${brl(d.total)}*` : '💳 Nenhuma fatura a pagar agora');
      for (const f of de('a_vencer')) l.push(`🔸 ${f.banco} (${f.pessoa}): falta ${brl(f.falta)} de ${brl(f.total)}, vence ${f.vencimento}`);
      for (const f of de('atrasada')) l.push(`🔴 ${f.banco} (${f.pessoa}): falta ${brl(f.falta)} de ${brl(f.total)}, venceu ${f.vencimento} (em atraso)`);
      for (const f of de('parcelada')) l.push(`🧩 ${f.banco} (${f.pessoa}): ${brl(f.total)} de ${f.vencimento}, parcelada`);
      for (const f of de('paga')) l.push(`✅ ${f.banco} (${f.pessoa}): ${brl(f.total)} de ${f.vencimento}, paga`);
      break;
    }
    case 'contas_do_mes':
      l.push(`🧾 Contas de ${d.mesLabel} (casal): falta *${brl(d.totalFalta)}*`);
      for (const c of d.falta) l.push(`🔸 ${c.nome}: ${brl(c.valor)}${c.vence ? `, vence dia ${c.vence}` : ''}`);
      for (const c of d.aConfirmar) l.push(`⏳ ${c.nome}: ${brl(c.valor)} (já marcada como paga, falta o banco confirmar)`);
      if (d.pagas.length) l.push(`✅ ${d.pagas.length} já paga${d.pagas.length === 1 ? '' : 's'}`);
      break;
    case 'trilha':
      l.push(`🧭 Fase ${d.fase} de 4 ${barraTrilha(d.fase)}: ${d.titulo}`);
      l.push(`➡️ ${d.proximoPasso}`);
      l.push(`🛟 Reserva para emergências: tem ${reais(d.reserva.aplicado)}, e a ideia é chegar a ${reais(d.reserva.meta)}`);
      break;
    case 'simular_compra':
      l.push(`🛒 Compra de ${brl(d.valorTotal)} em ${d.parcelas}x de ${brl(d.parcela)}`);
      // E1-M8: provável e pior caso discordando, os dois aparecem
      // 29/12: "cabe" com o mês já no vermelho parecia liberação; a compra só não é a culpada
      if (d.cabe && d.aprofunda > 0) l.push('⚠️ Já vai faltar dinheiro nos próximos meses, mesmo sem ela');
      else if (d.cabeProvavel === true && !d.cabe) {
        l.push('✅ Pelo mais provável, cabe');
        l.push(`❌ Se as coisas apertarem, ${d.mesQueFura} vai para o vermelho`);
      } else {
        l.push(d.cabe ? '✅ Cabe: nenhum mês vai para o vermelho por causa dela' : `❌ Não cabe: ${d.mesQueFura} vai para o vermelho`);
      }
      if (d.aprofunda > 0) l.push(`📉 No mês mais apertado, ela faz faltar mais ${brl(d.aprofunda)}`);
      break;
    case 'investimentos':
      l.push(`💼 Investimentos: *${brl(d.total)}*`);
      for (const t of d.porTipo ?? []) l.push(`• ${t.tipo}: ${brl(t.total)}`);
      for (const m of (d.maiores ?? []).slice(0, 5)) l.push(`🔝 ${m.nome}: ${brl(m.valor)}`);
      if (d.semInformacao) l.push(`⚠️ O banco parou de informar ${brl(d.semInformacao.total)} disso desde ${d.semInformacao.desde.slice(8, 10)}/${d.semInformacao.desde.slice(5, 7)}. Este é o último valor que ele passou.`);
      break;
    case 'mensagens_do_zeca': {
      // 22/10: reserva quando a explicação do modelo não passa na trava — o título de cada mensagem enviada
      const ms: { tipo: string; quando: string; texto: string }[] = d.mensagens ?? [];
      if (!ms.length) l.push('📨 Nenhuma mensagem minha nas últimas 36 horas.');
      else l.push('📨 O que mandei nas últimas 36 horas:', ...ms.map((m) => `• ${m.quando} (${NOME_MSG[m.tipo] ?? m.tipo}): ${m.texto.split('\n')[0]}`));
      break;
    }
    // 29/12: na consulta o texto é sempre do código, então a busca e a conta também têm o seu
    case 'buscar_lancamentos': {
      const it = d.itens?.[0];
      return it ? `🔎 ${it.data} ${it.descricao}: ${brl(it.valor)} (${it.pessoa}), em ${it.categoria}\nPara mudar a categoria, diga para qual.` : '🔎 Não achei nenhum gasto com isso.';
    }
    case 'calcular':
      return `🧮 ${contaPt(d.expressao)} = ${Number(d.resultado).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}`;
    default:
      return 'Não sei responder isso.';
  }
  return [...l, ...fim(painel, d.link ?? '/')].join('\n');
}

export function graficoDaFerramenta(nome: string, d: any): string | null {
  try {
    if (nome === 'gasto_periodo') return graficoBarras(`gasto em ${d.periodo}`, (d.itens ?? []).map((i: any) => ({ nome: i.nome, valor: i.valor })));
    if (nome === 'comparar') return graficoBarras(`${d.a} × ${d.b} (traço)`, (d.grupos ?? []).map((g: any) => ({ nome: g.nome, valor: g.a, ref: g.b })));
  } catch { /* gráfico nunca derruba a resposta */ }
  return null;
}
