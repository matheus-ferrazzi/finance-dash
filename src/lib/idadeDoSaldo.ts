// 29/12 (item 5): toda mensagem que usa o saldo confere quando o banco atualizou pela última vez. Passou de 24 h, a
// mensagem diz de quando é o saldo (medido em dezembro, às 8h: 1 em 29 dias).
const VELHO_H = 24;
const NUNCA = 99999; // o mesmo valor de NUNCA_SINCRONIZOU (queries.ts)

/** "Banco (Pessoa) de 27/12", o mais velho entre as contas com saldo; null com tudo em dia. */
export function saldoVelho(conns: { banco: string; responsavel: string; horas: number }[], agora: Date = new Date()): string | null {
  const pior = conns.filter((c) => c.horas > VELHO_H).sort((a, b) => b.horas - a.horas)[0];
  if (!pior) return null;
  const quem = `${pior.banco} (${pior.responsavel})`;
  if (pior.horas >= NUNCA) return `${quem}, que nunca atualizou`;
  const [, m, d] = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date(agora.getTime() - pior.horas * 3600e3)).split('-');
  return `${quem} de ${d}/${m}`;
}
