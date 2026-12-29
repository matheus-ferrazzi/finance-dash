import { NextResponse } from 'next/server';
import { contaDaPrevisao, diasNoMes, getContasDoMes, getDadosAvisos, getFaturas, getGastoLivrePorDia, getMaioresGastos, getMetaMes, getPrevisaoResumo, getSaldoVelho } from '@/lib/queries';
import { avisosDoDia } from '@/lib/avisos';
import { currentDateSP } from '@/lib/format';
import { limiteDoDia } from '@/lib/limiteDoDia';
import { acumular, contasDoDia, faltaClassificar, faturasDoDia, semanaAnterior, somaDias } from '@/lib/resumos';
import { FALTA_CLASSIFICAR } from '@/lib/grupos';

export const dynamic = 'force-dynamic';

/** Dados do resumo diário (D): ritmo, como o mês fecha, contas de hoje/amanhã e a série do gráfico. Do casal. */
export async function GET() {
  const hoje = currentDateSP();
  const mes = hoje.slice(0, 7);
  const dia = Number(hoje.slice(8, 10));
  const [p, contas, porDia, faturas, dadosAvisos, meta, velho] = await Promise.all([
    getPrevisaoResumo('casal'), getContasDoMes('casal', mes), getGastoLivrePorDia('casal', hoje), getFaturas('casal', hoje),
    // Onda 2: aviso nunca derruba o diário
    getDadosAvisos(hoje).catch((e) => { console.error('avisos do diário falharam', e); return null; }),
    getMetaMes(hoje).catch((e) => { console.error('meta do mês falhou', e); return null; }),
    getSaldoVelho().catch((e) => { console.error('idade do saldo falhou', e); return null; }),
  ]);
  // 29/12: na segunda, os gastos da semana que passou que o banco mandou sem dizer o que foi
  const s = semanaAnterior(hoje);
  const semNome = somaDias(s.fim, 1) !== hoje ? null
    : await getMaioresGastos('casal', s.inicio, hoje, FALTA_CLASSIFICAR.nome, 100).then(faltaClassificar).catch((e) => { console.error('falta classificar falhou', e); return null; });
  const serie = acumular(porDia, dia);
  const ja = serie[serie.length - 1]?.acumulado ?? 0;
  return NextResponse.json({
    mesLabel: p.mesLabel, fechaCom: p.fechaCom, diasRestantes: p.diasRestantes,
    ritmoSeguroDia: p.ritmoSeguroDia, ritmoAtualDia: p.ritmoAtualDia,
    // 29/12: um número só — o menor entre o dinheiro em conta e a meta do mês
    limite: limiteDoDia(p, meta?.estado),
    ...(meta?.estado ? { meta: { mesLabel: meta.mesLabel, estado: meta.estado, serie: meta.serie, diasNoMes: meta.diasNoMes } } : {}),
    // 19/10: o "nesse passo fecha em" do diário (sobra − ritmo × dias, a conta do N8)
    sobraParaODiaADia: p.sobraParaODiaADia,
    // 27/10: guardada com a mensagem enviada — o Zeca explica o diário com os números daquela hora
    conta: contaDaPrevisao(p, meta),
    // auditoria 11/11: os avisos de cartão (fatura com saldo em aberto, limite) saem das faturas já lidas aqui
    hoje, saldoVelho: velho,
    avisos: [...avisosDoDia({
      ...(dadosAvisos ?? { saldos: [], encargos: [], orcamento: [], foraDoPadrao: [] }), hoje,
      caixa: { saldo: p.saldoHoje, aReceber: p.receitasAReceber.map((x) => ({ dia: x.diaTipico, valor: x.valor })) },
      cartoes: faturas.flatMap((f) => (f.ultima ? [{
        banco: f.banco, responsavel: f.responsavel, total: f.ultima.total, pago: f.ultima.pago, parcelado: f.ultima.parcelado,
        vencimento: f.ultima.vencimento, usado: f.usado, limite: f.limite,
      }] : [])),
    }), ...(semNome ? [semNome] : [])],
    // N5: contas do caderno + faturas fechadas dos cartões dos dois, vencendo hoje/amanhã
    contas: [...contasDoDia(contas.itens, dia, diasNoMes(mes)), ...faturasDoDia(faturas, hoje, contas.itens)]
      .sort((a, b) => (a.quando === b.quando ? 0 : a.quando === 'hoje' ? -1 : 1)),
    // gráfico: gasto livre acumulado × o total livre do mês que não fecha no vermelho
    serie, cabeNoMes: Math.round((ja + Math.max(0, p.sobraParaODiaADia)) * 100) / 100, diasNoMes: diasNoMes(mes),
  });
}
