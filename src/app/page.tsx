import Link from 'next/link';
import { getContasDoMes, getDespesas, getFaturas, getMovimentosDiarios, getProjecaoBase, getCalibracaoPara, diasNoMes, computeProjecao, computeRitmo, resolvePeriodo, getTrilhaDados, getMetaMes, Resp } from '@/lib/queries';
import { brl, currentDateSP, currentMonthSP, mesLabel } from '@/lib/format';
import { agruparGastos } from '@/lib/grupos';
import { separarDivida } from '@/lib/gastosTela';
import { linkPara, mesValido } from '@/lib/links';
import { limiteDoDia } from '@/lib/limiteDoDia';
import { serieDoMes } from '@/lib/linhaDoMes';
import { cartaoDestaque, contasResumo, textosCartoes, topGrupos } from '@/lib/home';
import { faixaMesCorrente } from '@/lib/faixa';
import { hojeEmPalavras, reais, reaisAte } from '@/lib/emPalavras';
import { LinhaDoMes } from './components/LinhaDoMes';
import { BlocoHome } from './components/BlocoHome';
import { BarraGrupos, CORES_GRUPOS } from './components/BarraGrupos';
import { FaixaTrilha } from './components/FaixaTrilha';
import { CardMeta } from './components/CardMeta';
import { Frase } from './components/Frase';
import { avaliarTrilha } from '@/lib/trilha';

export const dynamic = 'force-dynamic';

function resolveResp(v?: string): Resp {
  return v === 'Matheus' || v === 'Ariane' ? v : 'casal';
}
const CORES = CORES_GRUPOS;

