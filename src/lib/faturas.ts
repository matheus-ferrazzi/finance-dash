// Fatura de cartão (auditoria 13/10/2026, N4). A fatura é a do histórico da Pluggy (a última que FECHOU),
// não o `valor_fatura_atual` de financas_faturas: esse é o saldo devedor do cartão (limite usado), que soma
// a fatura fechada com as compras do ciclo novo e aparecia como "a pagar" ao lado de um vencimento que já passou.

export type Situacao = 'paga' | 'a_vencer' | 'parcelada' | 'atrasada';

export interface FaturaFechada {
  total: number;
  /** pagamentos que o próprio cartão registrou desde ~10 dias antes do vencimento (sem duplicata) */
  pago: number;
  /** "Crédito de parcelamento" no cartão: a parte da fatura que virou parcelas */
  parcelado: number;
  vencimento: string; // AAAA-MM-DD
}

export interface UltimaFatura extends FaturaFechada { situacao: Situacao; falta: number }

const r2 = (x: number) => Math.round(x * 100) / 100;

export function situacaoFatura(f: FaturaFechada, hoje: string): { situacao: Situacao; falta: number } {
  const resto = r2(f.total - f.pago);
  if (resto <= 0.01) return { situacao: 'paga', falta: 0 };
  if (f.vencimento >= hoje) return { situacao: 'a_vencer', falta: resto };
  if (f.parcelado > 0) return { situacao: 'parcelada', falta: 0 };
  return { situacao: 'atrasada', falta: resto };
}

export interface DebitoDeFatura { banco: string; responsavel: string; descricao: string; valor: number; data: string }
export interface PagamentoNoCartao { banco: string; valor: number; data: string }

const DIAS_EM_TRANSITO = 5;
const somaDia = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

/** O banco do cartão que o débito paga: o citado na descrição ou, no pagamento pelo próprio app, o da conta. */
function bancoPago(d: DebitoDeFatura): string | null {
  const t = d.descricao.toLowerCase();
  if (t.includes('nu pagamentos')) return 'Nubank';
  if (t.includes('neon pagamen')) return 'Neon';
  if (t.includes('banco santander')) return 'Santander';
  return /pagamento de fatura|pagamento cartao credito/.test(t) ? d.banco : null;
}

/**
 * 29/12: o pagamento sai da conta num dia e o cartão só o registra um ou dois dias depois; até lá a fatura aparecia
 * como não paga. Débitos dos últimos 5 dias sem o registro correspondente (mesmo banco e valor) contam no cartão de quem
 * pagou ou, se essa pessoa não tem cartão no banco, no único cartão dele. Na dúvida (dois cartões de outros), não conta.
 */
export function pagamentosEmTransito(
  cartoes: readonly { id: string; banco: string; responsavel: string }[], debitos: readonly DebitoDeFatura[],
  registrados: readonly PagamentoNoCartao[], hoje: string,
): Map<string, { valor: number; data: string }[]> {
  const out = new Map<string, { valor: number; data: string }[]>();
  const livres = [...registrados];
  for (const d of [...debitos].sort((a, b) => a.data.localeCompare(b.data))) {
    if (d.data > hoje || d.data <= somaDia(hoje, -DIAS_EM_TRANSITO)) continue;
    const banco = bancoPago(d);
    if (!banco) continue;
    const i = livres.findIndex((p) => p.banco === banco && Math.abs(p.valor - d.valor) < 0.005
      && p.data >= somaDia(d.data, -1) && p.data <= somaDia(d.data, DIAS_EM_TRANSITO));
    if (i >= 0) { livres.splice(i, 1); continue; }
    const doBanco = cartoes.filter((c) => c.banco === banco);
    const c = doBanco.find((x) => x.responsavel === d.responsavel) ?? (doBanco.length === 1 ? doBanco[0] : null);
    if (c) out.set(c.id, [...(out.get(c.id) ?? []), { valor: d.valor, data: d.data }]);
  }
  return out;
}

