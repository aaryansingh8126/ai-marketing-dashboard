"use client";
import { useState } from "react";
import { Pencil, Plus } from "lucide-react";
import { day } from "@/lib/format";
import { RESOURCES, type FieldDef, type Resource, type ResourceKey } from "@/lib/resources";
import { api, Field, Modal, Num, Spin, useApi } from "./client";
import { Badge, cx, Note, type Tone } from "./ui";

export type Lookups = Partial<Record<"users" | "projects" | "milestones" | "tasks" | "competitors" | "campaigns" | "ads", { id: string; name: string }[]>>;
type Row = Record<string, any>;
/** Form built from the record definition, so the fields, the API and the database always agree. */
export function RecordForm({ k, brandId, row, preset, lookups = {}, onDone, only }: { k: ResourceKey; brandId: string; row?: Row; preset?: Row; lookups?: Lookups; onDone: () => void; only?: string[] }) {
  const r = RESOURCES[k] as Resource, { busy, error, run } = useApi(), fields = r.fields.filter((f) => !f.hidden && (!only || only.includes(f.key))), start = { ...preset, ...row };
  const [v, setV] = useState<Row>(() => Object.fromEntries(fields.map((f) => [f.key, start[f.key] ?? (f.type === "bool" ? false : f.type === "number" ? null : "")]))), set = (key: string, x: unknown) => setV((o) => ({ ...o, [key]: x })), [sure, setSure] = useState(false);
  const input = (f: FieldDef) => {
    const p = { className: "field", value: v[f.key] ?? "", required: f.required, onChange: (e: any) => set(f.key, e.target.value) };
    if (f.type === "long") return <textarea rows={3} maxLength={f.max ?? 5000} {...p} />;
    if (f.type === "number") return <Num value={v[f.key]} onChange={(x) => set(f.key, x)} />;
    if (f.type === "select") return <select {...p}>{!(f.required && row) && <option value="">{f.required ? "Choose" : row ? "Not set" : "Choose (optional)"}</option>}{f.options!.map(([a, b]) => <option key={a} value={a}>{b}</option>)}</select>;
    if (f.type === "user" || f.type === "ref") { const l = (lookups[f.type === "user" ? "users" : f.ref!] ?? []).filter((x) => x.id !== row?.id); return <select {...p}><option value="">{l.length ? "Not set" : "Nothing to choose yet"}</option>{l.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>; }
    if (f.type === "bool") return <select className="field" value={v[f.key] ? "1" : ""} onChange={(e) => set(f.key, e.target.value === "1")}><option value="">No</option><option value="1">Yes</option></select>;
    return <input type={f.type === "date" ? "date" : f.type === "url" ? "url" : "text"} maxLength={f.type === "text" ? f.max ?? 500 : undefined} {...p} />;
  };
  const save = async () => {
    const all: Row = {}; for (const f of fields) { const x = v[f.key], blank = x === "" || x == null; if (row) { if ((row[f.key] ?? (f.type === "bool" ? false : "")) === (x ?? "")) continue; if (blank && f.type === "select" && row[f.key] == null) continue; } else if (blank) continue; all[f.key] = blank ? null : x; }
    if (!row) for (const [a, b] of Object.entries(preset ?? {})) if (!(a in all) && b != null && r.fields.some((f) => f.key === a)) all[a] = b;
    if (row && !Object.keys(all).length) return onDone(); if (await run(() => (row ? api("PATCH", `${k}/${row.id}`, all) : api("POST", `brands/${brandId}/${k}`, all)))) onDone();
  };
  return <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save(); }}><div className="grid gap-x-4 gap-y-3 sm:grid-cols-2">{fields.map((f) => <Field key={f.key} label={f.label + (f.required ? "" : "")} hint={f.hint} className={f.type === "long" || f.key === r.title ? "sm:col-span-2" : ""}>{input(f)}</Field>)}</div>
    {error && <Note tone="bad">{error}</Note>}
    <div className="flex items-center justify-between gap-2">{row ? sure ? <span className="flex items-center gap-2 text-[13px]">Remove this {r.one}? <button type="button" className="btn btn-danger" disabled={busy} onClick={async () => { if (await run(() => api("DELETE", `${k}/${row.id}`))) onDone(); }}>Remove</button><button type="button" className="btn btn-ghost" onClick={() => setSure(false)}>Keep</button></span> : <button type="button" className="btn btn-ghost" onClick={() => setSure(true)}>Remove…</button> : <span />}<button className="btn btn-primary" disabled={busy}><Spin on={busy} />{row ? "Save changes" : `Add ${r.one}`}</button></div></form>;
}
/** Opens the form in a dialog. Without `row` it adds a record. */
export function RecordButton({ k, brandId, row, preset, lookups, children, kind = "secondary", title }: { k: ResourceKey; brandId: string; row?: Row; preset?: Row; lookups?: Lookups; children?: React.ReactNode; kind?: "primary" | "secondary" | "ghost" | "text"; title?: string }) {
  const [open, setOpen] = useState(false), r = RESOURCES[k] as Resource;
  return <><button type="button" className={kind === "text" ? "link text-left" : `btn btn-${kind}${row && !children ? " px-1.5!" : ""}`} aria-label={children ? undefined : row ? `Edit ${row[r.title]}` : `Add ${r.one}`} onClick={() => setOpen(true)}>{children ?? (row ? <Pencil size={14} /> : <><Plus size={14} />Add {r.one}</>)}</button>
    <Modal open={open} onClose={() => setOpen(false)} title={title ?? (row ? `Edit ${r.one}` : `Add ${r.one}`)} wide><RecordForm k={k} brandId={brandId} row={row} preset={preset} lookups={lookups} onDone={() => setOpen(false)} /></Modal></>;
}
const PRIO: Record<string, Tone> = { high: "bad", medium: "none", low: "none" };
/** Columns by stage. Cards move by dragging, or with the menu on each card, which also works from the keyboard. */
export function Board({ k, brandId, rows, field, stages, lookups = {}, canEdit, today, foot }: { k: ResourceKey; brandId: string; rows: Row[]; field: string; stages: readonly (readonly [string, string])[]; lookups?: Lookups; canEdit: boolean; today: string; foot?: string[] }) {
  const { busy, error, setError, run } = useApi(), r = RESOURCES[k] as Resource, [edit, setEdit] = useState<Row | null>(null), [over, setOver] = useState(""), [moved, setMoved] = useState<Record<string, string>>({}), name = (l: keyof Lookups, id?: string) => lookups[l]?.find((x) => x.id === id)?.name;
  const at = (x: Row) => moved[x.id] ?? x[field], move = async (id: string, to: string) => { const x = rows.find((y) => y.id === id); setOver(""); if (!x || at(x) === to) return; setMoved((m) => ({ ...m, [id]: to })); const ok = await run(() => api("PATCH", `${k}/${id}`, { [field]: to })); if (!ok) setMoved((m) => { const n = { ...m }; delete n[id]; return n; }); };
  return <>{error && <div className="mb-3 flex items-start gap-2"><div className="flex-1"><Note tone="bad">{error}</Note></div><button className="btn btn-ghost" onClick={() => setError("")}>Dismiss</button></div>}
    <div className="flex gap-3 overflow-x-auto pb-3" aria-busy={busy}>{stages.map(([s, l]) => { const list = rows.filter((x) => at(x) === s); return <section key={s} aria-label={l} className={cx("w-60 shrink-0 border-t-2 pt-2", over === s ? "border-mark bg-warn-soft/50" : "border-rule/70")} onDragOver={(e) => { if (canEdit) { e.preventDefault(); setOver(s); } }} onDragLeave={() => setOver("")} onDrop={(e) => { e.preventDefault(); move(e.dataTransfer.getData("text/plain"), s); }}>
      <h3 className="mb-2 flex justify-between text-[13px] font-semibold">{l}<span className="fig font-cond text-sub">{list.length}</span></h3>
      <ul className="min-h-16 space-y-2">{list.slice(0, 60).map((x) => <li key={x.id} draggable={canEdit} onDragStart={(e) => e.dataTransfer.setData("text/plain", x.id)} className="rounded-xl border bg-surface p-2.5 text-[13px]">
        <button className="block w-full text-left leading-snug font-medium hover:underline" onClick={() => setEdit(x)}>{x[r.title]}</button>
        {foot?.map((f) => x[f] && <p key={f} className="mt-1 line-clamp-2 text-xs text-sub">{f === "project_id" ? name("projects", x[f]) : x[f]}</p>)}
        <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs text-sub">{x.priority === "high" && <Badge tone={PRIO[x.priority]}>High</Badge>}{x.due_on && <span className={cx("fig", x.due_on < today && !["completed", "analysis", "published", "tracking"].includes(at(x)) && "font-medium text-bad")}>{x.due_on < today && !["completed", "analysis", "published", "tracking"].includes(at(x)) ? "Late, " : ""}{day(x.due_on)}</span>}{(x.assignee_id || x.owner_id) && <span>{name("users", x.assignee_id ?? x.owner_id)}</span>}</div>
        {x.depends_on && <p className="mt-1 text-xs text-sub">Waits for: {name("tasks", x.depends_on) ?? "another task"}</p>}
        {canEdit && <select aria-label={`Move ${x[r.title]}`} className="mt-2 w-full rounded-md border bg-page px-1.5 py-1 text-xs" value={at(x)} onChange={(e) => move(x.id, e.target.value)}>{stages.map(([a, b]) => <option key={a} value={a}>{b}</option>)}</select>}
      </li>)}</ul>{list.length > 60 && <p className="mt-2 text-xs text-sub">{list.length - 60} more. Use the filters to narrow the list.</p>}</section>; })}</div>
    <Modal open={!!edit} onClose={() => setEdit(null)} title={canEdit ? `Edit ${r.one}` : r.one} wide>{edit && (canEdit ? <RecordForm k={k} brandId={brandId} row={{ ...edit, [field]: at(edit) }} lookups={lookups} onDone={() => { setMoved((m) => { const n = { ...m }; delete n[edit.id]; return n; }); setEdit(null); }} /> : <dl className="space-y-2">{r.fields.filter((f) => edit[f.key]).map((f) => <div key={f.key}><dt className="text-xs text-sub">{f.label}</dt><dd className="whitespace-pre-wrap">{String(edit[f.key])}</dd></div>)}</dl>)}</Modal></>;
}
export const LINK = (h: string) => /^https?:\/\//i.test(h);
