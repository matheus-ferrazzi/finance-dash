// 29/12: o banco parou de devolver dois títulos e a Pluggy os marcou como resgatados, com valor zero e sem erro nenhum.
// Um investimento que some só é aceito como resgate com prova; sem ela, fica o último valor que o banco informou.
import type { Investimento, PluggyInvestimento, PluggyMovInvestimento } from './tipos';

export const SEM_INFORMACAO = 'SEM_INFORMACAO';
const ENCERRADOS = ['CLOSED', 'TOTAL_WITHDRAWAL', 'WITHDRAWN'];
/** O resgate pode aparecer na conta dias antes de a posição sumir */
const DIAS_ANTES = 10;
/** Imposto e tarifa saem do valor: o que entrou cobre pelo menos isto do último valor */
const COBRE = 0.75;

export interface PosicaoAtiva { id: string; nome: string; valor: number; /** dia (SP) da última leitura boa */ visto: string }

export function sumiu(i: Investimento): boolean {
  return ENCERRADOS.includes(i.status ?? '') || !(Number(i.valor_atual) > 0);
}

export function inicioDaProva(visto: string): string {
  return new Date(Date.parse(`${visto}T12:00:00Z`) - DIAS_ANTES * 86400000).toISOString().slice(0, 10);
}

export function venceu(inv: PluggyInvestimento | undefined, hoje: string): boolean {
  return !!inv?.dueDate && inv.dueDate.slice(0, 10) <= hoje;
}

export function vendaCobre(p: PosicaoAtiva, movs: readonly PluggyMovInvestimento[]): boolean {
  const vendido = movs.filter((m) => m.type === 'SELL' && String(m.date).slice(0, 10) >= inicioDaProva(p.visto))
    .reduce((s, m) => s + Math.abs(Number(m.amount) || 0), 0);
  return vendido >= p.valor * COBRE;
}

/**
 * Das posições que sumiram, quais não têm prova de resgate. Prova: título vencido, venda na Pluggy ou dinheiro de
 * resgate na conta que cubra a soma do que falta explicar (um crédito só pode pagar vários títulos).
 */
export async function semProva(
  suspeitas: readonly PosicaoAtiva[], vindos: ReadonlyMap<string, PluggyInvestimento>, hoje: string,
  ler: { movimentos: (id: string) => Promise<PluggyMovInvestimento[]>; creditos: (desde: string) => Promise<number> },
): Promise<Set<string>> {
  if (!suspeitas.length) return new Set();
  const resto: PosicaoAtiva[] = [];
  let provado = 0;
  for (const p of suspeitas) {
    // consulta que falha não prova nada: o valor fica e a próxima rodada tenta de novo
    const ok = venceu(vindos.get(p.id), hoje) || vendaCobre(p, await ler.movimentos(p.id).catch(() => []));
    if (ok) provado += p.valor; else resto.push(p);
  }
  if (!resto.length) return new Set();
  const desde = inicioDaProva(resto.map((p) => p.visto).sort()[0]);
  const livre = (await ler.creditos(desde)) - provado; // o dinheiro de um resgate já provado não prova outro
  return livre >= resto.reduce((s, p) => s + p.valor, 0) * COBRE ? new Set() : new Set(resto.map((p) => p.id));
}
