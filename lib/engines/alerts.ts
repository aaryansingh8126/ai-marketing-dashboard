import type { Q, Row } from "../db";
import { addDays, resolveRange, todayIn } from "../metrics/range";
import { poissonCdf, twoPropP } from "../metrics/formulas";
import { loadContext, money, pct, x, isSales, isActive } from "./common";
import { findLeaks } from "./leaks";

export interface AlertSpec { key: string; level: "critical" | "high" | "medium" | "info"; title: string; evidence: string; action: string }

export async function detectAlerts(q: Q, brand: Row): Promise<AlertSpec[]> {
  const out: AlertSpec[] = [], cur = brand.currency, r7 = resolveRange({ range: "7d" }, brand.timezone), y = r7.until;
  const c = await loadContext(q, brand, r7);
  const days = await q(`select d.date::text date, coalesce(a.spend,0) spend, coalesce(o.sales,0) sales from (select generate_series($2::date-14,$2::date,'1 day')::date date) d
     left join (select date, sum(spend) spend from daily_ad_metrics where brand_id=$1 and level='campaign' group by 1) a using(date)
     left join (select date, sum(net_sales) sales from orders where brand_id=$1 and cancelled_at is null and not is_test group by 1) o using(date) order by 1`, [brand.id, y]);
  const fresh = (p: string[]) => c.integrations.some((i) => p.includes(i.platform) && i.data_through && i.data_through >= y);
  const last = days[days.length - 1], base = days.slice(0, -1), avg = (k: string) => base.reduce((a, d) => a + d[k], 0) / base.length;
  if (fresh(["meta", "google"]) && avg("spend") > 0 && last.spend > avg("spend") * 1.5) out.push({ key: "spend-up", level: last.spend > avg("spend") * 2 ? "critical" : "high", title: "Ad spend jumped", evidence: `${money(last.spend, cur)} on ${y}; 14-day average ${money(avg("spend"), cur)}.`, action: "Check recent budget changes and new campaigns." });
  if (brand.daily_budget_cap && last.spend > brand.daily_budget_cap) out.push({ key: "cap", level: "critical", title: "Daily spend is over your cap", evidence: `${money(last.spend, cur)} on ${y}; cap ${money(brand.daily_budget_cap, cur)}.`, action: "Lower budgets in Budget planner, or raise the cap in Settings." });
  const sd = Math.sqrt(base.reduce((a, d) => a + (d.sales - avg("sales")) ** 2, 0) / base.length);
  if (fresh(["shopify"]) && avg("sales") > 0 && last.sales < avg("sales") - 2 * sd && last.sales < avg("sales") * 0.7) out.push({ key: "rev-down", level: last.sales < avg("sales") * 0.4 ? "critical" : "high", title: "Shopify revenue dropped", evidence: `${money(last.sales, cur)} on ${y}; 14-day average ${money(avg("sales"), cur)}.`, action: "Place a test order, then check stock and paused campaigns." });
  if (brand.target_roas && c.kpi.blendedRoas != null && c.kpi.blendedRoas < brand.target_roas) out.push({ key: "roas", level: c.breakEven && c.kpi.blendedRoas < c.breakEven ? "critical" : "high", title: "Blended ROAS is below target", evidence: `${x(c.kpi.blendedRoas)} over 7 days; target ${x(brand.target_roas)}.`, action: "Open Leaks and fix the top item." });
  if (c.targetCpa) for (const k of c.campaigns.filter((k) => isActive(k.status) && isSales(k) && k.purchases != null && k.spend > 0)) {
    const e = k.spend / c.targetCpa, p = poissonCdf(k.purchases, e);
    if (k.purchases === 0 && e >= 3) out.push({ key: `zero:${k.id}`, level: "critical", title: `${k.name}: spending with no purchases`, evidence: `${money(k.spend, cur)} in 7 days, 0 purchases (about ${e.toFixed(1)} expected).`, action: "Check the page and tracking, then pause." });
    else if (k.purchases > 0 && p < 0.1 && e > k.purchases * 1.3) out.push({ key: `cpa:${k.id}`, level: "high", title: `${k.name}: CPA above target`, evidence: `${money(k.spend / k.purchases, cur)} against ${money(c.targetCpa, cur)}, ${k.purchases} purchases.`, action: "Review the campaign audit before changing budget." });
  }
  const acct = (f: typeof c.funnel.ads) => ({ c: f.clicks ?? 0, i: f.impressions ?? 0 }), a1 = acct(c.funnel.ads), a0 = acct(c.prevFunnel.ads);
  if (a1.i > 5000 && a0.i > 5000 && a1.c / a1.i < (a0.c / a0.i) * 0.75 && twoPropP(a1.c, a1.i, a0.c, a0.i) < 0.05) out.push({ key: "ctr", level: "medium", title: "Click-through rate is falling", evidence: `${pct(a1.c / a1.i, 2)} this week, ${pct(a0.c / a0.i, 2)} last week.`, action: "Refresh the creatives with the most spend." });
  const LEVEL = { critical: "critical", high: "high", medium: "medium", low: "info" } as const;
  for (const f of await findLeaks(q, c)) if (/^(freq|fatigue|url|pay|pixel-stop|co-buy|oos|meta-over|fragment)/.test(f.id)) out.push({ key: f.id, level: LEVEL[f.severity], title: f.entity === "Whole store" ? f.problem : `${f.entity}: ${f.problem.toLowerCase()}`, evidence: f.evidence, action: f.fix });
  const low = await q(`with s as (select distinct on (i.variant_id) i.variant_id, i.quantity from inventory i join product_variants v on v.id=i.variant_id where v.brand_id=$1 and v.tracked order by i.variant_id,i.date desc)
    select p.title, sum(s.quantity) qty, sum(z.n)/14.0 perday from s join product_variants v on v.id=s.variant_id join product_catalog p on p.id=v.product_id
    join (select i.variant_id, sum(i.quantity) n from order_items i join orders o on o.id=i.order_id where o.brand_id=$1 and o.date>$2::date-14 group by 1) z on z.variant_id=v.id group by p.id having sum(s.quantity)>0 and sum(s.quantity)<7*sum(z.n)/14.0`, [brand.id, y]);
  for (const p of low) out.push({ key: `stock:${p.title}`, level: "medium", title: `${p.title}: low stock`, evidence: `${p.qty} left, about ${(p.qty / p.perday).toFixed(1)} days at the current rate.`, action: "Reorder, and do not scale ads for it." });
  const today = todayIn(brand.timezone);
  for (const i of c.integrations.filter((i) => i.method === "oauth")) {
    const hours = i.last_success_at ? (Date.now() - new Date(i.last_success_at).getTime()) / 3.6e6 : null;
    if (i.status === "reauth_required") out.push({ key: `auth:${i.id}`, level: "critical", title: `${i.platform} needs to be reconnected`, evidence: i.last_error ?? "The platform rejected the saved access.", action: "Open Integrations and reconnect." });
    else if (i.status === "error" || (i.status === "connected" && hours != null && hours > 24)) out.push({ key: `sync:${i.id}`, level: "high", title: `${i.platform} data is not updating`, evidence: i.last_error ?? `Last successful sync was ${Math.round(hours ?? 0)} hours ago.`, action: "Open Integrations and read the sync log." });
    if (i.platform === "meta" && i.token_expires_at && todayIn(brand.timezone, new Date(i.token_expires_at)) <= addDays(today, 7)) out.push({ key: `expiry:${i.id}`, level: "medium", title: "Meta access expires soon", evidence: `Expires ${new Date(i.token_expires_at).toISOString().slice(0, 10)}. Meta does not allow silent renewal.`, action: "Reconnect Meta under Data sources." });
  }
  return [...new Map(out.map((a) => [a.key, a])).values()];
}

/** Opens new alerts, refreshes existing ones and resolves those whose condition is gone. Returns newly opened alerts. */
export async function saveAlerts(q: Q, brandId: string, specs: AlertSpec[]) {
  const fresh: Row[] = [];
  for (const a of specs) {
    const r = await q.one(`insert into alerts(org_id,brand_id,key,level,title,evidence,action) values($1,$2,$3,$4,$5,$6,$7)
      on conflict (brand_id,key) where status='open' do update set level=excluded.level,title=excluded.title,evidence=excluded.evidence,action=excluded.action,last_seen_at=now() returning *,(xmax=0) is_new`, [q.orgId, brandId, a.key, a.level, a.title, a.evidence, a.action]);
    if (r!.is_new) fresh.push(r!);
  }
  await q("update alerts set status='resolved',resolved_at=now() where brand_id=$1 and status='open' and key not like 'workflow:%' and not (key = any($2))", [brandId, specs.map((s) => s.key)]);
  return fresh;
}
