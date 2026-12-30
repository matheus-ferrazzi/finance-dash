// Revisão 29/12: o painel confere por conta própria o login do Cloudflare Access nas rotas que gravam. Antes a única
// barreira era a borda: qualquer container da rede do Docker podia gravar dados e disparar a consulta paga do Serasa.
// O Access manda em cada pedido um JWT assinado (RS256) no cabeçalho Cf-Access-Jwt-Assertion; as chaves públicas são
// as do time. Sem ACCESS_TIME/ACCESS_AUD configurados, passa (o código sobe antes da configuração, como no x-interno).
import { createPublicKey, verify } from 'node:crypto';

export interface ConfigAccess { time: string; aud: string }
type Chave = JsonWebKey & { kid?: string };

const LEITURA = new Set(['GET', 'HEAD', 'OPTIONS']);
export const grava = (metodo: string) => !LEITURA.has(metodo.toUpperCase());

const UMA_HORA = 3600_000;
const FOLGA_S = 60; // relógios um pouco diferentes

const json = (parte: string): any => JSON.parse(Buffer.from(parte, 'base64url').toString('utf8'));

/** Diz se o JWT do Access vale agora para este painel. Qualquer dúvida (sem chave, sem rede, formato estranho) = não vale. */
export function criarVerificador(cfg: ConfigAccess, fetchFn: typeof fetch = fetch, agora: () => number = Date.now) {
  const emissor = `https://${cfg.time}`;
  let chaves = new Map<string, Chave>();
  let lidasEm = 0;

  async function ler() {
    const r = await fetchFn(`${emissor}/cdn-cgi/access/certs`, { signal: AbortSignal.timeout(10_000) });
    if (!r.ok) throw new Error(`certs HTTP ${r.status}`);
    const { keys } = (await r.json()) as { keys: Chave[] };
    chaves = new Map(keys.filter((k) => k.kid && k.kty === 'RSA').map((k) => [k.kid!, k]));
    lidasEm = agora();
  }
  async function chave(kid: string): Promise<Chave | undefined> {
    const idade = agora() - lidasEm;
    // o Access troca a chave de tempos em tempos: kid desconhecido relê, no máximo uma vez por minuto
    if (idade > UMA_HORA || (!chaves.has(kid) && idade > 60_000)) {
      // sem conseguir reler, vale a chave que já se conhece
      await ler().catch((e) => console.error('access: não li as chaves', e instanceof Error ? e.message : e));
    }
    return chaves.get(kid);
  }

  return async (token: string | null): Promise<boolean> => {
    try {
      const partes = (token ?? '').split('.');
      if (partes.length !== 3) return false;
      const cab = json(partes[0]), corpo = json(partes[1]);
      if (cab.alg !== 'RS256' || typeof cab.kid !== 'string') return false;
      const aud: unknown[] = Array.isArray(corpo.aud) ? corpo.aud : [corpo.aud];
      const s = agora() / 1000;
      if (corpo.iss !== emissor || !aud.includes(cfg.aud)) return false;
      if (typeof corpo.exp !== 'number' || corpo.exp < s - FOLGA_S || (typeof corpo.nbf === 'number' && corpo.nbf > s + FOLGA_S)) return false;
      const k = await chave(cab.kid);
      if (!k) return false;
      return verify('RSA-SHA256', Buffer.from(`${partes[0]}.${partes[1]}`), createPublicKey({ key: k, format: 'jwk' }), Buffer.from(partes[2], 'base64url'));
    } catch {
      return false;
    }
  };
}
