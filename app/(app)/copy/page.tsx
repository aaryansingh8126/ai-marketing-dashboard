import Link from "next/link";
import { RecordButton } from "@/components/records";
import { CopyWriter } from "@/components/studio";
import { Badge, Card, cx, Empty, Note, PageHead, Table, Tabs, type Tone } from "@/components/ui";
import { aiReady } from "@/lib/ai/client";
import { can } from "@/lib/auth";
import type { Row } from "@/lib/db";
import { pageContext, type SP } from "@/lib/page";
export const metadata = { title: "Copy" };
const T: Record<string, Tone> = { approved: "good", draft: "none", rejected: "bad", retired: "none" }, P: Record<string, string> = { meta: "Meta", google: "Google", retail: "Retail media", email: "Email", whatsapp: "WhatsApp", website: "Website" };
export default async function Copy({ searchParams }: { searchParams: SP }) {
  const { s, brand, q, sp } = await pageContext(searchParams), d = await q(async (x) => ({ rows: await x("select * from copy_library where brand_id=$1 and deleted_at is null order by updated_at desc limit 1000", [brand.id]), products: await x("select id,title from product_catalog where brand_id=$1 order by title limit 300", [brand.id]), personas: (await x("select name from personas where brand_id=$1 and deleted_at is null order by name", [brand.id])).map((p) => p.name as string) }));
  const on = sp.on ?? "all", rows = d.rows.filter((r) => on === "all" || r.platform === on), edit = can(s, "create"), used = [...new Set(d.rows.map((r) => r.platform as string))];
  return <><PageHead title="Copy" sub="Every headline and text in one place, checked for length, risky claims and claims this brand may not make.">{edit && <RecordButton k="copy" brandId={brand.id} />}</PageHead>
    {edit && <Card title="Write with AI" sub={<>Uses <Link href="/brand" className="link">brand memory</Link>. Results are drafts until someone approves them.</>} className="mb-5"><CopyWriter brandId={brand.id} ai={aiReady()} products={d.products as any} personas={d.personas} /></Card>}
    <Tabs active={on} items={[{ key: "all", label: "All", href: "/copy", count: d.rows.length }, ...used.map((u) => ({ key: u, label: P[u], href: `/copy?on=${u}`, count: d.rows.filter((r) => r.platform === u).length }))]} />
    <Card flush>{rows.length ? <Table<Row> rows={rows} cols={[{ label: "Text", wide: true, render: (r) => <><p className={cx("whitespace-pre-wrap", r.status === "retired" && "text-sub")}>{r.body}</p>{r.problems.map((p: string) => <p key={p} className="mt-1 text-xs text-serious">Check: {p}</p>)}</> }, { label: "Type", render: (r) => <>{r.kind.replaceAll("_", " ")}<div className="text-xs text-sub">{P[r.platform]}</div></> }, { label: "Length", type: "number", render: (r) => [...r.body].length }, { label: "Angle", render: (r) => r.angle ?? "" }, { label: "Status", render: (r) => <Badge tone={T[r.status]}>{r.status}</Badge> }, { label: "", render: (r) => edit && <RecordButton k="copy" brandId={brand.id} row={r} kind="ghost" /> }]} /> : <Empty title="No copy yet">Add your best lines, or let the AI write a first set.</Empty>}</Card>
    <div className="mt-4"><Note tone="none">The checks catch common problems. They do not replace legal review, and the platform makes the final decision on every ad.</Note></div>
  </>;
}
