import Link from 'next/link';
import { brl, mesLabel } from '@/lib/format';
import { linkPara } from '@/lib/links';
import type { DadosTrilha, DividaAtiva, Fase, Trilha } from '@/lib/trilha';
import type { DividaExternaTela } from '@/lib/dividasExternas';
import type { ConsultaCreditoTela } from '@/lib/queries';
import { AjustarMeta, BotaoConsultaCredito, BotaoNaoDivida, BotoesDividaExterna, NovaDividaExterna } from './AjustesTrilha';
import { TextoComValores } from './TextoComValores';

/** 14/11: consulta de crédito: quem tem CPF configurado no painel e a última consulta de cada um */
export type ConsultaTrilha = { cpfs: Record<'Matheus' | 'Ariane', boolean>; ultimas: ConsultaCreditoTela[] };
type Props = { fase: Fase; trilha: Trilha; metasPadrao: { meses: boolean; patrimonio: boolean }; externas?: DividaExternaTela[]; consulta?: ConsultaTrilha }
  & Pick<DadosTrilha, 'atrasos' | 'gastoTravado' | 'aplicacaoMensal'>;
const SEM_CONSULTA: ConsultaTrilha = { cpfs: { Matheus: false, Ariane: false }, ultimas: [] };
const ROTULO = { cumprida: '✓ cumprida', atual: 'agora', depois: 'depois' } as const;

/** Uma fase da trilha (F3) com o detalhe que a sustenta. */
export function CartaoFase({ fase, trilha, atrasos, gastoTravado, aplicacaoMensal, metasPadrao, externas = [], consulta = SEM_CONSULTA }: Props) {
  const r = trilha.reserva;
  const fracao = r.meta > 0 ? Math.min(1, r.aplicado / r.meta) : 1;
  return (
    <div className={`card mb-3 ${fase.status === 'atual' ? 'border-warn/60' : ''}`}>
      <div className="flex items-center justify-between">
        <b className="text-sm">{`${fase.n} · ${fase.titulo}`}</b>
        <span className={`text-[11px] ${fase.status === 'cumprida' ? 'text-accent' : fase.status === 'atual' ? 'text-warn' : 'text-muted'}`}>{ROTULO[fase.status]}</span>
      </div>
      {fase.quando && <div className="mt-1 text-xs text-muted">{`Quando: ${fase.quando}`}</div>}

      {/* 13/11: parar de criar dívida = sem juros, sem conta negativa e com sobra nos meses fechados */}
      {fase.n === 1 && (
        <div className="mt-2 text-xs">
          {atrasos.map((a) => (
            <div key={`${a.mes}|${a.motivo}`} className="text-despesa">{`${a.motivo === 'juros' ? 'juros de atraso' : 'conta negativa'} em ${mesLabel(a.mes)}`}</div>
          ))}
          <div className="flex flex-wrap gap-x-4 gap-y-1">
            {trilha.sobra.meses.length === 0 && <span className="text-muted">Ainda não há meses fechados.</span>}
            {trilha.sobra.meses.map((m) => (
              <Link key={m.mes} href={linkPara('previsao', { mes: m.mes }, '')} className={`inline-flex min-h-[40px] items-center ${m.sobra >= 0 ? 'text-accent' : 'text-despesa'}`}>
                {`${mesLabel(m.mes)} ${m.sobra >= 0 ? '✓' : '✗'} `}<span className="tnum money">{brl(m.sobra)}</span>
              </Link>
            ))}
          </div>
        </div>
      )}

      {/* 13/11: nome limpo = as dívidas fora do banco (cadastro ou consulta) */}
      {fase.n === 2 && (
        <div className="mt-2 space-y-1 text-xs">
          {externas.length === 0 && <div className="text-muted">{trilha.nomeLimpo.informado ? 'Nenhuma dívida em aberto fora do banco.' : 'Nada informado ainda.'}</div>}
          {externas.map((d) => (
            <div key={d.id} className="flex flex-wrap items-center justify-between gap-x-3">
              <span className="min-w-0">
                {d.credor} <span className="text-faint">· {d.responsavel}</span>
                <span className={d.negativada ? ' text-despesa' : ' text-muted'}>{d.negativada ? ' · negativada' : ' · sem negativação'}</span>
                {d.origem === 'consulta' && <span className="text-faint"> · veio da consulta</span>}
              </span>
              <span className="shrink-0 text-muted">
                <span className="tnum money">{brl(d.valor)}</span>
                <BotoesDividaExterna id={d.id} credor={d.credor} />
              </span>
            </div>
          ))}
          <NovaDividaExterna />
          {/* 14/11: consulta de crédito sob demanda (API Brasil) */}
          {(['Matheus', 'Ariane'] as const).filter((p) => consulta.cpfs[p]).map((p) => {
            const c = consulta.ultimas.find((x) => x.responsavel === p);
            return (
              <div key={p} className="flex flex-wrap items-center justify-between gap-x-3 border-t border-border pt-1">
                <span className="min-w-0 text-muted">
                  <b className="text-text">{p}</b>
                  {!c && ' · nunca consultado'}
                  {c && ` · consulta de ${new Date(c.feitaEm).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' })}`}
                  {c?.score != null && ` · score ${c.score}${c.faixa ? ` (${c.faixa.toLowerCase()})` : ''}`}
                  {c && ` · ${c.dividas} ${c.dividas === 1 ? 'dívida' : 'dívidas'}`}
                  {c?.scr && c.scr.prejuizo > 0 && <> · prejuízo registrado no Banco Central <span className="tnum money">{brl(c.scr.prejuizo)}</span></>}
                  {c && c.naoLidas > 0 && <span className="text-warn">{` · ${c.naoLidas} ocorrência${c.naoLidas === 1 ? '' : 's'} que o app não soube ler`}</span>}
                  {c?.avisos.map((a) => <span key={a} className="block text-warn">{a}</span>)}
                </span>
                <BotaoConsultaCredito responsavel={p} />
              </div>
            );
          })}
        </div>
      )}

      {fase.n === 3 && (
        <div className="mt-2 text-xs">
          <div className="flex justify-between">
            <span className="tnum money">{brl(r.aplicado)}</span>
            <span className="text-muted">a ideia é chegar a <span className="tnum money">{brl(r.meta)}</span></span>
          </div>
          <div role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(fracao * 100)} className="mt-1 h-1.5 overflow-hidden rounded bg-surface-3">
            <i className="block h-full bg-accent" style={{ width: `${fracao * 100}%` }} />
          </div>
          <div className="mt-1 text-faint">
            {/* N18: "fixos" eram os compromissos cadastrados (aluguel, luz…) e "casa" só o que não tem cadastro */}
            {`É o que paga ${trilha.reserva.meses} meses do que não dá para cortar: contas cadastradas `}<span className="tnum money">{brl(gastoTravado.fixos)}</span>
            {gastoTravado.casa > 0 && <> + outras contas da casa <span className="tnum money">{brl(gastoTravado.casa)}</span></>}
            {' + seguro, consórcio e impostos '}<span className="tnum money">{brl(gastoTravado.debitoTravado)}</span>
          </div>
          {aplicacaoMensal.length > 0 && (
            <div className="mt-1 text-faint">
              aplicado por mês: {aplicacaoMensal.map((m, i) => <span key={m.mes}>{`${i ? ' · ' : ''}${mesLabel(m.mes)} `}<span className="tnum money">{brl(m.valor)}</span></span>)}
            </div>
          )}
          <AjustarMeta chave="meses_reserva" valorTela={trilha.reserva.meses} padrao={metasPadrao.meses} />
        </div>
      )}

      {fase.n === 4 && (
        <div className="mt-2 text-xs text-muted">
          {`${trilha.patrimonio.pct < 0 ? 'Nos meses que já acabaram, saiu mais dinheiro das aplicações do que entrou' : `De cada R$ 100 que entraram, R$ ${Math.round(trilha.patrimonio.pct * 100)} foram guardados`} (a ideia é guardar R$ ${Math.round(trilha.patrimonio.meta * 1000) / 10} de cada R$ 100). Total guardado: `}<span className="tnum money">{brl(r.aplicado)}</span>
          <div><AjustarMeta chave="meta_patrimonio" valorTela={Math.round(trilha.patrimonio.meta * 1000) / 10} padrao={metasPadrao.patrimonio} /></div>
        </div>
      )}

      <div className="mt-2 text-xs"><TextoComValores texto={fase.proximoPasso} /></div>
    </div>
  );
}

