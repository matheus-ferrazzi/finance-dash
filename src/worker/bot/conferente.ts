// 28/10 (fase 3): o conferente. Outro modelo, sem a conversa, recebe só a pergunta, os fatos e a resposta.
// 29/12 (item 5): os números já são do código (fatos.ts); ele confere o que o modelo escreveu em volta — se a ligação
// entre os fatos se sustenta. Recebe os fatos inteiros, sem corte. Nunca aprova por omissão.
import type { ClienteGroq } from './groq';

export type Veredito = { aprovado: boolean; problemas: string[]; tokens: number; esperaMs: number; modelo: string | null };

const SISTEMA = 'Você confere a resposta de um assistente financeiro antes de ela ir para um grupo de WhatsApp. Você recebe a pergunta, os fatos e a resposta. Os fatos são verdadeiros e entram na resposta palavra por palavra. Confira só o que foi escrito em volta deles: a causa ou a ligação se sustenta nos fatos; nada contradiz um fato (entrada ou gasto, sobra ou falta, vermelho ou azul, período, pessoa); nenhuma afirmação vai além dos fatos. Não julgue estilo nem tom. Não reprove por falta de detalhe nem por fato que ficou de fora. Responda só com JSON: {"aprovado": true} ou {"aprovado": false, "problemas": ["…", "…"]}, cada problema numa frase curta em português.';
const FORMATO = 'conferente não respondeu no formato';
export const INDISPONIVEL = 'conferente indisponível';

/** O primeiro modelo da lista que não escreveu a resposta (cota separada); sem saber quem escreveu, o reserva; nenhum outro → []. */
export function modeloConferente(escreveu: string | null, lista: string[]): string[] {
  const outro = lista.find((m, i) => (escreveu === null ? i > 0 : m !== escreveu));
  return outro ? [outro] : [];
}

function lerVeredito(c: string | null): { aprovado: boolean; problemas: string[] } {
  const m = /\{[\s\S]*\}/.exec(c ?? '');
  try {
    const j = m ? JSON.parse(m[0]) : null;
    if (j?.aprovado === true) return { aprovado: true, problemas: [] };
    if (j?.aprovado === false) {
      const ps = Array.isArray(j.problemas) ? j.problemas.map(String).filter((x: string) => x.trim()) : [];
      return { aprovado: false, problemas: ps.length ? ps : [FORMATO] };
    }
  } catch { /* cai no formato */ }
  return { aprovado: false, problemas: [FORMATO] };
}

export async function conferir(d: {
  groq: Pick<ClienteGroq, 'chat'>; modelos: string[]; pergunta: string; fatos: string[]; resposta: string;
  aoEsperar?: (ms: number) => void;
}): Promise<Veredito> {
  let esperaMs = 0;
  if (!d.modelos.length) return { aprovado: false, problemas: [INDISPONIVEL], tokens: 0, esperaMs, modelo: null };
  try {
    const r = await d.groq.chat([
      { role: 'system', content: SISTEMA },
      { role: 'user', content: `Pergunta:\n${d.pergunta}\n\nFatos:\n${d.fatos.map((x) => `- ${x}`).join('\n')}\n\nResposta:\n${d.resposta}` },
    ], [], { modelos: d.modelos, aoEsperar: (ms) => { esperaMs += ms; d.aoEsperar?.(ms); } });
    return { ...lerVeredito(r.content), tokens: r.tokens ?? 0, esperaMs, modelo: r.modelo };
  } catch {
    return { aprovado: false, problemas: [INDISPONIVEL], tokens: 0, esperaMs, modelo: null };
  }
}
