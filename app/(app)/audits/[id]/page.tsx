import Link from "next/link";
import { notFound } from "next/navigation";
import { AddTask, PrintButton } from "@/components/actions";
import { Badge, Card, Delta, PageHead, Rule } from "@/components/ui";
import { can } from "@/lib/auth";
import type { Row } from "@/lib/db";
import { taskFrom, type Action } from "@/lib/engines/today";
import { day, fmt, time, type Fmt } from "@/lib/format";
import { pageContext, type SP } from "@/lib/page";
export const metadata = { title: "Audit report" };
const ST = { done: ["good", "OK"], attention: ["serious", "Needs attention"], unavailable: ["none", "Could not check"] } as const;
export default async function Audit({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SP }) {
  const id = (await params).id; if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { s, brand, q } = await pageContext(searchParams), a = await q((x) => x.one("select * from audit_runs where id=$1 and brand_id=$2", [id, brand.id])); if (!a) notFound(); const h = a.headline as Row, cur = brand.currency, work = can(s, "work");
  return <><Link href="/audits" className="no-print mb-2 inline-block text-[13px] text-sub hover:text-ink">← Audit reports</Link>
    <PageHead title={`Marketing audit: ${brand.name}`} sub={`${day(a.since)} to ${day(a.until)}, written ${time(a.created_at, brand.timezone)}. Figures are as they were at that moment.`}><PrintButton /></PageHead>
    <section className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border bg-line md:grid-cols-3 xl:grid-cols-6">{([["Revenue", "revenue", "money"], ["Ad spend", "spend", "money"], ["Blended ROAS", "roas", "x"], ["Orders", "orders", "number"], ["Cost per new customer", "cac", "money"], ["Profit after marketing", "profit", "money"]] as [string, string, Fmt][]).map(([l, k, t]) => <div key={k} className="bg-surface px-4 py-3"><p className="text-[13px] text-sub">{l}</p><p className={h[k] == null ? "leading-8 text-sub" : "fig text-[20px] leading-8 font-semibold"}>{fmt(h[k], t, cur)}</p><Delta now={h[k]} was={h.prev[k]} lowerIsBetter={k === "cac"} neutral={k === "spend"} /></div>)}</section>
    <div className="mt-4 grid gap-4 md:grid-cols-2"><Card title="Biggest leak">{h.leak ? <><p className="font-medium">{h.leak.title}</p><p className="mt-1 text-[13px]">{h.leak.evidence}</p></> : <p className="text-sub">None with enough data behind it.</p>}</Card><Card title="Biggest opportunity">{h.opportunity ? <><p className="font-medium">{h.opportunity.title}</p><p className="mt-1 text-[13px]">{h.opportunity.why}</p></> : <p className="text-sub">No clear one yet.</p>}</Card></div>
    <Rule title="Twelve checks" /><ol className="rounded-xl border bg-surface">{a.steps.map((x: Row) => <li key={x.n} className="grid gap-x-4 gap-y-1 border-b px-4 py-3 last:border-0 sm:grid-cols-[1.5rem_minmax(0,1fr)_9rem]"><span className="fig font-cond text-[15px] font-semibold text-sub">{x.n}</span><div className="min-w-0"><Link href={x.href} className="link">{x.name}</Link><p className="mt-0.5">{x.result}</p>{x.facts.length > 0 && <p className="mt-1 text-[13px] text-sub">{x.facts.map(([l, v]: string[]) => `${l}: ${v}`).join(" · ")}</p>}</div><span className="sm:text-right"><Badge tone={ST[x.status as keyof typeof ST][0]}>{ST[x.status as keyof typeof ST][1]}</Badge></span></li>)}</ol>
    <Rule title="Recommendations, most important first" sub="Nothing is sent to an ad platform without approval." />{a.actions.length ? <ol className="rounded-xl border bg-surface">{a.actions.map((x: Action, i: number) => <li key={x.key} className="flex flex-wrap items-start gap-x-4 gap-y-2 border-b px-4 py-3 last:border-0"><span className="fig w-5 font-cond text-[15px] font-semibold text-sub">{i + 1}</span><div className="min-w-0 flex-1 basis-64"><p className="font-medium">{x.title}</p><p className="text-[13px] text-sub">{x.why}</p></div><span className="no-print flex gap-2"><Link href={x.href} className="btn btn-secondary">{x.cta}</Link>{work && <AddTask brandId={brand.id} task={taskFrom(x)} />}</span></li>)}</ol> : <p className="text-sub">No recommendation was backed by enough data.</p>}
  </>;
}