/**
 * Auditoria 11/11: o que faltou pagar da última fatura, quando ela já venceu — entra na fatura seguinte (com o
 * "Crédito de parcelamento" do ciclo abatendo, quando o banco parcela). A que ainda vai vencer não conta.
 */
export function saldoNaoPago(u: FaturaFechada | null, hoje: string): number {
  if (!u || u.vencimento >= hoje) return 0;
  return Math.max(0, r2(u.total - u.pago));
}

/**
 * Auditoria 11/11: faturas pagas só em parte, com o resto parcelado pelo banco — a tela dizia "tudo pago". Não há
 * nada a pagar agora, mas o resto virou dívida (com custo, que a Trilha mostra).
 */
export function faturasPagasEmParte(
  cs: readonly { banco: string; responsavel: string; ultima: UltimaFatura | null }[],
): { banco: string; responsavel: string; total: number; pago: number; resto: number }[] {
  return cs.flatMap((c) => (c.ultima && c.ultima.situacao === 'parcelada'
    ? [{ banco: c.banco, responsavel: c.responsavel, total: c.ultima.total, pago: c.ultima.pago, resto: r2(c.ultima.total - c.ultima.pago) }] : []));
}

/** Parcial do ciclo em curso: compras e créditos do ciclo (crédito negativo) + o saldo não pago; nunca negativo. */
export function somaDoCiclo(valores: readonly number[], saldoAnterior: number): number {
  return Math.max(0, r2(valores.reduce((s, v) => s + v, 0) + saldoAnterior));
}

/** O que ainda sai das contas pelas faturas fechadas: o que falta das a vencer e das atrasadas. */
export function totalAPagar(fs: readonly { situacao: Situacao; falta: number }[]): number {
  return r2(fs.filter((f) => f.situacao === 'a_vencer' || f.situacao === 'atrasada').reduce((s, f) => s + f.falta, 0));
}

export const ROTULO_SITUACAO: Record<Situacao, string> = {
  paga: 'paga', a_vencer: 'a vencer', parcelada: 'parcelada', atrasada: 'em atraso',
};

/**
 * Data do dia `dia` no mês (ano, mes), sem estourar pro mês seguinte.
 * Cartão que fecha dia 30 não tem "30 de fevereiro": Date.UTC(2027,1,30)
 * viraria 2 de março e jogava o ciclo inteiro pro mês errado.
 */
export function diaDoMes(ano: number, mes: number, dia: number): number {
  const ultimoDia = new Date(Date.UTC(ano, mes + 1, 0)).getUTCDate();
  return Date.UTC(ano, mes, Math.min(dia, ultimoDia));
}

const diaDeFechamento = (fechamento: string | null) => (fechamento ? new Date(fechamento + 'T00:00:00Z').getUTCDate() : 1);

/** Ciclo de fatura que contém hoje, a partir do dia de fechamento: [start, end), em ms UTC. */
export function cicloAtual(fechamento: string | null, hojeMs: number) {
  const hoje = new Date(hojeMs);
  const y = hoje.getUTCFullYear(), m = hoje.getUTCMonth();
  const closeDay = diaDeFechamento(fechamento);
  const dThis = diaDoMes(y, m, closeDay);
  if (dThis <= hojeMs) return { start: dThis, end: diaDoMes(y, m + 1, closeDay), closeDay };
  return { start: diaDoMes(y, m - 1, closeDay), end: dThis, closeDay };
}

/** P3: o ciclo que fecha no mês `ciclo` (AAAA-MM) — as compras da fatura daquele mês. Inválido = null. */
export function cicloQueFechaEm(ciclo: string | undefined, fechamento: string | null) {
  if (!ciclo || !/^\d{4}-(0[1-9]|1[0-2])$/.test(ciclo)) return null;
  const [y, m] = ciclo.split('-').map(Number);
  const closeDay = diaDeFechamento(fechamento);
  return { start: diaDoMes(y, m - 2, closeDay), end: diaDoMes(y, m - 1, closeDay), closeDay };
}

