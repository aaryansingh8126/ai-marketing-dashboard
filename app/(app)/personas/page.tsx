import { RecordButton } from "@/components/records";
import { Card, Empty, Note, PageHead, Table } from "@/components/ui";
import { can } from "@/lib/auth";
import type { Row } from "@/lib/db";
import { fmt } from "@/lib/format";
import { cpa, roas } from "@/lib/metrics/formulas";
import { pageContext, type SP } from "@/lib/page";
export const metadata = { title: "Personas" };
const F: [string, string][] = [["problem", "Problem"], ["desire", "Wants"], ["objections", "Objections"], ["motivation", "Motivation"], ["buying_trigger", "Buying trigger"], ["trust_factor", "Trusts"], ["preferred_format", "Best format"], ["message", "Message"]];
export default async function Personas({ searchParams }: { searchParams: SP }) {
  const { s, brand, range: r, q } = await pageContext(searchParams), edit = can(s, "create"), d = await q(async (x) => ({ rows: await x("select * from personas where brand_id=$1 and deleted_at is null order by name", [brand.id]), res: await x("select c.persona,count(distinct a.id) ads,sum(m.spend) spend,sum(m.purchases) purchases,sum(m.purchase_value) value from ads a join creatives c on c.id=a.creative_id join daily_ad_metrics m on m.entity_id=a.id and m.level='ad' where a.brand_id=$1 and c.persona is not null and m.date between $2 and $3 group by 1 order by 3 desc", [brand.id, r.since, r.until]) }));
  return <><PageHead title="Personas" sub="Who buys and why. Copy, briefs and AI suggestions read these.">{edit && <RecordButton k="personas" brandId={brand.id} kind="primary" />}</PageHead>
    {d.rows.length ? <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{d.rows.map((p) => { const f = F.filter(([k]) => p[k]); return <Card key={p.id} title={p.name} sub={p.segment} action={edit && <RecordButton k="personas" brandId={brand.id} row={p} kind="ghost" />}>{f.length ? <dl className="space-y-2 text-[13px]">{f.map(([k, l]) => <div key={k}><dt className="text-xs text-sub">{l}</dt><dd className="whitespace-pre-wrap">{p[k]}</dd></div>)}</dl> : <p className="text-[13px] text-sub">Only a name so far. Add the problem, objections and buying trigger from reviews or support chats.</p>}{p.evidence && <p className="mt-3 border-t pt-2 text-xs text-sub">Source: {p.evidence}</p>}</Card>; })}</div> : <Card><Empty title="No personas yet">Start with the three kinds of customer your support team talks to most.</Empty></Card>}
    <Card title="Results by persona" sub="Last 30 days, for ads tagged with a persona, as reported by the platform" className="mt-4" flush><Table<Row> rows={d.res} cur={brand.currency} empty="No tagged ads with results. Add a persona to your ads in the creative library." cols={[{ label: "Persona", key: "persona" }, { label: "Ads", key: "ads", type: "number" }, { label: "Spend", key: "spend", type: "money" }, { label: "Purchases", key: "purchases", type: "number" }, { label: "Cost per purchase", type: "money", render: (x) => fmt(cpa(x.spend, x.purchases), "money", brand.currency) }, { label: "ROAS", type: "x", render: (x) => fmt(roas(x.value, x.spend), "x") }]} /></Card>
    <div className="mt-4"><Note tone="none">Describe needs and habits. Do not record health, religion, income, sexuality or other sensitive traits about people.</Note></div>
  </>;
}
