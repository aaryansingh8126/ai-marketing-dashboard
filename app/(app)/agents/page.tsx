import Link from "next/link";
import { ActionButton } from "@/components/client";
import { Badge, Card, Note, PageHead } from "@/components/ui";
import { AGENTS } from "@/lib/agents";
import { aiReady } from "@/lib/ai/client";
import { can } from "@/lib/auth";
import type { Row } from "@/lib/db";
import { day, time } from "@/lib/format";
import { pageContext, type SP } from "@/lib/page";
export const metadata = { title: "Specialist agents" };
export default async function Agents({ searchParams }: { searchParams: SP }) {
  const { s, brand, q, sp } = await pageContext(searchParams), a = AGENTS.find((x) => x.key === sp.agent) ?? AGENTS[AGENTS.length - 1], d = await q(async (x) => ({ last: await x("select distinct on (agent) agent,status,created_at from agent_runs where brand_id=$1 order by agent,created_at desc", [brand.id]), runs: await x("select * from agent_runs where brand_id=$1 and agent=$2 order by created_at desc limit 5", [brand.id, a.key]) })), r = d.runs[0], ai = aiReady();
  const st = (x?: Row) => (!x ? <span className="text-sub">Not run</span> : x.status === "success" ? <span>{time(x.created_at, brand.timezone)}</span> : x.status === "failed" ? <span className="text-bad">Failed</span> : <span className="text-sub">Evidence only</span>);
  return <><PageHead title="Specialist agents" sub="Sixteen narrow specialists. Each sees only its own evidence, and that evidence is saved with every answer." />
    {!ai && <div className="mb-4"><Note tone="warn">No AI key is set on this server, so agents collect and show their evidence without a written answer. Add ANTHROPIC_API_KEY to turn on the answers.</Note></div>}
    <div className="grid gap-4 lg:grid-cols-[300px_minmax(0,1fr)]"><nav aria-label="Agents" className="h-fit rounded-xl border bg-surface">{AGENTS.map((x) => <Link key={x.key} href={`/agents?agent=${x.key}`} aria-current={x.key === a.key ? "true" : undefined} className={`flex justify-between gap-2 border-b px-4 py-2 text-[13px] last:border-0 hover:bg-page ${x.key === a.key ? "bg-brand-soft font-semibold" : ""}`}><span>{x.name}</span><span className="shrink-0 text-xs font-normal">{st(d.last.find((l) => l.agent === x.key))}</span></Link>)}</nav>
      <div className="space-y-4"><Card title={a.name} sub={`${a.does}.`} action={can(s, "data") && <ActionButton kind="primary" path={`brands/${brand.id}/agents/${a.key}/run?range=30d`}>{a.ai && ai ? "Run agent" : "Collect evidence"}</ActionButton>}><p className="text-[13px]"><b className="font-medium">Never:</b> {a.never.toLowerCase()}. {!a.ai && "This one follows fixed rules and does not use AI. "}<Link className="link" href={a.href}>Open its page</Link></p></Card>
        {r ? <Card title={r.output ? "Answer" : "Evidence collected"} sub={`${day(r.since)} to ${day(r.until)}, run ${time(r.created_at, brand.timezone)}`}>{r.error && <Note tone="bad">{r.error}</Note>}{r.output && <><p className="text-[15px]">{r.output.summary}</p><ol className="mt-4 space-y-4">{r.output.findings.map((f: Row, i: number) => <li key={i} className="border-t pt-3"><p className="font-medium">{f.title} <Badge>{f.confidence} confidence</Badge></p><p className="mt-1 text-[13px] text-sub">{f.evidence}</p><p className="mt-1">{f.recommendation}</p><p className="mt-1 text-[13px] text-sub">Impact: {f.impact}</p></li>)}</ol>{r.output.missing_data.length > 0 && <p className="mt-4 border-t pt-3 text-[13px] text-sub">Missing data: {r.output.missing_data.join("; ")}</p>}</>}
          <details className="mt-4 border-t pt-3" open={!r.output && !r.error}><summary className="text-[13px] font-medium">Evidence it used</summary><div className="mt-2 max-h-[32rem] overflow-auto text-[13px]"><Evidence v={r.evidence} /></div></details></Card> : <Card><p className="text-sub">This agent has not run for {brand.name} yet.</p></Card>}</div></div>
  </>;
}
/** Plain view of saved evidence: tables for lists, pairs for everything else. */
function Evidence({ v, depth = 0 }: { v: any; depth?: number }) {
  const cell = (x: any): string => (x == null ? "Not available" : typeof x === "object" ? (Array.isArray(x) ? x.map(cell).join(", ") : Object.entries(x).map(([k, y]) => `${k}: ${cell(y)}`).join("; ")) : String(x)).slice(0, 260), word = (k: string) => k.replaceAll("_", " ").replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
  if (v == null || typeof v !== "object") return <span>{cell(v)}</span>;
  if (Array.isArray(v)) { if (!v.length) return <p className="text-sub">None</p>; if (typeof v[0] !== "object") return <p>{v.map(cell).join(", ")}</p>; const cols = [...new Set(v.flatMap((r) => Object.keys(r ?? {})))].slice(0, 8); return <table className="mb-2 w-full"><thead><tr>{cols.map((c) => <th key={c} className="th">{word(c)}</th>)}</tr></thead><tbody>{v.slice(0, 40).map((r, i) => <tr key={i}>{cols.map((c) => <td key={c} className="td max-w-72 py-1.5! break-words">{cell(r?.[c])}</td>)}</tr>)}</tbody></table>; }
  return <div className="space-y-2">{Object.entries(v).map(([k, x]) => (x != null && typeof x === "object" && depth < 2 ? <div key={k}><h3 className="mt-3 font-semibold">{word(k)}</h3><Evidence v={x} depth={depth + 1} /></div> : <p key={k}><span className="text-sub">{word(k)}:</span> {cell(x)}</p>))}</div>;
}
