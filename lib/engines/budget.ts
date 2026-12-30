import type { Q, Row } from "../db";
import { cpa, div, roas, roasInterval } from "../metrics/formulas";
import { daysBetween } from "../metrics/range";
import { isActive, isSales, money, x, type Ctx } from "./common";

export type Class = "Scale" | "Maintain" | "Reduce" | "Pause" | "Test" | "Insufficient data";
export interface BudgetRec {
  campaign: Row; classification: Class; budget: number | null; budgetSource: "campaign" | "ad sets" | "none"; dailySpend: number; recommended: number | null; roas: number | null; cpa: number | null; interval: [number, number] | null;
  marginalRoas: number | null; revenueLow: number | null; revenueHigh: number | null; risk: "Low" | "Medium" | "High"; reasons: string[]; watch: string; strategy: string;
}
export interface BudgetInput { row: Row; days: number; targetRoas: number | null; breakEven: number | null; targetCpa: number | null; aov: number | null; maxStepPct: number; adSetBudget: number | null; learning: boolean; daysSinceChange: number | null; recent: Row; before: Row; stockOk: boolean | null; currency: string }

/**
 * Decision rules, from most to least certain. Uses the 80% ROAS range, not the point value, so a lucky week does
 * not trigger scaling and an unlucky one does not trigger a pause. Platform-attributed ROAS is the only campaign-level
 * revenue available; it can overstate incremental sales, which is why steps are small.
 */
export function recommend(i: BudgetInput): BudgetRec {
  const { row: r } = i, spend = r.spend ?? 0, n = r.purchases ?? 0;
  const budget = r.daily_budget ?? i.adSetBudget, dailySpend = spend / i.days, iv = r.value == null ? null : roasInterval(spend, n, r.value, i.aov);
  const v = roas(r.value, spend), c = cpa(spend, n), step = i.maxStepPct / 100;
  const ds = i.recent.spend - i.before.spend, marginal = Math.abs(ds) >= 0.15 * Math.max(1, i.before.spend) && ds > 0 && i.before.spend > 0 ? (i.recent.value - i.before.value) / ds : null;
  const reasons: string[] = []; let k: Class = "Maintain", factor = 1, risk: BudgetRec["risk"] = "Low", strategy = "Keep the current budget.", watch = "CPA and 7-day frequency.";
  const expected = i.targetCpa ? spend / i.targetCpa : 0;
  const enough = n >= 10 || expected >= 3;
  if (!isActive(r.status)) { reasons.push("Campaign is not active."); }
  else if (!isSales(r)) { reasons.push("Not a sales campaign, so it is not judged on ROAS. Review reach and cost per landing page view instead."); }
  else if (!i.targetRoas) { k = "Insufficient data"; reasons.push("Set a target ROAS, or product costs, so profit can be judged."); }
  else if (spend === 0 || r.purchases == null || !iv) { k = "Insufficient data"; reasons.push(spend === 0 ? "No spend in this period." : "Purchases or revenue are not reported for this campaign."); }
  else if (!enough) { k = i.learning || expected < 1 ? "Test" : "Insufficient data"; reasons.push(`${n} purchases on ${money(spend, i.currency)} is too little to judge.`); strategy = "Leave it unchanged until it has 10 purchases or 3x the target CPA in spend."; }
  else if (n === 0) { k = "Pause"; factor = 0; risk = "Low"; reasons.push(`No purchases after spending ${expected.toFixed(1)}x the target CPA.`); strategy = "Check tracking and the landing page, then pause."; }
  else if (i.breakEven && iv[1] < i.breakEven * 0.7) { k = "Pause"; factor = 0; reasons.push(`Even the optimistic ROAS (${x(iv[1])}) is far below the ${x(i.breakEven)} break-even.`); strategy = "Pause, diagnose, and relaunch with new creative."; }
  else if (iv[1] < i.targetRoas || (i.breakEven && v! < i.breakEven && iv[1] < i.targetRoas * 1.15)) { k = "Reduce"; factor = 1 - step; risk = "Medium"; reasons.push(`ROAS ${x(v)} (likely ${x(iv[0])} to ${x(iv[1])}) is below the ${x(i.targetRoas)} target.`); strategy = "Reduce in one step and diagnose creative, audience, landing page and checkout before deciding on a pause."; watch = "Whether CPA improves at lower spend."; }
  else if (iv[0] >= i.targetRoas) {
    const blocks = [
      i.learning && "it is still in the learning phase", i.daysSinceChange != null && i.daysSinceChange < 3 && `its budget changed ${i.daysSinceChange} day(s) ago`,
      i.stockOk === false && "advertised products are low on stock", r.frequency_7d > 4 && `7-day frequency is already ${r.frequency_7d?.toFixed(1)}`,
      marginal != null && marginal < (i.breakEven ?? i.targetRoas) && `the last spend increase returned only ${x(marginal)}`, budget != null && dailySpend < budget * 0.7 && "it does not spend its current budget",
    ].filter(Boolean) as string[];
    reasons.push(`ROAS ${x(v)}; even the cautious estimate (${x(iv[0])}) is above the ${x(i.targetRoas)} target, on ${n} purchases.`);
    if (blocks.length) { reasons.push(`Do not raise yet: ${blocks.join("; ")}.`); strategy = r.frequency_7d > 4 || (marginal != null && marginal < i.targetRoas) ? "Scale horizontally: new angles, personas or regions, not more budget here." : "Fix the blocker, then raise the budget."; }
    else { k = "Scale"; factor = 1 + step; risk = n >= 30 ? "Low" : "Medium"; strategy = `Raise by ${i.maxStepPct}%, then wait 3 days before the next step.`; watch = "Marginal CPA and frequency for 3 days after the change."; }
  } else reasons.push(`ROAS ${x(v)} is close to the ${x(i.targetRoas)} target (likely ${x(iv[0])} to ${x(iv[1])}).`);
  const recommended = budget == null ? null : Math.round(budget * factor);
  const expSpend = budget == null ? null : k === "Pause" ? 0 : dailySpend * factor;
  // Added spend is assumed to return 60-90% of the average, because extra budget reaches weaker audiences.
  const rev = (rate: number, m: number) => (expSpend == null ? null : Math.min(expSpend, dailySpend) * rate + Math.max(0, expSpend - dailySpend) * rate * m);
  return { campaign: r, classification: k, budget, budgetSource: r.daily_budget != null ? "campaign" : i.adSetBudget != null ? "ad sets" : "none", dailySpend, recommended, roas: v, cpa: c, interval: iv, marginalRoas: marginal, revenueLow: iv && rev(iv[0], 0.6), revenueHigh: iv && rev(iv[1], 0.9), risk, reasons, watch, strategy };
}

