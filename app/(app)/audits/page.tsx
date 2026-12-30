import Link from "next/link";
import { ActionButton } from "@/components/client";
import { Card, Empty, PageHead, Table } from "@/components/ui";
import { can } from "@/lib/auth";
import type { Row } from "@/lib/db";
import { day, fmt, time } from "@/lib/format";
import { pageContext, type SP } from "@/lib/page";
export const metadata = { title: "Audit reports" };
export default async function Audits({ searchParams }: { searchParams: SP }) {
  const { s, brand, q } = await pageContext(searchParams), rows = await q((x) => x("select a.id,a.since,a.until,a.steps,a.headline,a.created_at,u.name who from audit_runs a left join users u on u.id=a.created_by where a.brand_id=$1 order by a.created_at desc limit 100", [brand.id])), n = (r: Row, k: string) => r.steps.filter((x: Row) => x.status === k).length;
  return <><PageHead title="Audit reports" sub="Twelve checks across data, ads, funnel, store and profit, saved as a report you can compare later.">{can(s, "data") && <ActionButton kind="primary" path={`brands/${brand.id}/full-audit`} body={{ range: "30d" }} go="/audits/">Run Full Marketing Audit</ActionButton>}</PageHead>
    <Card flush>{rows.length ? <Table<Row> cur={brand.currency} rows={rows} cols={[{ label: "Report", render: (r) => <><Link className="link" href={`/audits/${r.id}`}>{day(r.since)} to {day(r.until)}</Link><div className="text-xs text-sub">{r.who ?? "Automation"}, {time(r.created_at, brand.timezone)}</div></> }, { label: "Revenue", type: "money", render: (r) => fmt(r.headline.revenue, "money", brand.currency) }, { label: "Blended ROAS", type: "x", render: (r) => fmt(r.headline.roas, "x") }, { label: "Need attention", type: "number", render: (r) => n(r, "attention") }, { label: "Could not check", type: "number", render: (r) => n(r, "unavailable") }]} /> : <Empty title="No audits yet">The first one takes a few seconds and uses the last 30 days.</Empty>}</Card></>;
}
