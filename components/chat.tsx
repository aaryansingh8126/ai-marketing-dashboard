"use client";
import { Fragment, useEffect, useRef, useState } from "react";
import { ArrowUp, Sparkles } from "lucide-react";
import { day } from "@/lib/format";
import { api, Spin } from "./client";
import { cx, Note } from "./ui";
interface M { role: "user" | "assistant"; content: string; sources?: { tool: string; since: string; until: string }[] }
const ASK = ["Why did ROAS change in the last 7 days?", "Which campaigns are wasting money?", "Where are customers dropping off?", "What budget should I set tomorrow?", "Which creatives are winning, and why?", "Is payment or checkout failing?"];
const inline = (t: string) => t.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).map((p, i) => p.startsWith("**") && p.length > 4 ? <b key={i} className="font-semibold">{p.slice(2, -2)}</b> : p.startsWith("`") && p.length > 2 ? <code key={i} className="rounded bg-page px-1">{p.slice(1, -1)}</code> : <Fragment key={i}>{p}</Fragment>);
/** Small Markdown subset rendered as React elements, so model output can never inject HTML. */
export function Markdown({ text }: { text: string }) {
  const out: React.ReactNode[] = [], L = text.split("\n");
  for (let i = 0; i < L.length;) {
    const l = L[i], k = out.length;
    if (!l.trim()) { i++; continue; }
    if (/^#{1,6}\s/.test(l)) { out.push(<h3 key={k} className="pt-1 font-semibold">{inline(l.replace(/^#+\s/, ""))}</h3>); i++; continue; }
    if (/^\s*\|/.test(l) && /^\s*\|[\s:|-]+\|?\s*$/.test(L[i + 1] ?? "")) { const cells = (x: string) => x.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim()), head = cells(l), rows: string[][] = []; i += 2; while (i < L.length && /^\s*\|/.test(L[i])) rows.push(cells(L[i++])); out.push(<div key={k} className="overflow-x-auto"><table className="text-[13px]"><thead><tr>{head.map((h, j) => <th key={j} className="th">{inline(h)}</th>)}</tr></thead><tbody>{rows.map((r, j) => <tr key={j}>{r.map((c, m) => <td key={m} className="td">{inline(c)}</td>)}</tr>)}</tbody></table></div>); continue; }
    const li = /^\s*(?:[-*]|\d+[.)])\s+/; if (li.test(l)) { const num = /^\s*\d/.test(l), items: string[] = []; while (i < L.length && li.test(L[i])) items.push(L[i++].replace(li, "")); const T = num ? "ol" : "ul"; out.push(<T key={k} className={cx("space-y-1 pl-5", num ? "list-decimal" : "list-disc")}>{items.map((x, j) => <li key={j}>{inline(x)}</li>)}</T>); continue; }
    if (/^\s*([-*_])\1{2,}\s*$/.test(l)) { i++; continue; } const p: string[] = []; while (i < L.length && L[i].trim() && !/^#{1,6}\s|^\s*\|/.test(L[i]) && !li.test(L[i])) p.push(L[i++]); if (!p.length) p.push(L[i++]); out.push(<p key={k}>{inline(p.join(" "))}</p>);
  }
  return <div className="space-y-2.5">{out}</div>;
}
export function Chat({ brandId, ai, ask }: { brandId: string; ai: boolean; ask?: string }) {
  const [ms, setMs] = useState<M[]>([]), [t, setT] = useState(ask ?? ""), [busy, setBusy] = useState(false), [error, setError] = useState(""), end = useRef<HTMLDivElement>(null);
  useEffect(() => { if (ms.length) end.current?.scrollIntoView({ behavior: "smooth", block: "end" }); }, [ms, busy]);
  const send = async (q: string) => { if (!q.trim() || busy) return; const next: M[] = [...ms, { role: "user", content: q.trim() }]; setMs(next); setT(""); setError(""); setBusy(true); try { let h = next.map(({ role, content }) => ({ role, content })).slice(-29); if (h[0].role !== "user") h = h.slice(1); const r = await api("POST", `brands/${brandId}/chat`, { messages: h }); setMs([...next, { role: "assistant", content: r.answer, sources: r.sources }]); } catch (e) { setError((e as Error).message); setMs(ms); setT(q); } finally { setBusy(false); } };
  return <div className="mx-auto max-w-3xl">{!ai && <div className="mb-4"><Note tone="warn">The assistant is off because no Anthropic API key is set on the server. Intelligence, Leak Detection and Budget Planner work without it.</Note></div>}
    {!ms.length && <div className="py-6"><p className="mb-3 flex items-center gap-2 font-medium"><Sparkles size={16} className="text-brand" aria-hidden />Try asking</p><div className="grid gap-2 sm:grid-cols-2">{ASK.map((q) => <button key={q} disabled={!ai || busy} onClick={() => send(q)} className="rounded-xl border bg-surface px-4 py-3 text-left hover:border-brand">{q}</button>)}</div></div>}
    <div className="space-y-4 pb-4" aria-live="polite">{ms.map((m, i) => m.role === "user" ? <div key={i} className="flex justify-end"><p className="max-w-[85%] rounded-2xl bg-brand px-4 py-2 whitespace-pre-line text-white">{m.content}</p></div> : <div key={i} className="rounded-2xl border bg-surface px-4 py-3"><Markdown text={m.content} />{!!m.sources?.length && <p className="mt-3 border-t pt-2 text-xs text-sub">Data used: {[...new Set(m.sources.map((s) => `${s.tool.replace(/^get_/, "").replaceAll("_", " ")} (${day(s.since)} to ${day(s.until)})`))].join("; ")}</p>}</div>)}{busy && <p className="flex items-center gap-2 text-sub" role="status"><Spin on />Reading your data…</p>}{error && <Note tone="bad">{error}</Note>}<div ref={end} /></div>
    <form className="sticky bottom-3 flex items-end gap-2 rounded-2xl border bg-surface p-2 shadow-sm" onSubmit={(e) => { e.preventDefault(); send(t); }}><textarea aria-label="Your question" rows={1} className="field max-h-40 min-h-10 resize-none border-0!" placeholder="Ask about campaigns, creatives, profit or budgets" value={t} disabled={!ai} onChange={(e) => setT(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(t); } }} /><button className="btn btn-primary h-10 w-10 rounded-xl! px-0!" disabled={!ai || busy || !t.trim()} aria-label="Send"><ArrowUp size={18} /></button></form><p className="mt-1 text-center text-xs text-sub">AI can be wrong. Check important numbers on the page they come from.</p></div>;
}
