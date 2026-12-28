import Link from "next/link";
import { ActionButton } from "@/components/client";
import { Card, Empty, PageHead, Table } from "@/components/ui";
import { can } from "@/lib/auth";
import type { Row } from "@/lib/db";
import { day, time } from "@/lib/format";
import { pageContext, type SP } from "@/lib/page";
export const metadata = { title: "Reports" };
const K: Record<string, string> = { daily: "Daily", weekly: "Weekly", monthly: "Monthly" };
export default async function Reports({ searchParams }: { searchParams: SP }) {
  const { s, brand, q } = await pageContext(searchParams), rows = await q((x) => x("select id,kind,since,until,created_at from reports where brand_id=$1 order by until desc, kind limit 100", [brand.id])), go = can(s, "analyst");
  return <><PageHead title="Reports" sub="Created automatically every morning, every Monday and on the 1st of each month. Create one now if you need it earlier." />
    {go && <div className="mb-4 grid gap-3 sm:grid-cols-3">{([["daily", "Yesterday", "Key numbers, main leaks and budget actions"], ["weekly", "Last full week", "Channels, funnel, creatives and products"], ["monthly", "Last full month", "Everything, plus where to grow next month"]] as const).map(([k, t, d]) => <Card key={k}><p className="font-medium">{K[k]}: {t.toLowerCase()}</p><p className="mt-0.5 mb-3 text-[13px] text-sub">{d}</p><ActionButton path={`brands/${brand.id}/reports`} body={{ kind: k }} done="Report ready below">Create {k} report</ActionButton></Card>)}</div>}
    <Card title="Saved reports" flush>{rows.length ? <Table<Row> rows={rows} cols={[{ label: "Report", render: (r) => <Link href={`/reports/${r.id}`} className="font-medium text-brand hover:underline">{K[r.kind]}</Link> }, { label: "Period", render: (r) => (r.since === r.until ? day(r.since) : `${day(r.since)} to ${day(r.until)}`) }, { label: "Created", render: (r) => time(r.created_at, brand.timezone) }, { label: "Download", render: (r) => <span className="flex gap-1">{["pdf", "xlsx", "csv"].map((f) => <a key={f} className="btn btn-ghost px-2! py-1!" href={`/api/v1/reports/${r.id}/${f}`}>{f === "xlsx" ? "Excel" : f.toUpperCase()}</a>)}</span> }]} /> : <Empty title="No reports yet">Reports appear here after data has been imported.</Empty>}</Card></>;
}
