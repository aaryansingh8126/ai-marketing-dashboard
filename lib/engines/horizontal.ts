import type { Q, Row } from "../db";
import { roas } from "../metrics/formulas";
import { money, pct, x, type Ctx } from "./common";
import { patterns } from "./creative";

/** Evidence-based places to expand, instead of duplicating campaigns. */
export async function horizontal(q: Q, c: Ctx): Promise<Row[]> {
  const out: Row[] = [], cur = c.brand.currency, t = c.targetRoas;
  if (!t) return out;
  for (const p of patterns(c.ads).filter((p) => p.enough && p.roas >= t).slice(0, 3)) out.push({ type: p.dim === "persona" ? "Persona" : "Creative angle", title: `Make more "${p.value}" ads`, why: `${x(p.roas)} ROAS on ${p.purchases} purchases across ${p.ads} ads.` });
  const rows = await q(`select dimension, value, platform, sum(spend) spend, sum(purchases) purchases, sum(purchase_value) value_sum from ad_metric_breakdowns where brand_id=$1 and date between $2 and $3 and dimension in ('placement','age_gender','region','search_term') group by 1,2,3`, [c.brand.id, c.range.since, c.range.until]);
  const total: Record<string, number> = {};
  for (const r of rows) total[r.dimension] = (total[r.dimension] ?? 0) + r.spend;
  const label: Row = { placement: "Placement", age_gender: "Audience", region: "Region", search_term: "Search term" };
  for (const r of rows.filter((r) => r.purchases >= 10 && roas(r.value_sum, r.spend)! >= t * 1.1).sort((a, b) => roas(b.value_sum, b.spend)! - roas(a.value_sum, a.spend)!).slice(0, 5))
    out.push({ type: label[r.dimension], title: `Test more budget on ${r.value}`, why: `${x(roas(r.value_sum, r.spend))} ROAS on ${r.purchases} purchases with ${pct(r.spend / total[r.dimension], 0)} of ${label[r.dimension].toLowerCase()} spend.` });
  for (const r of rows.filter((r) => c.targetCpa && r.purchases === 0 && r.spend >= 3 * c.targetCpa).sort((a, b) => b.spend - a.spend).slice(0, 3)) out.push({ type: label[r.dimension], title: `Exclude or cut ${r.value}`, why: `${money(r.spend, cur)} spent with no purchase.` });
  const stages = new Set(c.campaigns.filter((k) => k.spend > 0).map((k) => k.funnel_stage).filter(Boolean));
  if (stages.size) for (const s of ["TOFU", "MOFU", "BOFU"]) if (!stages.has(s)) out.push({ type: "Funnel", title: `No active ${s} campaign`, why: { TOFU: "Nothing is bringing in new audiences.", MOFU: "Engaged visitors get no follow-up message.", BOFU: "Cart and checkout visitors are not being retargeted." }[s] });
  return out;
}
