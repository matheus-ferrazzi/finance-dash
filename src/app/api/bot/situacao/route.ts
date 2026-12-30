import { NextResponse } from 'next/server';
import { computeProjecao, contaDaPrevisao, getCalibracaoPara, getMetaMes, getPrevisaoResumo, getProjecaoBase, getSaldoVelho } from '@/lib/queries';
import { saiDoVermelho } from '@/lib/decisoes';
import { mesLabel } from '@/lib/format';
import { limiteDoDia } from '@/lib/limiteDoDia';
import { explicacaoDaConta } from '@/lib/previsao';

export const dynamic = 'force-dynamic';

export async function GET() {
  const [p, base, { calib }, meta, velho] = await Promise.all([
    getPrevisaoResumo('casal'), getProjecaoBase('casal'), getCalibracaoPara('casal'),
    getMetaMes().catch((e) => { console.error('meta do mês falhou', e); return null; }),
    getSaldoVelho().catch((e) => { console.error('idade do saldo falhou', e); return null; }),
  ]);
  const sai = saiDoVermelho(computeProjecao(base, 24), calib).provavel;
  const conta = contaDaPrevisao(p, meta);
  // 29/12: um número só — o menor entre o dinheiro em conta e a meta, com o ritmo da mesma base
  const limite = limiteDoDia(p, meta?.estado);
  return NextResponse.json({
    mesLabel: p.mesLabel, dapraGastarHoje: limite.valor, limitadoPor: limite.limitadoPor, ritmoAtualDia: limite.ritmo, diasRestantes: p.diasRestantes,
    fechaCom: p.fechaCom, saiDoVermelho: sai ? mesLabel(sai) : null, calibrada: !!calib, link: '/',
    // 27/10: a conta de cada número em frases prontas, para o Zeca mostrar de onde ele vem; o "nesse passo" à parte
    // para a trava saber qual "fecha em" é qual (fechaCom é o pela média)
    nessePassoFechaEm: conta.nessePassoFechaEm,
    // 29/12 (item 5): o texto da resposta é montado pelo código, então o que antes só estava nas frases vem em campos
    saldoNasContas: conta.saldoNasContas, saldoVelho: velho,
    ...(meta?.estado ? { meta: { meta: meta.estado.meta, gasto: meta.estado.gasto } } : {}),
    explicacao: explicacaoDaConta(conta),
  });
}
