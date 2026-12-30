"use client";
import { useState } from "react";
import { Bar, BarChart, CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { day, fmt, short, type Fmt } from "@/lib/format";
export interface Series { key: string; name: string; color: string }
const dm = (d: string) => new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(d + "T00:00:00Z"));

/** Daily chart with one shared axis, a tooltip, a legend for 2+ series and a table view. */
export function Trend({ title, sub, data, series, type, cur, kind = "line", target, targetLabel }: { title: string; sub?: string; data: Record<string, any>[]; series: Series[]; type: Fmt; cur?: string; kind?: "line" | "bar"; target?: number | null; targetLabel?: string }) {
  const [table, setTable] = useState(false), empty = !data.some((d) => series.some((s) => d[s.key] != null && d[s.key] !== 0));
  const axes = <><CartesianGrid vertical={false} stroke="#e6e8e3" /><XAxis dataKey="date" tickFormatter={dm} tick={{ fontSize: 12, fill: "#59616c" }} tickLine={false} axisLine={{ stroke: "#b9beb6" }} minTickGap={36} /><YAxis width={52} tickFormatter={(v) => short(v, type, cur)} tick={{ fontSize: 12, fill: "#59616c" }} tickLine={false} axisLine={false} domain={[0, "auto"]} />
    <Tooltip cursor={kind === "bar" ? { fill: "#00000008" } : { stroke: "#b9beb6" }} content={({ active, payload, label }) => active && payload?.length ? <div className="rounded-lg border bg-surface px-3 py-2 text-xs shadow-md"><div className="mb-1 text-sub">{day(String(label))}</div>{series.map((s) => <div key={s.key} className="flex items-center gap-2"><i className="h-2 w-2 rounded-full" style={{ background: s.color }} /><span className="text-sub">{s.name}</span><b className="ml-auto pl-3 font-medium tabular-nums">{fmt(payload[0].payload[s.key], type, cur)}</b></div>)}</div> : null} /></>;
  return <section className="min-w-0 rounded-xl border bg-surface px-4 py-3.5">
    <div className="flex items-start justify-between gap-2"><div><h2 className="text-[15px] font-semibold">{title}</h2>{sub && <p className="text-[13px] text-sub">{sub}</p>}</div>{!empty && <button className="btn btn-ghost px-2! py-1! text-xs!" onClick={() => setTable(!table)}>{table ? "Chart" : "Table"}</button>}</div>
    {series.length > 1 && !empty && <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-sub">{series.map((s) => <span key={s.key} className="flex items-center gap-1.5"><i className="h-2 w-2 rounded-full" style={{ background: s.color }} />{s.name}</span>)}</div>}
    {empty ? <p className="grid h-48 place-items-center text-sub">No data for this period.</p> : table ? <div className="mt-2 max-h-52 overflow-auto"><table className="w-full text-[13px]"><thead><tr><th className="th">Date</th>{series.map((s) => <th key={s.key} className="th text-right!">{s.name}</th>)}</tr></thead><tbody>{[...data].reverse().map((d) => <tr key={d.date}><td className="td whitespace-nowrap py-1.5!">{dm(d.date)}</td>{series.map((s) => <td key={s.key} className="td py-1.5! text-right">{fmt(d[s.key], type, cur)}</td>)}</tr>)}</tbody></table></div>
      : <div className="mt-2 h-52"><ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 480, height: 208 }}>
        {kind === "line" ? <LineChart data={data} margin={{ top: 6, right: 8, left: 0, bottom: 0 }}>{axes}{target != null && <ReferenceLine y={target} stroke="#59616c" strokeDasharray="4 4" ifOverflow="extendDomain" label={{ value: targetLabel, position: "insideBottomLeft", fontSize: 12, fill: "#59616c" }} />}{series.map((s) => <Line key={s.key} dataKey={s.key} name={s.name} stroke={s.color} strokeWidth={2} dot={data.length < 3 ? { r: 4, fill: s.color } : false} activeDot={{ r: 4, stroke: "#fff", strokeWidth: 2 }} connectNulls={false} isAnimationActive={false} type="linear" />)}</LineChart>
          : <BarChart data={data} margin={{ top: 6, right: 8, left: 0, bottom: 0 }} barCategoryGap="20%">{axes}{series.map((s, i) => <Bar key={s.key} dataKey={s.key} name={s.name} stackId="a" fill={s.color} stroke="#fff" strokeWidth={series.length > 1 ? 1 : 0} maxBarSize={28} radius={i === series.length - 1 ? [4, 4, 0, 0] : 0} isAnimationActive={false} />)}</BarChart>}
      </ResponsiveContainer></div>}
  </section>;
}