/**
 * 13/11 (plano realista): as parcelas em dia ficam ao lado das fases, sem travar nenhuma — parcela renegociada e
 * paga em dia está resolvida. Mostra quando cada uma acaba e, na que nasceu de renegociação, o custo.
 */
export function DividasEmDia({ dividas }: { dividas: DividaAtiva[] }) {
  if (dividas.length === 0) return null;
  return (
    <div className="card mb-3">
      <div className="flex items-center justify-between">
        <b className="text-sm">Dívidas em dia</b>
        <span className="text-[11px] text-muted">não travam nenhuma fase</span>
      </div>
      <div className="mt-2 space-y-1 text-xs">
        {dividas.map((d) => (
          <div key={`${d.chave}#${d.plano ?? ''}`} className="flex flex-wrap justify-between gap-x-3">
            <span className="min-w-0 first-letter:uppercase">{d.nome} <span className="text-faint">· {d.banco}</span></span>
            <span className="shrink-0 text-muted">
              <span className="tnum money">{brl(d.valorParcela)}</span>
              {d.restantes === null ? ' · sem data de fim' : ` · faltam ${d.restantes} · até ${mesLabel(d.fim!)}`}
              <BotaoNaoDivida chave={d.chave} nome={d.nome} />
            </span>
            {d.refin && (
              <span className="w-full text-faint">
                {`refinanciado em ${d.refin.data.slice(8, 10)}/${d.refin.data.slice(5, 7)}: `}<span className="tnum money">{brl(d.refin.refinanciado)}</span>
                {' viraram '}<span className="tnum money">{brl(d.refin.total)}</span>{` em ${d.plano} parcelas`}
                {d.refin.custo > 0 ? <>{' · custo '}<span className="tnum money text-despesa">{brl(d.refin.custo)}</span></> : ' · sem custo a mais'}
              </span>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
