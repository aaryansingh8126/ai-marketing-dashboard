import type { Q, Row } from "../db";
import { cpa, div, poissonCdf, roas, twoPropP } from "../metrics/formulas";
import { addDays } from "../metrics/range";
import { isActive, isSales, linkClicks, type Ctx } from "./common";

export async function fatigued(q: Q, brand: Row, until: string) {
  const rows = await q(`with w as (select entity_id, sum(coalesce(link_clicks,clicks)) filter (where date>$2::date-7) c1, sum(impressions) filter (where date>$2::date-7) i1, sum(spend) filter (where date>$2::date-7) s1,
      sum(coalesce(link_clicks,clicks)) filter (where date<=$2::date-7) c0, sum(impressions) filter (where date<=$2::date-7) i0
    from daily_ad_metrics where brand_id=$1 and level='ad' and date between $2::date-13 and $2::date group by 1)
    select a.id,a.name,a.campaign_id,w.* from w join ads a on a.id=w.entity_id where i1>=3000 and i0>=3000 and a.status in ('ACTIVE','ENABLED')`, [brand.id, until]);
  return rows.map((r): Row => ({ ...r, ctr_now: r.c1 / r.i1, ctr_before: r.c0 / r.i0, imp_now: r.i1, spend_now: r.s1, p: twoPropP(r.c1, r.i1, r.c0, r.i0) }))
    .filter((r) => r.ctr_now < r.ctr_before * 0.75 && r.p < 0.05);
}

export type Verdict = "winner" | "promising" | "average" | "underperforming" | "untested" | "not_sales";
/** Measured performance only. Copy and design quality is scored separately by the AI and never mixed in here. */
export function verdict(r: Row, c: Pick<Ctx, "targetCpa" | "targetRoas">): Verdict {
  const spend = r.spend ?? 0, n = r.purchases ?? 0, v = roas(r.value, spend);
  if (!isSales(r)) return "not_sales";
  if (!c.targetCpa) return "untested";
  const expected = spend / c.targetCpa;
  if (expected < 3 && n < 5) return "untested";
  if (poissonCdf(n, expected) < 0.1 && n < expected) return "underperforming";
  if (n >= 5 && spend / n <= c.targetCpa && (!c.targetRoas || (v ?? 0) >= c.targetRoas)) return n >= 10 ? "winner" : "promising";
  return "average";
}
/** 0-10 points of the score that come from conversion evidence; null while untested. */
export const evidencePoints = (v: Verdict) => ({ winner: 10, promising: 8, average: 5, underperforming: 1, untested: null, not_sales: null })[v];

export function creativeLists(ads: Row[], c: Ctx, tired: Row[]) {
  const enriched = ads.map((r): Row => ({ ...r, verdict: verdict(r, c), ctr: div(linkClicks(r), r.impressions), cpc: div(r.spend, linkClicks(r)), cpm: r.impressions ? (r.spend / r.impressions) * 1000 : null, cpa: cpa(r.spend, r.purchases), roas: roas(r.value, r.spend), hook_rate: r.video_3s == null ? null : div(r.video_3s, r.impressions), hold_rate: div(r.thruplays, r.video_3s) }));
  const top = (rows: Row[], k: string, asc = false) => rows.filter((r) => r[k] != null).sort((a, b) => (asc ? a[k] - b[k] : b[k] - a[k])).slice(0, 10);
  const seen = enriched.filter((r) => (r.impressions ?? 0) >= 2000), bought = enriched.filter((r) => r.purchases >= 5), acctCtr = div(seen.reduce((a, r) => a + linkClicks(r), 0), seen.reduce((a, r) => a + r.impressions, 0)) ?? 0;
  const ids = new Set(tired.map((t) => t.id));
  const lists: Record<string, Row[]> = {
    "Winners": top(enriched.filter((r) => r.verdict === "winner"), "roas"),
    "Highest CTR": top(seen, "ctr"), "Lowest CPA": top(bought, "cpa", true), "Highest ROAS": top(bought, "roas"),
    "High CTR, low purchases": top(seen.filter((r) => r.ctr > acctCtr * 1.2 && r.verdict === "underperforming"), "spend"),
    "High add to cart, low checkout": top(enriched.filter((r) => r.atc >= 20 && r.ic != null && r.ic / r.atc < 0.35), "atc"),
    "High spend, no purchase": top(enriched.filter((r) => r.purchases === 0 && r.verdict === "underperforming"), "spend"),
    "Fatigued": enriched.filter((r) => ids.has(r.id)), "Untested": top(enriched.filter((r) => r.verdict === "untested" && isActive(r.status)), "spend"),
  };
  return { ads: enriched, lists };
}
/** Compares tag values (angle, format, persona...) by pooled results, which avoids averaging tiny ads. */
export function patterns(ads: Row[]) {
  const out: Row[] = [];
  for (const dim of ["angle", "format", "persona", "offer", "funnel_stage", "product"]) {
    const g = new Map<string, Row>();
    for (const a of ads) if (a[dim] && a.spend > 0 && isSales(a)) {
      const k = g.get(a[dim]) ?? { dim, value: a[dim], ads: 0, spend: 0, purchases: 0, revenue: 0, clicks: 0, impressions: 0 };
      k.ads++; k.spend += a.spend; k.purchases += a.purchases ?? 0; k.revenue += a.value ?? 0; k.clicks += linkClicks(a); k.impressions += a.impressions ?? 0; g.set(a[dim], k);
    }
    for (const k of g.values()) if (g.size > 1) out.push({ ...k, roas: roas(k.revenue, k.spend), cpa: cpa(k.spend, k.purchases), ctr: div(k.clicks, k.impressions), enough: k.ads >= 2 && k.purchases >= 20 });
  }
  return out.sort((a, b) => Number(b.enough) - Number(a.enough) || (b.roas ?? 0) - (a.roas ?? 0));
}
export const last14 = (until: string) => ({ since: addDays(until, -13), until });
