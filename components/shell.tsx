"use client";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { Menu, Search, X } from "lucide-react";
import { locate, NAV } from "@/lib/nav";
import { PRESETS } from "@/lib/metrics/range";
import { api, Modal } from "./client";
import { cx } from "./ui";

export const Mark = ({ size = 22 }: { size?: number }) => <svg width={size} height={size} viewBox="0 0 22 22" aria-hidden><rect width="22" height="22" rx="3" fill="#1b2a41" /><path d="M5 15.5h3.2V11H5zM9.4 15.5h3.2V8H9.4z" fill="#fff" /><path d="M13.8 15.5H17v-10h-3.2z" fill="#e8a317" /></svg>;

function Jump({ open, onClose, suffix }: { open: boolean; onClose: () => void; suffix: string }) {
  const [t, setT] = useState(""), [at, setAt] = useState(0), router = useRouter(), box = useRef<HTMLInputElement>(null);
  useEffect(() => { if (open) { setT(""); setAt(0); setTimeout(() => box.current?.focus(), 0); } }, [open]);
  const hits = useMemo(() => { const w = t.toLowerCase().split(/\s+/).filter(Boolean); return NAV.flatMap((s) => s.items.map((i) => ({ ...i, section: s.label }))).filter((i) => w.every((x) => `${i.label} ${i.section} ${i.words ?? ""}`.toLowerCase().includes(x))); }, [t]);
  const go = (i: (typeof hits)[number]) => { onClose(); router.push(i.href + (i.dated ? suffix : "")); };
  return <Modal open={open} onClose={onClose} title="Jump to a page"><input ref={box} className="field" placeholder="Type a page or topic" aria-label="Search pages" value={t} onChange={(e) => { setT(e.target.value); setAt(0); }} onKeyDown={(e) => { if (e.key === "ArrowDown") { e.preventDefault(); setAt(Math.min(hits.length - 1, at + 1)); } else if (e.key === "ArrowUp") { e.preventDefault(); setAt(Math.max(0, at - 1)); } else if (e.key === "Enter" && hits[at]) go(hits[at]); }} />
    <ul className="mt-3 max-h-80 overflow-y-auto border-t">{hits.map((i, n) => <li key={i.href}><button className={cx("flex w-full justify-between gap-3 border-b px-2 py-2 text-left", n === at && "bg-brand-soft")} onMouseEnter={() => setAt(n)} onClick={() => go(i)}><span className="font-medium">{i.label}</span><span className="text-[13px] text-sub">{i.section}</span></button></li>)}{!hits.length && <li className="py-6 text-center text-sub">No page matches “{t}”.</li>}</ul></Modal>;
}

