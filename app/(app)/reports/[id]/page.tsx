import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Download } from "lucide-react";
import { Card, Kpi, Note, PageHead, Severity, Table } from "@/components/ui";
import type { Row } from "@/lib/db";
import { day, PLATFORM, time } from "@/lib/format";
import { pageContext, type SP } from "@/lib/page";
import type { Section } from "@/lib/reports";
export const metadata = { title: "Report" };
export default async function Report({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SP }) {
  const id = (await params).id, { brand, q } = await pageContext(searchParams); if (!/^[0-9a-f-]{36}$/i.test(id)) notFound(); const r = await q((x) => x.one("select * from reports where id=$1 and brand_id=$2", [id, brand.id])); if (!r) notFound(); const d = r.data;
  return <><Link href="/reports" className="mb-2 inline-flex items-center gap-1 text-[13px] text-sub hover:text-ink"><ArrowLeft size={14} />Reports</Link><PageHead title={`${r.kind[0].toUpperCase()}${r.kind.slice(1)} report`} sub={`${d.brand}, ${day(r.since)}${r.since !== r.until ? ` to ${day(r.until)}` : ""}. Created ${time(d.generatedAt, brand.timezone)}.`}>{["pdf", "xlsx", "csv"].map((f) => <a key={f} className="btn btn-secondary" href={`/api/v1/reports/${id}/${f}`}><Download size={14} />{f === "xlsx" ? "Excel" : f.toUpperCase()}</a>)}</PageHead>
    <div className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border bg-line md:grid-cols-4 xl:grid-cols-6">{d.summary.map((k: Row) => <Kpi key={k.metric} label={k.metric} value={k.value} was={k.previous} type={k.type} cur={d.currency} neutral={k.metric === "Ad spend"} lowerIsBetter={["CPA", "CAC"].includes(k.metric)} />)}</div>{d.notes?.length > 0 && <div className="mt-3 space-y-2">{d.notes.map((n: string) => <Note key={n} tone="none">{n}</Note>)}</div>}
    <div className="mt-4 space-y-4">{d.sections.map((s: Section) => <Card key={s.title} title={s.title} sub={s.note} flush><Table<Row> cur={d.currency} rows={s.rows} empty="Nothing for this period." cols={s.columns.map((c) => ({ label: c.label, key: c.key, type: c.type, wide: ["fix", "evidence", "why", "reason"].includes(c.key), ...(c.key === "severity" ? { render: (x: Row) => <Severity level={x.severity} /> } : c.key === "platform" ? { render: (x: Row) => PLATFORM[x.platform] ?? x.platform } : {}) }))} /></Card>)}</div></>;
}
