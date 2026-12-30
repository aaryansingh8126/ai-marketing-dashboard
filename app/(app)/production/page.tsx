import Link from "next/link";
import { Board, RecordButton } from "@/components/records";
import { MatrixButton } from "@/components/studio";
import { Badge, Card, Empty, PageHead, Table, Tabs } from "@/components/ui";
import { aiReady } from "@/lib/ai/client";
import { can } from "@/lib/auth";
import type { Row } from "@/lib/db";
import { fmt } from "@/lib/format";
import { lookups } from "@/lib/lookups";
import { cpa, roas } from "@/lib/metrics/formulas";
import { todayIn } from "@/lib/metrics/range";
import { BRIEF_STAGES } from "@/lib/resources";
import { pageContext, type SP } from "@/lib/page";
export const metadata = { title: "Creative production" };
export default async function Production({ searchParams }: { searchParams: SP }) {
  const { s, brand, q, sp } = await pageContext(searchParams), view = sp.view === "matrix" ? "matrix" : sp.view === "results" ? "results" : "board", d = await q(async (x) => ({ rows: await x("select * from creative_briefs where brand_id=$1 and deleted_at is null order by due_on nulls last, created_at limit 1000", [brand.id]), look: await lookups(x, brand.id, "users", "campaigns", "ads"), personas: (await x("select name from personas where brand_id=$1 and deleted_at is null order by name", [brand.id])).map((p) => p.name as string), angles: ((await x.one("select angles from brand_profiles where brand_id=$1", [brand.id]))?.angles ?? []) as string[],
    res: await x("select b.id,b.title,b.hook,b.angle,b.batch,sum(m.spend) spend,sum(m.impressions) impressions,sum(coalesce(m.link_clicks,m.clicks)) clicks,sum(m.purchases) purchases,sum(m.purchase_value) value from creative_briefs b join daily_ad_metrics m on m.entity_id=b.ad_id and m.level='ad' where b.brand_id=$1 and b.deleted_at is null group by b.id order by sum(m.spend) desc", [brand.id]) }));
  const batches = [...new Set(d.rows.map((r) => r.batch).filter(Boolean))] as string[], batch = sp.batch && batches.includes(sp.batch) ? sp.batch : view === "matrix" ? batches[0] : "", rows = batch ? d.rows.filter((r) => r.batch === batch) : d.rows, edit = can(s, "create"), stage = Object.fromEntries(BRIEF_STAGES);
  const hooks = [...new Set(rows.map((r) => r.hook as string))].filter(Boolean), angles = [...new Set(rows.map((r) => r.angle as string))].filter(Boolean), link = (o: Record<string, string>) => `/production?${new URLSearchParams(o)}`;
  return <><PageHead title="Creative production" sub="From idea to finished ad to result. Approving a creative needs a Marketing Director or the owner.">{edit && <><RecordButton k="briefs" brandId={brand.id} lookups={d.look} /><MatrixButton brandId={brand.id} ai={aiReady()} angles={d.angles} personas={d.personas} /></>}</PageHead>
    <Tabs active={view} items={[{ key: "board", label: "Board", href: "/production", count: d.rows.length }, { key: "matrix", label: "Test matrix", href: link({ view: "matrix" }), count: batches.length }, { key: "results", label: "Results", href: link({ view: "results" }) }]} />
    {batches.length > 0 && view !== "results" && <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px]"><span className="text-sub">Test</span>{view === "board" && <Link href="/production" className={batch ? "link font-normal!" : "font-semibold"}>All briefs</Link>}{batches.map((b) => <Link key={b} href={link({ ...(view === "matrix" ? { view } : {}), batch: b })} className={b === batch ? "font-semibold" : "link font-normal!"}>{b}</Link>)}</div>}
    {view === "results" ? <Card title="Briefs with a live ad" sub="All dates, as reported by the platform. Link a brief to its ad to see it here" flush>{d.res.length ? <Table<Row> cur={brand.currency} rows={d.res} cols={[{ label: "Brief", key: "title", wide: true }, { label: "Angle", key: "angle" }, { label: "Spend", key: "spend", type: "money" }, { label: "Purchases", key: "purchases", type: "number" }, { label: "Cost per purchase", type: "money", render: (r) => fmt(cpa(r.spend, r.purchases), "money", brand.currency) }, { label: "ROAS", type: "x", render: (r) => <>{fmt(roas(r.value, r.spend), "x")}{(r.purchases ?? 0) < 10 && <div><Badge>early</Badge></div>}</> }]} /> : <Empty title="No linked ads yet">Open a brief and choose its live ad. Results then appear beside the hypothesis.</Empty>}</Card>
      : !rows.length ? <Card><Empty title="No briefs yet">Add one brief, or build a test matrix of up to 60 from your hooks and angles.</Empty></Card>
      : view === "matrix" ? <section className="overflow-x-auto rounded-xl border bg-surface"><table className="w-full border-collapse text-[13px]"><thead><tr><th className="th pl-4!">Hook</th>{angles.map((a) => <th key={a} className="th whitespace-normal!">{a}</th>)}</tr></thead><tbody>{hooks.map((h) => <tr key={h} className="last:[&>td]:border-0"><td className="td min-w-52 pl-4! font-medium">{h}</td>{angles.map((a) => { const b = rows.find((r) => r.hook === h && r.angle === a); return <td key={a} className="td min-w-32">{b ? <RecordButton k="briefs" brandId={brand.id} row={b} lookups={d.look} kind="text">{stage[b.stage]}</RecordButton> : <span className="text-sub">None</span>}</td>; })}</tr>)}</tbody></table></section>
      : <Board k="briefs" brandId={brand.id} rows={rows} field="stage" stages={BRIEF_STAGES} lookups={d.look} canEdit={edit} today={todayIn(brand.timezone)} foot={["angle"]} />}
  </>;
}
