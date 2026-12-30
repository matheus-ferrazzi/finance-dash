import { describe, expect, it } from 'vitest';
import { conferir, modeloConferente } from '../../src/worker/bot/conferente';
import { LimiteGroq } from '../../src/worker/bot/groq';

// 28/10 (fase 3): o conferente sem contexto, em outro modelo
const groqQue = (content: string | null | (() => never)) => {
  const vistos: any[] = [];
  return {
    vistos,
    chat: async (msgs: any, tools: any, opcoes: any) => {
      vistos.push({ msgs, tools, opcoes });
      if (typeof content === 'function') content();
      return { content: content as string | null, toolCalls: [], modelo: opcoes?.modelos?.[0] ?? 'm', tokens: 120 };
    },
  };
};
const base = { modelos: ['m2'], pergunta: 'quanto gastei?', fatos: ['O gasto foi de R$ 10,00.', 'Segundo fato.'], resposta: '💰 R$ 10,00' };

describe('conferir', () => {
  it('aprovado', async () => {
    const g = groqQue('{"aprovado": true}');
    expect(await conferir({ ...base, groq: g })).toEqual({ aprovado: true, problemas: [], tokens: 120, esperaMs: 0, modelo: 'm2' });
    expect(g.vistos[0].tools).toEqual([]);
    expect(g.vistos[0].opcoes.modelos).toEqual(['m2']);
    const user = String(g.vistos[0].msgs[1].content);
    expect(user).toContain('Pergunta:');
    expect(user).toContain('Fatos:\n- O gasto foi de R$ 10,00.\n- Segundo fato.');
    expect(user).toContain('Resposta:');
  });
  it('reprovado, mesmo dentro de bloco de código', async () => {
    const v = await conferir({ ...base, groq: groqQue('```json\n{"aprovado": false, "problemas": ["rótulo trocado"]}\n```') });
    expect([v.aprovado, v.problemas]).toEqual([false, ['rótulo trocado']]);
  });
  it('fora do formato: reprova (nunca aprova por omissão)', async () => {
    for (const c of ['tudo certo!', '{}', '{"aprovado": "sim"}', '', null]) {
      const v = await conferir({ ...base, groq: groqQue(c) });
      expect([v.aprovado, v.problemas], String(c)).toEqual([false, ['conferente não respondeu no formato']]);
    }
  });
  it('sem cota ou erro: reprova como indisponível, sem lançar', async () => {
    const v = await conferir({ ...base, groq: groqQue(() => { throw new LimiteGroq(false, 700_000); }) });
    expect([v.aprovado, v.problemas]).toEqual([false, ['conferente indisponível']]);
    const sem = await conferir({ ...base, modelos: [], groq: groqQue('{"aprovado": true}') });
    expect([sem.aprovado, sem.problemas]).toEqual([false, ['conferente indisponível']]);
  });
  // 29/12: antes os dados iam cortados em 6.000 caracteres
  it('os fatos vão inteiros, sem corte', async () => {
    const g = groqQue('{"aprovado": true}');
    const fatos = Array.from({ length: 200 }, (_, i) => `Fato número ${i} com um texto comprido o bastante para passar do corte antigo.`);
    await conferir({ ...base, fatos, groq: g });
    for (const f of fatos) expect(g.vistos[0].msgs[1].content).toContain(f);
  });
  it('soma as esperas', async () => {
    const g = { chat: async (_m: any, _t: any, o: any) => { o.aoEsperar(3000); return { content: '{"aprovado": true}', toolCalls: [], modelo: 'm2', tokens: 1 }; } };
    expect((await conferir({ ...base, groq: g })).esperaMs).toBe(3000);
  });
});

describe('modeloConferente', () => {
  it('outro modelo que não o que escreveu', () => {
    expect(modeloConferente('m1', ['m1', 'm2'])).toEqual(['m2']);
    expect(modeloConferente('m2', ['m1', 'm2'])).toEqual(['m1']);
    expect(modeloConferente('m1', ['m1'])).toEqual([]);
    expect(modeloConferente(null, ['m1', 'm2'])).toEqual(['m2']);
  });
});

// 29/12: os números já são do código; ele julga a ligação que o modelo escreveu
describe('prompt do conferente', () => {
  it('julga a ligação entre os fatos; não o detalhe nem o estilo', async () => {
    const g = groqQue('{"aprovado": true}');
    await conferir({ ...base, groq: g });
    const sistema = String(g.vistos[0].msgs[0].content);
    expect(sistema).toContain('falta de detalhe nem fato que ficou de fora');
    expect(sistema).toContain('uma causa ou informação que não dá para concluir dos fatos');
  });
});

// 29/12: reprovava a própria ligação ("frase que não aparece nos fatos"), que é o papel de quem escreve
it('o conferente sabe que a ligação é permitida e só reprova o que contradiz ou inventa', async () => {
  let sistema = '';
  await conferir({ groq: { chat: async (m: any) => { sistema = m[0].content; return { content: '{"aprovado": true}', toolCalls: [], modelo: 'm', tokens: 1 } as any; } }, modelos: ['m'], pergunta: 'p', fatos: ['f'], resposta: 'r' });
  expect(sistema).toMatch(/não precisam aparecer nos fatos/);
  expect(sistema).toMatch(/copie o trecho errado/);
});
