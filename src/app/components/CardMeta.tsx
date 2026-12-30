import Link from 'next/link';
import { combinadoEmPalavras } from '@/lib/emPalavras';
import type { EstadoMeta } from '@/lib/metaMes';
import { Frase } from './Frase';

/** Meta de gastos do mês (débito + crédito, 17/10) × gasto do mês × quanto ainda pode. */
export function CardMeta({ estado: e, mesLabel, href }: { estado: EstadoMeta; mesLabel: string; href: string }) {
  const x = combinadoEmPalavras(e, mesLabel);
  const estourou = e.situacao === 'estourou';
  const barra = estourou ? 'bg-despesa' : e.pct >= 80 ? 'bg-warn' : 'bg-accent';
  return (
    <Link href={href} className="card mb-3 block p-3.5 transition-colors hover:bg-surface-2/40">
      <div className="text-xs text-muted">🎯 Combinado do mês</div>
      <div className={`mt-0.5 text-sm font-medium ${{ bom: 'text-accent', atencao: 'text-warn', ruim: 'text-despesa' }[x.tom]}`}>{x.titulo}</div>
      <div className="mt-2 h-2 overflow-hidden rounded-full bg-surface-3">
        <div className={`h-full rounded-full ${barra}`} style={{ width: `${Math.min(100, e.pct)}%` }} />
      </div>
      {/* 29/12: cada número dentro da frase que explica; o "por dia" é um só, no bloco "Dá pra gastar hoje" */}
      <div className="mt-1.5 text-xs leading-relaxed text-muted"><Frase texto={x.quanto} /> <Frase texto={x.rumo} /></div>
    </Link>
  );
}
