import { soDigitos } from './linha';
import type { PluggyConta, PluggyFatura, PluggyInvestimento, PluggyMovInvestimento, PluggyItem, PluggyTransacao } from './tipos';

export class PluggyErro extends Error {
  /** `motivo`: codeDescription + message do corpo da Pluggy (curto) — diz se é consentimento, MFA, item em erro… */
  constructor(public readonly status: number, public readonly caminho: string, motivo?: string) {
    super(`Pluggy HTTP ${status} em ${caminho}${motivo ? `: ${motivo}` : ''}`);
  }
}

/** code/message do corpo de erro da Pluggy, sem nada além disso (nunca o corpo inteiro no log). */
async function motivoDoErro(r: Response): Promise<string | undefined> {
  try {
    const j = (await r.json()) as { codeDescription?: unknown; message?: unknown };
    const m = [j.codeDescription, j.message].filter((x) => typeof x === 'string' && x).join(' ');
    return m ? m.slice(0, 200) : undefined;
  } catch {
    return undefined;
  }
}

export interface PluggyApi {
  conta(accountId: string): Promise<PluggyConta>;
  contasDoItem(itemId: string): Promise<PluggyConta[]>;
  transacoes(accountId: string, desde: string): Promise<PluggyTransacao[]>;
  faturas(accountId: string): Promise<PluggyFatura[]>;
  investimentos(itemId: string): Promise<PluggyInvestimento[]>;
  movimentosInvestimento(itemId: string, id: string): Promise<PluggyMovInvestimento[]>;
  item(itemId: string): Promise<PluggyItem>;
  documentoTitular(itemId: string): Promise<string | null>;
}

type Pagina<T> = { results: T[]; totalPages?: number };
const TENTATIVAS = 3;
/** 29/12: sem isto, uma chamada pendurada segurava a rodada inteira */
const LIMITE_CHAMADA_MS = 60_000;
/** passageiro (vale tentar de novo): excesso de chamadas ou erro do lado da Pluggy */
const passageiro = (status: number) => status === 429 || status >= 500;
/** 500 por página: 200 páginas = 100 mil lançamentos numa conta, muito além do real; acima disso é laço */
const LIMITE_PAGINAS = 200;

export class PluggyClient implements PluggyApi {
  private apiKey: string | null = null;

  constructor(
    private readonly creds: { clientId: string; clientSecret: string },
    private readonly fetchFn: typeof fetch = fetch,
    private readonly esperar: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
    private readonly base = 'https://api.pluggy.ai',
  ) {}

