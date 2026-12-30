// De onde cada bot lê (C2): as mesmas consultas dos nós Postgres do n8n (exportados em 11/10/2026) e, para
// o ritmo, o /api/previsao do painel — a conta continua num lugar só (computeRitmo no painel).
import type { Pool } from 'pg';
import type { Fontes } from './motor';
import { GASTO_GRANDE } from '../../lib/recorteGasto';

type Fetcher = (url: string, init?: { signal?: AbortSignal; headers?: Record<string, string> }) => Promise<{ ok: boolean; status?: number; json: () => Promise<any> }>;

const SQL_FATURA = `SELECT COALESCE(json_agg(f ORDER BY f.dias), '[]') AS faturas FROM (
  SELECT COALESCE(banco,'Cartão') AS banco, COALESCE(responsavel,'—') AS responsavel,
         valor_fatura_atual AS valor, to_char(data_vencimento,'DD/MM') AS venc,
         to_char(data_vencimento,'YYYY-MM-DD') AS venc_iso,
         (data_vencimento - (now() AT TIME ZONE 'America/Sao_Paulo')::date)::int AS dias
  FROM financas_faturas
  WHERE valor_fatura_atual > 0 AND data_vencimento IS NOT NULL
    AND (data_vencimento - (now() AT TIME ZONE 'America/Sao_Paulo')::date) BETWEEN 0 AND 3
) f`;

const SQL_GASTO = `SELECT COALESCE(json_agg(t ORDER BY t.criado_em),'[]') AS txs FROM (
  SELECT id_transacao,
         to_char(criado_em,'YYYY-MM-DD"T"HH24:MI:SS') AS criado_em,
         valor, COALESCE(descricao,'(sem descrição)') AS descricao,
         COALESCE(banco,'—') AS banco, COALESCE(responsavel,'—') AS responsavel,
         to_char(data_lancamento,'DD/MM') AS data
  FROM financas_lancamentos
  -- 19/10: no recorte da meta (sem casa, travado, dívida antiga e espelho): aluguel e consórcio não são exceção
  WHERE ${GASTO_GRANDE} AND valor >= 500
    -- 23/10: 7 dias (eram 3) — uma queda da VPS fez a compra sair da janela antes da primeira rodada que a mandaria;
    -- a marca d'água (lastCriadoEm no estado) continua impedindo repetir o aviso
    AND criado_em >= NOW() - interval '7 days'
    AND data_lancamento <= (now() AT TIME ZONE 'America/Sao_Paulo')::date
) t`;

const SQL_SAUDE = `SELECT json_build_object(
  'h_lancamentos', (SELECT ROUND(EXTRACT(EPOCH FROM (NOW()-MAX(criado_em)))/3600,1) FROM financas_lancamentos),
  'h_investimentos', (SELECT ROUND(EXTRACT(EPOCH FROM (NOW()-MAX(atualizado_em)))/3600,1) FROM financas_investimentos),
  'h_faturas', (SELECT ROUND(EXTRACT(EPOCH FROM (NOW()-MAX(atualizado_em)))/3600,1) FROM financas_faturas),
  'h_worker_ok', (SELECT ROUND(EXTRACT(EPOCH FROM (NOW()-MAX(fim)))/3600,1) FROM pluggy_execucoes WHERE tarefa='transacoes' AND modo='real' AND ok),
  -- 23/10: falha que uma rodada seguinte da mesma tarefa resolveu (ok depois) não é mais aviso
  'worker_falhas_24h', (SELECT COUNT(*) FROM pluggy_execucoes x WHERE x.modo='real' AND NOT x.ok AND x.inicio > NOW() - INTERVAL '24 hours'
                          AND NOT EXISTS (SELECT 1 FROM pluggy_execucoes y WHERE y.tarefa = x.tarefa AND y.modo = 'real' AND y.ok AND y.inicio > x.inicio)),
  -- 22/10: qual tarefa falhou, quando (SP) e o erro, para o aviso dizer o que foi ([] = nenhuma pendente)
  'falhas', (SELECT COALESCE(json_agg(json_build_object('tarefa', x.tarefa,
                 'quando', to_char(x.inicio AT TIME ZONE 'America/Sao_Paulo', 'DD/MM "às" HH24"h"MI'), -- 29/12: falha de um banco só fica em contagens.falhas, com erro nulo: o aviso dizia "falhou" sem o motivo
                 'erro', left(COALESCE(x.erro, (SELECT string_agg(DISTINCT f, '; ') FROM jsonb_array_elements_text(
                   CASE WHEN jsonb_typeof(x.contagens->'falhas') = 'array' THEN x.contagens->'falhas' ELSE '[]'::jsonb END) f)), 160)) ORDER BY x.inicio), '[]'::json)
             FROM pluggy_execucoes x WHERE x.modo='real' AND NOT x.ok AND x.inicio > NOW() - INTERVAL '24 hours'
               AND NOT EXISTS (SELECT 1 FROM pluggy_execucoes y WHERE y.tarefa = x.tarefa AND y.modo = 'real' AND y.ok AND y.inicio > x.inicio)),
  'ultimo_lancamento', (SELECT TO_CHAR(MAX(data_lancamento),'DD/MM/YYYY') FROM financas_lancamentos WHERE status_pluggy='POSTED'),
  -- S2 (13/10) e 17/10: conexão parada, pela Pluggy. Fora da atualização automática (sem next_auto_sync_at) e
  -- parada há 20 h já é aviso (cada conexão atualiza 1x/dia); com ela ligada, só depois de 30 h
  'conexoes', (SELECT json_agg(json_build_object('banco', banco, 'responsavel', responsavel,
                 'horas', ROUND(EXTRACT(EPOCH FROM (now() - last_updated_at)) / 3600, 1)) ORDER BY last_updated_at)
               FROM pluggy_itens i
               WHERE last_updated_at < now() - CASE WHEN next_auto_sync_at IS NULL THEN interval '20 hours' ELSE interval '30 hours' END
                 -- conexão com todas as contas desligadas (apagada no Meu Pluggy, fora de uso) não é aviso
                 AND EXISTS (SELECT 1 FROM pluggy_contas c WHERE c.item_id = i.item_id AND c.ativo))
) AS saude`

