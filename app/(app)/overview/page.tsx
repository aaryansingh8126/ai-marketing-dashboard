import Link from "next/link";
import { ArrowRight, Check } from "lucide-react";
import { ActionButton } from "@/components/client";
import { Trend } from "@/components/charts";
import { Badge, Bars, Card, cx, Empty, Kpi, Note, PageHead, Severity } from "@/components/ui";
import { can } from "@/lib/auth";
import { day, fmt, PLATFORM, PLATFORM_COLOR, time } from "@/lib/format";
import { addDays, todayIn } from "@/lib/metrics/range";
import { dailySeries, kpis, orderChannels } from "@/lib/metrics/queries";
import { pageContext, type SP } from "@/lib/page";
export const metadata = { title: "Overview" };
export default async function Overview({ searchParams }: { searchParams: SP }) {
  const { s, brand, range: r, q, to } = await pageContext(searchParams), cur = brand.currency;
  const [k, p, days, channels, alerts, ints, recs, costs] = await Promise.all([q((x) => kpis(x, brand.id, r)), q((x) => kpis(x, brand.id, { since: r.prevSince, until: r.prevUntil })), q((x) => dailySeries(x, brand.id, r)), q((x) => orderChannels(x, brand.id, r)),
    q((x) => x("select * from alerts where brand_id=$1 and status='open' order by array_position(array['critical','high','medium','info'],level), created_at desc limit 4", [brand.id])),
    q((x) => x("select platform,status,method,last_success_at,data_through from integrations where brand_id=$1 and status<>'disconnected'", [brand.id])),
    q((x) => x("select classification, count(*) n from campaign_recommendations where brand_id=$1 and date=(select max(date) from campaign_recommendations where brand_id=$1) group by 1", [brand.id])),
    q((x) => x.one("select exists(select 1 from product_costs where brand_id=$1) or exists(select 1 from product_variants where brand_id=$1 and unit_cost is not null) ok", [brand.id]))]);
  const steps = [["Connect your store", "Orders, products and customers", ints.some((i) => i.platform === "shopify" && i.last_success_at), "/integrations"], ["Connect an ad account", "Meta, Google or a Blinkit file", ints.some((i) => ["meta", "google", "blinkit"].includes(i.platform) && i.last_success_at), "/integrations"], ["Add product costs", "Needed for profit and break-even", costs?.ok, "/products"], ["Set your targets", "Target ROAS, CPA and a daily budget cap", brand.target_roas && brand.daily_budget_cap, "/settings"]] as const;
  const none = k.spend == null && k.revenue == null, m = (x: string) => to(`/data/${x}`), partial = r.until === todayIn(brand.timezone);
  const stale = ints.filter((i) => i.data_through && i.data_through < addDays(todayIn(brand.timezone), i.method === "csv" ? -7 : -2)), broken = ints.filter((i) => ["reauth_required", "error"].includes(i.status));
  return <>
    <PageHead title="Overview" sub={<>{day(r.since)}{r.days > 1 && ` to ${day(r.until)}`}, compared with the {r.days === 1 ? "day" : `${r.days} days`} before.{partial && " Today is still in progress."}</>} />
    {steps.some((x) => !x[2]) && <Card title="Finish setting up" className="mb-4"><ol className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">{steps.map(([t, d, ok, h], i) => <li key={t}><Link href={h} className="flex h-full items-start gap-2.5 rounded-lg border p-3 hover:border-brand"><span className={cx("grid h-5 w-5 shrink-0 place-items-center rounded-full text-xs", ok ? "bg-good text-white" : "border")}>{ok ? <Check size={12} aria-label="Done" /> : i + 1}</span><span><b className="font-medium">{t}</b><span className="block text-[13px] text-sub">{d}</span></span></Link></li>)}</ol></Card>}
    {broken.length > 0 && <div className="mb-4"><Note tone="bad">{broken.map((b) => PLATFORM[b.platform]).join(", ")} stopped syncing. <Link className="font-medium underline" href="/integrations">Reconnect or see the error</Link></Note></div>}
    {stale.length > 0 && <div className="mb-4"><Note tone="warn">Some numbers may be out of date: {stale.map((b) => `${PLATFORM[b.platform]} data ends ${day(b.data_through)}`).join("; ")}. <Link className="font-medium underline" href="/integrations">Update</Link></Note></div>}
    {none ? <Card><Empty title="No data yet" href="/integrations" cta="Connect or import data">Connect an account or import a CSV file. Your numbers appear here as soon as the first import finishes.</Empty></Card> : <>
      {alerts.length > 0 && <Card title="Needs attention today" className="mb-4" action={<Link href="/alerts" className="btn btn-ghost">All alerts <ArrowRight size={14} /></Link>} flush><ul className="divide-y border-t">{alerts.map((a) => <li key={a.id} className="flex flex-wrap items-start gap-x-3 gap-y-1 px-4 py-2.5 sm:flex-nowrap"><span className="w-20 shrink-0"><Severity level={a.level} /></span><div className="min-w-0 flex-1"><p className="font-medium">{a.title}</p><p className="text-[13px] text-sub"><b className="font-medium text-ink">Do this:</b> {a.action}</p></div></li>)}</ul></Card>}
      <div className="grid grid-cols-2 gap-2.5 md:grid-cols-4 xl:grid-cols-6">
        <Kpi label="Ad spend" value={k.spend} was={p.spend} type="money" cur={cur} href={m("spend")} neutral />
        <Kpi label={k.marketSales ? "Total revenue" : "Shopify revenue"} value={k.revenue} was={p.revenue} type="money" cur={cur} href={m("revenue")} />
        <Kpi label="Blended ROAS" value={k.blendedRoas} was={p.blendedRoas} type="x" href={m("roas")} />
        <Kpi label="Orders" value={k.orders} was={p.orders} type="number" href={m("orders")} />
        <Kpi label="Gross profit" value={k.grossProfit} was={p.grossProfit} type="money" cur={cur} href={m("gross-profit")} />
        <Kpi label="Profit after ads" value={k.contributionProfit} was={p.contributionProfit} type="money" cur={cur} href={m("contribution")} />
        <Kpi label="MER" value={k.mer} was={p.mer} type="x" href={m("mer")} />
        <Kpi label="Average order value" value={k.aov} was={p.aov} type="money" cur={cur} href={m("aov")} />
        <Kpi label="CPA (per order)" value={k.cpa} was={p.cpa} type="money" cur={cur} href={m("cpa")} lowerIsBetter />
        <Kpi label="CAC (new customer)" value={k.cac} was={p.cac} type="money" cur={cur} href={m("cac")} lowerIsBetter />
        <Kpi label="New customers" value={k.newCustomers} was={p.newCustomers} type="number" href={m("customers")} />
        <Kpi label="Returning customers" value={k.returningCustomers} was={p.returningCustomers} type="number" href={m("customers")} />
      </div>
      {k.notes.length > 0 && <div className="mt-3 space-y-2">{k.notes.map((n) => <Note key={n} tone="none">{n}</Note>)}</div>}
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Trend title="Revenue and ad spend" data={days} type="money" cur={cur} series={[{ key: "revenue", name: "Revenue", color: "#257de0" }, { key: "spend", name: "Ad spend", color: "#f47230" }]} />
        <Trend title="Blended ROAS" sub="Revenue divided by ad spend" data={days} type="x" target={brand.target_roas} targetLabel="Target" series={[{ key: "roas", name: "Blended ROAS", color: "#257de0" }]} />
        <Trend title="Orders" data={days} type="number" kind="bar" series={[{ key: "orders", name: "Orders", color: "#257de0" }]} />
        <Trend title="Cost per new customer (CAC)" data={k.cac == null ? [] : days} type="money" cur={cur} series={[{ key: "cac", name: "CAC", color: "#257de0" }]} />
        <Trend title="New and returning customer revenue" data={days} type="money" cur={cur} kind="bar" series={[{ key: "new_revenue", name: "New customers", color: "#257de0" }, { key: "returning_revenue", name: "Returning customers", color: "#f47230" }]} />
        <Card title="Which channel brought real orders" sub="Last click recorded by Shopify, not ad platform claims">{channels.length ? <Bars type="money" cur={cur} rows={channels.map((c) => ({ label: c.channel, value: c.revenue, note: `${c.orders} orders` }))} /> : <p className="py-8 text-center text-sub">No store orders in this period.</p>}</Card>
      </div>
      <Card title="Platform results" sub="As each platform reports them. Two platforms can claim the same order, so these are never added together." className="mt-4"><div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{k.platforms.map((x) => <Link key={x.platform} href={to("/campaigns", { platform: x.platform })} className="rounded-lg border p-3 hover:border-brand"><div className="flex items-center gap-2 font-medium"><i className="h-2.5 w-2.5 rounded-full" style={{ background: PLATFORM_COLOR[x.platform] }} />{PLATFORM[x.platform]}</div><dl className="mt-2 grid grid-cols-3 gap-2 text-[13px]">{([["Spend", x.spend, "money"], ["ROAS", x.roas, "x"], ["CPA", x.cpa, "money"]] as const).map(([l, v, t]) => <div key={l}><dt className="text-sub">{l}</dt><dd className="font-medium tabular-nums">{fmt(v, t, cur)}</dd></div>)}</dl></Link>)}</div></Card>
      {recs.length > 0 && <Card title="Budget advice" className="mt-4" action={<Link href={to("/budget")} className="btn btn-secondary">Open budget planner</Link>}><div className="flex flex-wrap gap-2">{recs.map((x) => <Badge key={x.classification} tone={x.classification === "Scale" ? "good" : x.classification === "Pause" ? "bad" : x.classification === "Reduce" ? "serious" : "none"}>{x.n} to {x.classification.toLowerCase()}</Badge>)}</div></Card>}
    </>}
    <div className="mt-4 flex flex-wrap items-center gap-3 text-xs text-sub"><span>Last updated: {ints.length ? ints.map((i) => `${PLATFORM[i.platform]} ${time(i.last_success_at, brand.timezone)}`).join(" · ") : "nothing connected"}</span>{can(s, "analyst") && !none && <ActionButton path={`brands/${brand.id}/analyse`} kind="ghost" done="Checks finished">Run checks now</ActionButton>}</div>
  </>;
}
