// 29/12 (decisão do casal): "dá pra gastar" é um número só — o menor entre o dinheiro em conta e a meta do mês. Antes a
// mensagem do dia dizia um valor (pela conta) e a da meta, outro. Usado pela mensagem, pelo Zeca, pela home e por Gastos.
import type { EstadoMeta } from './metaMes';

export interface LimiteDoDia {
  valor: number;
  limitadoPor: 'conta' | 'meta';
  /** gasto por dia na mesma base do limite: débito e PIX (conta) ou débito e crédito (meta) */
  ritmo: number;
  acima: boolean;
}

const r2 = (x: number) => Math.round(x * 100) / 100;

/** `meta`: o estado da meta do casal; null (pouco histórico ou visão de uma pessoa só) = só a conta. */
export function limiteDoDia(conta: { ritmoSeguroDia: number; ritmoAtualDia: number }, meta: EstadoMeta | null | undefined): LimiteDoDia {
  const pelaMeta = !!meta && meta.porDia < r2(conta.ritmoSeguroDia);
  const valor = r2(Math.max(0, pelaMeta ? meta.porDia : conta.ritmoSeguroDia));
  const ritmo = r2(pelaMeta ? meta.ritmoDia ?? conta.ritmoAtualDia : conta.ritmoAtualDia);
  return { valor, limitadoPor: pelaMeta ? 'meta' : 'conta', ritmo, acima: ritmo > valor };
}
