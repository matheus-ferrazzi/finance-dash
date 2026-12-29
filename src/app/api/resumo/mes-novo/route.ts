import { NextResponse } from 'next/server';
import { getMetaMes, getPrevisaoResumo } from '@/lib/queries';
import { getDesafio } from '@/lib/desafioDados';
import { currentDateSP } from '@/lib/format';
import { limiteDoDia } from '@/lib/limiteDoDia';

export const dynamic = 'force-dynamic';

/** 29/12: a meta, o "dá pra gastar" e o desafio do mês que começou (mensagem do dia 2). */
export async function GET() {
  const hoje = currentDateSP();
  const [m, p, desafio] = await Promise.all([getMetaMes(hoje), getPrevisaoResumo('casal'), getDesafio(hoje.slice(0, 7)).catch(() => null)]);
  return NextResponse.json({ mesLabel: m.mesLabel, meta: m.estado?.meta ?? null, porDia: limiteDoDia(p, m.estado).valor, desafio });
}
