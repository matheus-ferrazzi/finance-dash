// 29/12 (item 5): o modelo não escreve número. No "por quê", o código entrega fatos prontos (frase com rótulo, período e
// valor), o modelo escreve só a ligação e cita cada um por [[f1]]; aqui a citação vira a frase. Número, valor, mês ou
// nome interno fora de citação, citação que não existe ou nenhuma citação: o texto é barrado e vai o montado.
import { fimDoMes, reais, reaisAte } from '../../lib/emPalavras';
import { num, V } from './corrido';
import { formatar, O_QUE } from './ferramentas';

const brl = (v: unknown) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const casal = (p: string) => (p === 'casal' ? 'do casal' : `de ${p}`);

// ---------- fatos ----------

const CONTA: [RegExp, string][] = [
  [/^Origem: nas contas/, 'Nas contas'],
  [/^Sobra para o dia a dia até o fim do mês: (.+?)\.$/, 'Sobram $1 para o dia a dia até o fim do mês.'],
  [/^Dá pra gastar: a sobra não/, 'A sobra não'],
  [/^Dá pra gastar: é o último/, 'É o último'],
  [/^Dá pra gastar: (.+?) divididos por (.+)$/, 'A sobra de $1 dividida por $2'],
  [/^Meta: de /, 'Do combinado de '],
  [/^Ritmo: o dia a dia/, 'O dia a dia'],
  [/^(Nesse passo|Pela média): /, '$1, '],
];
// 29/12: as linhas conhecidas viram frases curtas; sem centavos e sem a conta no meio
const fim = (v: string) => { const f = fimDoMes(num(v)); return f.charAt(0).toLowerCase() + f.slice(1); };
const SIMPLES: [RegExp, (m: RegExpExecArray) => string][] = [
  [new RegExp(`^Origem: nas contas tem ${V}(?: e ainda entram ${V} este mês)?`), (m) => `Juntando as contas, vocês têm ${reais(num(m[1]))}${m[2] ? ` e ainda entram ${reais(num(m[2]))} este mês` : ''}.`],
  [new RegExp(`^Dá pra gastar: .+ dá ${V} por dia\\.$`), (m) => `Dá pra gastar até ${reaisAte(num(m[1]))} por dia.`],
  [new RegExp(`^Meta: de ${V} já foram ${V}(?: e ${V} )?.* dá ${V}( por dia)?`), (m) => `O combinado é gastar até ${reais(num(m[1]))} no mês, e já foram ${reais(num(m[2]))}.${
    m[3] ? ` Outros ${reais(num(m[3]))} ainda vão ser cobrados.` : ''} ${num(m[4]) >= 1 ? `Por isso dá pra gastar até ${reaisAte(num(m[4]))} ${m[5] ? 'por dia' : 'hoje'}.` : 'Por isso é melhor não gastar.'}`],
  [new RegExp(`^Ritmo: .+ dias, ${V} por dia\\.$`), (m) => `O gasto do dia a dia tem sido de uns ${reais(num(m[1]))} por dia.`],
  [new RegExp(`^Nesse passo: .+ fecha em ${V}\\.$`), (m) => `Se continuar assim, ${semFim(m[1])}.`],
  [new RegExp(`^Pela média: .+ fecha em ${V}\\.$`), (m) => `Pelo jeito que vocês costumam gastar, ${fim(m[1])}.`],
];
const semFim = (v: string) => (num(v) < 0 ? `devem faltar ${reais(-num(v))} na conta no fim do mês` : fim(v));
/** As frases de explicacaoDaConta, cada uma inteira sozinha (a "corrida" emenda uma na outra). */
export function frasesDaConta(linhas: string[]): string[] {
  // quando o combinado é o limite que vale, o "dá pra gastar" da conta é outro número: não vai
  const temMeta = linhas.some((l) => l.startsWith('Meta: '));
  return linhas.filter((l) => !(temMeta && l.startsWith('Dá pra gastar: '))).map((l) => {
    for (const [re, f] of SIMPLES) { const m = re.exec(l); if (m) return f(m); }
    const r = CONTA.find(([re]) => re.test(l));
    return (r ? l.replace(r[0], r[1]) : l).replace(new RegExp(V, 'g'), (v) => reais(num(v)));
  });
}

const ponto = (s: string) => (/[.!?]$/.test(s) ? s : `${s}.`);
/** Linhas de um texto montado viram fatos: sem emoji, marcador, negrito, link e saudação. */
export function linhasDoTexto(texto: string): string[] {
  return texto.split('\n').filter((l) => l.trim() && !/^👉|Bom dia/.test(l.trim()))
    .map((l) => l.replace(/\*/g, '').replace(/^[^\p{L}\p{N}-]+/u, '').trim()).filter(Boolean).map(ponto);
}

