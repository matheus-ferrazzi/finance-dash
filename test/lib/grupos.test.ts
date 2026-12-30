import { describe, expect, it } from 'vitest';
import { agruparGastos, categoriaNoFiltro, grupoDaCategoria } from '../../src/lib/grupos';

describe('grupoDaCategoria', () => {
  it('categorias que caíam no Resto agora têm grupo', () => {
    expect(grupoDaCategoria('Pet supplies and vet')?.nome).toBe('Pet');
    expect(grupoDaCategoria('Services')?.nome).toBe('Compras');
    expect(grupoDaCategoria('Late payment and overdraft costs')?.nome).toBe('Dívida e seguro');
    expect(grupoDaCategoria('Tax on financial operations')?.nome).toBe('Dívida e seguro');
    expect(grupoDaCategoria('Internet')?.nome).toBe('Lazer e digital');
    expect(grupoDaCategoria('Bookstore')?.nome).toBe('Lazer e digital');
    expect(grupoDaCategoria('Gambling')?.nome).toBe('Lazer e digital');
    expect(grupoDaCategoria('Wellness')?.nome).toBe('Saúde');
  });

  it('Pet não é travado; juros e IOF são', () => {
    expect(grupoDaCategoria('Pet supplies and vet')?.travado).toBe(false);
    expect(grupoDaCategoria('Late payment and overdraft costs')?.travado).toBe(true);
  });

  it('toda categoria de despesa vista em jul–out/2026 tem grupo, menos PIX/transferência vaga', () => {
    const vistas = [
      'Housing', 'Groceries', 'Loans and financing', 'Eating out', 'Food delivery', 'Shopping', 'Digital services',
      'Healthcare', 'Services', 'Telecommunications', 'Insurance', 'Gaming', 'Pharmacy', 'Clothing',
      'Pet supplies and vet', 'Electricity', 'Taxes', 'Bookstore', 'Water', 'Loans', 'Food and drinks', 'Tickets',
      'Late payment and overdraft costs', 'Gas stations', 'Cinema, theater and concerts', 'Internet',
      'Taxi and ride-hailing', 'Parking', 'Bank fees', 'Houseware', 'Transportation', 'Electronics',
      'Tax on financial operations', 'Public transportation', 'Wellness', 'Interests charged',
    ];
    expect(vistas.filter((c) => !grupoDaCategoria(c))).toEqual([]);
    expect(grupoDaCategoria('Transfer - PIX')).toBeNull();
    expect(grupoDaCategoria('Transfers')).toBeNull();
  });

  // 18/11: categorias de despesa vistas no banco que ainda caíam no Resto
  it('IPVA, cursos, brinquedos, viagem e afins têm grupo; "Outros" e transferência seguem no Resto', () => {
    const esperado: Record<string, string> = {
      'Vehicle ownership taxes and fees': 'Transporte', 'Car rental': 'Transporte',
      'Kids and toys': 'Compras', 'Sports goods': 'Compras',
      'Online Courses': 'Educação', School: 'Educação', Education: 'Educação',
      Accomodation: 'Lazer e digital', 'Mileage programs': 'Lazer e digital',
      'Wellness and fitness': 'Saúde', 'Taxes on investments': 'Dívida e seguro',
    };
    for (const [cat, grupo] of Object.entries(esperado)) expect(grupoDaCategoria(cat)?.nome, cat).toBe(grupo);
    expect(grupoDaCategoria('Outros')).toBeNull();
    expect(grupoDaCategoria('Third party transfer - Debit Card')).toBeNull();
  });

  it('toda categoria de um grupo tem nome em português', async () => {
    const { traduzCategoria } = await import('../../src/lib/format');
    const { GRUPOS_GASTO } = await import('../../src/lib/grupos');
    expect(GRUPOS_GASTO.flatMap((g) => g.cats).filter((c) => traduzCategoria(c) === c && c !== 'Internet')).toEqual([]);
  });
});

describe('agruparGastos', () => {
  it('soma por grupo, joga o sem grupo no Resto e ordena do maior para o menor', () => {
    const porCat = new Map([
      ['Groceries', 500], ['Pet supplies and vet', 300], ['Services', 100], ['Shopping', 50], ['Transfer - PIX', 200],
    ]);
    expect(agruparGastos(porCat, 1000)).toEqual([
      { nome: 'Mercado', emoji: '🛒', total: 500, travado: false, pctRenda: 50 },
      { nome: 'Pet', emoji: '🐾', total: 300, travado: false, pctRenda: 30 },
      { nome: 'Falta classificar', emoji: '🏷️', total: 200, travado: false, pctRenda: 20 },
      { nome: 'Compras', emoji: '🛍️', total: 150, travado: false, pctRenda: 15 },
    ]);
  });

  it('renda zero não divide por zero', () => {
    expect(agruparGastos(new Map([['Groceries', 10]]), 0)[0].pctRenda).toBe(0);
  });
});

describe('consórcio', () => {
  it('entra em Dívida e seguro (travado) e tem nome em português', async () => {
    const { traduzCategoria } = await import('../../src/lib/format');
    expect(agruparGastos(new Map([['Consortium', 575]]), 1000)[0]).toMatchObject({ nome: 'Dívida e seguro', travado: true });
    expect(traduzCategoria('Consortium')).toBe('Consórcio');
  });
});

describe('presentes', () => {
  it('Gifts entra em Compras e aparece como "Presentes"', async () => {
    const { traduzCategoria } = await import('../../src/lib/format');
    expect(agruparGastos(new Map([['Gifts', 100]]), 1000)[0]).toMatchObject({ nome: 'Compras', travado: false });
    expect(traduzCategoria('Gifts')).toBe('Presentes');
  });
});

describe('categoriaNoFiltro', () => {
  it('grupo: só categorias do grupo; Resto = sem grupo', () => {
    expect(categoriaNoFiltro('Groceries', { grupo: 'Mercado' })).toBe(true);
    expect(categoriaNoFiltro('Eating out', { grupo: 'Mercado' })).toBe(false);
    expect(categoriaNoFiltro('Transfer - PIX', { grupo: 'Falta classificar' })).toBe(true);
    expect(categoriaNoFiltro('Groceries', { grupo: 'Falta classificar' })).toBe(false);
    // link antigo (mensagens já enviadas) continua valendo
    expect(categoriaNoFiltro('Transfer - PIX', { grupo: 'Resto' })).toBe(true);
    expect(categoriaNoFiltro('Groceries', { grupo: 'Resto' })).toBe(false);
  });
  it('tipo=livre tira Casa e Dívida e seguro', () => {
    expect(categoriaNoFiltro('Housing', { tipo: 'livre' })).toBe(false);
    expect(categoriaNoFiltro('Consortium', { tipo: 'livre' })).toBe(false);
    expect(categoriaNoFiltro('Groceries', { tipo: 'livre' })).toBe(true);
  });
  it('filtro desconhecido é ignorado', () => {
    expect(categoriaNoFiltro('Groceries', { grupo: 'xyz' })).toBe(true);
    expect(categoriaNoFiltro('Housing', { tipo: 'outro' })).toBe(true);
  });
});