export async function budgetPlan(q: Q, c: Ctx) {
  const until = c.range.until;
  const weeks = await q(`select entity_id, sum(spend) filter (where date>$2::date-7) s1, sum(purchase_value) filter (where date>$2::date-7) v1, sum(spend) filter (where date<=$2::date-7) s0, sum(purchase_value) filter (where date<=$2::date-7) v0
    from daily_ad_metrics where brand_id=$1 and level='campaign' and date between $2::date-13 and $2::date group by 1`, [c.brand.id, until]);
  const changes = await q(`select entity_id, max(date) d from (select entity_id, date, daily_budget, lag(daily_budget) over (partition by entity_id order by date) p from entity_snapshots where brand_id=$1 and level='campaign') z where p is not null and daily_budget<>p group by 1`, [c.brand.id]);
  // Days of cover across tracked stock; brand-level because ads are not reliably mapped to one product.
  const cover = await q.one(`with s as (select distinct on (variant_id) variant_id, quantity from inventory order by variant_id,date desc), sold as (select i.variant_id, sum(i.quantity)::numeric/$4 perday from order_items i join orders o on o.id=i.order_id where o.brand_id=$1 and o.date between $2 and $3 group by 1)
    select sum(greatest(s.quantity,0)) qty, sum(sold.perday) perday from sold join s using(variant_id) join product_variants v on v.id=sold.variant_id where v.tracked`, [c.brand.id, c.range.since, until, c.range.days]);
  const coverDays = div(cover?.qty, cover?.perday);
  const recs = c.campaigns.filter((r) => isActive(r.status) || r.spend > 0).map((row) => {
    const w = weeks.find((k) => k.entity_id === row.id), sets = c.adSets.filter((s) => s.campaign_id === row.id && isActive(s.status)), ch = changes.find((k) => k.entity_id === row.id);
    const sb = sets.some((s) => s.daily_budget != null) ? sets.reduce((a, s) => a + (s.daily_budget ?? 0), 0) : null;
    return recommend({ row, days: c.range.days, targetRoas: c.targetRoas, breakEven: c.breakEven, targetCpa: c.targetCpa, aov: c.aov, maxStepPct: c.brand.max_budget_change_pct, adSetBudget: sb, learning: sets.some((s) => s.learning_status === "LEARNING"),
      daysSinceChange: ch ? daysBetween(ch.d, until) : null, recent: { spend: w?.s1 ?? 0, value: w?.v1 ?? 0 }, before: { spend: w?.s0 ?? 0, value: w?.v0 ?? 0 }, stockOk: coverDays == null ? null : coverDays >= 7, currency: c.brand.currency });
  });
  const sum = (k: "budget" | "recommended") => recs.filter((r) => isActive(r.campaign.status)).reduce((a, r) => a + (r[k] ?? 0), 0);
  const totals = { current: sum("budget"), recommended: sum("recommended"), cap: c.brand.daily_budget_cap as number | null, coverDays };
  // Never plan above the brand cap: trim increases first.
  if (totals.cap && totals.recommended > totals.cap) {
    let over = totals.recommended - totals.cap;
    for (const r of recs.filter((r) => r.classification === "Scale").sort((a, b) => (a.interval?.[0] ?? 0) - (b.interval?.[0] ?? 0))) {
      const inc = r.recommended! - r.budget!, cut = Math.min(inc, over); if (cut <= 0) continue;
      r.recommended = Math.round(r.recommended! - cut); over -= cut; r.reasons.push(`Increase limited by the ${money(totals.cap, c.brand.currency)} daily cap.`);
    }
    totals.recommended = sum("recommended");
  }
  return { recs, totals };
}

