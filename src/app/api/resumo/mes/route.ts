import { NextResponse } from 'next/server';
import { getGastosMetaPorCategoria, getMetaMes } from '@/lib/queries';
import { currentDateSP } from '@/lib/format';
import { agruparGastos } from '@/lib/grupos';

export const dynamic = 'force-dynamic';

const r2 = (x: number) => Math.round(x * 100) / 100;

/** 29/12: o mês até hoje para o resumo de quinta — o total e os grupos saem do mesmo recorte da meta (o "combinado"). */
export async function GET() {
  const hoje = currentDateSP();
  const [m, porCat] = await Promise.all([getMetaMes(hoje), getGastosMetaPorCategoria(hoje)]);
  return NextResponse.json({
    mes: m.mes, dia: Number(hoje.slice(8, 10)), estado: m.estado,
    total: m.estado?.gasto ?? r2(Array.from(porCat.values()).reduce((s, v) => s + v, 0)),
    grupos: agruparGastos(porCat, 0).map((g) => ({ nome: g.nome, emoji: g.emoji, total: r2(g.total) })),
  });
}
