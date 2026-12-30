import { reais } from '@/lib/emPalavras';
import { getContasDoMes, getFaturas, getPrevisaoResumo, getRealizado, Resp } from '@/lib/queries';
import { brl, currentDateSP, mesLabel, normalizeMes } from '@/lib/format';
import { destaqueDoTopo } from '@/lib/contas';
import { linkPara } from '@/lib/links';
import { CardResposta } from '../components/CardResposta';
import { ContasLista } from '../components/ContasLista';
import { Elo } from '../components/Elo';

export const dynamic = 'force-dynamic';

function resolveResp(v?: string): Resp {
  return v === 'Matheus' || v === 'Ariane' ? v : 'casal';
}

// Onda 5: "O que ainda falta pagar este mês?" — o mês vem do seletor do topo (?mes=), como nas outras telas
export default async function Contas(props: { searchParams: Promise<{ resp?: string; mes?: string }> }) {
  const searchParams = await props.searchParams;
  const resp = resolveResp(searchParams.resp);
  const mes = normalizeMes(searchParams.mes);
  const [r, faturas] = await Promise.all([getContasDoMes(resp, mes), getFaturas(resp).catch(() => [])]);
  // N6: no casal o número do elo vem da previsão (mês atual) ou do realizado (mês passado)
  const atual = currentDateSP().slice(0, 7);
  const quando = mes === atual ? 'atual' : mes < atual ? 'passado' : 'futuro';
  const fecha = resp !== 'casal' || quando === 'futuro' ? null
    : quando === 'atual' ? (await getPrevisaoResumo('casal')).fechaCom : (await getRealizado(mes)).saldo;
  const topo = destaqueDoTopo(resp, r, fecha, quando);

  const pagasN = r.itens.filter((i) => i.status === 'pago').length;
  const faltam = r.itens.length - pagasN;
  const pctPagas = r.itens.length ? Math.round((pagasN / r.itens.length) * 100) : 0;

  // o elo para a Previsão: no celular depois da lista, no desktop embaixo da resposta
  const elo = topo.valor === null ? null : (
    <Elo href={linkPara('previsao', { resp })} acao="previsão">
      Já entraram <span className="money">{brl(r.entrou)}</span>. {topo.label}{' '}
      <span className={`money ${topo.valor < 0 ? 'text-despesa' : 'text-accent'}`}>{resp === 'casal' ? reais(Math.abs(topo.valor)) : brl(topo.valor)}</span>
    </Elo>
  );

  return (
    // desktop: a resposta e o elo à esquerda, a lista à direita; no celular, um embaixo do outro
    <div className="md:grid md:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] md:items-start md:gap-4">
      <div>
        <CardResposta pergunta={`Contas que ainda falta pagar em ${mesLabel(mes)}`} valor={r.falta > 0 ? brl(r.falta) : 'Tudo pago'} dinheiro={r.falta > 0}
          tom={r.falta > 0 ? 'atencao' : 'bom'}
          apoio={r.itens.length ? faltam ? `Falta${faltam === 1 ? '' : 'm'} ${faltam} conta${faltam === 1 ? '' : 's'}. Já foram pagas ${pagasN} de ${r.itens.length}.` : `As ${r.itens.length} contas do mês já foram pagas.` : 'Nenhuma conta cadastrada para este mês'}>
          {r.itens.length > 0 && (
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-surface-3">
              <div className="h-full rounded-full bg-accent" style={{ width: `${pctPagas}%` }} />
            </div>
          )}
        </CardResposta>
        {elo && <div className="hidden md:block">{elo}</div>}
      </div>
      <div>
        <ContasLista mes={mes} resp={resp} itens={r.itens} tiradas={r.tiradas}
          cartoes={faturas.map((f) => ({ banco: f.banco, responsavel: f.responsavel }))} />
        {elo && <div className="mt-3 md:hidden">{elo}</div>}
      </div>
    </div>
  );
}
