import Link from "next/link";
import { ChevronDown } from "lucide-react";
import { Badge, Card, Empty, Note, PageHead, Severity, Tabs } from "@/components/ui";
import { ActionButton } from "@/components/client";
import { can } from "@/lib/auth";
import { day, fmt } from "@/lib/format";
import { loadContext } from "@/lib/engines/common";
import { priority } from "@/lib/engines/classify";
import { findLeaks } from "@/lib/engines/leaks";
import { AddTask } from "@/components/actions";
import { pageContext, type SP } from "@/lib/page";
export const metadata = { title: "Leaks" };
const AREA = { all: "All", advertising: "Ads", website: "Website", checkout: "Checkout", tracking: "Tracking" } as const;
export default async function Leaks({ searchParams }: { searchParams: SP }) {
  const { s, brand, range: r, sp, q, to } = await pageContext(searchParams), all = await q(async (x) => { const c = await loadContext(x, brand, r); return (await findLeaks(x, c)).map((f) => ({ ...f, score: priority(f, c.kpi.spend) })).sort((a, b) => b.score - a.score); }), area = sp.area ?? "all", rows = all.filter((f) => area === "all" || f.area === area).slice(0, 60), ga = await q((x) => x.one("select 1 ok from sessions where brand_id=$1 limit 1", [brand.id]));
  return <>
    <PageHead title="Leaks" sub={`Where money or customers are being lost, most important first. ${day(r.since)} to ${day(r.until)}.`}>{can(s, "data") && <ActionButton path={`brands/${brand.id}/check-links`} done="Links checked">Check ad links now</ActionButton>}</PageHead>
    {!ga && <div className="mb-4"><Note tone="warn">Google Analytics 4 is not connected, so website and checkout steps can only be judged from ad pixel data. <Link href="/integrations" className="font-medium underline">Connect GA4</Link></Note></div>}
    <Tabs active={area} items={Object.entries(AREA).map(([k, l]) => ({ key: k, label: l, count: k === "all" ? all.length : all.filter((f) => f.area === k).length, href: to("/leaks", { area: k }) }))} />
    {rows.length ? <div className="space-y-2.5">{rows.map((f, i) => <details key={f.id} open={i === 0} className="group rounded-xl border bg-surface"><summary className="flex list-none items-start gap-3 px-4 py-3 [&::-webkit-details-marker]:hidden"><span className="hidden w-20 shrink-0 pt-0.5 sm:block"><Severity level={f.severity} /></span><span className="min-w-0 flex-1"><span className="font-medium">{f.problem}</span><span className="block truncate text-[13px] text-sub">{f.level}: {f.entity}</span></span><span className="shrink-0 text-right text-[13px]">{f.moneyAtRisk ? <><b className="font-semibold tabular-nums">{fmt(f.moneyAtRisk, "money", brand.currency)}</b><span className="block text-xs text-sub">affected</span></> : <span className="text-sub">Amount not measurable</span>}</span><span className="w-12 shrink-0 text-right"><b className="fig font-semibold">{f.score}</b><span className="block text-xs text-sub">priority</span></span><ChevronDown size={16} className="mt-1 shrink-0 text-sub transition-transform group-open:rotate-180" aria-hidden /></summary>
      <dl className="grid gap-x-6 gap-y-3 border-t px-4 py-4 text-[13px] sm:grid-cols-2">{([["What is leaking", f.problem], ["Where", `${AREA[f.area]}: ${f.entity}`], ["Evidence", <>{f.evidence} <span className="text-sub">({f.sample})</span></>], ["Money affected", f.moneyAtRisk ? `${fmt(f.moneyAtRisk, "money", brand.currency)} in this period (estimate)` : "Cannot be measured from the connected data"], ["Likely cause", f.cause], ["How to fix it", <b key="f" className="font-medium">{f.fix}</b>], ["What fixing it could bring", f.impact], ["How to check it worked", f.verify]] as [string, React.ReactNode][]).map(([a, b]) => <div key={a}><dt className="text-xs text-sub">{a}</dt><dd className="mt-0.5">{b}</dd></div>)}<div className="flex items-center gap-3 sm:col-span-2"><Badge>{f.confidence} confidence</Badge>{f.campaignId && <Link href={to(`/campaigns/${f.campaignId}`)} className="text-brand hover:underline">Open campaign</Link>}{can(s, "work") && <AddTask brandId={brand.id} task={{ title: `${f.entity}: ${f.fix}`.slice(0, 480), description: `How to check it worked: ${f.verify}`, priority: f.score >= 70 ? "high" : f.score >= 45 ? "medium" : "low", source: "Leak detection", evidence: f.evidence.slice(0, 1900), evidence_url: "/leaks" }} />}</div></dl></details>)}</div> : <Card><Empty title="No leaks found">Nothing crossed a limit in this period with enough data behind it.</Empty></Card>}
    <p className="mt-3 text-xs text-sub">Priority is out of 100: severity 35, money 30, confidence 20, urgency 15. Causes are the most likely explanations from the data, not proof. The app cannot see your page design or change your website, checkout or payment provider.</p>
  </>;
}
