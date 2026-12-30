import { describe, expect, it } from 'vitest';
import { categoriaEfetiva, nomeDaPessoa, nomeSemDocumento, normalizarTexto, recalcular, sugerirTexto, type RegraPainel } from '../../src/lib/categoriaPainel';

const l = { id: 't1', descricao: 'PIX Padaria Pão Doce 12/03', contraparteDoc: '11122233344', categoriaBanco: 'Shopping', saida: true, forma: 'Débito', responsavel: 'Ariane' };
const R = (id: number, tipo: RegraPainel['tipo'], chave: string, categoria: string): RegraPainel => ({ id, tipo, chave, categoria });

describe('texto da regra', () => {
  it('normaliza acento, caixa e espaços; a sugestão tira números, * e /', () => {
    expect(normalizarTexto('  Pão   doce ')).toBe('PAO DOCE');
    expect(sugerirTexto('IFD*Restaurante 123/45')).toBe('IFD RESTAURANTE');
  });
});

describe('precedência', () => {
  it('só este > pessoa > texto > banco', () => {
    const todas = [R(1, 'texto', 'PADARIA', 'Groceries'), R(2, 'doc', '11122233344', 'Eating out'), R(3, 'lancamento', 't1', 'Gifts')];
    expect(categoriaEfetiva(l, todas)).toEqual({ categoria: 'Gifts', origem: 'lancamento' });
    expect(categoriaEfetiva(l, todas.slice(0, 2))).toEqual({ categoria: 'Eating out', origem: 'doc' });
    expect(categoriaEfetiva(l, todas.slice(0, 1))).toEqual({ categoria: 'Groceries', origem: 'texto' });
    expect(categoriaEfetiva(l, [])).toEqual({ categoria: 'Shopping', origem: 'banco' });
  });
  it('texto: o mais longo ganha; empate de tamanho, a regra mais nova (id maior); acento não importa', () => {
    expect(categoriaEfetiva(l, [R(1, 'texto', 'PADARIA', 'Groceries'), R(2, 'texto', 'PADARIA PAO', 'Eating out')]).categoria).toBe('Eating out');
    expect(categoriaEfetiva(l, [R(9, 'texto', 'PADARIA', 'Groceries'), R(5, 'texto', 'PAO DOC', 'Eating out')]).categoria).toBe('Groceries');
  });
  it('a regra do painel manda mesmo com categoria do banco não vaga; documento vazio não casa', () => {
    expect(categoriaEfetiva({ ...l, categoriaBanco: 'Groceries' }, [R(1, 'texto', 'PADARIA', 'Pets')]).categoria).toBe('Pets');
    expect(categoriaEfetiva({ ...l, contraparteDoc: null }, [R(1, 'doc', '', 'Pets')]).origem).toBe('banco');
  });
});

describe('classe recalculada', () => {
  it('virar Investimentos muda a classe para aplicação; sem regra fica a classe da categoria do banco', () => {
    expect(recalcular(l, [R(1, 'lancamento', 't1', 'Investments')])).toEqual({ categoria: 'Investments', classe: 'aporte', origem: 'lancamento' });
    expect(recalcular(l, []).classe).toBe('despesa');
  });
});

describe('nome da contraparte sem documento', () => {
  it('tira CPF/CNPJ (com ou sem pontuação) do nome — razão social de MEI traz o CPF', () => {
    expect(nomeSemDocumento('FULANO DE TAL 12345678901')).toBe('FULANO DE TAL');
    expect(nomeSemDocumento('LOJA X LTDA 12.345.678/0001-90')).toBe('LOJA X LTDA');
    expect(nomeSemDocumento('123.456.789-01 FULANO')).toBe('FULANO');
    expect(nomeSemDocumento('PADARIA 24H')).toBe('PADARIA 24H');
    expect(nomeSemDocumento(null)).toBeNull();
    expect(nomeSemDocumento('12345678901')).toBeNull();
  });
});


// 29/12: um banco mandou o CPF da mesma pessoa com dois dígitos diferentes e a regra por documento não a alcançou
describe('regra por pessoa: pelo nome quando o documento não bate', () => {
  const regra: RegraPainel = { id: 1, tipo: 'doc', chave: '11122233344', categoria: 'Gifts', nome: 'Transferência enviada|Fulana Exemplo Souza' };
  const pix = (descricao: string, contraparteDoc: string | null) => ({ id: 'x', descricao, contraparteDoc, categoriaBanco: 'Transfer - PIX' });
  it('o nome sai limpo do jeito de escrever de cada banco', () => {
    for (const d of ['Transferência enviada|Fulana Exemplo Souza', 'Transferência enviada pelo Pix|Fulana Exemplo Souza', 'PIX ENVIADO   Fulana Exemplo Souza',
      'Pix enviado Fulana Exemplo Souza', 'PIX ENVIADO - DES  Fulana Exemplo Souza 30/10 - DOCTO: 1', 'TRANSFERENCIA PIX - REM  Fulana Exemplo Souza 28/05 - DOCTO: 2', 'Fulana Exemplo Souza'])
      expect(nomeDaPessoa(d), d).toBe('FULANA EXEMPLO SOUZA');
  });
  it('documento diferente e o mesmo nome completo: vale a regra', () => {
    expect(categoriaEfetiva(pix('PIX ENVIADO - DES  Fulana Exemplo Souza 30/10 - DOCTO: 1', '11122233399'), [regra])).toEqual({ categoria: 'Gifts', origem: 'doc' });
  });
  it('banco que corta o nome: basta o começo, com pelo menos dois nomes e 12 letras', () => {
    expect(categoriaEfetiva(pix('PIX ENVIADO   Fulana Exemplo Sou', '11122233399'), [regra]).origem).toBe('doc');
    expect(categoriaEfetiva(pix('PIX TRANSF Fulana', '11122233399'), [regra]).origem).toBe('banco');
  });
  it('outra pessoa, compra no cartão com o mesmo nome e regra sem nome não casam', () => {
    expect(categoriaEfetiva(pix('Pix enviado Fulana Exemplo Lima', '99988877766'), [regra]).origem).toBe('banco');
    expect(categoriaEfetiva(pix('Compra no débito|Fulana Exemplo Souza', null), [regra]).origem).toBe('banco');
    expect(categoriaEfetiva(pix('Pix enviado Fulana Exemplo Souza', '11122233399'), [{ ...regra, nome: undefined }]).origem).toBe('banco');
  });
  it('a regra do documento certo vence a do nome', () => {
    const outra: RegraPainel = { id: 2, tipo: 'doc', chave: '11122233399', categoria: 'Services', nome: 'Pix enviado Fulana Exemplo Souza' };
    expect(categoriaEfetiva(pix('Pix enviado Fulana Exemplo Souza', '11122233344'), [regra, outra]).categoria).toBe('Gifts');
  });
});
