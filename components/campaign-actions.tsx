"use client";
import { useState } from "react";
import { ActionButton, api, Field, Modal, Spin, useApi } from "./client";
import { ChangeDialog } from "./campaign-table";
import { Note } from "./ui";
export function CampaignActions({ c, cur, brandId, canApprove }: { c: { id: string; name: string; platform: string; status: string; budget: number | null }; cur: string; brandId: string; canApprove: boolean }) {
  const [k, setK] = useState<"pause" | "resume" | "set_budget" | null>(null), [ren, setRen] = useState(false), [name, setName] = useState(c.name), { busy, error, run } = useApi(), on = ["ACTIVE", "ENABLED"].includes(c.status);
  return <><button className="btn btn-secondary" onClick={() => setK(on ? "pause" : "resume")}>{on ? "Pause" : "Resume"}</button><button className="btn btn-secondary" disabled={c.budget == null} title={c.budget == null ? "The budget is set on its ad sets. Change it in the ad platform." : undefined} onClick={() => setK("set_budget")}>Change budget</button><button className="btn btn-secondary" onClick={() => setRen(true)}>Rename</button>
    <ChangeDialog kind={k} rows={[c]} cur={cur} brandId={brandId} canApprove={canApprove} onClose={() => setK(null)} />
    <Modal open={ren} onClose={() => setRen(false)} title="Rename campaign"><form className="space-y-3" onSubmit={async (e) => { e.preventDefault(); if (await run(() => api("POST", `brands/${brandId}/changes`, { campaignIds: [c.id], type: "rename", name }))) setRen(false); }}><Field label="New name" hint="Sent for approval first"><input className="field" value={name} onChange={(e) => setName(e.target.value)} required maxLength={200} /></Field>{error && <Note tone="bad">{error}</Note>}<div className="text-right"><button className="btn btn-primary" disabled={busy || name === c.name}><Spin on={busy} />Request rename</button></div></form></Modal></>;
}
export function FunnelStage({ id, value }: { id: string; value: string | null }) { const { run, error } = useApi(); return <span><select aria-label="Funnel stage" className="rounded-lg border bg-surface px-2 py-1 text-[13px]" defaultValue={value ?? ""} onChange={(e) => run(() => api("PATCH", `campaigns/${id}`, { funnel_stage: e.target.value || null }))}><option value="">Not set</option><option value="TOFU">TOFU: new people</option><option value="MOFU">MOFU: interested</option><option value="BOFU">BOFU: ready to buy</option></select>{error && <span className="ml-2 text-xs text-bad">{error}</span>}</span>; }
export { ActionButton };
