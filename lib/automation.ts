import { z } from "zod";
import { audit, withOrg, type Row } from "./db";
import { AppError } from "./errors";
import { resolveRange } from "./metrics/range";
import { campaignRows } from "./metrics/queries";
import { cpa, roas } from "./metrics/formulas";
import { executeAction, requestAction, type Actor } from "./campaigns/actions";
import { isActive, isSales } from "./engines/common";

export const RuleSpec = z.object({
  platform: z.enum(["any", "meta", "google"]).default("any"), days: z.union([z.literal(7), z.literal(14), z.literal(30)]).default(7),
  metric: z.enum(["roas", "cpa", "spend_without_purchase"]), operator: z.enum(["above", "below"]).default("above"), value: z.number().positive(),
  minSpend: z.number().min(0).default(0), minPurchases: z.number().min(0).default(0), action: z.enum(["pause", "decrease_budget", "increase_budget"]), percent: z.number().min(1).max(50).default(10), maxPerDay: z.number().int().min(1).max(20).default(3),
});
export type RuleSpec = z.infer<typeof RuleSpec>;
export function matches(r: Row, s: RuleSpec): string | null {
  if (!isActive(r.status) || r.status === "UNKNOWN" || !isSales(r) || r.purchases == null || (s.platform !== "any" && r.platform !== s.platform)) return null;
  const spend = r.spend ?? 0; if (spend < s.minSpend || spend === 0) return null;
  if (s.metric === "spend_without_purchase") return r.purchases === 0 && spend >= s.value ? `Spent ${Math.round(spend)} in ${s.days} days with no purchase` : null;
  if (r.purchases < s.minPurchases) return null;
  const v = s.metric === "roas" ? roas(r.value, spend) : cpa(spend, r.purchases);
  return v != null && (s.operator === "above" ? v > s.value : v < s.value) ? `${s.metric.toUpperCase()} ${v.toFixed(2)} is ${s.operator} ${s.value} over ${s.days} days` : null;
}
/** Runs approved rules only. Every change still passes the mode, cap and step guardrails, and is written to the audit log. */
export async function runRules(orgId: string, brandId: string, isDemo: boolean) {
  if (isDemo) return 0;
  const actor: Actor = { userId: null, name: "automation", role: "viewer", isDemo }; let done = 0;
  const rules = await withOrg(orgId, (q) => q("select r.* from automation_rules r join brands b on b.id=r.brand_id where r.brand_id=$1 and r.enabled and r.approved_at is not null and b.mode='automation' and b.automation_enabled", [brandId]));
  for (const rule of rules) {
    const s = RuleSpec.parse(rule.spec);
    const { rows, left } = await withOrg(orgId, async (q) => {
      const b = (await q.one("select * from brands where id=$1", [brandId]))!, range = resolveRange({ range: `${s.days}d` }, b.timezone);
      await q("update automation_rules set last_run_at=now() where id=$1", [rule.id]);
      // Never act on stale data.
      const stale = await q("select platform from integrations where brand_id=$1 and platform in ('meta','google') and method='oauth' and (status<>'connected' or last_success_at<now()-interval '12 hours' or last_success_at is null)", [brandId]), skip = new Set(stale.map((x) => x.platform));
      const n = (await q.one("select count(*) n from optimization_actions where rule_id=$1 and created_at>now()-interval '24 hours'", [rule.id]))!.n;
      return { rows: (await campaignRows(q, brandId, range)).filter((c) => !skip.has(c.platform)), left: s.maxPerDay - n };
    });
    let budget = left;
    for (const c of rows) {
      if (budget <= 0) break; const why = matches(c, s); if (!why) continue;
      try {
        const id = await withOrg(orgId, async (q) => {
          if (await q.one("select 1 from optimization_actions where rule_id=$1 and campaign_id=$2 and created_at>now()-interval '24 hours'", [rule.id, c.id])) return null;
          const k = s.action === "increase_budget" ? 1 + s.percent / 100 : 1 - s.percent / 100;
          const x = await requestAction(q, actor, brandId, { campaignId: c.id, type: s.action === "pause" ? "pause" : "set_budget", after: s.action === "pause" ? {} : { daily_budget: Math.round((c.daily_budget ?? 0) * k) }, reason: `Rule "${rule.name}": ${why}`, ruleId: rule.id });
          await q("insert into approvals(org_id,action_id,decision,decided_by,note) values($1,$2,'approved',$3,$4)", [orgId, x.id, rule.approved_by, `Pre-approved rule: ${rule.name}`]);
          await q("update optimization_actions set status='approved' where id=$1", [x.id]); return x.id as string;
        });
        if (id) { budget--; await executeAction(orgId, actor, id); done++; }
      } catch (e) { if (!(e instanceof AppError)) throw e; await withOrg(orgId, (q) => audit(q, { actor: "automation", action: "automation.blocked", type: "automation_rule", id: rule.id, detail: { campaign: c.name, reason: e.message } })); }
    }
  }
  return done;
}
