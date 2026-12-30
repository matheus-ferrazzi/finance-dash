import type { Pool } from 'pg';
import { GRUPO, type LinhaNotif, type RegistroNotif } from './motor';
import type { Bot } from './textos';

/** financas_notificacoes: log de tudo o que os bots mandaram (ou mandariam) e o estado de cada um. */
export class PgRegistroNotif implements RegistroNotif {
  constructor(private readonly pool: Pool) {}

  async ultimoEstado(bot: Bot): Promise<unknown | null> {
    const r = await this.pool.query(
      `SELECT estado FROM financas_notificacoes WHERE bot = $1 AND estado IS NOT NULL ORDER BY id DESC LIMIT 1`,
      [bot],
    );
    return r.rows[0]?.estado ?? null;
  }

  async enviadoRecente(bot: Bot, minutos: number): Promise<boolean> {
    const r = await this.pool.query(
      `SELECT 1 FROM financas_notificacoes WHERE bot = $1 AND modo = 'real' AND enviado
         AND criado_em > now() - make_interval(mins => $2) LIMIT 1`, [bot, minutos]);
    return r.rowCount! > 0;
  }

  async enviadosHoje(): Promise<number> {
    const r = await this.pool.query(
      `SELECT count(*)::int AS n FROM financas_notificacoes WHERE modo = 'real' AND enviado AND bot = ANY($1::text[])
         AND (criado_em AT TIME ZONE 'America/Sao_Paulo')::date = (now() AT TIME ZONE 'America/Sao_Paulo')::date`, [[...GRUPO]]);
    return r.rows[0].n;
  }

  async gravar(l: LinhaNotif): Promise<void> {
    await this.pool.query(
      `INSERT INTO financas_notificacoes (bot, modo, texto, enviado, erro, estado) VALUES ($1, $2, $3, $4, $5, $6)`,
      [l.bot, l.modo, l.texto, l.enviado, l.erro, l.estado === null ? null : JSON.stringify(l.estado)],
    );
  }
}