  private async autenticar(): Promise<string> {
    const r = await this.fetchFn(`${this.base}/auth`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(this.creds),
      signal: AbortSignal.timeout(LIMITE_CHAMADA_MS),
    });
    if (!r.ok) throw new PluggyErro(r.status, '/auth');
    const j = (await r.json()) as { apiKey: string };
    this.apiKey = j.apiKey.trim();
    return this.apiKey;
  }

  private async req<T>(method: 'GET' | 'PATCH', caminho: string, body?: unknown): Promise<T> {
    const semQuery = caminho.split('?')[0];
    let reautenticou = false;
    for (let tentativa = 1; ; tentativa++) {
      let r: Response;
      try {
        // 29/12: o login entra na nova tentativa (em 28 e 29/11 o /auth respondeu 502/504 e a conta da vez falhava na hora)
        const chave = this.apiKey ?? (await this.autenticar());
        r = await this.fetchFn(`${this.base}${caminho}`, {
          method,
          headers: { 'X-API-KEY': chave, 'Content-Type': 'application/json' },
          body: body === undefined ? undefined : JSON.stringify(body),
          signal: AbortSignal.timeout(LIMITE_CHAMADA_MS),
        });
      } catch (e) {
        if (tentativa >= TENTATIVAS || (e instanceof PluggyErro && !passageiro(e.status))) throw e;
        await this.esperar(1000 * 2 ** (tentativa - 1));
        continue;
      }
      if (r.ok) return (await r.json()) as T;
      if ((r.status === 401 || r.status === 403) && !reautenticou) {
        // a chave dura ~2h; vencida, a Pluggy responde 403 (não 401) — medido em 09/10/2026
        this.apiKey = null;
        reautenticou = true;
        tentativa--;
        continue;
      }
      if (!passageiro(r.status) || tentativa >= TENTATIVAS) throw new PluggyErro(r.status, semQuery, await motivoDoErro(r));
      await this.esperar(1000 * 2 ** (tentativa - 1));
    }
  }

  /** Todas as páginas, ou erro. Nunca devolve lista incompleta em silêncio. */
  private async todasPaginas<T>(caminho: string, tamanho: number): Promise<T[]> {
    const sep = caminho.includes('?') ? '&' : '?';
    const out: T[] = [];
    for (let page = 1; ; page++) {
      const p = await this.req<Pagina<T>>('GET', `${caminho}${sep}pageSize=${tamanho}&page=${page}`);
      const total = p.totalPages ?? 1;
      if (page < total && p.results.length === 0) {
        throw new Error(`página ${page} de ${total} veio vazia em ${caminho.split('?')[0]}`);
      }
      out.push(...p.results);
      if (page >= total) return out;
    }
  }

  conta(accountId: string) {
    return this.req<PluggyConta>('GET', `/accounts/${accountId}`);
  }
  async contasDoItem(itemId: string) {
    return (await this.req<Pagina<PluggyConta>>('GET', `/accounts?itemId=${itemId}`)).results;
  }
  /**
   * 14/11: /v2/transactions, paginado por cursor. O /transactions antigo responde 410 (ENDPOINT_DEPRECATED) nas contas
   * da Pluggy criadas desde jun/2026 (a do Inter) e sai de vez em 31/12/2026. `next` é a query da próxima página
   * ("?accountId=…&after=…", às vezes a URL inteira) ou null; daqui só se lê o `after`.
   */
  async transacoes(accountId: string, desde: string) {
    const out: PluggyTransacao[] = [];
    const vistos = new Set<string>();
    let after: string | null = null;
    for (let pagina = 1; ; pagina++) {
      const q: string = `/v2/transactions?accountId=${accountId}&dateFrom=${desde}${after ? `&after=${encodeURIComponent(after)}` : ''}`;
      const p: { results: PluggyTransacao[]; next: string | null } = await this.req('GET', q);
      out.push(...p.results);
      if (!p.next) return out;
      after = new URL(p.next, this.base).searchParams.get('after');
      if (!after) throw new Error(`cursor sem "after" em /v2/transactions (página ${pagina})`);
      if (vistos.has(after) || pagina >= LIMITE_PAGINAS) throw new Error(`cursor repetido ou páginas demais em /v2/transactions (página ${pagina})`);
      vistos.add(after);
    }
  }
  faturas(accountId: string) {
    return this.todasPaginas<PluggyFatura>(`/bills?accountId=${accountId}`, 100);
  }
  investimentos(itemId: string) {
    return this.todasPaginas<PluggyInvestimento>(`/investments?itemId=${itemId}`, 100);
  }
  movimentosInvestimento(_itemId: string, id: string) {
    return this.todasPaginas<PluggyMovInvestimento>(`/investments/${id}/transactions`, 100);
  }
  item(itemId: string) {
    return this.req<PluggyItem>('GET', `/items/${itemId}`);
  }
  async documentoTitular(itemId: string) {
    const r = await this.req<{ document?: string | null }>('GET', `/identity?itemId=${itemId}`);
    return soDigitos(r.document);
  }
}

/** 14/11: conexão que vive noutra conta da Pluggy (o Inter, numa segunda chave: no plano grátis cabe um banco por conta). */
export interface ItemExtra {
  itemId: string;
  banco: string;
  responsavel: string;
  api: PluggyApi;
}

/**
 * 14/11: manda cada chamada para a chave dona da conexão. Por item, direto; por conta, pelo item gravado em
 * pluggy_contas (`itemDaConta`). Conta sem item conhecido vai para a chave principal, como antes.
 */
export class PluggyRoteado implements PluggyApi {
  private readonly cache = new Map<string, PluggyApi>();

  constructor(
    private readonly principal: PluggyApi,
    private readonly extras: readonly ItemExtra[],
    private readonly itemDaConta: (accountId: string) => Promise<string | null>,
  ) {}

  private doItem(itemId: string): PluggyApi {
    return this.extras.find((e) => e.itemId === itemId)?.api ?? this.principal;
  }
  private async daConta(accountId: string): Promise<PluggyApi> {
    const c = this.cache.get(accountId);
    if (c) return c;
    const item = await this.itemDaConta(accountId);
    const api = item ? this.doItem(item) : this.principal;
    this.cache.set(accountId, api);
    return api;
  }

  async conta(accountId: string) { return (await this.daConta(accountId)).conta(accountId); }
  async transacoes(accountId: string, desde: string) { return (await this.daConta(accountId)).transacoes(accountId, desde); }
  async faturas(accountId: string) { return (await this.daConta(accountId)).faturas(accountId); }
  contasDoItem(itemId: string) { return this.doItem(itemId).contasDoItem(itemId); }
  investimentos(itemId: string) { return this.doItem(itemId).investimentos(itemId); }
  movimentosInvestimento(itemId: string, id: string) { return this.doItem(itemId).movimentosInvestimento(itemId, id); }
  item(itemId: string) { return this.doItem(itemId).item(itemId); }
  documentoTitular(itemId: string) { return this.doItem(itemId).documentoTitular(itemId); }
}
