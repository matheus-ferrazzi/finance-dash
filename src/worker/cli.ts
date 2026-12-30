import { TAREFAS, type NomeTarefa } from './tarefas';
import type { Modo } from './tipos';
import { BOTS, type Bot } from './notificacoes/textos';

/** Horário de São Paulo. Cada tarefa fica alguns minutos depois do horário do workflow que substitui. */
export const AGENDA: readonly [string, NomeTarefa][] = [
  // 29/12: também de manhã, antes do diário das 8h — os bancos passaram a sincronizar depois das 22h05 (Santander e Neon,
  // depois da meia-noite) e o diário saía com o saldo da véspera
  ['5 7,16,22 * * *', 'transacoes'],
  ['15 7,16,22 * * *', 'faturas'],
  ['25 7,16,22 * * *', 'investimentos'],
  ['35 7,16,22 * * *', 'saldos'],
  // 15/11: também às 12h09, antes do técnico das 12h30 (o Inter atualiza de madrugada e o aviso lia o estado da véspera)
  ['9 12,14-22 * * *', 'itens'],
  // 14/11: 'tesouro' (12h e 23h) saiu; o Inter voltou pela segunda conta da Pluggy
];

/**
 * Notificações no WhatsApp (D): grupo do casal; técnico no privado do Matheus. 17/10: o Telegram saiu (bots 02–12
 * desligados no n8n) e os 5 do C2 (ritmo, fatura, gasto, saude, backup) saíram da agenda; seguem rodando à mão com
 * `notif-<bot> --dry-run`, e as linhas de saúde e backup continuam no técnico.
 */
export const AGENDA_NOTIF: readonly [string, Bot][] = [
  ['0 8 * * *', 'diario'],
  // 29/12: mensagens curtas, uma ideia cada (pedido do Matheus), às 8h, 12h e 17h. O aviso roda duas vezes: um por
  // mensagem, com mais de 10 min entre as rodadas (a trava de reenvio)
  ['10 8 * * *', 'aviso'],
  ['25 8 * * *', 'aviso'],
  ['0 12 * * 1', 'semanal'],
  ['0 12 * * 2', 'meta'],
  ['0 12 * * 3', 'trilha'],
  ['0 12 * * 4', 'resumo-mes'],
  ['0 12 * * 5', 'tetos'],
  ['0 12 1 * *', 'mensal'],
  ['0 12 2 * *', 'mes-novo'],
  ['0 17 * * *', 'vence'],
  ['30 12 * * *', 'tecnico'],
  // 15/10: alertas da meta depois da ingestão da tarde e de manhã (nada às 23h); 29/12: depois do aviso mais grave
  ['50 16 * * *', 'alerta-meta'],
  ['16 8 * * *', 'alerta-meta'],
  // 19/10: gasto grande (≥ R$ 500, no recorte da meta) no grupo, depois de cada ingestão — o Bot 09 do Telegram saiu em 17/10
  ['45 16,22 * * *', 'gasto'],
];
export type TarefaNotif = `notif-${Bot}`;
const NOTIFS = new Set<string>(BOTS.map((b) => `notif-${b}`));

export function lerModo(v: string | undefined): Modo {
  return v === 'real' ? 'real' : 'sombra';
}

export interface Args {
  tarefa: NomeTarefa | TarefaNotif | 'agendar' | 'bot-perguntar';
  dryRun: boolean;
  desde?: string;
  limite?: number;
  /** 13/11: só reaplica as regras no que já existe (não insere nem remove) */
  soExistentes?: boolean;
  /** D2: grava o gráfico da notificação (só com --dry-run) */
  png?: string;
  /** 22/10: bot-perguntar "<pergunta>" [--citada "<texto>"] */
  pergunta?: string;
  citada?: string;
}

export function lerArgs(argv: string[]): Args {
  const [primeiro, ...resto] = argv;
  if (!primeiro || primeiro === 'agendar') return { tarefa: 'agendar', dryRun: false };
  if (primeiro === 'bot-perguntar') {
    const [pergunta, ...op] = resto;
    if (!pergunta || pergunta.startsWith('--')) throw new Error('bot-perguntar precisa da pergunta');
    const out: Args = { tarefa: 'bot-perguntar', dryRun: true, pergunta };
    for (let i = 0; i < op.length; i++) {
      if (op[i] === '--citada' && op[i + 1]) out.citada = op[++i];
      else throw new Error(`opção desconhecida: ${op[i]}`);
    }
    return out;
  }
  if (NOTIFS.has(primeiro)) {
    // notificação: --dry-run (monta e mostra, não grava nem envia) e --png <arquivo> (grava o gráfico)
    const out: Args = { tarefa: primeiro as TarefaNotif, dryRun: false };
    for (let i = 0; i < resto.length; i++) {
      if (resto[i] === '--dry-run') out.dryRun = true;
      else if (resto[i] === '--png') {
        const v = resto[++i];
        if (!v || v.startsWith('--')) throw new Error('--png precisa de um arquivo');
        out.png = v.includes('/') ? v : `/tmp/${v}`; // D2-M9: no container só /tmp é gravável (USER node)
      } else throw new Error(`opção desconhecida: ${resto[i]}`);
    }
    if (out.png && !out.dryRun) throw new Error('--png só com --dry-run');
    return out;
  }
  if (!(primeiro in TAREFAS)) throw new Error(`tarefa desconhecida: ${primeiro}. Use: ${[...Object.keys(TAREFAS), ...NOTIFS].join(', ')}`);
  const out: Args = { tarefa: primeiro as NomeTarefa, dryRun: false };
  for (let i = 0; i < resto.length; i++) {
    const a = resto[i];
    if (a === '--dry-run') out.dryRun = true;
    else if (a === '--desde') {
      const v = resto[++i];
      if (!/^\d{4}-\d{2}-\d{2}$/.test(v ?? '')) throw new Error('--desde precisa de AAAA-MM-DD');
      out.desde = v;
    } else if (a === '--limite') {
      const v = Number(resto[++i]);
      if (!(v > 0 && v <= 1)) throw new Error('--limite precisa ser um número entre 0 e 1');
      out.limite = v;
    } else if (a === '--so-existentes') out.soExistentes = true;
    else throw new Error(`opção desconhecida: ${a}`);
  }
  return out;
}
