// 05/11: a conta do diário em texto corrido, como gente escreve no WhatsApp (antes: uma linha por número, cada uma
// com 👉 e um rótulo — "Origem:", "Ritmo:"). Recebe as frases de explicacaoDaConta, inclusive as já guardadas com
// diários antigos; frase de formato desconhecido perde só o rótulo.
import { reais, reaisAte } from '../../lib/emPalavras';

const REESCRITAS: [RegExp, string][] = [
  [/^Origem: nas contas tem (.+?)( e .+)$/, 'Nas contas vocês têm $1$2'],
  [/^Sobra para o dia a dia até o fim do mês: (.+?)\.$/, 'Então sobram *$1* para o dia a dia até o fim do mês.'],
  [/^Dá pra gastar: .+? divididos por (.+?) dá (.+?) por dia\.$/, 'Divididos por $1, dá $2 por dia.'],
  [/^Meta: de (.+?) já foram /, 'Do combinado do mês, que é $1, já foram '],
  [/^Ritmo: o dia a dia/, 'Até agora o dia a dia'],
  [/^Nesse passo: (.+?) por dia (.+?) são (.+?); .+? menos isso fecha em (.+?)\.$/, 'Se continuar nesse passo ($1 por dia), são $3 $2, e o mês termina com $4 na conta.'],
  [/^Pela média: pelo jeito que vocês costumam gastar no resto do mês, ainda saem (.+?) no dia a dia; .+? menos isso fecha em (.+?)\.$/,
    'Pelo jeito que vocês costumam gastar, o resto do mês ainda leva $1 no dia a dia, e aí termina com $2 na conta.'],
];
const ROTULO = /^[A-ZÀ-Úa-zà-ú ]{2,20}: /;

function frase(l: string): string {
  const t = l.trim();
  for (const [re, por] of REESCRITAS) if (re.test(t)) return t.replace(re, por);
  const sem = t.replace(ROTULO, '');
  return sem.charAt(0).toUpperCase() + sem.slice(1);
}

/** As lojas que mais puxaram o ritmo, numa frase. */
export function frasePuxou(c: { linhas: { chave: string; valor: number }[] }): string {
  const ns = c.linhas.map((l) => `${l.chave} (${reais(l.valor)})`);
  return `O que mais pesou até agora: ${ns.length > 1 ? `${ns.slice(0, -1).join(', ')} e ${ns.at(-1)}` : ns[0]}.`;
}

export const num = (s: string) => Number(s.replace(/[^\d,-]/g, '').replace(',', '.'));
export const V = String.raw`(-?R\$\s?-?[\d.]+,\d{2})`;
const acha = (linhas: string[], re: string) => { const r = new RegExp(re); for (const l of linhas) { const m = r.exec(l.trim()); if (m) return m; } return null; };

/**
 * 29/12: a conta em frases que se leem sem fazer conta. Eram uns 15 valores em sequência; ficam o que tem ou o combinado,
 * o que resta por dia e como o mês termina. null: diário antigo ou de outro formato, sem as linhas conhecidas.
 */
function simples(linhas: string[]): string[] | null {
  const origem = acha(linhas, `^Origem: nas contas tem ${V}( e ainda entram)?`);
  const sobra = acha(linhas, `^Sobra para o dia a dia até o fim do mês: ${V}`);
  if (!origem || !sobra) return null;
  const meta = acha(linhas, `^Meta: de ${V} já foram ${V}.* dá ${V}( por dia)?`);
  const ate = (v: number, porDia: boolean) => `dá pra gastar até *${reaisAte(v)}* ${porDia ? 'por dia' : 'hoje'}.`;
  let inicio: string;
  if (meta) {
    const [total, gasto, resta] = [num(meta[1]), num(meta[2]), num(meta[3])];
    inicio = `O combinado é gastar até ${reais(total)} no mês, e já foram ${reais(gasto)}. ${
      gasto >= total ? 'Passou do combinado, por isso é melhor não gastar.'
        : resta < 1 ? 'O que resta já está reservado para contas que ainda vão chegar, por isso é melhor não gastar.'
          : `Tirando as contas que ainda vão chegar, ${ate(resta, !!meta[4])}`}`;
  } else {
    const s = num(sobra[1]);
    const dia = acha(linhas, `^Dá pra gastar: .+ dá ${V} por dia\\.$`);
    inicio = `Juntando as contas, vocês têm ${reais(num(origem[1]))}. ${origem[2] ? 'Contando o que ainda entra e tirando' : 'Tirando'} o que falta pagar este mês, ${
      s < 1 ? `${s < 0 ? `faltam ${reais(-s)}` : 'não sobra nada'}. Por isso é melhor não gastar.`
        : `sobram ${reais(s)} para o dia a dia. Por isso ${ate(dia ? num(dia[1]) : s, !!dia)}`}`;
  }
  const passo = acha(linhas, `^Nesse passo: .+ fecha em ${V}\\.$`);
  if (!passo) return [inicio];
  const fim = num(passo[1]);
  return [inicio, `Se os gastos continuarem como estão, ${fim < 0 ? `devem faltar ${reais(-fim)} na conta no fim do mês` : `no fim do mês deve ter ${reais(fim)} na conta`}.`];
}

/** A conta em frases simples e, por último, o que puxou; formato desconhecido: cada linha sem o rótulo. */
export function explicacaoCorrida(linhas: string[], puxou: string | null = null): string {
  const corte = linhas.findIndex((l) => /^Ritmo:/.test(l.trim()));
  const blocos = corte > 0 ? [linhas.slice(0, corte), linhas.slice(corte)] : [linhas];
  return [...(simples(linhas) ?? blocos.map((b) => b.map(frase).join(' '))), ...(puxou ? [puxou] : [])].join('\n\n');
}
