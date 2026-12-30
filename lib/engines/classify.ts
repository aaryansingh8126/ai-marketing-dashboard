import type { BudgetRec } from "./budget";
import type { Finding } from "./common";
/** The labels a marketer uses, derived from the statistical budget verdict so the two can never disagree. */
export type Label = "Winner" | "Scaling opportunity" | "Stable" | "Underperforming" | "Needs investigation" | "Testing" | "Insufficient data" | "Not a sales campaign" | "Not active";
export const LABEL_TONE: Record<Label, "good" | "info" | "none" | "bad" | "warn"> = { Winner: "good", "Scaling opportunity": "good", Stable: "info", Underperforming: "bad", "Needs investigation": "warn", Testing: "none", "Insufficient data": "none", "Not a sales campaign": "none", "Not active": "none" };
export function label(r: BudgetRec, sales: boolean, active: boolean): Label {
  if (!active) return "Not active"; if (!sales) return "Not a sales campaign";
  if (r.classification === "Scale") return "Scaling opportunity"; if (r.classification === "Pause" || r.classification === "Reduce") return "Underperforming";
  if (r.classification === "Test") return "Testing"; if (r.classification === "Insufficient data") return "Insufficient data";
  if (r.reasons.some((x) => x.startsWith("Do not raise yet"))) return "Winner"; // above target, but something blocks more budget
  return r.marginalRoas != null && r.roas != null && r.marginalRoas < r.roas * 0.5 ? "Needs investigation" : "Stable";
}
/** Money spent above what the target would have cost. The part that could be saved, not the whole spend. */
export const waste = (r: BudgetRec, targetRoas: number | null) => { const s = r.campaign.spend ?? 0, v = r.campaign.value; return r.classification === "Pause" || r.classification === "Reduce" ? Math.max(0, targetRoas && v != null ? s - v / targetRoas : s) : 0; };

/** 0-100: severity 35, money 30, confidence 20, urgency 15. Money is judged against the period's ad spend, so the score works for a small and a large account. */
export function priority(f: Finding, spend: number | null): number {
  const sev = { critical: 1, high: 0.75, medium: 0.45, low: 0.2 }[f.severity], conf = { high: 1, medium: 0.65, low: 0.35 }[f.confidence];
  const cash = f.moneyAtRisk == null ? 0.25 : Math.min(1, spend ? f.moneyAtRisk / (spend * 0.1) : 0.5);
  const urgent = f.area === "tracking" || f.area === "checkout" ? 1 : f.severity === "critical" ? 0.9 : 0.4;
  return Math.round(sev * 35 + cash * 30 + conf * 20 + urgent * 15);
}
