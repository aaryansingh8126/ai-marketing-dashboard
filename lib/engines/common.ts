import type { Q, Row } from "../db";
import { addDays, todayIn, type Range } from "../metrics/range";
import { campaignRows, adSetRows, adRows, kpis, funnel, type Funnel, type Kpis } from "../metrics/queries";
import { div } from "../metrics/formulas";

export type Severity = "critical" | "high" | "medium" | "low";
export type Confidence = "high" | "medium" | "low";
export interface Finding {
  id: string; level: string; entity: string; entityId?: string; campaignId?: string; problem: string; evidence: string; severity: Severity; fix: string;
  sample: string; confidence: Confidence; moneyAtRisk: number | null; cause: string; impact: string; verify: string; area: "advertising" | "website" | "checkout" | "tracking";
}
export interface Ctx {
  brand: Row; range: Range; kpi: Kpis; prev: Kpis; campaigns: Row[]; adSets: Row[]; ads: Row[]; funnel: Funnel; prevFunnel: Funnel;
  targetCpa: number | null; targetRoas: number | null; breakEven: number | null; aov: number | null; bench: Record<string, Bench>; integrations: Row[];
}
export interface Bench { ctr: number | null; cpc: number | null; cpm: number | null; atcRate: number | null; cvr: number | null; hook: number | null; clicks: number; impressions: number }

export const linkClicks = (r: Row): number => r.link_clicks ?? r.clicks ?? 0;
export const money = (n: number | null | undefined, cur = "INR") => n == null ? "n/a" : new Intl.NumberFormat("en-IN", { style: "currency", currency: cur, maximumFractionDigits: Math.abs(n) < 100 ? 2 : 0 }).format(n);
export const pct = (n: number | null | undefined, d = 1) => (n == null ? "n/a" : `${(n * 100).toFixed(d)}%`);
export const x = (n: number | null | undefined) => (n == null ? "n/a" : `${n.toFixed(2)}x`);
/** UNKNOWN = imported from a file without a status column; treated as running so it is still analysed. */
export const isActive = (s?: string) => ["ACTIVE", "ENABLED", "UNKNOWN"].includes(s ?? "");
/** Google search, shopping and video have very different normal rates, so each channel is its own peer group. */
export const peer = (r: Row) => (r.platform === "google" ? `google:${r.objective ?? ""}` : r.platform);
/** Campaigns that are not bought for purchases must not be judged on ROAS or CPA. */
export const isSales = (r: Row) => {
  const o = String(r.objective ?? "").toUpperCase();
  if (!o) return r.funnel_stage !== "TOFU";
  return !/AWARENESS|REACH|TRAFFIC|ENGAGEMENT|LINK_CLICKS|VIDEO_VIEWS|LEAD|APP|DEMAND_GEN_AWARENESS/.test(o);
};

export function benchmark(rows: Row[]): Bench {
  const s = (k: string) => rows.reduce((a, r) => a + (r[k] ?? 0), 0);
  const clicks = rows.reduce((a, r) => a + linkClicks(r), 0);
  const vid = rows.filter((r) => r.video_3s > 0);
  return { ctr: div(clicks, s("impressions")), cpc: div(s("spend"), clicks), cpm: (div(s("spend"), s("impressions")) ?? 0) * 1000 || null, atcRate: rows.some((r) => r.atc != null) ? div(s("atc"), clicks) : null,
    cvr: div(s("purchases"), clicks), hook: vid.length ? div(vid.reduce((a, r) => a + r.video_3s, 0), vid.reduce((a, r) => a + (r.impressions ?? 0), 0)) : null, clicks, impressions: s("impressions") };
}

export async function loadContext(q: Q, brand: Row, range: Range): Promise<Ctx> {
  const prevSpan = { since: range.prevSince, until: range.prevUntil };
  const kpi = await kpis(q, brand.id, range), prev = await kpis(q, brand.id, prevSpan);
  const campaigns = await campaignRows(q, brand.id, range), adSets = await adSetRows(q, brand.id, range), ads = await adRows(q, brand.id, range);
  const f = await funnel(q, brand.id, range), pf = await funnel(q, brand.id, prevSpan);
  const integrations = await q("select * from integrations where brand_id=$1", [brand.id]);
  const breakEven = kpi.profit.breakEvenRoas;
  const maxCpa = kpi.profit.marginPct != null && kpi.aov != null ? kpi.profit.marginPct * kpi.aov : null;
  const bench: Record<string, Bench> = {};
  for (const p of new Set(campaigns.map(peer))) bench[p] = benchmark(campaigns.filter((c) => peer(c) === p));
  return { brand, range, kpi, prev, campaigns, adSets, ads, funnel: f, prevFunnel: pf, integrations, bench, aov: kpi.aov, breakEven,
    targetCpa: brand.target_cpa ?? (maxCpa && maxCpa > 0 ? maxCpa : null), targetRoas: brand.target_roas ?? breakEven };
}
/** Conversions keep arriving after the click. Ranges touching the last 3 days are marked as incomplete. */
export const lagNote = (c: Ctx) => (c.range.until >= addDays(todayIn(c.brand.timezone), -3) ? " Conversions from the last 3 days may still be arriving." : "");
const W: Record<Severity, number> = { critical: 4, high: 3, medium: 2, low: 1 }, C: Record<Confidence, number> = { high: 1, medium: 0.7, low: 0.4 };
export const rank = (f: Finding[]) => f.sort((a, b) => W[b.severity] * C[b.confidence] - W[a.severity] * C[a.confidence] || (b.moneyAtRisk ?? 0) - (a.moneyAtRisk ?? 0));
/** One problem per campaign: a finding repeated on the ad set and ad below it is folded into the highest level. */
export function collapse(all: Finding[]): Finding[] {
  const L = ["Campaign", "Ad set", "Ad"], key = (f: Finding) => `${f.id.split(":")[0]}|${f.campaignId}`, best = new Map<string, number>();
  for (const f of all) if (L.includes(f.level)) best.set(key(f), Math.min(best.get(key(f)) ?? 9, L.indexOf(f.level)));
  const loss = new Set(all.filter((f) => f.id.startsWith("loss:")).map((f) => f.campaignId));
  return all.filter((f) => !L.includes(f.level) || (L.indexOf(f.level) === best.get(key(f)) && !(f.id.startsWith("cpa:") && loss.has(f.campaignId))));
}
