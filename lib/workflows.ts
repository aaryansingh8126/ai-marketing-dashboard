import { z } from "zod";
import { audit, withOrg, type Q, type Row } from "./db";
import { requestAction, type Actor } from "./campaigns/actions";
import { checkoutInsight } from "./engines/checkout";
import { isActive, isSales, loadContext, money, pct, x, type Ctx } from "./engines/common";
import { fatigued } from "./engines/creative";
import { saveFullAudit } from "./engines/full-audit";
import { inventory } from "./engines/store";
import { addDays, resolveRange, todayIn } from "./metrics/range";
import { notifyAlerts } from "./notify";

/** IF something is true THEN do these things. Workflows never change an ad account: the strongest action files a request that still needs approval. */
export const TRIGGERS = {
  roas_below: { label: "Blended ROAS falls below a value", param: { key: "value", label: "ROAS below", unit: "x", preset: 2 } },
  spend_no_sale: { label: "A campaign spends with no purchase", param: { key: "value", label: "Spend in 7 days above", unit: "money", preset: 2000 } },
  creative_fatigue: { label: "An ad is wearing out", param: null },
  checkout_drop: { label: "Checkout or payments get worse", param: null },
  tracking_failure: { label: "Data stops arriving", param: null },
  inventory_risk: { label: "An advertised product runs low", param: { key: "value", label: "Days of stock below", unit: "days", preset: 7 } },
  always: { label: "On schedule, every time", param: null },
} as const;
export const ACTIONS = { alert: "Show an alert", task: "Create a task", notify: "Send to email and Slack", request_pause: "Request a pause (needs approval)", audit: "Run a full marketing audit" } as const;
export type TriggerKind = keyof typeof TRIGGERS; export type ActionKind = keyof typeof ACTIONS;
export const Workflow = z.object({ name: z.string().trim().min(1).max(200), trigger_kind: z.enum(Object.keys(TRIGGERS) as [TriggerKind]), value: z.number().positive().max(1e9).nullable().default(null), actions: z.array(z.enum(Object.keys(ACTIONS) as [ActionKind])).min(1).max(5), schedule: z.enum(["hourly", "daily", "manual"]).default("hourly") })
  .refine((w) => !TRIGGERS[w.trigger_kind].param || w.value != null, "Enter the value for this trigger")
  .refine((w) => !w.actions.includes("request_pause") || w.trigger_kind === "spend_no_sale", "A pause can only be requested when a campaign spends with no purchase")
  .refine((w) => !w.actions.includes("audit") || w.schedule !== "hourly", "Run the full audit daily or by hand, not every hour");

