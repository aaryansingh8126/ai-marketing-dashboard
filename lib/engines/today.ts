import type { Q, Row } from "../db";
import { dailySeries, kpis, type Kpis } from "../metrics/queries";
import { addDays, resolveRange, todayIn, type Range } from "../metrics/range";
import { budgetPlan } from "./budget";
import { priority } from "./classify";
import { loadContext, money, x, type Ctx, type Finding } from "./common";
import { horizontal } from "./horizontal";
import { findLeaks } from "./leaks";
import { inventory } from "./store";

export interface Action { key: string; title: string; why: string; area: string; score: number; money: number | null; href: string; cta: string; task: string }
export type Leak = Finding & { score: number };
const q14 = "range=14d";
export const leakHref = (f: Finding, qs = q14) => (f.campaignId ? `/campaigns/${f.campaignId}?${qs}` : f.area === "checkout" ? `/checkout?${qs}` : f.area === "website" ? `/funnel?${qs}` : f.area === "tracking" ? "/health" : `/leaks?${qs}`);

/** One ranked to-do list from every engine. An action exists only when an engine produced evidence for it. */
export async function actionPlan(q: Q, brand: Row, range: Range, ctx?: Ctx) {
  const c = ctx ?? (await loadContext(q, brand, range)), cur = brand.currency, qs = range.key === "custom" ? `range=custom&from=${range.since}&to=${range.until}` : `range=${range.key}`;
  const leaks = (await findLeaks(q, c)).map((f): Leak => ({ ...f, score: priority(f, c.kpi.spend) })).sort((a, b) => b.score - a.score), plan = await budgetPlan(q, c), stock = await inventory(q, brand.id, range.until), grow = await horizontal(q, c);
  const actions: Action[] = [], budgetFor = new Set<string>();
  for (const r of plan.recs) if (["Pause", "Reduce", "Scale"].includes(r.classification)) {
    budgetFor.add(r.campaign.id); const up = r.classification === "Scale", spend = r.campaign.spend as number;
    actions.push({ key: `budget:${r.campaign.id}`, area: "Budget", money: up ? null : spend, score: up ? 58 : r.classification === "Pause" ? 82 : 66, title: r.classification === "Pause" ? `Pause “${r.campaign.name}”` : `${up ? "Raise" : "Lower"} “${r.campaign.name}”${r.budget && r.recommended ? ` from ${money(r.budget, cur)} to ${money(r.recommended, cur)} a day` : ""}`,
      why: r.reasons[0], href: `/budget?${qs}`, cta: "Review in budget planner", task: r.strategy });
  }
  // A leak on a campaign that already has a budget action would say the same thing twice.
  const seen = new Set<string>(); for (const f of leaks) { const k = `${f.id.split(":")[0]}:${f.campaignId ?? f.entity}`; if (seen.has(k) || (f.campaignId && budgetFor.has(f.campaignId) && /^(cpa|loss|zero)/.test(f.id))) continue; seen.add(k); actions.push({ key: `leak:${f.id}`, area: f.area === "advertising" ? "Ads" : f.area[0].toUpperCase() + f.area.slice(1), money: f.moneyAtRisk, score: f.score, title: f.entity === "Whole store" ? f.fix : `${f.entity}: ${f.fix}`, why: `${f.problem}. ${f.evidence}`, href: leakHref(f, qs), cta: "Open the data", task: f.verify }); }
  for (const s of stock) if (s.flag) actions.push({ key: `stock:${s.id}`, area: "Stock", money: s.flag.tone === "bad" ? s.adSpend : null, score: s.flag.tone === "bad" ? 88 : s.flag.tone === "serious" ? 70 : 35, title: `${s.title}: ${s.flag.act}`, why: s.flag.text + (s.stock != null ? `. ${s.stock} left, selling ${s.perDay.toFixed(1)} a day.` : "."), href: "/inventory", cta: "Open stock", task: s.flag.act });
  actions.sort((a, b) => b.score - a.score);
  const best = plan.recs.filter((r) => r.classification === "Scale").sort((a, b) => (b.interval?.[0] ?? 0) - (a.interval?.[0] ?? 0))[0];
  const opportunity = best ? { title: `“${best.campaign.name}” can take more budget`, why: `${best.reasons[0]} Suggested: ${money(best.budget, cur)} to ${money(best.recommended, cur)} a day.`, range: best.revenueLow != null && best.revenueHigh != null ? `At that budget, past results suggest ${money(best.revenueLow, cur)} to ${money(best.revenueHigh, cur)} in sales a day. This is an estimate, not a promise.` : null, href: `/budget?${qs}` }
    : grow[0] ? { title: grow[0].title as string, why: grow[0].why as string, range: null, href: `/budget?${qs}` } : null;
  return { ctx: c, leaks, plan, stock, grow, actions, opportunity };
}

export async function today(q: Q, brand: Row) {
  const t = todayIn(brand.timezone), y = addDays(t, -1), r14 = resolveRange({ range: "14d" }, brand.timezone), span = (since: string, until: string) => kpis(q, brand.id, { since, until });
  const now = await span(t, t), yesterday = await span(y, y), week = await span(addDays(y, -6), y), before = await span(addDays(y, -13), addDays(y, -7)), days = await dailySeries(q, brand.id, { since: addDays(y, -29), until: y }), plan = await actionPlan(q, brand, r14);
  return { date: t, y, now, yesterday, week, before, days, ...plan, brief: brief(brand, yesterday, week, before, plan.ctx) };
}
/** The morning sentence. Every clause is computed; a clause with missing data is left out instead of guessed. */
export function brief(brand: Row, d: Kpis, w: Kpis, p: Kpis, c: Ctx): string[] {
  const cur = brand.currency, out: string[] = [], ch = (a: number | null, b: number | null) => (a == null || !b ? null : (a - b) / Math.abs(b)), word = (v: number) => (Math.abs(v) < 0.03 ? "about the same as" : `${Math.round(Math.abs(v) * 100)}% ${v > 0 ? "above" : "below"}`), s2 = (v: number) => (Math.abs(v) < 0.03 ? "ad spend almost unchanged" : `ad spend ${v > 0 ? "up" : "down"} ${Math.round(Math.abs(v) * 100)}%`);
  if (d.revenue != null) out.push(`Yesterday you earned ${money(d.revenue, cur)}${d.orders != null ? ` from ${d.orders} store order${d.orders === 1 ? "" : "s"}${d.marketSales ? " plus marketplaces" : ""}` : ""}${d.spend != null ? ` on ${money(d.spend, cur)} of ad spend` : ""}.`);
  const r = ch(w.revenue, p.revenue), s = ch(w.spend, p.spend); if (r != null) out.push(`The last 7 days are ${word(r)} the week before${s != null ? `, with ${s2(s)}` : ""}.`);
  if (w.contributionProfit != null) out.push(w.contributionProfit >= 0 ? `After product, delivery and marketing costs, the week made ${money(w.contributionProfit, cur)}.` : `After product, delivery and marketing costs, the week lost ${money(-w.contributionProfit, cur)}.`);
  else if (w.blendedRoas != null && c.targetRoas) out.push(`Blended ROAS is ${x(w.blendedRoas)} against a ${x(c.targetRoas)} target.`);
  return out;
}
export const taskFrom = (a: Action) => ({ title: a.title.slice(0, 480), description: a.task, priority: a.score >= 75 ? "high" : a.score >= 50 ? "medium" : "low", source: a.area, evidence: a.why, evidence_url: a.href });