export interface Scenario { key: "conservative" | "balanced" | "aggressive"; name: string; rule: string; budget: number; low: number | null; high: number | null; risk: string }
/**
 * Three ways to use the same verdicts. Cuts are identical in all of them; only the pace of raises differs. Extra spend is assumed to
 * return 60-90% of the average (first raise) and 45-80% (second raise). Sales are the platform's own claims, so totals are ranges to compare, never a forecast.
 */
export function scenarios(recs: BudgetRec[], cap: number | null, stepPct: number): Scenario[] {
  const on = recs.filter((r) => isActive(r.campaign.status) && r.budget != null), step = stepPct / 100;
  const make = (key: Scenario["key"], name: string, rule: string, risk: string, raise: (r: BudgetRec) => number): Scenario => {
    const next = on.map((r) => (r.classification === "Scale" ? raise(r) : r.recommended!)); let over = cap ? next.reduce((a, b) => a + b, 0) - cap : 0;
    on.forEach((r, i) => { if (over > 0 && r.classification === "Scale") { const c = Math.min(over, next[i] - r.budget!); next[i] -= c; over -= c; } });
    let low = 0, high = 0, known = 0; on.forEach((r, i) => { if (!r.interval || !r.budget) return; known++; const ratio = next[i] / r.budget, first = Math.min(Math.max(ratio - 1, 0), step), second = Math.max(0, ratio - 1 - step); low += r.dailySpend * r.interval[0] * (Math.min(1, ratio) + first * 0.6 + second * 0.45); high += r.dailySpend * r.interval[1] * (Math.min(1, ratio) + first * 0.9 + second * 0.8); });
    return { key, name, rule, risk, budget: Math.round(next.reduce((a, b) => a + b, 0)), low: known ? low : null, high: known ? high : null };
  };
  return [make("conservative", "Conservative", "Make the cuts and pauses. Raise nothing.", "Low", (r) => r.budget!), make("balanced", "Balanced", `Make the cuts, and raise the proven campaigns once by up to ${stepPct}%.`, "Medium", (r) => r.recommended!), make("aggressive", "Aggressive", `Make the cuts, raise by ${stepPct}%, wait 3 days, and raise again only if the first raise held.`, "High", (r) => Math.round(r.budget! * (1 + step) ** 2))];
}
