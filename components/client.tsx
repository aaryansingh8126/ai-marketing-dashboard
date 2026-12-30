"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { Loader2, X } from "lucide-react";
import { cx, Note } from "./ui";

export async function api<T = any>(method: string, path: string, body?: unknown): Promise<T> {
  let r: Response;
  try { r = await fetch(`/api/v1/${path}`, { method, headers: body === undefined ? {} : { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) }); }
  catch { throw new Error("No connection. Check your internet and try again."); }
  const j = await r.json().catch(() => ({ error: `The server returned an unexpected answer (${r.status}).` }));
  if (r.status === 401 && !path.startsWith("auth/")) { location.href = "/login"; throw new Error("Your session has ended."); }
  if (!r.ok) throw Object.assign(new Error(j.error ?? "Request failed"), { detail: j.detail }); return j;
}
/** Runs an API call with loading and error state, then refreshes the page's server data. */
export function useApi() {
  const router = useRouter(), [busy, setBusy] = useState(false), [error, setError] = useState(""), [, start] = useTransition();
  const run = async <T,>(fn: () => Promise<T>, o: { refresh?: boolean } = {}) => { setBusy(true); setError(""); try { const v = await fn(); if (o.refresh !== false) start(() => router.refresh()); return v; } catch (e) { setError((e as Error).message); return undefined; } finally { setBusy(false); } };
  return { busy, error, setError, run, router };
}
export const Spin = ({ on }: { on: boolean }) => (on ? <Loader2 size={14} className="animate-spin" aria-label="Working" /> : null);

export function Modal({ open, onClose, title, children, wide }: { open: boolean; onClose: () => void; title: string; children: React.ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = ref.current; if (!d) return; if (open && !d.open) d.showModal(); if (!open && d.open) d.close(); }, [open]);
  return <dialog ref={ref} onClose={onClose} onMouseDown={(e) => { if (e.target === ref.current) onClose(); }} className={cx("max-h-[90dvh] w-[calc(100vw-1.5rem)] overflow-y-auto rounded-xl bg-surface p-0 text-ink shadow-xl", wide ? "max-w-3xl" : "max-w-lg")}>
    {open && <><div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b bg-surface px-4 py-3"><h2 className="min-w-0 truncate font-semibold">{title}</h2><button className="btn btn-ghost px-1.5!" onClick={onClose} aria-label="Close"><X size={18} /></button></div><div className="p-4">{children}</div></>}
  </dialog>;
}
/** Button that calls the API. With `confirm`, it first says exactly what will happen. */
export function ActionButton({ method = "POST", path, body, children, confirm, cta, kind = "secondary", done, title, disabled, go: goTo }: { method?: string; path: string; body?: unknown; children: React.ReactNode; confirm?: React.ReactNode; cta?: string; kind?: "primary" | "secondary" | "danger" | "ghost"; done?: string; title?: string; disabled?: boolean; /** opens this path plus the new record's id */ go?: string }) {
  const { busy, error, setError, run, router } = useApi(), [open, setOpen] = useState(false), [ok, setOk] = useState("");
  const go = async () => { const r = await run(() => api(method, path, method === "DELETE" ? undefined : body ?? {})); if (r !== undefined) { setOpen(false); if (goTo) return router.push(goTo + (r as any).id); if (done) { setOk(done); setTimeout(() => setOk(""), 5000); } } };
  return <span className="inline-flex flex-col items-start gap-1"><button className={`btn btn-${kind}`} disabled={busy || disabled} title={title} onClick={() => { setError(""); confirm ? setOpen(true) : go(); }}><Spin on={busy && !open} />{children}</button>
    {ok && <span role="status" className="text-xs text-good">{ok}</span>}{error && !open && <span role="alert" className="max-w-72 text-xs whitespace-normal text-bad">{error}</span>}
    {confirm && <Modal open={open} onClose={() => setOpen(false)} title={title ?? "Please confirm"}><div className="space-y-3 text-left whitespace-normal"><div>{confirm}</div>{error && <Note tone="bad">{error}</Note>}<div className="flex justify-end gap-2"><button className="btn btn-secondary" onClick={() => setOpen(false)}>Cancel</button><button className={`btn btn-${kind === "danger" ? "danger" : "primary"}`} disabled={busy} onClick={go}><Spin on={busy} />{cta ?? children}</button></div></div></Modal>}</span>;
}
export const Field = ({ label, hint, children, className }: { label: string; hint?: React.ReactNode; children: React.ReactNode; className?: string }) => <label className={cx("block", className)}><span className="label">{label}</span>{children}{hint && <span className="hint block">{hint}</span>}</label>;
/** Text box for optional numbers: empty means "not set" (null), never 0. */
export function Num({ value, onChange, ...p }: { value: number | null; onChange: (v: number | null) => void } & Omit<React.InputHTMLAttributes<HTMLInputElement>, "value" | "onChange">) {
  const [t, setT] = useState(value == null ? "" : String(value));
  useEffect(() => { setT((c) => (Number(c) === value && c !== "" ? c : value == null ? "" : String(value))); }, [value]);
  return <input {...p} className={cx("field", p.className)} inputMode="decimal" value={t} onChange={(e) => { const s = e.target.value.replace(/,/g, ""); if (!/^\d*\.?\d*$/.test(s)) return; setT(s); onChange(s === "" || s === "." ? null : Number(s)); }} />;
}