export function Shell({ children, brands, brandId, user, alerts, approvals, isDemo }: { children: React.ReactNode; brands: { id: string; name: string }[]; brandId: string; user: { name: string; org: string; role: string }; alerts: number; approvals: number; isDemo: boolean }) {
  const path = usePathname(), sp = useSearchParams(), router = useRouter(), here = locate(path), [open, setOpen] = useState(false), [jump, setJump] = useState(false), [custom, setCustom] = useState(false), [from, setFrom] = useState(sp.get("from") ?? ""), [to, setTo] = useState(sp.get("to") ?? "");
  useEffect(() => setOpen(false), [path]);
  useEffect(() => { const k = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setJump(true); } }; addEventListener("keydown", k); return () => removeEventListener("keydown", k); }, []);
  const keep = new URLSearchParams(); for (const k of ["range", "from", "to"]) if (sp.get(k)) keep.set(k, sp.get(k)!); const suffix = keep.size ? `?${keep}` : "", count: Record<string, number> = { "/approvals": approvals, "/alerts": alerts };
  const setRange = (r: string, f?: string, t?: string) => { const p = new URLSearchParams(sp); for (const k of ["range", "from", "to"]) p.delete(k); if (r !== "30d") p.set("range", r); if (f && t) { p.set("from", f); p.set("to", t); } router.push(`${path}${p.size ? `?${p}` : ""}`); };
  const nav = <nav className="flex-1 overflow-y-auto pb-4" aria-label="Main">{NAV.map((s) => { const on = here?.section.key === s.key, first = s.items[0], n = s.items.reduce((a, i) => a + (count[i.href] ?? 0), 0); return <div key={s.key} className="relative">{on && <i className="absolute inset-y-1 left-0 w-[3px] bg-mark" aria-hidden />}
    <Link href={first.href + (first.dated ? suffix : "")} aria-current={on && s.items.length === 1 ? "page" : undefined} className={cx("flex items-center justify-between px-5 py-2 text-[14px] hover:text-ink lg:py-1.5", on ? "font-semibold text-ink" : "text-sub")}>{s.label}{!on && n > 0 && <span className="fig font-cond text-xs font-semibold text-bad" aria-label={`${n} open`}>{n}</span>}</Link>
    {on && s.items.length > 1 && <ul className="mb-2">{s.items.map((i) => { const cur = here?.item.href === i.href; return <li key={i.href}><Link href={i.href + (i.dated ? suffix : "")} aria-current={cur ? "page" : undefined} className={cx("flex justify-between py-1.5 pr-5 pl-8 text-[13px] hover:text-ink lg:py-1", cur ? "font-medium text-ink underline decoration-mark decoration-2 underline-offset-4" : "text-sub")}>{i.label}{count[i.href] > 0 && <span className="fig font-cond font-semibold text-bad">{count[i.href]}</span>}</Link></li>; })}</ul>}</div>; })}</nav>;
  const foot = <div className="border-t px-5 py-3 text-[13px]"><div className="truncate font-medium">{user.name}</div><div className="truncate text-xs text-sub">{user.role}, {user.org}</div><button className="mt-1 text-xs text-sub underline underline-offset-2 hover:text-ink" onClick={async () => { await api("POST", "auth/logout", {}).catch(() => {}); location.href = "/login"; }}>Sign out</button></div>;
  const logo = <Link href="/overview" className="flex items-center gap-2.5 px-5 py-4 text-[15px] font-semibold"><Mark />Growth OS</Link>;
  const dated = !!here?.item.dated && !/^\/campaigns\/(new|drafts)/.test(path) || path.startsWith("/data/"), flag = (href: string, label: string, n: number) => <Link href={href} className={cx("hidden whitespace-nowrap px-2 py-1.5 text-[13px] hover:underline md:block", n ? "font-medium" : "text-sub")}>{label}{n > 0 && <span className="fig ml-1 rounded-sm bg-bad px-1 font-cond text-xs font-semibold text-white">{n > 99 ? "99+" : n}</span>}</Link>;
  return <div className="print-pad min-h-dvh lg:pl-52">
    <aside className="fixed inset-y-0 left-0 z-30 hidden w-52 flex-col border-r bg-page lg:flex">{logo}{nav}{foot}</aside>
    {open && <div className="fixed inset-0 z-40 lg:hidden"><button className="absolute inset-0 bg-ink/45" aria-label="Close menu" onClick={() => setOpen(false)} /><aside className="relative flex h-full w-64 flex-col bg-page"><div className="flex items-center justify-between pr-2">{logo}<button className="btn btn-ghost px-2!" aria-label="Close menu" onClick={() => setOpen(false)}><X size={18} /></button></div>{nav}{foot}</aside></div>}
    <header className="sticky top-0 z-20 border-b bg-surface">
      {isDemo && <div className="bg-ink px-4 py-1 text-center text-[13px] text-white"><b className="font-semibold text-mark">Demo workspace.</b> Every number is sample data and nothing is sent to an ad platform.</div>}
      <div className="flex items-center gap-1.5 px-3 py-2 sm:px-6"><button className="btn btn-ghost px-2! lg:hidden" aria-label="Open menu" onClick={() => setOpen(true)}><Menu size={20} /></button>
        <select aria-label="Brand" className="min-w-0 max-w-52 flex-1 truncate border-0 bg-transparent py-1.5 text-[14px] font-semibold sm:flex-none" value={brandId} onChange={(e) => { if (e.target.value === "new") return router.push("/onboarding?new=1"); document.cookie = `amcc_brand=${e.target.value}; path=/; max-age=31536000; samesite=lax`; location.href = path.split("/").length > 2 ? "/overview" : path + suffix; }}>{brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}<option value="new">Add a brand…</option></select>
        <div className="ml-auto flex items-center gap-1">{flag("/approvals", "Approvals", approvals)}{flag("/alerts", "Alerts", alerts)}
          <button className="btn btn-ghost px-2!" onClick={() => setJump(true)} aria-label="Jump to a page"><Search size={16} /><span className="hidden xl:inline">Jump to</span><kbd className="hidden rounded-sm border px-1 font-cond text-xs xl:inline">Ctrl K</kbd></button>
          {dated && <select aria-label="Date range" className="max-w-40 rounded-md border border-[#c3c8c0] bg-surface py-1.5 pr-1 pl-2 text-[13px]" value={sp.get("range") ?? "30d"} onChange={(e) => (e.target.value === "custom" ? setCustom(true) : setRange(e.target.value))}>{PRESETS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}<option value="custom">{sp.get("range") === "custom" ? `${sp.get("from")} to ${sp.get("to")}` : "Custom dates…"}</option></select>}
          {dated && sp.get("range") === "custom" && <button className="btn btn-ghost px-2!" onClick={() => setCustom(true)}>Edit</button>}</div></div>
    </header>
    <main className="mx-auto max-w-[1320px] px-3 py-6 sm:px-6">{children}</main>
    <Jump open={jump} onClose={() => setJump(false)} suffix={suffix} />
    <Modal open={custom} onClose={() => setCustom(false)} title="Custom dates"><form className="space-y-4" onSubmit={(e) => { e.preventDefault(); setRange("custom", from, to); setCustom(false); }}><div className="grid grid-cols-2 gap-3"><label><span className="label">From</span><input type="date" required className="field" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} /></label><label><span className="label">To</span><input type="date" required className="field" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} /></label></div><p className="hint">Compared with the same number of days just before.</p><div className="text-right"><button className="btn btn-primary">Show these dates</button></div></form></Modal>
  </div>;
}
