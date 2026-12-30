// 29/12 (pedido do Matheus): quem usa tem dificuldade com número. Cada valor vem com uma frase que diz o que ele quer
// dizer, e a mesma frase vale nas mensagens, no Zeca e no painel. "Combinado" é a meta de gastos do mês (ou o teto de um
// grupo). Estimativa e total vão sem centavos; o que se paga (conta, fatura, compra) continua exato em quem chama.
import type { LimiteDoDia } from './limiteDoDia';
import type { EstadoMeta } from './metaMes';

const fmt = (v: number, casas: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: casas, maximumFractionDigits: casas });
export const reais = (v: number) => (v !== 0 && Math.abs(v) < 1 ? fmt(v, 2) : fmt(Math.round(v) || 0, 0));
/** o que ainda dá pra gastar: arredonda para baixo, para nunca prometer mais do que cabe */
export const reaisAte = (v: number) => (v > 0 && v < 1 ? fmt(v, 2) : fmt(Math.floor(v) || 0, 0));

/** "Hoje dá pra gastar R$ 20 sem passar do combinado do mês." `restaDaMeta`: o que falta da meta, já reservado ou não. */
export function hojeEmPalavras(l: LimiteDoDia, restaDaMeta = 0): { cabe: boolean; titulo: string; motivo: string; frase: string; ritmo: string | null } {
  const meta = l.limitadoPor === 'meta', cabe = l.valor >= 1;
  const titulo = cabe ? `Hoje dá pra gastar ${reaisAte(l.valor)}` : 'Hoje é melhor não gastar.';
  const motivo = cabe ? (meta ? 'sem passar do combinado do mês.' : 'sem faltar dinheiro para as contas do mês.')
    : !meta ? 'O dinheiro que está na conta já está reservado para as contas do mês.'
      : restaDaMeta >= 1 ? 'O que resta do combinado já está reservado para contas que ainda vão chegar.' : 'O combinado do mês já foi todo usado.';
  return { cabe, titulo, motivo, frase: `${titulo} ${motivo}`, ritmo: l.ritmo >= 1 ? `O gasto tem sido de uns ${reais(l.ritmo)} por dia, ${l.acima ? 'mais do que cabe' : 'dentro do que cabe'}.` : null };
}

/** Limite de um item (orçamento, desafio). Não diz "dá pra gastar": esse número é um só, o de hoje. */
export const ateOLimite = (limite: number, gasto: number) =>
  gasto - limite >= 1 ? `passou ${reais(gasto - limite)} do limite` : limite - gasto >= 1 ? `faltam ${reaisAte(limite - gasto)} para chegar no limite` : 'chegou no limite';

export const faltamDias = (n: number) => (n <= 0 ? 'Hoje é o último dia do mês.' : n === 1 ? 'Falta 1 dia para o mês acabar.' : `Faltam ${n} dias para o mês acabar.`);

export function combinadoEmPalavras(e: EstadoMeta, mesLabel: string): { tom: 'bom' | 'atencao' | 'ruim'; titulo: string; quanto: string; rumo: string } {
  const passou = e.situacao === 'estourou';
  return {
    tom: passou ? 'ruim' : e.situacao === 'dentro' ? 'bom' : 'atencao',
    titulo: passou ? `Os gastos de ${mesLabel} passaram do combinado`
      : e.situacao === 'passou_80' ? `O combinado de ${mesLabel} está quase no fim`
        : e.situacao === 'ritmo_passa' ? `Os gastos de ${mesLabel} vão passar do combinado se continuar assim`
          : `Os gastos de ${mesLabel} estão dentro do combinado`,
    quanto: `O combinado é gastar até ${reais(e.meta)} no mês, e já foram ${reais(e.gasto)}.`,
    rumo: `${passou ? `São ${reais(e.gasto - e.meta)} a mais.`
      : e.acimaNoRitmo > 0 ? `Se continuar assim, vai passar ${reais(e.acimaNoRitmo)}.` : 'Se continuar assim, o mês termina dentro do combinado.'} ${faltamDias(e.diasRestantes)}`,
  };
}

export const fimDoMes = (v: number) => (v < 0 ? `No fim do mês devem faltar ${reais(-v)} na conta` : `No fim do mês deve ter ${reais(v)} na conta`);
/** "sobra R$ 80" ou "falta R$ 80": sem valor negativo solto */
export const sobraOuFalta = (v: number) => `${v < 0 ? 'falta' : 'sobra'} ${reais(Math.abs(v))}`;

/** A frase partida em texto e valores (os ímpares): na tela, o olho de privacidade esconde só os valores. */
export const partesComValor = (s: string): string[] => s.split(/(-?R\$\s?\d[\d.]*(?:,\d{2})?)/);
