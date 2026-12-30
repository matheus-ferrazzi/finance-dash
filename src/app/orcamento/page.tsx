import { getOrcamento, getDespesas, resolvePeriodo, Resp } from '@/lib/queries';
import { brl, mesLongo } from '@/lib/format';
import { PageTitle, SectionTitle, StatStrip } from '../components/ui';
import { OrcamentoAccordion, OrcGroup } from '../components/OrcamentoAccordion';

export const dynamic = 'force-dynamic';

function resolveResp(v?: string): Resp {
  return v === 'Matheus' || v === 'Ariane' ? v : 'casal';
}

export default async function Orcamento(
  props: { searchParams: Promise<{ resp?: string; mes?: string; p?: string }> }
) {
  const searchParams = await props.searchParams;
  const resp = resolveResp(searchParams.resp);
  const per = resolvePeriodo(searchParams.p, searchParams.mes);
  const perMes = resolvePeriodo(undefined, per.mesAnchor);

  const [orc, despesas] = await Promise.all([getOrcamento(resp, per), getDespesas(resp, perMes)]);

  // monta os lançamentos que consumiram cada item do orçamento
  const grupos: OrcGroup[] = orc.map((o) => {
    const cats = new Set(o.categorias);
    const items = despesas
      .filter((d) => cats.has(d.categoria))
      .map((d) => ({ id: d.id, data: d.data, valor: d.valor, descricao: d.descricao, categoria: d.categoria, banco: d.banco, responsavel: d.responsavel }));
    return { item: o.item, emoji: o.emoji, teto: o.teto, gasto: o.gasto, items };
  });

  const tetoTotal = orc.reduce((s, o) => s + o.teto, 0);
  const gastoTotal = orc.reduce((s, o) => s + o.gasto, 0);
  const disp = tetoTotal - gastoTotal;

  return (
    <div>
      <PageTitle title="Orçamento" subtitle={`Quanto foi combinado gastar com cada coisa em ${mesLongo(per.mesAnchor)}. Toque numa linha para ver os gastos dela. Quanto dá pra gastar hoje está no Início.`} />

      <StatStrip
        stats={[
          { label: 'Já foram', value: brl(gastoTotal) },
          { label: 'Somando os limites', value: brl(tetoTotal), tone: 'muted' },
          { label: disp >= 0 ? 'Falta para o limite' : 'Passou do limite', value: brl(Math.abs(disp)), tone: disp >= 0 ? 'up' : 'down' },
        ]}
      />

      <SectionTitle>Cada coisa</SectionTitle>
      {grupos.length === 0 ? (
        <div className="card"><p className="text-sm text-muted">Ainda não tem nada combinado aqui.</p></div>
      ) : (
        <OrcamentoAccordion grupos={grupos} />
      )}
    </div>
  );
}