interface Hit { evidence: string; href: string; campaigns?: Row[] }
export async function evaluate(q: Q, brand: Row, kind: TriggerKind, v: number | null, ctx?: Ctx): Promise<Hit | null> {
  const r = resolveRange({ range: "7d" }, brand.timezone), cur = brand.currency;
  if (kind === "always") return { evidence: "Scheduled run", href: "/overview" };
  if (kind === "checkout_drop") { const c = await checkoutInsight(q, brand.id, r); return c.worse ? { evidence: `Online payment success fell from ${pct(c.prev.success)} to ${pct(c.now.success)} in 7 days.`, href: "/checkout?range=7d" } : c.slower ? { evidence: `Checkout completion fell from ${pct(c.prev.completion)} to ${pct(c.now.completion)} in 7 days.`, href: "/checkout?range=7d" } : null; }
  if (kind === "inventory_risk") { const l = (await inventory(q, brand.id, r.until)).filter((s) => s.adSpend > 0 && s.stock != null && (s.stock === 0 || (s.cover != null && s.cover < v!))); return l.length ? { evidence: l.slice(0, 5).map((s) => `${s.title}: ${s.stock} left, ${money(s.adSpend, cur)} of ads in 7 days`).join("; "), href: "/inventory" } : null; }
  if (kind === "tracking_failure") { const l = (await q("select platform,status,method,data_through::text d,last_error from integrations where brand_id=$1 and status not in ('disconnected','pending','select_account')", [brand.id])).filter((i) => ["error", "reauth_required"].includes(i.status) || (i.method === "oauth" && (!i.d || i.d < addDays(todayIn(brand.timezone), -2)))); return l.length ? { evidence: l.map((i) => `${i.platform}: ${i.last_error ?? `data ends ${i.d ?? "never started"}`}`).join("; "), href: "/health" } : null; }
  const c = ctx ?? (await loadContext(q, brand, r));
  if (kind === "roas_below") return c.kpi.blendedRoas != null && c.kpi.blendedRoas < v! ? { evidence: `Blended ROAS was ${x(c.kpi.blendedRoas)} over 7 days, below ${x(v)}.`, href: "/performance?range=7d" } : null;
  if (kind === "creative_fatigue") { const f = await fatigued(q, brand, r.until); return f.length ? { evidence: `${f.length} ad(s) are losing clicks: ${f.slice(0, 4).map((a: Row) => a.name).join(", ")}.`, href: "/creatives?view=rankings" } : null; }
  const l = c.campaigns.filter((k) => isActive(k.status) && isSales(k) && k.purchases === 0 && k.spend >= v!);
  return l.length ? { evidence: l.map((k) => `${k.name}: ${money(k.spend, cur)}, 0 purchases`).join("; "), href: "/campaigns?range=7d", campaigns: l } : null;
}
export async function runWorkflow(orgId: string, brand: Row, w: Row, o: { manual?: boolean; userId?: string | null; isDemo: boolean }) {
  try {
    const out = await withOrg(orgId, async (q) => {
      const hit = await evaluate(q, brand, w.trigger_kind, w.params.value ?? null), key = `workflow:${w.id}`, result: { action: string; text: string }[] = [], fresh: Row[] = [];
      // The same condition is acted on once a day, so an hourly check cannot flood the team.
      const recent = !o.manual && w.schedule === "hourly" && (await q.one("select 1 from workflow_runs where workflow_id=$1 and matched and result<>'[]'::jsonb and created_at>now()-interval '24 hours'", [w.id]));
      if (!hit) await q("update alerts set status='resolved',resolved_at=now() where brand_id=$1 and key=$2 and status='open'", [brand.id, key]);
      if (hit && !recent) for (const a of w.actions as ActionKind[]) {
        if (a === "alert") { const r = (await q.one(`insert into alerts(org_id,brand_id,key,level,title,evidence,action) values($1,$2,$3,'high',$4,$5,$6) on conflict (brand_id,key) where status='open' do update set evidence=excluded.evidence,last_seen_at=now() returning *`, [orgId, brand.id, key, w.name, hit.evidence, "Open the linked data and decide."]))!; fresh.push(r); result.push({ action: a, text: "Alert opened" }); }
        else if (a === "task") { if (await q.one("select 1 from tasks where brand_id=$1 and source=$2 and status not in ('completed') and deleted_at is null", [brand.id, key])) result.push({ action: a, text: "A task for this is already open" }); else { await q("insert into tasks(org_id,brand_id,title,priority,source,evidence,evidence_url,due_on) values($1,$2,$3,'high',$4,$5,$6,$7)", [orgId, brand.id, w.name, key, hit.evidence, hit.href, addDays(todayIn(brand.timezone), 1)]); result.push({ action: a, text: "Task created" }); } }
        else if (a === "audit") { const r = await saveFullAudit(q, brand, o.userId ?? null, "30d"); result.push({ action: a, text: `Audit saved: /audits/${r.id}` }); }
        else if (a === "request_pause") for (const c of hit.campaigns ?? []) { await q("savepoint s"); try { await requestAction(q, { userId: null, name: `workflow: ${w.name}`, role: "viewer", isDemo: o.isDemo } as Actor, brand.id, { campaignId: c.id, type: "pause", after: {}, reason: hit.evidence.slice(0, 900) }); await q("release savepoint s"); result.push({ action: a, text: `${c.name}: waiting for approval` }); } catch (e) { await q("rollback to savepoint s"); result.push({ action: a, text: `${c.name}: ${(e as Error).message}` }); } }
      }
      await q("insert into workflow_runs(org_id,brand_id,workflow_id,matched,evidence,result) values($1,$2,$3,$4,$5,$6)", [orgId, brand.id, w.id, !!hit, hit?.evidence ?? null, JSON.stringify(result)]); await q("update workflows set last_run_at=now() where id=$1", [w.id]);
      if (hit && !recent) await audit(q, { userId: o.userId ?? null, actor: o.userId ? "user" : "workflow", action: "workflow.ran", type: "workflow", id: w.id, detail: { name: w.name, evidence: hit.evidence, result } });
      return { matched: !!hit, evidence: hit?.evidence ?? null, result, notify: !!hit && !recent && (w.actions as string[]).includes("notify"), skipped: !!recent };
    });
    if (out.notify && !o.isDemo) await notifyAlerts(orgId, brand.name, [{ level: "high", title: w.name, evidence: out.evidence, action: "Open Growth OS to see the data." }]);
    return out;
  } catch (e) { await withOrg(orgId, (q) => q("insert into workflow_runs(org_id,brand_id,workflow_id,matched,error) values($1,$2,$3,false,$4)", [orgId, brand.id, w.id, (e as Error).message.slice(0, 500)])); if (o.manual) throw e; return { matched: false, error: (e as Error).message }; }
}
export async function runWorkflows(orgId: string, brand: Row, schedule: "hourly" | "daily", isDemo: boolean) {
  const list = await withOrg(orgId, (q) => q("select * from workflows where brand_id=$1 and enabled and schedule=$2 and deleted_at is null", [brand.id, schedule])); for (const w of list) await runWorkflow(orgId, brand, w, { isDemo }); return list.length;
}
