import Link from "next/link";
import { AlertTriangle, ArrowDown, ArrowUp, CheckCircle2, CircleAlert, CircleDashed, Info, OctagonAlert } from "lucide-react";
import { fmt, NA, STATUS, type Fmt } from "@/lib/format";
export const cx = (...a: (string | false | null | undefined)[]) => a.filter(Boolean).join(" ");
type Kids = { children?: React.ReactNode };

export const PageHead = ({ title, sub, children }: Kids & { title: string; sub?: React.ReactNode }) => <div className="mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-3"><div className="min-w-0"><h1 className="text-2xl leading-tight font-semibold">{title}</h1>{sub && <p className="mt-1 max-w-[68ch] text-sub">{sub}</p>}</div>{children && <div className="no-print flex flex-wrap items-center gap-2">{children}</div>}</div>;
export const Card = ({ title, sub, action, children, className, flush }: Kids & { title?: React.ReactNode; sub?: React.ReactNode; action?: React.ReactNode; className?: string; flush?: boolean }) => (
  <section className={cx("min-w-0 rounded-xl border bg-surface", className)}>
    {(title || action) && <div className="flex flex-wrap items-start justify-between gap-2 px-4 pt-3.5 pb-2.5"><div className="min-w-0"><h2 className="text-[15px] font-semibold">{title}</h2>{sub && <p className="text-[13px] text-sub">{sub}</p>}</div>{action}</div>}
    <div className={flush ? "" : cx("px-4 pb-4", !title && !action && "pt-4")}>{children}</div>
  </section>);
/** Section title on a ruled line, for grouping blocks without another box. */
export const Rule = ({ title, sub, children }: Kids & { title: string; sub?: React.ReactNode }) => <div className="mt-9 mb-3 flex flex-wrap items-end justify-between gap-3 border-t border-rule pt-2.5"><div><h2 className="text-lg leading-snug font-semibold">{title}</h2>{sub && <p className="max-w-[72ch] text-[13px] text-sub">{sub}</p>}</div>{children}</div>;
/** Small line without axes for a table cell. The numbers sit next to it, so it carries shape only. */
export function Spark({ data, label }: { data: (number | null)[]; label: string }) {
  const v = data.filter((x): x is number => x != null); if (v.length < 2) return <span className="text-xs text-sub">Not enough days</span>;
  const lo = Math.min(...v), hi = Math.max(...v), W = 132, H = 28, xy = (y: number, i: number) => [2 + (i / (data.length - 1)) * (W - 6), H - 3 - ((y - lo) / (hi - lo || 1)) * (H - 6)] as const, seg: string[] = []; let pen = false;
  data.forEach((y, i) => { if (y == null) { pen = false; return; } const [a, b] = xy(y, i); seg.push(`${pen ? "L" : "M"}${a.toFixed(1)} ${b.toFixed(1)}`); pen = true; }); const last = data.findLastIndex((x) => x != null), [ex, ey] = xy(data[last]!, last);
  return <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label} className="inline-block"><path d={seg.join("")} fill="none" stroke="#59616c" strokeWidth="1.5" strokeLinejoin="round" /><circle cx={ex} cy={ey} r="2.5" fill="#16191d" /></svg>;
}
/** A row of figures split by hairlines, not separate tiles. */
export const Strip = ({ children, className }: Kids & { className?: string }) => <div className={cx("grid grid-cols-2 gap-px overflow-hidden rounded-xl border bg-line sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 [&>*]:rounded-none! [&>*]:border-0! [&>*]:bg-surface", className)}>{children}</div>;
export const Facts = ({ rows }: { rows: [React.ReactNode, React.ReactNode][] }) => <dl className="text-[13px]">{rows.map(([a, b], i) => <div key={i} className="flex justify-between gap-4 border-b py-1.5 last:border-0"><dt className="text-sub">{a}</dt><dd className="fig text-right font-medium">{b}</dd></div>)}</dl>;

