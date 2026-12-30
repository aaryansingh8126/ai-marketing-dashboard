import Link from "next/link";
import { Plus } from "lucide-react";
import { CampaignTable } from "@/components/campaign-table";
import { Badge, Card, DRAFT, Empty, PageHead, Table, Tabs } from "@/components/ui";
import { can } from "@/lib/auth";
import type { Row } from "@/lib/db";
import { day, fmt, PLATFORM, time } from "@/lib/format";
import { campaignRows } from "@/lib/metrics/queries";
import { cpa, roas } from "@/lib/metrics/formulas";
import { budgetPlan } from "@/lib/engines/budget";
import { label, waste } from "@/lib/engines/classify";
import { isActive, isSales, loadContext } from "@/lib/engines/common";
import { pageContext, type SP } from "@/lib/page";
export const metadata = { title: "Campaigns" };
export default async function Campaigns({ searchParams }: { searchParams: SP }) {
  const { s, brand, range: r, sp, q, to } = await pageContext(searchParams), tab = sp.tab === "drafts" ? "drafts" : "live";
  const drafts = await q((x) => x("select * from campaign_proposals where brand_id=$1 order by updated_at desc limit 100", [brand.id])), analyst = can(s, "campaigns");
  const rows = tab === "live" ? await q((x) => campaignRows(x, brand.id, r)) : [], prods = tab === "live" ? await q((x) => x("select a.campaign_id, array_agg(distinct c.product) p from ads a join creatives c on c.id=a.creative_id where a.brand_id=$1 and c.product is not null group by 1", [brand.id])) : [];
  const verdict = new Map(tab === "live" ? await q(async (x) => { const c = await loadContext(x, brand, r); return (await budgetPlan(x, c)).recs.map((k) => [k.campaign.id as string, { l: label(k, isSales(k.campaign), isActive(k.campaign.status)) as string, w: waste(k, c.targetRoas) }] as const); }) : []);
  const data = rows.map((c) => ({ label: verdict.get(c.id)?.l ?? "Not active", waste: verdict.get(c.id)?.w ?? 0, id: c.id, name: c.name, platform: c.platform, status: c.status, objective: c.objective, funnel: c.funnel_stage, budget: c.daily_budget, spend: c.spend, purchases: c.purchases, value: c.value, roas: roas(c.value, c.spend ?? 0), cpa: cpa(c.spend, c.purchases), products: (prods.find((p) => p.campaign_id === c.id)?.p ?? []) as string[], editable: s.isDemo || c.platform !== "blinkit" }));
  return <><PageHead title="Campaigns" sub={`All platforms together. Results are as each platform reports them, ${day(r.since)} to ${day(r.until)}.`}>{analyst && <Link href="/campaigns/new" className="btn btn-primary"><Plus size={15} />New campaign</Link>}</PageHead>
    <Tabs active={tab} items={[{ key: "live", label: "In ad accounts", href: to("/campaigns") }, { key: "drafts", label: "Built here", href: "/campaigns?tab=drafts", count: drafts.filter((d) => !["published", "rejected"].includes(d.status)).length }]} />
    {tab === "drafts" ? <Card flush>{drafts.length ? <Table<Row> cur={brand.currency} rows={drafts} cols={[{ label: "Campaign", wide: true, render: (d) => <Link className="font-medium text-brand hover:underline" href={`/campaigns/drafts/${d.id}`}>{d.name}</Link> }, { label: "Platform", render: (d) => PLATFORM[d.platform] }, { label: "Status", render: (d) => <Badge tone={DRAFT[d.status][0]}>{DRAFT[d.status][1]}</Badge> }, { label: "Ads", type: "number", render: (d) => d.spec.ads.length }, { label: "Daily budget", type: "money", render: (d) => fmt(d.spec.dailyBudget, "money", brand.currency) }, { label: "Updated", render: (d) => time(d.updated_at, brand.timezone) }]} /> : <Empty title="No campaigns built yet" href={analyst ? "/campaigns/new" : undefined} cta="Build a campaign">Describe the product and offer, let AI write the ads, then check and approve them.</Empty>}</Card>
      : data.length ? <CampaignTable rows={data} cur={brand.currency} brandId={brand.id} range={to("").replace(/^\?/, "")} canEdit={analyst} canApprove={can(s, "approve")} readOnly={brand.mode === "read_only" && !s.isDemo} initial={{ platform: sp.platform ?? "" }} /> : <Card><Empty title="No campaigns yet" href="/integrations" cta="Connect an ad account">Campaigns appear after an ad account is connected or a report is imported.</Empty></Card>}
  </>;
}