export function fatosDe(nome: string, d: any): string[] {
  switch (nome) {
    case 'situacao_mes': {
      if (!Array.isArray(d.explicacao)) return linhasDoTexto(formatar(nome, d, ''));
      return [...frasesDaConta(d.explicacao),
        ...(d.fechaCom < 0 && d.saiDoVermelho ? [`Pela média, o saldo sai do vermelho em ${d.saiDoVermelho}.`] : []),
        ...(d.saldoVelho ? [`O saldo usado é o do ${d.saldoVelho}.`] : [])];
    }
    case 'gasto_periodo':
      return [`O gasto ${casal(d.pessoa)}${d.grupo ? ` com ${d.grupo}` : ''} em ${d.periodo} foi de ${brl(d.total)}.`,
        ...(d.itens ?? []).slice(0, 10).map((i: any) => `${i.nome}: ${brl(i.valor)}, em ${d.periodo}.`),
        ...(d.divida > 0 ? [`Fora do total, ${brl(d.divida)} pagando dívida antiga em ${d.periodo}.`] : [])];
    case 'comparar': {
      const dif = (v: number) => (v === 0 ? 'igual' : `${brl(Math.abs(v))} a ${v > 0 ? 'mais' : 'menos'}`);
      return [`O gasto ${casal(d.pessoa)}${d.grupo ? ` com ${d.grupo}` : ''} foi de ${brl(d.totalA)} em ${d.a} e de ${brl(d.totalB)} em ${d.b}, ${dif(d.diferenca)}.`,
        ...(d.grupo ? [] : d.grupos ?? []).slice(0, 8).map((g: any) => `${g.nome}: ${brl(g.a)} em ${d.a} e ${brl(g.b)} em ${d.b}, ${dif(g.diferenca)}.`)];
    }
    case 'consultar':
      return [...linhasDoTexto(formatar(nome, { ...d, linhas: [], cortadas: 0, regra: '', link: undefined }, '')),
        ...(d.linhas ?? []).slice(0, 12).map((l: any) => `${l.chave}: ${brl(l.valor)} (${(O_QUE[d.oQue] ?? 'total').toLowerCase()} em ${d.periodo}).`)];
    case 'mensagens_do_zeca':
      return (d.mensagens ?? []).slice(-3).flatMap((m: any) => linhasDoTexto(m.texto).map((l) => `Na mensagem de ${m.quando}: ${l}`));
    default:
      return linhasDoTexto(formatar(nome, d, ''));
  }
}

/** Da mensagem citada: a conta (da hora dela, ou de agora quando ela não guardou) e, se os números são da mesma hora, as linhas dela. */
export function fatosDaCitadaOuConta(citada: string | null, conta: { explicacao: string[]; agora: boolean } | null): string[] {
  return [...(conta ? frasesDaConta(conta.explicacao) : []), ...(citada && !conta?.agora ? linhasDoTexto(citada) : [])];
}

/** As lojas que mais puxaram o ritmo, uma por fato. */
export const fatosPuxou = (d: any): string[] => d.linhas.map((l: any) => `${l.chave}: ${brl(l.valor)}, no dia a dia de ${d.periodo}.`);

// as definições das mensagens têm número ("6 meses", "10%"): são fato do código, não texto do modelo
const GLOSSARIO: [RegExp, string][] = [
  [/fora do padr[ãa]o/i, 'Fora do padrão é um gasto bem maior do que costuma ser naquele lugar.'],
  [/meta|combinado/i, 'O combinado do mês conta débito e crédito (da compra parcelada, a parcela do mês), fora contas da casa e dívida antiga. Sem um plano do mês, ele é a média dos 6 meses fechados menos 10%.'],
  [/d[íi]vida antiga|saldo em aberto/i, 'Dívida antiga (renegociação, parcelamento de fatura, empréstimo, juros e encargos) não entra no total de gastos; aparece à parte.'],
  [/gasto grande/i, `Gasto grande é o que passa de ${brl(500)}, sem aluguel, contas fixas nem dívida antiga.`],
  [/semana/i, 'A semana é comparada com a média das 4 semanas anteriores.'],
];
export const fatosDoGlossario = (texto: string): string[] => GLOSSARIO.filter(([re]) => re.test(texto)).map(([, f]) => f);

// ---------- escrita ----------