const SQL_BACKUP = `SELECT json_build_object(
  'h_desde_ok',      (SELECT ROUND(EXTRACT(EPOCH FROM (NOW()-MAX(feito_em)))/3600,1) FROM financas_backup WHERE ok),
  -- 20/11: cópia fora da máquina = último envio OK ao Cloudflare R2 (backup_r2.sh); era o PC puxando (puxado_em), desligado
  'h_desde_offsite', (SELECT ROUND(EXTRACT(EPOCH FROM (NOW()-MAX(feito_em)))/3600,1) FROM financas_backup WHERE r2_ok),
  'tamanho',         (SELECT tamanho_bytes FROM financas_backup WHERE ok ORDER BY feito_em DESC LIMIT 1),
  'tabelas',         (SELECT tabelas FROM financas_backup WHERE ok ORDER BY feito_em DESC LIMIT 1),
  'falhas_24h',      (SELECT COUNT(*) FROM financas_backup WHERE NOT ok AND feito_em > NOW() - interval '24 hours'),
  'ultimo_erro',     (SELECT erro FROM financas_backup WHERE NOT ok AND feito_em > NOW() - interval '36 hours' ORDER BY feito_em DESC LIMIT 1),
  'restore_ok',      (SELECT restore_ok FROM financas_backup WHERE restore_em IS NOT NULL ORDER BY restore_em DESC LIMIT 1),
  'h_desde_restore', (SELECT ROUND(EXTRACT(EPOCH FROM (NOW()-MAX(restore_em)))/3600,1) FROM financas_backup)
) AS st`;

// Revisão 29/12: atualizações da VPS, medidas uma vez por dia por /root/checar_atualizacoes.sh. A atualização automática
// ficou meses desligada com o serviço aparecendo ativo: aqui vale o que foi medido, e a falta da medição também é aviso
export const SQL_ATUALIZACOES = `SELECT json_build_object(
  'h_verificado', ROUND(EXTRACT(EPOCH FROM (now() - verificado_em))/3600, 1),
  'h_listas', ROUND(EXTRACT(EPOCH FROM (now() - listas_em))/3600, 1),
  'seguranca', seguranca,
  'dias_seguranca', FLOOR(EXTRACT(EPOCH FROM (now() - seguranca_desde))/86400),
  'dias_reinicio', FLOOR(EXTRACT(EPOCH FROM (now() - reinicio_desde))/86400),
  'imagens', imagens,
  'dia', EXTRACT(day FROM now() AT TIME ZONE 'America/Sao_Paulo')::int) AS a
FROM financas_servidor WHERE id = 1`;