const TONE = { good: "bg-good-soft text-good", warn: "bg-warn-soft text-warn", serious: "bg-serious-soft text-serious", bad: "bg-bad-soft text-bad", info: "bg-brand-soft text-brand", none: "bg-page text-sub border" } as const;
export type Tone = keyof typeof TONE;
export const Badge = ({ tone = "none", children }: Kids & { tone?: Tone }) => <span className={cx("inline-flex items-center gap-1 whitespace-nowrap rounded-md px-1.5 py-0.5 font-cond text-xs font-medium", TONE[tone])}>{typeof children === "string" ? children.replace(/^[a-z]/, (c) => c.toUpperCase()) : children}</span>;
const SEV: Record<string, [Tone, typeof Info, string]> = { critical: ["bad", OctagonAlert, "Critical"], high: ["serious", CircleAlert, "High"], medium: ["warn", AlertTriangle, "Medium"], low: ["none", Info, "Low"], info: ["info", Info, "Info"] };
export const Severity = ({ level }: { level: string }) => { const [t, I, l] = SEV[level] ?? SEV.info; return <Badge tone={t}><I size={12} aria-hidden />{l}</Badge>; };
export const Status = ({ s }: { s: string }) => { const on = ["ACTIVE", "ENABLED"].includes(s), bad = ["WITH_ISSUES", "DISAPPROVED"].includes(s); return <Badge tone={on ? "good" : bad ? "bad" : "none"}>{on ? <CheckCircle2 size={12} aria-hidden /> : bad ? <CircleAlert size={12} aria-hidden /> : <CircleDashed size={12} aria-hidden />}{STATUS[s] ?? s.toLowerCase().replaceAll("_", " ")}</Badge>; };

export function Delta({ now, was, lowerIsBetter, neutral }: { now: number | null; was: number | null; lowerIsBetter?: boolean; neutral?: boolean }) {
  if (now == null || was == null || was === 0) return <span className="text-xs text-sub">No earlier data</span>;
  const c = (now - was) / Math.abs(was), flat = Math.abs(c) < 0.005, good = lowerIsBetter ? c < 0 : c > 0;
  return <span className={cx("inline-flex items-center gap-0.5 text-xs font-medium", flat || neutral ? "text-sub" : good ? "text-good" : "text-bad")}>{!flat && (c > 0 ? <ArrowUp size={12} aria-label="up" /> : <ArrowDown size={12} aria-label="down" />)}{flat ? "No change" : `${Math.abs(c * 100).toFixed(1)}%`}</span>;
}
export const Kpi = ({ label, value, was, type, cur, href, lowerIsBetter, neutral, note }: { label: string; value: number | null; was?: number | null; type: Fmt; cur?: string; href?: string; lowerIsBetter?: boolean; neutral?: boolean; note?: string }) => {
  const body = <><div className="truncate text-[13px] text-sub">{label}</div><div className={cx("font-semibold", value == null ? "text-[14px] leading-8 font-normal! text-sub" : "fig text-[22px] leading-8")}>{fmt(value, type, cur)}</div><div className="mt-0.5 min-h-4 truncate">{note ? <span className="text-xs text-sub">{note}</span> : was !== undefined && <><Delta now={value} was={was} lowerIsBetter={lowerIsBetter} neutral={neutral} />{value != null && was ? <span className="text-xs text-sub"> from {fmt(was, type, cur)}</span> : null}</>}</div></>;
  return href ? <Link href={href} className="block min-w-0 border bg-surface px-4 py-3 transition-colors hover:bg-page!" aria-label={`${label}: see the data behind it`}>{body}</Link> : <div className="min-w-0 border bg-surface px-4 py-3">{body}</div>;
};
export const Empty = ({ title, children, href, cta }: Kids & { title: string; href?: string; cta?: string }) => <div className="px-4 py-10 text-center"><p className="font-medium">{title}</p>{children && <p className="mx-auto mt-1 max-w-md text-sub">{children}</p>}{href && <Link href={href} className="btn btn-primary mt-4">{cta}</Link>}</div>;
export const Note = ({ tone = "info", children }: Kids & { tone?: Tone }) => <div role={tone === "bad" ? "alert" : undefined} className={cx("flex items-start gap-2 rounded-lg px-3 py-2 text-[13px]", TONE[tone])}>{tone === "good" ? <CheckCircle2 size={16} className="mt-0.5 shrink-0" aria-hidden /> : tone === "info" || tone === "none" ? <Info size={16} className="mt-0.5 shrink-0" aria-hidden /> : <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden />}<div className="min-w-0 break-words">{children}</div></div>;

