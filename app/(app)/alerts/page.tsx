import { ActionButton } from "@/components/client";
import { Card, Empty, PageHead, Severity, Tabs } from "@/components/ui";
import { can } from "@/lib/auth";
import { time } from "@/lib/format";
import { pageContext, type SP } from "@/lib/page";
export const metadata = { title: "Alerts" };
export default async function Alerts({ searchParams }: { searchParams: SP }) {
  const { s, brand, sp, q } = await pageContext(searchParams), tab = sp.tab === "resolved" ? "resolved" : "open", rows = await q((x) => x("select * from alerts where brand_id=$1 and status=$2 order by array_position(array['critical','high','medium','info'],level), created_at desc limit 100", [brand.id, tab]));
  return <><PageHead title="Alerts" sub="Checked every hour. Each problem is reported once until it is fixed.">{can(s, "analyst") && <ActionButton path={`brands/${brand.id}/analyse`} done="Checks finished">Check now</ActionButton>}</PageHead><Tabs active={tab} items={[{ key: "open", label: "Open", href: "/alerts" }, { key: "resolved", label: "Resolved", href: "/alerts?tab=resolved" }]} />
    <Card flush>{rows.length ? <ul className="divide-y">{rows.map((a) => <li key={a.id} className="flex flex-wrap items-start gap-3 px-4 py-3.5"><span className="w-20 shrink-0 pt-0.5"><Severity level={a.level} /></span><div className="min-w-60 flex-1"><p className="font-medium">{a.title}</p><p className="mt-0.5 text-[13px]">{a.evidence}</p><p className="mt-1 text-[13px]"><b className="font-medium">Do this:</b> {a.action}</p><p className="mt-1 text-xs text-sub">First seen {time(a.created_at, brand.timezone)}{a.resolved_at ? ` · Resolved ${time(a.resolved_at, brand.timezone)}` : ""}</p></div>{tab === "open" && can(s, "analyst") && <ActionButton path={`alerts/${a.id}/resolve`}>Mark as handled</ActionButton>}</li>)}</ul> : <Empty title={tab === "open" ? "No open alerts" : "Nothing resolved yet"}>{tab === "open" ? "New problems appear here, and in email or Slack if you add a destination in Settings." : null}</Empty>}</Card></>;
}