const CITA = /\[{1,2}\s*(f\d+(?:\s*(?:,|;|e)\s*f\d+)*)\s*\]{1,2}/gi;
const p = (s: string) => new RegExp(`(?<![\\p{L}])(?:${s})(?![\\p{L}])`, 'iu');
const EXTENSO = p('três|quatro|cinco|seis|sete|oito|nove|dez|onze|doze|treze|quatorze|catorze|quinze|dezesseis|dezessete|dezoito|dezenove|vinte|trinta|quarenta|cinquenta|sessenta|setenta|oitenta|noventa|cem|cento|\\p{L}+centos|\\p{L}+centas|mil|milhão|milhões|metade|dobro|triplo|um terço|um quarto|reais|centavos|por cento');
// "os dois" é o casal; "dois meses" é número
const DOIS = /(?<![\p{L}])(?<!(?:os|as|dos|das|nos|nas|aos|vocês)\s)(?:dois|duas)(?![\p{L}])/iu;
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const COMECO = /^(Nas|Ainda|Sobram|A|Da|Do|O|Nesse|Pela|Em|Não|É|Na|Fora|Falta|Faltam)(?=\s)/;

function motivoDaLigacao(ligacao: string, fatos: string[]): string | null {
  if (/\d|R\$|%/.test(ligacao)) return 'número fora de citação';
  if (EXTENSO.test(ligacao) || DOIS.test(ligacao)) return 'número por extenso fora de citação';
  if (/[a-z]+_[a-z]+/i.test(ligacao)) return 'nome interno no texto';
  const todos = fatos.join(' ').toLowerCase();
  const mes = MESES.find((m) => p(m).test(ligacao) && !todos.includes(m) && !todos.includes(`${m.slice(0, 3)}/`));
  return mes ? `${mes} não está nos fatos` : null;
}

export function escrever(texto: string, fatos: string[]): { ok: true; texto: string } | { ok: false; motivo: string } {
  const t = texto.replace(/【/g, '[[').replace(/】/g, ']]').trim();
  const motivo = motivoDaLigacao(t.replace(CITA, ' '), fatos);
  if (motivo) return { ok: false, motivo };
  const usados = new Set<number>();
  let saida = '', fim = 0, falta = false;
  for (const m of t.matchAll(CITA)) {
    saida += t.slice(fim, m.index);
    fim = m.index + m[0].length;
    for (const [, n] of m[1].matchAll(/f(\d+)/gi)) {
      const i = Number(n) - 1;
      if (!fatos[i]) { falta = true; continue; }
      if (usados.has(i)) continue;
      usados.add(i);
      const antes = saida.trimEnd();
      const noMeio = antes !== '' && !/[.:!?•\n-]$/.test(antes) && !/\n\s*$/.test(saida);
      if (saida && !/[\s(]$/.test(saida)) saida += ' ';
      saida += noMeio ? fatos[i].replace(COMECO, (x) => x.toLowerCase()) : fatos[i];
    }
    // o fato já termina em ponto: a pontuação (ou a continuação) da ligação manda
    if (/^\s*[.,;:]/.test(t.slice(fim))) { saida = saida.replace(/[.\s]+$/, ''); fim += t.slice(fim).search(/\S/); }
    else if (/^\s+\p{Ll}/u.test(t.slice(fim))) saida = saida.replace(/\.$/, '');
  }
  if (falta) return { ok: false, motivo: 'citação de fato que não existe' };
  if (!usados.size) return { ok: false, motivo: 'nenhum fato citado' };
  return { ok: true, texto: (saida + t.slice(fim)).replace(/ {2,}/g, ' ').trim() };
}

// ---------- calculadora ----------

function numerosDe(x: unknown, out: number[]): number[] {
  if (typeof x === 'number') out.push(Math.abs(x));
  else if (typeof x === 'string') {
    for (const [n] of x.matchAll(/\d{1,3}(?:\.\d{3})+(?:,\d+)?|\d+(?:,\d+)?/g)) out.push(Number(n.replace(/\./g, '').replace(',', '.')));
    for (const [n] of x.matchAll(/\d+\.\d{1,2}(?!\d)/g)) out.push(Number(n));
    for (const [, n] of x.matchAll(/(\d+(?:[.,]\d+)?)\s*mil(?![\p{L}])/giu)) out.push(Number(n.replace(',', '.')) * 1000);
  } else if (x && typeof x === 'object') Object.values(x).forEach((v) => numerosDe(v, out));
  return out;
}
/** Números da conta que não vieram das ferramentas nem da pergunta (inteiro até 366 vale: dias, parcelas, 100). */
export function operandosSemOrigem(expressao: string, origem: unknown[]): string[] {
  const tem = numerosDe(origem, []);
  return (expressao.match(/\d+(?:\.\d+)?/g) ?? []).filter((s) => {
    const n = Number(s);
    return !(Number.isInteger(n) && n <= 366) && !tem.some((v) => Math.abs(v - n) < 0.006);
  });
}
