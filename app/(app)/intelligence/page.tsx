import Link from "next/link";
import { Badge, Card, Empty, Note, PageHead, Severity, Tabs } from "@/components/ui";
import { day, fmt } from "@/lib/format";
import { runAudit, severityCount } from "@/lib/engines/audit";
import { collapse, loadContext } from "@/lib/engines/common";
import { pageContext, type SP } from "@/lib/page";
export const metadata = { title: "Intelligence" };
export default async function Intelligence({ searchParams }: { searchParams: SP }) {
  const { brand, range: r, sp, q, to } = await pageContext(searchParams), all = await q(async (x) => runAudit(await loadContext(x, brand, r)));
  const level = sp.level ?? "all", main = collapse(all), rows = level === "all" ? main : all.filter((f) => f.level === level), n = (l: string) => all.filter((f) => f.level === l).length;
  return <>
    <PageHead title="Intelligence" sub={`Every campaign, ad set and ad checked against your targets and account averages. ${day(r.since)} to ${day(r.until)}.`}>{severityCount(main).filter(([, c]) => c).map(([s, c]) => <span key={s} className="flex items-center gap-1"><Severity level={s} />{c}</span>)}</PageHead>
    {!brand.target_cpa && !brand.target_roas && <div className="mb-4"><Note tone="warn">No target ROAS or CPA is set, so results are judged only against break-even when product costs exist. <Link href="/settings" className="font-medium underline">Set targets</Link></Note></div>}
    <Tabs active={level} items={[["all", "Main problems", main.length], ["Campaign", "Campaigns", n("Campaign")], ["Ad set", "Ad sets", n("Ad set")], ["Ad", "Ads", n("Ad")]].map(([k, l, c]) => ({ key: k as string, label: l as string, count: c as number, href: to("/intelligence", { level: k as string }) }))} />
    <Card flush>{rows.length ? <div className="overflow-x-auto"><table className="w-full text-[13px]"><thead><tr>{["Level", "Problem", "Evidence", "Severity", "Recommended fix"].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead><tbody>{rows.slice(0, 200).map((f) => <tr key={f.id} className="last:[&>td]:border-0">
      <td className="td min-w-44"><div className="text-xs text-sub">{f.level}</div><Link className="font-medium text-brand hover:underline" href={to(`/campaigns/${f.campaignId}`)}>{f.entity}</Link></td><td className="td min-w-40 font-medium">{f.problem}{f.moneyAtRisk ? <div className="font-normal text-sub">{fmt(f.moneyAtRisk, "money", brand.currency)} affected</div> : null}</td>
      <td className="td min-w-72">{f.evidence}<div className="mt-1 text-xs text-sub">Sample: {f.sample}. {day(r.since)} to {day(r.until)}.</div></td><td className="td whitespace-nowrap"><Severity level={f.severity} /><div className="mt-1"><Badge>{f.confidence} confidence</Badge></div></td><td className="td min-w-64">{f.fix}</td></tr>)}</tbody></table></div> : <Empty title="No problems found">Nothing in this period crossed a limit with enough data behind it. Try a longer date range for small campaigns.</Empty>}</Card>
    <p className="mt-3 text-xs text-sub">Main problems shows each problem once, at the highest level where it appears. A problem is listed only when there is enough data to separate it from luck. Small samples are left out on purpose.</p>
  </>;
}