export interface Col<T> { label: string; type?: Fmt; key?: string; render?: (r: T) => React.ReactNode; wide?: boolean }
/** Table with right-aligned numbers. Scrolls sideways inside its card on small screens. */
export function Table<T extends Record<string, any>>({ cols, rows, cur, empty = "Nothing to show for this period." }: { cols: Col<T>[]; rows: T[]; cur?: string; empty?: string }) {
  const num = (c: Col<T>) => !!c.type && c.type !== "text";
  if (!rows.length) return <p className="px-4 py-6 text-center text-sub">{empty}</p>;
  return <div className="overflow-x-auto"><table className="w-full border-collapse text-[13px]"><thead><tr>{cols.map((c) => <th key={c.label} className={cx("th", num(c) && "text-right!")}>{c.label}</th>)}</tr></thead>
    <tbody>{rows.map((r, i) => <tr key={r.id ?? i} className="last:[&>td]:border-0">{cols.map((c) => { const v = c.render ? c.render(r) : fmt(r[c.key!], c.type ?? "text", cur); return <td key={c.label} className={cx("td", num(c) && "whitespace-nowrap text-right", c.wide && "min-w-64", v === NA && "text-sub")}>{v}</td>; })}</tr>)}</tbody></table></div>;
}
/** Horizontal bars for comparing one measure across categories. */
export function Bars({ rows, type, cur, color = "#1d63b8" }: { rows: { label: string; value: number; note?: string; color?: string; href?: string }[]; type: Fmt; cur?: string; color?: string }) {
  const max = Math.max(...rows.map((r) => r.value), 1);
  return <ul className="space-y-2.5">{rows.map((r) => <li key={r.label} title={`${r.label}: ${fmt(r.value, type, cur)}${r.note ? `, ${r.note}` : ""}`}><div className="mb-1 flex justify-between gap-3 text-[13px]"><span className="truncate">{r.label}</span><span className="shrink-0 tabular-nums"><b className="font-medium">{fmt(r.value, type, cur)}</b>{r.note && <span className="text-sub"> {r.note}</span>}</span></div><div className="h-2"><div className="h-2 rounded-r" style={{ width: `${Math.max(0.5, (Math.max(0, r.value) / max) * 100)}%`, background: r.color ?? color }} /></div></li>)}</ul>;
}
export const Tabs = ({ items, active }: { items: { key: string; label: string; href: string; count?: number }[]; active: string }) => <nav className="mb-4 flex gap-1 overflow-x-auto border-b" aria-label="Sections">{items.map((t) => <Link key={t.key} href={t.href} aria-current={t.key === active ? "page" : undefined} className={cx("-mb-px whitespace-nowrap border-b-2 px-3 py-2 text-[13px] font-medium", t.key === active ? "border-mark text-ink" : "border-transparent text-sub hover:text-ink")}>{t.label}{t.count ? <span className="ml-1.5 fig font-cond text-xs text-sub">{t.count}</span> : null}</Link>)}</nav>;
export const DRAFT: Record<string, [Tone, string]> = { draft: ["none", "Draft"], pending_approval: ["warn", "Waiting for approval"], approved: ["info", "Approved"], publishing: ["info", "Publishing"], published: ["good", "Published"], failed: ["bad", "Failed"], rejected: ["none", "Rejected"] };
