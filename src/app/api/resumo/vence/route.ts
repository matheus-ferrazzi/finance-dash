import { NextResponse } from 'next/server';
import { getContasDoMes, getFaturas, getPrevisaoResumo, getSaldoVelho } from '@/lib/queries';
import { currentDateSP } from '@/lib/format';
import { addMonths } from '@/lib/previsao';
import { contasDeAmanha, faturasDoDia, somaDias } from '@/lib/resumos';

export const dynamic = 'force-dynamic';

/** 29/12: o que vence amanhã (contas e faturas dos dois) e o saldo de hoje, para a mensagem das 17h. */
export async function GET() {
  const hoje = currentDateSP(), mes = hoje.slice(0, 7);
  const vira = somaDias(hoje, 1).slice(0, 7) !== mes;
  const [doMes, doProximo, faturas, p, velho] = await Promise.all([
    getContasDoMes('casal', mes), vira ? getContasDoMes('casal', addMonths(mes, 1)) : null, getFaturas('casal', hoje), getPrevisaoResumo('casal'),
    getSaldoVelho().catch((e) => { console.error('idade do saldo falhou', e); return null; }),
  ]);
  const caderno = [...doMes.itens, ...(doProximo?.itens ?? [])];
  const contas = [
    ...contasDeAmanha(doMes.itens, doProximo?.itens ?? [], hoje),
    ...faturasDoDia(faturas, hoje, caderno).filter((f) => f.quando === 'amanhã').map((f) => ({ nome: f.nome, valor: f.valor })),
  ];
  return NextResponse.json({ contas, saldo: Math.round(p.saldoHoje * 100) / 100, saldoVelho: velho });
}
