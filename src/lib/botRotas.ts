// E1: validação dos parâmetros das rotas /api/bot/* (erro em texto que o modelo entende e corrige).
import { grupoAtual, GRUPOS_VALIDOS } from './grupos';
import { lerPessoa, resolverPeriodo } from './periodos';
import { linkPara } from './links';
import type { Resp } from './queries';

type Campo = 'periodo' | 'periodo_b' | 'pessoa' | 'grupo';
type Per = { inicio: string; fimExcl: string; label: string };
export type Params = { periodo?: Per; periodo_b?: Per; pessoa?: Resp; grupo?: string | null };

const ERRO_PERIODO = 'use hoje, esta_semana, semana_passada, este_mes, mes_passado ou AAAA-MM (não futuro)';

const dias = (p: Per) => Math.round((Date.parse(`${p.fimExcl}T12:00:00Z`) - Date.parse(`${p.inicio}T12:00:00Z`)) / 86400000);
const somaDias = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

/**
 * Comparação justa: se A ainda está em andamento (termina hoje) e B é mais longo, B é cortado no mesmo número
 * de dias ("out até dia 12" × "set até dia 12", não × setembro inteiro).
 */
export function alinharPeriodos(a: Per, b: Per, hoje: string): { a: Per; b: Per } {
  // Z1 (23/10): vale nas duas ordens — o período em andamento (termina hoje) manda no corte, seja ele A ou B
  const amanha = somaDias(hoje, 1);
  if (b.fimExcl === amanha && a.fimExcl !== amanha) {
    const r = alinharPeriodos(b, a, hoje);
    return { a: r.b, b: r.a };
  }
  const n = dias(a);
  if (a.fimExcl !== amanha || dias(b) <= n) return { a, b };
  const corta = { ...b, fimExcl: somaDias(b.inicio, n) };
  if (a.inicio.endsWith('-01') && b.inicio.endsWith('-01')) {
    const rot = ` (dias 1 a ${n})`;
    return { a: { ...a, label: a.label + rot }, b: { ...corta, label: b.label + rot } };
  }
  return { a, b: corta };
}

export function lerParams(sp: URLSearchParams, hoje: string, campos: Campo[]): { ok: true; v: Params } | { ok: false; erro: string } {
  const v: Params = {};
  for (const c of campos) {
    if (c === 'periodo' || c === 'periodo_b') {
      const p = resolverPeriodo(sp.get(c) ?? '', hoje);
      if (!p) return { ok: false, erro: `${c} inválido: ${ERRO_PERIODO}` };
      v[c] = p;
    } else if (c === 'pessoa') {
      const p = lerPessoa(sp.get('pessoa'));
      if (!p) return { ok: false, erro: 'pessoa inválida: use casal, Matheus ou Ariane' };
      v.pessoa = p;
    } else {
      const g = sp.get('grupo') ? grupoAtual(sp.get('grupo')!) : null;
      if (g && !GRUPOS_VALIDOS.includes(g)) return { ok: false, erro: `grupo inválido: use ${GRUPOS_VALIDOS.join(', ')}` };
      v.grupo = g || null;
    }
  }
  return { ok: true, v };
}

/** N19: o link da resposta abre o mesmo recorte (semana inteira ou mês; pessoa e grupo juntos). */
export function linkDoPeriodo(p: { inicio: string; fimExcl: string }, pessoa: Resp, grupo: string | null | undefined, mesAtual: string): string {
  const resp = pessoa === 'casal' ? undefined : pessoa;
  const g = grupo ?? undefined;
  const n = dias({ ...p, label: '' });
  if (n === 7) return linkPara('gastos', { resp, grupo: g, semana: p.inicio }, mesAtual);
  if (p.inicio.endsWith('-01') && n >= 28 && n <= 31) return linkPara('gastos', { resp, grupo: g, mes: p.inicio.slice(0, 7) }, mesAtual);
  return linkPara('gastos', { resp, grupo: g }, mesAtual);
}

/** E1-M8: parâmetros do simular — valor finito (Infinity passava em "> 0") até 1 milhão; parcelas 1..48. */
export function lerSimulacao(sp: URLSearchParams): { ok: true; valorTotal: number; parcelas: number } | { ok: false; erro: string } {
  const valorTotal = Number(sp.get('valor_total')), parcelas = Number(sp.get('parcelas') ?? '1');
  if (!Number.isFinite(valorTotal) || valorTotal <= 0 || valorTotal > 1_000_000 || !Number.isInteger(parcelas) || parcelas < 1 || parcelas > 48) {
    return { ok: false, erro: 'use valor_total entre 0 e 1.000.000 e parcelas inteiro de 1 a 48' };
  }
  return { ok: true, valorTotal, parcelas };
}
