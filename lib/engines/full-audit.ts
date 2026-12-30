import type { Q, Row } from "../db";
import { fmt, PLATFORM } from "../format";
import { div, pctChange } from "../metrics/formulas";
import { productRows } from "../metrics/queries";
import { daysBetween, resolveRange, todayIn } from "../metrics/range";
import { checkoutInsight } from "./checkout";
import { label, waste } from "./classify";
import { creativeLists, fatigued } from "./creative";
import { isActive, isSales } from "./common";
import { runAudit } from "./audit";
import { actionPlan, type Action } from "./today";
import { detectAlerts } from "./alerts";

export interface Step { n: number; name: string; status: "done" | "attention" | "unavailable"; result: string; facts: [string, string][]; href: string }
/** The 12-step marketing audit. A step without data says "unavailable" and why; it never fills the gap. */
export async function fullAudit(q: Q, brand: Row, rangeKey = "30d") {
  const t0 = Date.now(), r = resolveRange({ range: rangeKey }, brand.timezone), cur = brand.currency, qs = `range=${r.key}`, steps: Step[] = [], M = (v: number | null | undefined) => fmt(v, "money", cur), X = (v: number | null | undefined) => fmt(v, "x"), P = (v: number | null | undefined) => fmt(v, "pct");
  const add = (name: string, status: Step["status"], result: string, href: string, facts: [string, string][] = []) => steps.push({ n: steps.length + 1, name, status, result, href, facts });
  const plan = await actionPlan(q, brand, r), c = plan.ctx, k = c.kpi, p = c.prev, today = todayIn(brand.timezone), ints = c.integrations.filter((i) => i.status !== "disconnected");
  const late = ints.filter((i) => ["error", "reauth_required"].includes(i.status) || !i.data_through || daysBetween(i.data_through, today) > (i.method === "csv" ? 7 : 2)), have = new Set(ints.map((i) => i.platform)), missing = ["shopify", "ga4", "meta", "google"].filter((x) => !have.has(x));
  add("Check data freshness", !ints.length ? "unavailable" : late.length || missing.length ? "attention" : "done", !ints.length ? "Nothing is connected yet." : `${ints.length - late.length} of ${ints.length} sources are current.${missing.length ? ` Not connected: ${missing.map((x) => PLATFORM[x]).join(", ")}.` : ""}`, "/integrations", ints.map((i) => [PLATFORM[i.platform], i.data_through ? `data to ${i.data_through}` : "no data yet"]));
  add("Validate metrics", k.revenue == null && k.spend == null ? "unavailable" : k.notes.length ? "attention" : "done", k.notes.length ? k.notes.join(" ") : k.revenue == null && k.spend == null ? "No sales or ad data in this period." : "Totals use campaign-level spend and store orders only, so nothing is counted twice.", "/health", [["Product cost coverage", P(k.profit.coverage)], ["Orders without customer history", fmt(k.unknownOrders)]]);
  const move = (a: number | null, b: number | null) => { const v = pctChange(a, b); return v == null ? "no earlier data" : `${v > 0 ? "+" : ""}${(v * 100).toFixed(1)}%`; }, down = (pctChange(k.revenue, p.revenue) ?? 0) < -0.1 || (pctChange(k.blendedRoas, p.blendedRoas) ?? 0) < -0.1;
  add("Compare with the previous period", k.revenue == null ? "unavailable" : down ? "attention" : "done", k.revenue == null ? "Revenue is not available." : `Revenue ${move(k.revenue, p.revenue)}, ad spend ${move(k.spend, p.spend)}, blended ROAS ${move(k.blendedRoas, p.blendedRoas)}.`, `/performance?${qs}`, [["Revenue", M(k.revenue)], ["Ad spend", M(k.spend)], ["Blended ROAS", X(k.blendedRoas)], ["CAC", M(k.cac)]]);
  const labels = plan.plan.recs.map((x) => ({ x, l: label(x, isSales(x.campaign), isActive(x.campaign.status)) })), n = (l: string) => labels.filter((y) => y.l === l).length, wasted = plan.plan.recs.reduce((a, x) => a + waste(x, c.targetRoas), 0);
  add("Audit campaigns", !labels.length ? "unavailable" : n("Underperforming") ? "attention" : "done", !labels.length ? "No campaigns with data." : `${n("Winner") + n("Scaling opportunity")} winning, ${n("Stable")} stable, ${n("Underperforming")} underperforming, ${n("Testing") + n("Insufficient data")} with too little data.`, `/campaigns?${qs}`, [["Spend above target cost", M(wasted)], ["Audit findings", fmt(runAudit(c).length)]]);
  const cr = creativeLists(c.ads, c, await fatigued(q, brand, r.until)), L = cr.lists as Record<string, Row[]>;
  add("Audit creatives", !c.ads.length ? "unavailable" : L.Fatigued.length || L["High spend, no purchase"].length ? "attention" : "done", !c.ads.length ? "No ad-level data." : `${L.Winners.length} winners, ${L.Fatigued.length} fatigued, ${L["High spend, no purchase"].length} spending without a purchase, ${L.Untested.length} untested.`, `/creatives?view=rankings&${qs}`, L.Winners.slice(0, 3).map((a) => [a.name, X(a.roas)]));
  const ck = await checkoutInsight(q, brand.id, r), fl = plan.leaks.filter((f) => f.area === "website" || f.area === "checkout");
  add("Check the funnel and checkout", ck.now.completion == null && !c.funnel.useGa ? "unavailable" : fl.length ? "attention" : "done", ck.now.completion == null ? "Connect GA4 or Shopify checkouts to measure this." : `${P(ck.now.completion)} of started checkouts end in an order. Online payments succeed ${P(ck.now.success)} of the time.`, `/checkout?${qs}`, [["Checkout completion, previous", P(ck.prev.completion)], ["Payment success, previous", P(ck.prev.success)]]);
  const claimed = k.platforms.reduce((a, x) => Math.max(a, x.value ?? 0), 0);
  add("Check store revenue against ad claims", k.shopify == null ? "unavailable" : "done", k.shopify == null ? "Connect Shopify or import orders." : `Store net sales are ${M(k.shopify)}. The platforms' own claims are kept apart because two platforms can claim one order.`, `/channels?${qs}`, [["Largest single platform claim", M(claimed || null)], ["Refunds", M(k.refunds)]]);
  const pr = await productRows(q, brand.id, r), weak = pr.filter((x) => x.contribution != null && x.sales > 0 && x.contribution / x.sales < 0.2);
  add("Check product profit", k.profit.coverage == null || k.grossProfit == null ? "unavailable" : weak.length || (k.contributionProfit ?? 0) < 0 ? "attention" : "done", k.grossProfit == null ? "Add product costs to calculate profit." : `Gross profit ${M(k.grossProfit)}; after all marketing ${M(k.contributionProfit)}. ${weak.length} product(s) keep less than 20% before ads.`, `/products?${qs}`, [["Break-even ROAS", X(k.profit.breakEvenRoas)], ...weak.slice(0, 3).map((x): [string, string] => [x.title, P(div(x.contribution, x.sales))])]);
  const al = await detectAlerts(q, brand); if (k.revenue == null && k.spend == null) add("Find unusual changes", "unavailable", "There is no data to compare yet.", "/alerts"); else add("Find unusual changes", al.some((a) => ["critical", "high"].includes(a.level)) ? "attention" : "done", al.length ? `${al.length} open signal(s). First: ${al[0].title}.` : "No unusual change in the last 7 days.", "/alerts", al.slice(0, 4).map((a) => [a.level, a.title]));
  add("Write recommendations", plan.actions.length ? "done" : "unavailable", plan.actions.length ? `${plan.actions.length} recommendations, each tied to its data.` : "Nothing to recommend from the available data.", `/leaks?${qs}`);
  const top = plan.actions.slice(0, 12); add("Rank by impact", top.length ? "done" : "unavailable", top.length ? `First: ${top[0].title}` : "No recommendations to rank.", "/overview", [["Money tied to ranked problems", M(top.reduce((a, x) => a + (x.money ?? 0), 0) || null)]]);
  add("Prepare the executive summary", k.revenue == null && k.spend == null ? "unavailable" : "done", "This page is the report. Print it or save it as PDF from your browser.", "/audits");
  const headline = { revenue: k.revenue, spend: k.spend, roas: k.blendedRoas, orders: k.orders, cac: k.cac, profit: k.contributionProfit, prev: { revenue: p.revenue, spend: p.spend, roas: p.blendedRoas, orders: p.orders, cac: p.cac, profit: p.contributionProfit }, leak: plan.leaks[0] ? { title: `${plan.leaks[0].entity}: ${plan.leaks[0].problem}`, evidence: plan.leaks[0].evidence } : null, opportunity: plan.opportunity };
  return { since: r.since, until: r.until, steps, headline, actions: top as Action[], ms: Date.now() - t0 };
}
export async function saveFullAudit(q: Q, brand: Row, userId: string | null, rangeKey?: string) {
  const a = await fullAudit(q, brand, rangeKey);
  return (await q.one("insert into audit_runs(org_id,brand_id,since,until,steps,headline,actions,ms,created_by) values($1,$2,$3,$4,$5,$6,$7,$8,$9) returning id", [q.orgId, brand.id, a.since, a.until, JSON.stringify(a.steps), JSON.stringify(a.headline), JSON.stringify(a.actions), a.ms, userId]))!;
}
