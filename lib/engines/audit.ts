import type { Row } from "../db";
import { cpa, div, poissonCdf, roas, roasInterval, twoPropP } from "../metrics/formulas";
import { isActive, isSales, lagNote, linkClicks, money, pct, peer, rank, x, type Ctx, type Finding, type Severity } from "./common";

type P = Pick<Finding, "problem" | "evidence" | "severity" | "fix" | "confidence" | "cause" | "impact" | "verify"> & { money?: number | null; area?: Finding["area"] };
const MIN_IMPR = 2000, FREQ_LIMIT = 4;

/** Checks every campaign, ad set and ad. Nothing is called a loser on a few clicks: each rule has a sample gate. */
export function runAudit(c: Ctx): Finding[] {
  const out: Finding[] = [], cur = c.brand.currency, lag = lagNote(c);
  const levels: [string, Row[]][] = [["Campaign", c.campaigns], ["Ad set", c.adSets], ["Ad", c.ads]];
  for (const [level, rows] of levels) for (const r of rows) {
    const add = (id: string, p: P) => out.push({
      id: `${id}:${r.id}`, level, entity: r.name, entityId: r.id, campaignId: r.campaign_id ?? r.id, problem: p.problem, evidence: p.evidence + (p.money !== undefined ? lag : ""), severity: p.severity, fix: p.fix,
      sample: `${(r.impressions ?? 0).toLocaleString("en-IN")} impressions, ${linkClicks(r).toLocaleString("en-IN")} clicks, ${r.purchases ?? "n/a"} purchases, ${money(r.spend ?? 0, cur)} spend`,
      confidence: p.confidence, moneyAtRisk: p.money ?? null, cause: p.cause, impact: p.impact, verify: p.verify, area: p.area ?? "advertising" });
    const b = c.bench[peer(r)], spend = r.spend ?? 0, imp = r.impressions ?? 0, clicks = linkClicks(r), bought = r.purchases, sales = isSales(r);

    if (level === "Ad" && r.destination_ok === false) add("url", { problem: "Destination URL is broken", evidence: `${r.destination_url}: ${r.destination_error ?? "not reachable"}. Checked ${new Date(r.destination_checked_at).toISOString().slice(0, 16)} UTC.`, severity: "critical", confidence: "high", money: isActive(r.status) ? spend : null, fix: "Fix the page or change the ad URL, and pause the ad until it loads.", cause: "The page was removed, renamed or is returning an error.", impact: "Every click on this ad is lost until it is fixed.", verify: "Run the URL check again; it should return HTTP 200." });
    if (spend <= 0) continue;

    if (sales && bought != null && c.targetCpa) {
      const expected = spend / c.targetCpa;
      const p = poissonCdf(bought, expected); // chance of seeing this few purchases if the true CPA were on target
      if (bought === 0 && expected >= 3) add("zero", { problem: "Spending without purchases", evidence: `${money(spend, cur)} spent, 0 purchases. At the ${money(c.targetCpa, cur)} target CPA about ${expected.toFixed(1)} were expected; the chance of zero by luck is ${pct(p)}.`, severity: level === "Ad" ? "high" : "critical", confidence: "high", money: spend,
        fix: level === "Ad" ? "Pause this ad and move the budget to ads with purchases." : "Check tracking and the landing page first; if both work, pause it.", cause: "Weak offer or audience match, a broken page, or missing purchase tracking.", impact: `Up to ${money(spend / c.range.days, cur)}/day can be redirected.`, verify: "Purchases appear, or the spend stops, within 7 days." });
      else if (bought > 0 && expected > bought * 1.2 && expected >= 3 && p < 0.2) {
        const v = cpa(spend, bought)!;
        add("cpa", { problem: "CPA above target", evidence: `CPA ${money(v, cur)} against a target of ${money(c.targetCpa, cur)} (${bought} purchases, ${expected.toFixed(1)} expected; ${pct(p)} chance this is luck).`, severity: v > c.targetCpa * 1.75 ? "high" : "medium", confidence: p < 0.05 ? "high" : "medium", money: spend - bought * c.targetCpa,
          fix: "Find the weakest step below (CTR, add to cart or checkout) and fix that before cutting budget.", cause: "Expensive traffic or weak on-site conversion.", impact: "Reaching target would recover the excess spend shown.", verify: "CPA is at or below target on the next 10 or more purchases." });
      }
    }
    const iv = sales && r.value != null && bought != null ? roasInterval(spend, bought, r.value, c.aov) : null;
    if (level === "Campaign" && iv && c.breakEven && bought > 0 && iv[1] < c.breakEven) add("loss", { problem: "Losing money after product costs", evidence: `Platform ROAS ${x(roas(r.value, spend))} (likely range ${x(iv[0])} to ${x(iv[1])}) is below the ${x(c.breakEven)} break-even.`, severity: "critical", confidence: "high", money: Math.max(0, spend - r.value / c.breakEven), fix: "Reduce the budget now and diagnose creative, audience and landing page before restoring it.", cause: "Order value and conversion rate do not cover product and ad cost.", impact: "Stops the loss shown.", verify: "ROAS range moves above break-even." });

    if (b?.ctr && imp >= MIN_IMPR) {
      const v = clicks / imp, p = twoPropP(clicks, imp, b.clicks, b.impressions);
      if (v < b.ctr * 0.7 && p < 0.05) add("ctr", { problem: "Low click-through rate", evidence: `CTR ${pct(v, 2)} against the ${pct(b.ctr, 2)} average of similar campaigns.`, severity: "medium", confidence: p < 0.01 ? "high" : "medium", fix: level === "Ad" ? "Test a new hook and first visual with the same offer." : "Test new creative first, then a new audience.", cause: "The message does not stop or interest this audience.", impact: "Matching the account average would lower CPC by about " + pct(1 - v / b.ctr, 0) + ".", verify: `CTR returns to ${pct(b.ctr, 2)} after ${MIN_IMPR.toLocaleString("en-IN")} impressions.` });
      const m = (spend / imp) * 1000;
      if (b.cpm && r.objective !== "SEARCH" && m > b.cpm * 1.6 && imp >= 5000) add("cpm", { problem: "High CPM", evidence: `CPM ${money(m, cur)} against the ${money(b.cpm, cur)} average of similar campaigns.`, severity: "low", confidence: "medium", money: spend - (b.cpm * imp) / 1000, fix: "Broaden the audience or placements unless ROAS justifies the price.", cause: "Narrow audience, retargeting, or strong auction competition.", impact: "Cheaper reach for the same budget.", verify: "CPM falls while CTR holds." });
      if (level === "Ad" && r.video_3s != null && b.hook && r.video_3s / imp < b.hook * 0.7) add("hook", { problem: "Weak hook", evidence: `${pct(r.video_3s / imp)} watch 3 seconds; the account average is ${pct(b.hook)}.`, severity: "medium", confidence: "medium", fix: "Replace the first 3 seconds: open on the problem, result or product in use.", cause: "The opening does not give a reason to keep watching.", impact: "More viewers reach the offer for the same spend.", verify: `3-second rate reaches ${pct(b.hook)}.` });
    }
    if (sales && r.atc != null && b?.atcRate && clicks >= 100) {
      const v = r.atc / clicks, p = twoPropP(r.atc, clicks, b.atcRate * b.clicks, b.clicks);
      if (v < b.atcRate * 0.6 && p < 0.05) add("atc", { problem: "Clicks do not add to cart", evidence: `Add-to-cart rate ${pct(v)} against the ${pct(b.atcRate)} average of similar campaigns.`, severity: "medium", confidence: p < 0.01 ? "high" : "medium", area: "website", fix: "Match the landing page to the ad: same product, price and offer above the fold.", cause: "The ad promise and page do not match, or the traffic is low intent.", impact: "More carts from the same clicks.", verify: `Add-to-cart rate reaches ${pct(b.atcRate)}.` });
      if (r.atc >= 20 && bought != null && b.cvr) {
        const all = c.campaigns.filter((k) => peer(k) === peer(r)), base = div(all.reduce((a, k) => a + (k.purchases ?? 0), 0), all.reduce((a, k) => a + (k.atc ?? 0), 0));
        if (base && bought / r.atc < base * 0.5 && twoPropP(bought, r.atc, base * 1000, 1000) < 0.1) add("cart", { problem: "Carts do not become purchases", evidence: `${pct(bought / r.atc)} of carts purchase against the ${pct(base)} average of similar campaigns.`, severity: "high", confidence: "medium", area: "checkout", fix: "Check shipping cost, delivery area, stock and coupon for the products this advertises.", cause: "Unexpected cost, out-of-stock variants or a price-sensitive audience.", impact: "Recovers buyers who already showed intent.", verify: `Cart-to-purchase rate reaches ${pct(base)}.` });
      }
    }
    if (r.frequency_7d > FREQ_LIMIT) add("freq", { problem: "Audience is seeing ads too often", evidence: `7-day frequency ${r.frequency_7d.toFixed(1)} (limit ${FREQ_LIMIT}).`, severity: r.frequency_7d > 7 ? "high" : "medium", confidence: "medium", fix: "Add new creative or widen the audience.", cause: "The audience is small for this budget.", impact: "Slows fatigue and CPM growth.", verify: `7-day frequency drops below ${FREQ_LIMIT}.` });
    if (level === "Ad set" && r.platform === "meta" && isActive(r.status)) {
      if (r.learning_status === "FAIL") add("learn", { problem: "Learning limited", evidence: "Meta reports this ad set is learning limited.", severity: "medium", confidence: "high", fix: "Combine similar ad sets, or raise budget so it can reach about 50 optimization events per week.", cause: "Too few conversion events for the budget and audience.", impact: "More stable delivery and CPA.", verify: "Learning status changes to complete." });
      if (sales && /SALES|CONVERSIONS/.test(String(r.objective)) && r.optimization_goal && !["OFFSITE_CONVERSIONS", "VALUE"].includes(r.optimization_goal)) add("goal", { problem: "Wrong optimization event", evidence: `Sales campaign optimizes for ${r.optimization_goal}.`, severity: "high", confidence: "high", money: null, fix: "Create an ad set optimized for purchases or value.", cause: "The ad set was set up for cheaper actions, not buyers.", impact: "Delivery shifts to likely buyers.", verify: "New ad set shows OFFSITE_CONVERSIONS or VALUE." });
    }
    if (level === "Campaign" && r.lost_is_budget > 0.2 && iv && c.targetRoas && iv[0] >= c.targetRoas) add("isb", { problem: "Profitable search demand lost to budget", evidence: `${pct(r.lost_is_budget)} of impressions lost to budget at ${x(roas(r.value, spend))} ROAS.`, severity: "medium", confidence: "medium", fix: "Raise this budget in steps. See Budget planner.", cause: "The daily budget runs out.", impact: "Captures existing demand.", verify: "Lost impression share (budget) falls below 10%." });
    if (level === "Campaign" && r.lost_is_rank > 0.5) add("isr", { problem: "Search impressions lost to ad rank", evidence: `${pct(r.lost_is_rank)} of impressions lost to rank.`, severity: "low", confidence: "medium", fix: "Improve ad relevance and landing page quality, or raise bids on converting terms.", cause: "Low quality score or low bids.", impact: "More impressions on converting terms.", verify: "Lost impression share (rank) falls." });
  }
  // Account structure
  const active = c.adSets.filter((r) => r.platform === "meta" && isActive(r.status) && r.spend > 0 && isSales(r));
  const starved = active.filter((r) => (r.purchases ?? 0) / c.range.days < 1);
  if (active.length >= 6 && starved.length / active.length > 0.6) out.push({ id: "fragment", level: "Account", entity: "Meta account structure", problem: "Budget is split across too many ad sets", evidence: `${starved.length} of ${active.length} active sales ad sets get less than one purchase per day.`, severity: "high", fix: "Merge ad sets with the same product and goal.", sample: `${active.length} ad sets over ${c.range.days} days`, confidence: "medium", moneyAtRisk: null, cause: "Each ad set learns separately, so none gets enough data.", impact: "Faster learning and steadier CPA.", verify: "Most ad sets reach one purchase per day or more.", area: "advertising" });
  const seen = new Map<string, Row[]>();
  for (const r of active) if (r.targeting) { const { age_min, age_max, genders, geo_locations, custom_audiences, flexible_spec } = r.targeting; const k = JSON.stringify([age_min, age_max, genders, geo_locations, custom_audiences?.map((a: Row) => a.id).sort(), flexible_spec]); seen.set(k, [...(seen.get(k) ?? []), r]); }
  for (const g of seen.values()) if (g.length >= 3) out.push({ id: `overlap:${g[0].id}`, level: "Account", entity: g.map((r) => r.name).slice(0, 4).join(", "), problem: "Ad sets target the same audience", evidence: `${g.length} active ad sets have identical targeting and compete with each other.`, severity: "medium", fix: "Combine them and test creative inside one ad set.", sample: money(g.reduce((a, r) => a + r.spend, 0), cur) + " spend", confidence: "medium", moneyAtRisk: null, cause: "Duplicated ad sets.", impact: "Less self-competition.", verify: "One active ad set per audience and product.", area: "advertising" });
  return rank(out);
}
export const severityCount = (f: Finding[]) => (["critical", "high", "medium", "low"] as Severity[]).map((s) => [s, f.filter((i) => i.severity === s).length] as const);