// Home: "como o mês vai fechar" sem rolar. Cada número leva à tela que aprofunda, já filtrada.
export default async function Home(props: { searchParams: Promise<{ resp?: string; mes?: string }> }) {
  const searchParams = await props.searchParams;
  const resp = resolveResp(searchParams.resp);
  const atual = currentMonthSP();
  const pedido = mesValido(searchParams.mes);
  const mes = pedido && pedido <= atual ? pedido : atual; // na home não existe mês seguinte
  const corrente = mes === atual;
  const hoje = currentDateSP();

  const basePromise = getProjecaoBase(resp);
  const [base, contas, despesas, faturas, movimentos, { calib }, trilhaDados, metaMes] = await Promise.all([
    basePromise, getContasDoMes(resp, mes), getDespesas(resp, resolvePeriodo(undefined, mes)),
    getFaturas(resp), getMovimentosDiarios(resp, `${mes}-01`, hoje), corrente ? getCalibracaoPara(resp) : Promise.resolve({ calib: null }),
    // a trilha é do casal e é complemento: se falhar, a home abre sem ela
    // na visão do casal, a trilha reaproveita a base que a home já está buscando
    (resp === 'casal' ? basePromise.then((b) => getTrilhaDados(hoje, b)) : getTrilhaDados(hoje)).catch((e) => { console.error('trilha falhou', e); return null; }),
    // meta de gastos (15/10; débito + crédito desde 17/10): do casal, do mês atual; complemento — se falhar, a home abre sem o card
    resp === 'casal' && corrente ? getMetaMes(hoje).catch((e) => { console.error('meta do mês falhou', e); return null; }) : Promise.resolve(null),
  ]);
  const mesProj = computeProjecao(base, 1)[0];
  const ritmo = corrente && mesProj ? computeRitmo(base, mesProj) : null;
  // F1: receitas que ainda entram no dia delas — as recorrentes (dia típico) e as já agendadas (dia marcado)
  // 29/12: o mesmo "dá pra gastar" da mensagem e do Zeca (o menor entre a conta e a meta; a meta é só do casal)
  const limite = ritmo ? limiteDoDia(ritmo, metaMes?.estado) : null;
  const hojeTxt = limite ? hojeEmPalavras(limite, metaMes?.estado?.falta) : null;
  const receitasDoMes = corrente ? [
    ...base.mesCorrente.receitasAReceber.map((r) => ({ dia: r.diaTipico, valor: r.valor })),
    ...(base.mesCorrente.receitasAgendadas ?? []),
  ] : [];
  const aindaEntra = receitasDoMes.reduce((s, r) => s + r.valor, 0);
  const serie = serieDoMes({
    mes, hoje, saldoHoje: base.saldoContasAtual, movimentos,
    receitas: receitasDoMes,
    aindaSai: corrente && ritmo ? base.saldoContasAtual + aindaEntra - ritmo.fechaCom : 0,
  });

  const porCat = new Map<string, number>();
  // 20/10 (L2): o "Para onde vai" sem a dívida antiga, a mesma regra de Gastos e da meta
  for (const d of separarDivida(despesas).consumo) porCat.set(d.categoria, (porCat.get(d.categoria) ?? 0) + d.valor);
  const grupos = topGrupos(agruparGastos(porCat, 0));
  const cartao = cartaoDestaque(faturas);
  const txtCartoes = textosCartoes(cartao);
  const cr = contasResumo(contas.itens);
  const f = { resp, mes };

  return (
    <div>
      {trilhaDados && <FaixaTrilha trilha={avaliarTrilha(trilhaDados)} />}
      <LinhaDoMes serie={serie} faixa={calib && ritmo ? faixaMesCorrente(serie.fechamento, ritmo.diasRestantes, diasNoMes(mes), calib) : null} titulo={corrente ? (serie.fechamento < 0 ? 'No fim do mês devem faltar na conta' : 'No fim do mês deve ter na conta') : 'O mês terminou com'} href={linkPara('previsao', f, atual)} />
      {metaMes?.estado && <CardMeta estado={metaMes.estado} mesLabel={mesLabel(mes)} href={linkPara('gastos', f, atual)} />}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <BlocoHome titulo="Dá pra gastar hoje" href={linkPara('gastos', { ...f, tipo: 'livre', ...(limite?.limitadoPor === 'meta' ? {} : { forma: 'debito' as const }) }, atual)}
          valor={!limite ? '—' : hojeTxt!.cabe ? reaisAte(limite.valor) : 'Melhor não gastar'} valorEhDinheiro={!!hojeTxt?.cabe}
          detalhe={hojeTxt ? <>{hojeTxt.motivo}{hojeTxt.ritmo && <span className="mt-1 block text-muted"><Frase texto={hojeTxt.ritmo} /></span>}</> : 'este mês já acabou'}
          tom={limite ? (limite.acima ? 'atencao' : 'bom') : 'neutro'} />
        <BlocoHome titulo="Contas do mês" href={linkPara('contas', f, atual)}
          valor={cr ? `${cr.pagas} de ${cr.total} pagas` : '—'} valorEhDinheiro={false}
          detalhe={cr ? (cr.falta > 0 ? <>ainda falta pagar <span className="money">{brl(cr.falta)}</span></> : 'está tudo pago') : 'nenhuma conta cadastrada'}
          tom={cr ? (cr.falta > 0 ? 'atencao' : 'bom') : 'neutro'} />
        {/* sem href no bloco: cada grupo é o seu link (a spec pede um destino por pedaço) */}
        <BlocoHome titulo="Onde mais gastaram" valor={grupos[0] ? grupos[0].nome : '—'} valorEhDinheiro={false}
          detalhe={grupos.length ? undefined : 'sem gasto no mês'}>
          {grupos.length > 0 && (
            <>
              <BarraGrupos grupos={grupos.map((g) => ({ nome: g.nome, pct: g.pct, href: linkPara('gastos', { ...f, grupo: g.nome }, atual) }))} />
              <div className="mt-1 flex flex-col">
                {grupos.map((g, i) => (
                  <Link key={g.nome} href={linkPara('gastos', { ...f, grupo: g.nome }, atual)}
                    className="flex min-h-[28px] items-center gap-1.5 text-[11px] text-muted hover:text-text">
                    <span className={`h-2 w-2 rounded-full ${CORES[i]}`} />{g.nome} <span className="money ml-auto">{reais(g.total)}</span>
                  </Link>
                ))}
              </div>
            </>
          )}
        </BlocoHome>
        <BlocoHome titulo="Cartões" href={linkPara('faturas', { resp, cartao: cartao ? `${cartao.banco}:${cartao.responsavel}` : undefined, ciclo: cartao && cartao.aPagar > 0 ? 'fechada' : undefined }, atual)}
          valor={cartao ? brl(cartao.aPagar) : '—'}
          detalhe={<>
            {txtCartoes.detalhe}
            {txtCartoes.limite && (
              <span className={`mt-0.5 block ${txtCartoes.limite.tom === 'atencao' ? 'text-warn' : 'text-muted'}`}>{txtCartoes.limite.texto}</span>
            )}
          </>}
          tom={txtCartoes.tom} />
      </div>
    </div>
  );
}
