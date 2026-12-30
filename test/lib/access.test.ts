import { generateKeyPairSync, sign } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { criarVerificador, grava } from '../../src/lib/access';

// Revisão 29/12: chaves geradas aqui; time e aud inventados
const par = () => generateKeyPairSync('rsa', { modulusLength: 2048 });
const boa = par(), outra = par();
const cfg = { time: 'time.exemplo', aud: 'aud-do-painel' };
const T = 1_800_000_000_000;
const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
const corpoBom = { iss: 'https://time.exemplo', aud: ['aud-do-painel'], exp: T / 1000 + 600, nbf: T / 1000 - 10 };
const jwt = (corpo: object, chave = boa.privateKey, cab: object = { alg: 'RS256', kid: 'k1' }) => {
  const m = `${b64(cab)}.${b64(corpo)}`;
  return `${m}.${sign('RSA-SHA256', Buffer.from(m), chave).toString('base64url')}`;
};
const certs = (lista: { kid: string; k: typeof boa }[], conta = { n: 0 }) => (async (u: string) => {
  conta.n++;
  expect(u).toBe('https://time.exemplo/cdn-cgi/access/certs');
  return new Response(JSON.stringify({ keys: lista.map(({ kid, k }) => ({ ...k.publicKey.export({ format: 'jwk' }), kid, alg: 'RS256' })) }));
}) as unknown as typeof fetch;

describe('login do Access conferido no painel', () => {
  it('só os métodos que gravam exigem login', () => {
    expect(['GET', 'HEAD', 'OPTIONS'].map(grava)).toEqual([false, false, false]);
    expect(['POST', 'put', 'PATCH', 'DELETE'].map(grava)).toEqual([true, true, true, true]);
  });
  it('aceita o JWT do time, para este painel, dentro do prazo; lê as chaves uma vez', async () => {
    const conta = { n: 0 };
    const v = criarVerificador(cfg, certs([{ kid: 'k1', k: boa }], conta), () => T);
    expect(await v(jwt(corpoBom))).toBe(true);
    expect(await v(jwt({ ...corpoBom, aud: 'aud-do-painel' }))).toBe(true);
    expect(conta.n).toBe(1);
  });
  it('recusa sem token, vencido, de outro app, de outro time, assinado por outra chave ou sem assinatura', async () => {
    const v = criarVerificador(cfg, certs([{ kid: 'k1', k: boa }]), () => T);
    expect(await v(null)).toBe(false);
    expect(await v('a.b')).toBe(false);
    expect(await v(jwt({ ...corpoBom, exp: T / 1000 - 3600 }))).toBe(false);
    expect(await v(jwt({ ...corpoBom, exp: undefined }))).toBe(false);
    expect(await v(jwt({ ...corpoBom, aud: ['outro-app'] }))).toBe(false);
    expect(await v(jwt({ ...corpoBom, iss: 'https://outro.exemplo' }))).toBe(false);
    expect(await v(jwt(corpoBom, outra.privateKey))).toBe(false);
    expect(await v(`${b64({ alg: 'none', kid: 'k1' })}.${b64(corpoBom)}.`)).toBe(false);
  });
  it('chave trocada no Access: relê e aceita a nova; sem conseguir ler, recusa quem ela não conhece', async () => {
    let t = T;
    const lista = [{ kid: 'k1', k: boa }];
    const v = criarVerificador(cfg, certs(lista), () => t);
    expect(await v(jwt(corpoBom))).toBe(true);
    lista.push({ kid: 'k2', k: outra });
    t += 61_000;
    expect(await v(jwt(corpoBom, outra.privateKey, { alg: 'RS256', kid: 'k2' }))).toBe(true);
    const semRede = criarVerificador(cfg, (async () => { throw new TypeError('fetch failed'); }) as unknown as typeof fetch, () => T);
    expect(await semRede(jwt(corpoBom))).toBe(false);
  });
});
