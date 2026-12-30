/** Grupos de gasto: é isso que dá a leitura de "pra onde vai cada R$100". */
export interface DefGrupo { nome: string; emoji: string; cats: string[]; travado: boolean }

export const GRUPOS_GASTO: DefGrupo[] = [
  { nome: 'Casa', emoji: '🏠', travado: true, cats: ['Housing', 'Electricity', 'Water', 'Telecommunications', 'Gas'] },
  {
    nome: 'Dívida e seguro', emoji: '🏦', travado: true,
    cats: ['Loans and financing', 'Loans', 'Consortium', 'Insurance', 'Taxes', 'Bank fees', 'Interests charged',
      'Late payment and overdraft costs', 'Tax on financial operations', 'Taxes on investments'],
  },
  { nome: 'Mercado', emoji: '🛒', travado: false, cats: ['Groceries'] },
  { nome: 'Comer fora', emoji: '🍔', travado: false, cats: ['Food delivery', 'Eating out', 'Food and drinks'] },
  {
    nome: 'Lazer e digital', emoji: '🎮', travado: false,
    // 'Internet' na Pluggy é TikTok/ByteDance, não provedor (a internet de casa está em Telecommunications)
    // 18/11: hospedagem e milhas são viagem
    cats: ['Digital services', 'Gaming', 'Cinema, theater and concerts', 'Tickets', 'Travel', 'Internet', 'Bookstore', 'Gambling',
      'Accomodation', 'Mileage programs'],
  },
  {
    nome: 'Saúde', emoji: '💊', travado: false,
    cats: ['Healthcare', 'Pharmacy', 'Hospital clinics and labs', 'Optometry', 'Wellness', 'Wellness and fitness'],
  },
  { nome: 'Pet', emoji: '🐾', travado: false, cats: ['Pet supplies and vet'] },
  {
    nome: 'Transporte', emoji: '🚗', travado: false,
    cats: ['Gas stations', 'Automotive', 'Taxi and ride-hailing', 'Public transportation', 'Parking',
      'Tolls and in vehicle payment', 'Vehicle maintenance', 'Transportation', 'Vehicle ownership taxes and fees', 'Car rental'],
  },
  {
    nome: 'Compras', emoji: '🛍️', travado: false,
    cats: ['Shopping', 'Clothing', 'Online shopping', 'Electronics', 'Houseware', 'Services', 'Gifts', 'Kids and toys', 'Sports goods'],
  },
  // 18/11: cursos e escola caíam no Resto (cursos online somam R$ 1,5 mil no histórico)
  { nome: 'Educação', emoji: '📚', travado: false, cats: ['Online Courses', 'School', 'Education'] },
];

/** 29/12: era "❓ Resto", que parecia erro. É o gasto cuja categoria não está em nenhum grupo (Pix a pessoa, compra sem categoria). */
export const FALTA_CLASSIFICAR = { nome: 'Falta classificar', emoji: '🏷️' } as const;
/** links de mensagens enviadas antes de 29/12 usam o nome velho */
export const grupoAtual = (nome: string): string => (nome === 'Resto' ? FALTA_CLASSIFICAR.nome : nome);

const POR_CATEGORIA = new Map(GRUPOS_GASTO.flatMap((g) => g.cats.map((c) => [c, g] as const)));

export function grupoDaCategoria(cat: string): DefGrupo | null {
  return POR_CATEGORIA.get(cat) ?? null;
}

export interface GrupoGasto {
  nome: string; emoji: string; total: number; pctRenda: number; travado: boolean;
}

/** Soma o gasto por grupo; o que não tem grupo vira "Falta classificar". Ordenado do maior para o menor. */
export function agruparGastos(porCat: ReadonlyMap<string, number>, renda: number): GrupoGasto[] {
  const pct = (v: number) => (renda > 0 ? (v / renda) * 100 : 0);
  const totais = new Map<string, number>();
  let resto = 0;
  for (const [cat, v] of porCat) {
    const g = grupoDaCategoria(cat);
    if (g) totais.set(g.nome, (totais.get(g.nome) ?? 0) + v);
    else resto += v;
  }
  const grupos: GrupoGasto[] = GRUPOS_GASTO
    .filter((g) => (totais.get(g.nome) ?? 0) > 0)
    .map((g) => ({ nome: g.nome, emoji: g.emoji, total: totais.get(g.nome)!, travado: g.travado, pctRenda: pct(totais.get(g.nome)!) }));
  if (resto > 0) grupos.push({ ...FALTA_CLASSIFICAR, total: resto, travado: false, pctRenda: pct(resto) });
  return grupos.sort((a, b) => b.total - a.total);
}

/** Contas travadas pagas no débito (consórcio, seguro, imposto, tarifa, juros): na previsão do mês
 *  em andamento são compromisso, não ritmo do dia a dia. */
export const FIXO_DEBITO_CATS: string[] = GRUPOS_GASTO.find((g) => g.nome === 'Dívida e seguro')!.cats;

export const GRUPOS_VALIDOS: string[] = [...GRUPOS_GASTO.map((g) => g.nome), FALTA_CLASSIFICAR.nome];

/** E3: só categorias de gasto (as dos grupos) — sem fatura, salário, investimento; gasto em dinheiro não pode cair nelas. */
export const CATEGORIAS_GASTO: string[] = GRUPOS_GASTO.flatMap((g) => g.cats);

/** Filtro de Gastos vindo da URL (?grupo= / ?tipo=livre). Valor desconhecido não filtra. */
export function categoriaNoFiltro(cat: string, f: { grupo?: string | null; tipo?: string | null }): boolean {
  const g = grupoDaCategoria(cat);
  const grupo = f.grupo ? grupoAtual(f.grupo) : null;
  if (grupo && GRUPOS_VALIDOS.includes(grupo)) {
    if (grupo === FALTA_CLASSIFICAR.nome ? g !== null : g?.nome !== grupo) return false;
  }
  if (f.tipo === 'livre' && g && (g.nome === 'Casa' || g.nome === 'Dívida e seguro')) return false;
  return true;
}