/** P3: mês (AAAA-MM) em que fechou a última fatura do cartão — a do "a pagar". */
export function mesDaUltimaFechada(fechamento: string | null, hoje: string): string {
  const [y, m, d] = hoje.split('-').map(Number);
  return new Date(cicloAtual(fechamento, Date.UTC(y, m - 1, d)).start).toISOString().slice(0, 7);
}

/** P3: `?ciclo=` do link — "fechada" (a última fatura fechada de cada cartão) ou AAAA-MM; sem pedido válido = null. */
export function cicloPedido(ciclo: string | undefined, fechamento: string | null, hoje: string) {
  return cicloQueFechaEm(ciclo === 'fechada' ? mesDaUltimaFechada(fechamento, hoje) : ciclo, fechamento);
}

export interface Vencimento {
  banco: string; responsavel: string; vence: string | null; fecha: string | null; valor: number;
  situacao: 'fechada' | 'atrasada' | 'parcial'; ciclo: string;
}
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** Onda 5: linha do tempo de Faturas — fechadas não pagas e o ciclo em curso de cada cartão, pela data de vencimento. */
export function proximosVencimentos(
  cs: readonly { banco: string; responsavel: string; fechamento: string | null; ultima: UltimaFatura | null; somaCiclo: number }[], hoje: string,
): Vencimento[] {
  const [y, m, d] = hoje.split('-').map(Number);
  const out: Vencimento[] = [];
  for (const c of cs) {
    const u = c.ultima;
    if (u && (u.situacao === 'a_vencer' || u.situacao === 'atrasada')) {
      out.push({ banco: c.banco, responsavel: c.responsavel, vence: u.vencimento, fecha: null, valor: u.falta,
        situacao: u.situacao === 'atrasada' ? 'atrasada' : 'fechada', ciclo: 'fechada' });
    }
    if (c.somaCiclo <= 0) continue;
    const { end } = cicloAtual(c.fechamento, Date.UTC(y, m - 1, d));
    const fim = new Date(end);
    // vence no dia de sempre (o da última fatura), no primeiro mês em que esse dia cai depois do fechamento
    let vence: string | null = null;
    if (u) {
      const dia = Number(u.vencimento.slice(8, 10));
      let t = diaDoMes(fim.getUTCFullYear(), fim.getUTCMonth(), dia);
      if (t <= end) t = diaDoMes(fim.getUTCFullYear(), fim.getUTCMonth() + 1, dia);
      vence = iso(t);
    }
    out.push({ banco: c.banco, responsavel: c.responsavel, vence, fecha: iso(end), valor: Math.round(c.somaCiclo * 100) / 100,
      situacao: 'parcial', ciclo: iso(end).slice(0, 7) });
  }
  const ordem = (v: Vencimento) => (v.situacao === 'atrasada' ? '0' : '1') + (v.vence ?? '9999');
  return out.sort((a, b) => (ordem(a) < ordem(b) ? -1 : ordem(a) > ordem(b) ? 1 : 0));
}

/**
 * F1 (pendência): o cartão pedido pelo link vem primeiro e aberto. `pedido` = "Banco:Pessoa" (um cartão) ou
 * "Banco" (link antigo: todos daquele banco). Pedido que não existe não muda nada.
 */
export function ordenarPorPedido<T extends { banco: string; responsavel: string }>(vs: readonly T[], pedido: string | undefined) {
  const casa = (v: T) => !!pedido && (pedido.includes(':') ? `${v.banco}:${v.responsavel}` === pedido : v.banco === pedido);
  const marcados = vs.map((v) => ({ v, aberto: casa(v) }));
  return [...marcados.filter((x) => x.aberto), ...marcados.filter((x) => !x.aberto)];
}
