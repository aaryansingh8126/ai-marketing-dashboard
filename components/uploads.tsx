"use client";
import { useRef, useState } from "react";
import { ImageOff, Upload as UploadIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { ActionButton, api } from "./client";
import { Card, cx, Note } from "./ui";
export interface Item { id: string; kind: "image" | "video"; name: string; bytes: number; by: string; at: string }
const size = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`);

/** Sends files one after another, and names each one that could not be kept. */
export function DropZone({ brandId }: { brandId: string }) {
  const router = useRouter(), input = useRef<HTMLInputElement>(null), [over, setOver] = useState(false), [now, setNow] = useState(""), [done, setDone] = useState(""), [bad, setBad] = useState<string[]>([]);
  const send = async (files: File[]) => {
    if (!files.length || now) return; let ok = 0, same = 0; const fail: string[] = []; setBad([]); setDone("");
    for (const [i, f] of files.entries()) {
      setNow(`Uploading ${i + 1} of ${files.length}: ${f.name}`);
      try {
        if (f.size > 100_000_000) throw new Error("over 100 MB");
        const r = await fetch(`/api/v1/brands/${brandId}/files?name=${encodeURIComponent(f.name)}`, { method: "POST", headers: { "Content-Type": "application/octet-stream" }, body: f }), j = await r.json().catch(() => ({ error: `the upload failed (${r.status})` }));
        if (!r.ok) throw new Error(j.error); if (j.duplicate) same++; else ok++;
      } catch (e) { fail.push(`${f.name}: ${(e as Error).message}`); }
    }
    setNow(""); setBad(fail); setDone([ok && `${ok} file${ok === 1 ? "" : "s"} uploaded.`, same && `${same} already here.`].filter(Boolean).join(" ")); router.refresh();
  };
  return <div className="mb-5 space-y-3"><div onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); void send([...e.dataTransfer.files]); }} className={cx("flex flex-col items-center gap-3 rounded border border-dashed px-4 py-10 text-center", over ? "border-brand bg-brand-soft" : "bg-surface")}>
    <p className="font-medium">Drop images and videos here</p><button className="btn btn-primary" disabled={!!now} onClick={() => input.current?.click()}><UploadIcon size={15} aria-hidden />Choose files</button><p className="text-[13px] text-sub">JPG or PNG up to 30 MB. MP4 or MOV up to 100 MB.</p>
    <input ref={input} type="file" multiple aria-label="Images and videos" className="sr-only" tabIndex={-1} accept="image/jpeg,image/png,video/mp4,video/quicktime" onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ""; void send(f); }} /></div>
    {now && <p role="status" className="text-[13px] text-sub">{now}</p>}{done && <Note tone="good">{done}</Note>}{bad.length > 0 && <Note tone="bad">{bad.map((b) => <span key={b} className="block break-all">{b}</span>)}</Note>}</div>;
}
function Tile({ f, canEdit }: { f: Item; canEdit: boolean }) {
  const [bad, setBad] = useState(false), router = useRouter(), [name, setName] = useState(f.name), [error, setError] = useState(""), src = `/api/v1/files/${f.id}/content`;
  const rename = async () => { const n = name.trim(); if (!n || n === f.name) return setName(f.name); try { setError(""); await api("PATCH", `files/${f.id}`, { name: n }); router.refresh(); } catch (e) { setError((e as Error).message); setName(f.name); } };
  return <li className="flex flex-col overflow-hidden rounded border bg-surface"><div className="relative aspect-square bg-page">{bad ? <span className="absolute inset-0 flex flex-col items-center justify-center gap-1 p-3 text-center text-[13px] text-sub"><ImageOff size={22} aria-hidden />{f.kind === "video" ? "This browser cannot play the video. The file is saved." : "The image cannot be shown"}</span> : f.kind === "image" ? <a href={src} target="_blank" rel="noreferrer" className="absolute inset-0"><img src={src} alt={f.name} loading="lazy" className="h-full w-full object-contain" onError={() => setBad(true)} /></a> : <video src={src} controls preload="metadata" playsInline className="absolute inset-0 h-full w-full object-contain" aria-label={f.name} onError={() => setBad(true)} />}</div>
    <div className="flex flex-1 flex-col gap-1 p-3">{canEdit ? <input aria-label={`Name of ${f.name}`} className="field px-2! py-1! text-[13px]" maxLength={120} value={name} onChange={(e) => setName(e.target.value)} onBlur={rename} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} /> : <p className="truncate font-medium" title={f.name}>{f.name}</p>}{error && <p className="text-xs text-bad">{error}</p>}
      <p className="text-xs text-sub">{size(f.bytes)}, {f.at}{f.by && `, ${f.by}`}</p><div className="mt-auto flex gap-1 pt-1"><a className="btn btn-ghost" href={src} download={f.name}>Download</a>{canEdit && <ActionButton kind="ghost" method="DELETE" path={`files/${f.id}`} title="Delete this file" cta="Delete" confirm="It is removed from Uploads for everyone. A copy already sent to an ad account stays there.">Delete</ActionButton>}</div></div></li>;
}
export const Files = ({ files, canEdit }: { files: Item[]; canEdit: boolean }) => files.length ? <ul className="grid grid-cols-[repeat(auto-fill,minmax(210px,1fr))] gap-4">{files.map((f) => <Tile key={f.id} f={f} canEdit={canEdit} />)}</ul> : <Card><p className="py-6 text-center text-sub">Nothing uploaded for this brand yet.</p></Card>;