// 29/12: investimento que sumiu sem prova de resgate (o worker manteve o último valor)
export const SQL_PARADOS = `SELECT banco, responsavel, string_agg(nome, ' e ' ORDER BY valor_atual DESC) AS nomes, SUM(valor_atual)::float8 AS valor,
         to_char(MIN(dia), 'DD/MM') AS desde, ((now() AT TIME ZONE 'America/Sao_Paulo')::date - MIN(dia))::int AS dias
  FROM (SELECT banco, responsavel, nome, valor_atual, (atualizado_em AT TIME ZONE 'UTC' AT TIME ZONE 'America/Sao_Paulo')::date AS dia
        FROM financas_investimentos WHERE status = 'SEM_INFORMACAO') x
  GROUP BY banco, responsavel ORDER BY banco, responsavel`;

const SQL_CONSENT = `SELECT banco, responsavel,
         -- D-M3: as duas datas em SP (consent_expires_at::date usava o fuso da sessão, UTC: um dia de erro à noite)
         ((consent_expires_at AT TIME ZONE 'America/Sao_Paulo')::date - (now() AT TIME ZONE 'America/Sao_Paulo')::date)::int AS dias
  FROM pluggy_itens
  WHERE consent_expires_at IS NOT NULL AND consent_expires_at < now() + interval '30 days'
  ORDER BY consent_expires_at`;


/** `urlPainel`: base interna do painel (rede do Docker); os resumos do D e o ritmo vêm de lá. */
export function criarFontes(
  pool: Pool, urlPainel = 'http://finance-dashboard:3000', fetcher: Fetcher = fetch as unknown as Fetcher,
  /** E1: falhas do bot e modelos da lista que sumiram da Groq (para o aviso técnico) */
  bot?: () => Promise<{ falhas24h: number; modelosSumidos: string[] }>,
  /** auditoria 13/10: token das rotas internas do painel (/api/resumo/*); sem ele, sem cabeçalho */
  tokenInterno?: string,
  /** 20/11: saldo pré-pago da Serverspace (a VPS); sem ele, o técnico não fala de saldo */
  servidor?: { ler: () => Promise<{ saldo: number; moeda: string }>; custoMensal: number; limiteDias: number },
): Fontes {
  const saldoServidor = async () => {
    if (!servidor) return undefined;
    const { custoMensal, limiteDias } = servidor;
    try {
      const { saldo } = await servidor.ler();
      return { saldo, dias: Math.round((saldo / (custoMensal / 30)) * 10) / 10, limiteDias };
    } catch (e) {
      // ler o saldo nunca derruba o aviso técnico: vira uma linha dizendo que não conseguiu
      return { saldo: null, dias: null, limiteDias, erro: e instanceof Error ? e.message : String(e) };
    }
  };
  const um = async (sql: string, campo: string) => (await pool.query(sql)).rows[0]?.[campo];
  const painel = async (caminho: string) => {
    const r = await fetcher(`${urlPainel}${caminho}`, { signal: AbortSignal.timeout(30000), headers: tokenInterno ? { 'x-interno': tokenInterno } : {} });
    if (!r.ok) throw new Error(`painel HTTP ${r.status}`);
    return r.json();
  };
  return {
    ritmo: () => painel('/api/previsao'),
    diario: () => painel('/api/resumo/diario'),
    semanal: () => painel('/api/resumo/semanal'),
    mensal: () => painel('/api/resumo/mensal'),
    meta: () => painel('/api/resumo/meta'),
    'alerta-meta': () => painel('/api/resumo/meta'),
    // 29/12: as mensagens curtas leem as mesmas rotas; só a de amanhã e a do mês novo têm rota própria
    aviso: () => painel('/api/resumo/diario'),
    tetos: () => painel('/api/resumo/meta'),
    trilha: () => painel('/api/resumo/semanal'),
    vence: () => painel('/api/resumo/vence'),
    'mes-novo': () => painel('/api/resumo/mes-novo'),
    'resumo-mes': () => painel('/api/resumo/mes'),
    tecnico: async () => ({
      saude: await um(SQL_SAUDE, 'saude'),
      backup: await um(SQL_BACKUP, 'st'),
      consentimentos: (await pool.query(SQL_CONSENT)).rows.map((x) => ({ banco: x.banco, responsavel: x.responsavel, dias: Number(x.dias) })),
      parados: (await pool.query(SQL_PARADOS)).rows,
      // checar o bot nunca derruba o aviso técnico
      bot: bot ? await bot().catch(() => ({ falhas24h: 0, modelosSumidos: [] })) : undefined,
      servidor: await saldoServidor(),
      atualizacoes: await um(SQL_ATUALIZACOES, 'a').then((a) => a ?? null, () => null),
    }),
    fatura: () => um(SQL_FATURA, 'faturas'),
    gasto: () => um(SQL_GASTO, 'txs'),
    saude: () => um(SQL_SAUDE, 'saude'),
    backup: () => um(SQL_BACKUP, 'st'),
  };
}
