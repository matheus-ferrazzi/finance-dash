import Link from 'next/link';
import { brl } from '@/lib/format';
import type { EstadoMeta } from '@/lib/metaMes';

/** Meta de gastos do mês (débito + crédito, 17/10) × gasto do mês × quanto ainda pode. */
export function CardMeta({ estado: e, href }: { estado: EstadoMeta; href: string }) {
  const estourou = e.situacao === 'estourou';
  const barra = estourou ? 'bg-despesa' : e.pct >= 80 ? 'bg-warn' : 'bg-accent';
  return (
    <Link href={href} className="card mb-3 block p-3.5 transition-colors hover:bg-surface-2/40">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <span className="text-xs text-muted">🎯 Meta de gastos no mês</span>
        <span className="text-sm">
          <b className="tnum money">{brl(e.gasto)}</b> <span className="text-muted">de <span className="money">{brl(e.meta)}</span> ({e.pct}%)</span>
        </span>
      </div>
      <div className="mt-2 h-2 overflow-hidden rounded-full bg-surface-3">
        <div className={`h-full rounded-full ${barra}`} style={{ width: `${Math.min(100, e.pct)}%` }} />
      </div>
      <div className="mt-1.5 text-xs text-muted">
        {estourou
          ? <span className="text-despesa">Passaram da meta em <span className="money">{brl(e.gasto - e.meta)}</span></span>
          /* 29/12: o "por dia" saiu daqui: o número do dia é um só, no bloco "Dá pra gastar hoje" */
          : <>Faltam <b className="money text-text">{brl(e.falta)}</b> para a meta</>}
        {!estourou && e.acimaNoRitmo > 0 && (
          <span className="text-warn"> · no ritmo atual fecha em <span className="money">{brl(e.previstoFim)}</span> ⚠️</span>
        )}
      </div>
    </Link>
  );
}
