import type { Q, Row } from "../db";
import { aov, breakEvenRoas, cac, cpa, div, roas } from "./formulas";

export interface Span { since: string; until: string }
export const VALID_ORDER = "o.cancelled_at is null and not o.is_test";
/** Profit is only shown when at least this share of net sales has a known product cost. */
export const MIN_COST_COVERAGE = 0.9;

/**
 * new / returning / unknown per order. The first order we hold counts as "new" only when the store's
 * lifetime order count shows there is no older order outside the imported window.
 */
export const ORDER_CTE = `with ranked as (
  select o.*, row_number() over (partition by o.customer_id order by o.processed_at, o.external_id) rn, count(*) over (partition by o.customer_id) held
  from orders o where o.brand_id=$1 and not o.is_test),
 o as (select r.*, case when r.customer_id is null then 'unknown' when r.rn>1 then 'returning'
   when c.lifetime_orders is null then 'unknown' when c.lifetime_orders>r.held then 'returning' else 'new' end customer_type
  from ranked r left join customers c on c.id=r.customer_id where r.date between $2 and $3 and r.cancelled_at is null)`;

/** Best matching cost per order line: SKU+channel, SKU, brand default+channel, brand default; latest effective date. */
const COST_JOIN = (sku: string, channel: string, date: string) => `left join lateral (select * from product_costs pc where pc.brand_id=$1
  and (pc.sku=${sku} or pc.sku is null) and (pc.channel=${channel} or pc.channel is null) and pc.effective_from<=${date}
  order by (pc.sku is not null) desc, (pc.channel is not null) desc, pc.effective_from desc limit 1) pc on true`;

export const LINE_COSTS = `select o.id order_id, o.date, i.product_id, i.sku, i.title, i.net_sales, i.quantity-i.refunded_quantity units,
   coalesce(pc.cogs, pv.unit_cost, pc.cogs_pct/100*i.net_sales/nullif(i.quantity-i.refunded_quantity,0)) unit_cogs,
   coalesce((pc.packaging+pc.shipping+pc.other)*(i.quantity-i.refunded_quantity),0) + i.net_sales*coalesce(pc.gateway_pct+pc.marketplace_pct+pc.returns_pct,0)/100 variable,
   pc.id is not null has_variable
  from orders o join order_items i on i.order_id=o.id left join product_variants pv on pv.id=i.variant_id
  ${COST_JOIN("i.sku", "'shopify'", "o.date")}
  where o.brand_id=$1 and o.date between $2 and $3 and ${VALID_ORDER}`;

export async function profitability(q: Q, brandId: string, s: Span) {
  const own = (await q.one(`with l as (${LINE_COSTS}) select coalesce(sum(net_sales),0) sales, coalesce(sum(net_sales) filter (where unit_cogs is not null or units=0),0) covered,
    coalesce(sum(unit_cogs*units),0) cogs, coalesce(sum(variable) filter (where unit_cogs is not null or units=0),0) variable, coalesce(sum(net_sales) filter (where has_variable),0) variable_covered from l`, [brandId, s.since, s.until]))!;
  const mk = (await q.one(`with l as (select m.net_sales, m.units, coalesce(pc.cogs, pc.cogs_pct/100*m.net_sales/nullif(m.units,0)) unit_cogs,
     coalesce((pc.packaging+pc.shipping+pc.other)*m.units,0)+m.net_sales*coalesce(pc.gateway_pct+pc.marketplace_pct+pc.returns_pct,0)/100 variable
     from marketplace_sales m ${COST_JOIN("m.sku", "m.channel", "m.date")} where m.brand_id=$1 and m.date between $2 and $3)
    select coalesce(sum(net_sales),0) sales, coalesce(sum(net_sales) filter (where unit_cogs is not null and units is not null),0) covered,
     coalesce(sum(unit_cogs*units),0) cogs, coalesce(sum(variable) filter (where unit_cogs is not null and units is not null),0) variable from l`, [brandId, s.since, s.until]))!;
  const sales = own.sales + mk.sales, covered = own.covered + mk.covered;
  const coverage = div(covered, sales);
  const ok = coverage != null && coverage >= MIN_COST_COVERAGE;
  // Uncovered sales (at most 10%) are extrapolated at the covered cost ratio.
  const scale = ok ? 1 / coverage : null;
  const cogs = scale == null ? null : (own.cogs + mk.cogs) * scale;
  const variable = scale == null ? null : (own.variable + mk.variable) * scale;
  const grossProfit = cogs == null ? null : sales - cogs;
  const contributionBeforeAds = grossProfit == null || variable == null ? null : grossProfit - variable;
  const marginPct = div(contributionBeforeAds, sales);
  return { sales, coverage, cogs, variable, grossProfit, contributionBeforeAds, marginPct, breakEvenRoas: breakEvenRoas(marginPct), variableCostsKnown: own.sales === 0 || own.variable_covered / own.sales >= MIN_COST_COVERAGE };
}

export async function kpis(q: Q, brandId: string, s: Span) {
  const p = [brandId, s.since, s.until];
  const o = (await q.one(`${ORDER_CTE} select count(*) orders, coalesce(sum(net_sales),0) net_sales, coalesce(sum(gross_sales),0) gross_sales, coalesce(sum(discounts),0) discounts,
     coalesce(sum(refunds),0) refunds, coalesce(sum(taxes),0) taxes, coalesce(sum(shipping),0) shipping, coalesce(sum(total),0) total,
     count(distinct customer_id) filter (where customer_type='new') new_customers, count(distinct customer_id) filter (where customer_type='returning') returning_customers,
     count(*) filter (where customer_type='unknown') unknown_orders, coalesce(sum(net_sales) filter (where customer_type='new'),0) new_revenue,
     coalesce(sum(net_sales) filter (where financial_status in ('PENDING','AUTHORIZED','PARTIALLY_PAID')),0) unpaid from o`, p))!;
  const platforms = await q(`select platform, sum(spend) spend, sum(impressions) impressions, sum(clicks) clicks, sum(purchases) purchases, sum(purchase_value) value
     from daily_ad_metrics where brand_id=$1 and level='campaign' and date between $2 and $3 group by 1 order by 1`, p);
  const has = (await q.one(`select exists(select 1 from orders where brand_id=$1) shop, exists(select 1 from daily_ad_metrics where brand_id=$1) ads`, [brandId]))!;
  const market = await q("select channel, sum(net_sales) sales from marketplace_sales where brand_id=$1 and date between $2 and $3 group by 1", p);
  const other = (await q.one("select coalesce(sum(amount),0) v from marketing_costs where brand_id=$1 and date between $2 and $3", p))!.v;
  const profit = await profitability(q, brandId, s);
  const spend = has.ads ? platforms.reduce((a, r) => a + r.spend, 0) : null;
  const shopify = has.shop ? o.net_sales : null;
  const marketSales = market.reduce((a, r) => a + r.sales, 0);
  const revenue = shopify == null && !market.length ? null : (shopify ?? 0) + marketSales;
  const marketing = spend == null && !other ? null : (spend ?? 0) + other;
  const dtcSpend = spend == null ? null : platforms.filter((r) => r.platform !== "blinkit").reduce((a, r) => a + r.spend, 0);
  const blinkitSpend = platforms.find((r) => r.platform === "blinkit")?.spend ?? 0;
  const orders = has.shop ? o.orders : null;
  const newCustomers = has.shop && o.unknown_orders <= o.orders * 0.1 ? o.new_customers : null;
  const cb = profit.contributionBeforeAds;
  return {
    spend, revenue, shopify, marketSales, marketing, otherMarketing: other, orders,
    blendedRoas: roas(revenue, spend), dtcRoas: roas(shopify, dtcSpend), mer: roas(revenue, marketing), aov: aov(shopify, orders),
    cpa: cpa(dtcSpend, orders), cac: cac(dtcSpend, newCustomers), newCustomers, returningCustomers: newCustomers == null ? null : o.returning_customers,
    unknownOrders: o.unknown_orders, newRevenue: has.shop ? o.new_revenue : null,
    grossProfit: profit.grossProfit, contributionProfit: cb == null || marketing == null ? null : cb - marketing, profit,
    grossSales: has.shop ? o.gross_sales : null, discounts: o.discounts, refunds: o.refunds, taxes: o.taxes, shipping: o.shipping, total: o.total, unpaid: o.unpaid,
    platforms: platforms.map((r): Row => ({ ...r, roas: roas(r.value, r.spend), cpa: cpa(r.spend, r.purchases) })),
    notes: [
      ...(blinkitSpend > 0 && !market.some((m) => m.channel === "blinkit") ? ["Blinkit ad spend is included, but Blinkit sales have not been imported, so blended ROAS and MER are understated. Import marketplace sales under Data sources."] : []),
      ...(profit.coverage != null && profit.coverage < MIN_COST_COVERAGE ? [`Profit is hidden because only ${Math.round(profit.coverage * 100)}% of sales have a product cost. Add costs in Products and profit.`] : []),
      ...(profit.coverage != null && profit.coverage >= MIN_COST_COVERAGE && !profit.variableCostsKnown ? ["Contribution profit includes product cost only: packaging, shipping and fee costs are not set for most products, so it is overstated."] : []),
      ...(has.shop && newCustomers == null && o.orders > 0 ? ["New and returning customers and CAC are hidden: over 10% of orders have no customer history."] : []),
      ...(o.unpaid > 0 ? [`Revenue includes orders that are not paid yet (for example COD): ${new Intl.NumberFormat("en-IN", { style: "currency", currency: (await q.one("select currency from brands where id=$1", [brandId]))!.currency, maximumFractionDigits: 0 }).format(o.unpaid)}.`] : []),
    ],
  };
}
export type Kpis = Awaited<ReturnType<typeof kpis>>;

export async function dailySeries(q: Q, brandId: string, s: Span) {
  return (await q(`${ORDER_CTE}, d as (select generate_series($2::date,$3::date,'1 day')::date date),
    os as (select date, count(*) orders, sum(net_sales) sales, count(distinct customer_id) filter (where customer_type='new') new_customers,
      sum(net_sales) filter (where customer_type='new') new_revenue, sum(net_sales) filter (where customer_type='returning') returning_revenue from o group by 1),
    ms as (select date, sum(net_sales) sales from marketplace_sales where brand_id=$1 and date between $2 and $3 group by 1),
    ads as (select date, sum(spend) spend, sum(spend) filter (where platform='meta') meta, sum(spend) filter (where platform='google') google, sum(spend) filter (where platform='blinkit') blinkit
      from daily_ad_metrics where brand_id=$1 and level='campaign' and date between $2 and $3 group by 1)
    select d.date, coalesce(os.orders,0) orders, coalesce(os.sales,0)+coalesce(ms.sales,0) revenue, coalesce(ads.spend,0) spend, coalesce(meta,0) meta, coalesce(google,0) google, coalesce(blinkit,0) blinkit,
      coalesce(new_customers,0) new_customers, coalesce(new_revenue,0) new_revenue, coalesce(returning_revenue,0) returning_revenue
    from d left join os using(date) left join ms using(date) left join ads using(date) order by 1`, [brandId, s.since, s.until]))
    .map((r): Row => ({ ...r, roas: div(r.revenue, r.spend), cac: div(r.meta + r.google, r.new_customers) }));
}

/** Last-click channel of actual Shopify orders, from Shopify's own order UTM data. */
export const orderChannels = (q: Q, brandId: string, s: Span) => q(`select coalesce(a.channel,'Untracked') channel, count(*) orders, sum(o.net_sales) revenue
  from orders o left join attribution_records a on a.order_id=o.id where o.brand_id=$1 and o.date between $2 and $3 and ${VALID_ORDER} group by 1 order by 3 desc`, [brandId, s.since, s.until]);

const SUMS = `sum(m.spend) spend, sum(m.impressions) impressions, sum(m.clicks) clicks, sum(m.link_clicks) link_clicks, sum(m.landing_page_views) lpv, sum(m.add_to_cart) atc,
  sum(m.initiate_checkout) ic, sum(m.purchases) purchases, sum(m.purchase_value) value, sum(m.video_3s) video_3s, sum(m.thruplays) thruplays`;

export const campaignRows = (q: Q, brandId: string, s: Span) => q(`select c.*, a.name account_name, a.currency, (select method from integrations i where i.id=a.integration_id) integration_method, ${SUMS}, avg(m.impression_share) impression_share, avg(m.lost_is_budget) lost_is_budget, avg(m.lost_is_rank) lost_is_rank,
   (select frequency from reach_windows w where w.level='campaign' and w.entity_id=c.id and w.window_days=7 order by as_of desc limit 1) frequency_7d
  from campaigns c join ad_accounts a on a.id=c.ad_account_id left join daily_ad_metrics m on m.entity_id=c.id and m.level='campaign' and m.date between $2 and $3
  where c.brand_id=$1 group by c.id,a.id order by sum(m.spend) desc nulls last, c.name`, [brandId, s.since, s.until]);

export const adSetRows = (q: Q, brandId: string, s: Span, campaignId?: string) => q(`select e.*, c.name campaign_name, c.objective, ${SUMS},
   (select frequency from reach_windows w where w.level='ad_set' and w.entity_id=e.id and w.window_days=7 order by as_of desc limit 1) frequency_7d
  from ad_sets e join campaigns c on c.id=e.campaign_id left join daily_ad_metrics m on m.entity_id=e.id and m.level='ad_set' and m.date between $2 and $3
  where e.brand_id=$1 and ($4::uuid is null or e.campaign_id=$4) group by e.id,c.id order by sum(m.spend) desc nulls last`, [brandId, s.since, s.until, campaignId ?? null]);

export const adRows = (q: Q, brandId: string, s: Span, campaignId?: string) => q(`select e.*, c.name campaign_name, c.objective, c.status campaign_status, g.name ad_set_name, cr.format, cr.primary_text, cr.headline, cr.description, cr.cta,
   cr.destination_url, cr.hook, cr.angle, cr.persona, cr.product, cr.offer, cr.funnel_stage, cr.quality_score, cr.quality,
   (select url from creative_assets x where x.creative_id=cr.id and x.url is not null order by type limit 1) preview_url, ${SUMS}
  from ads e join campaigns c on c.id=e.campaign_id join ad_sets g on g.id=e.ad_set_id left join creatives cr on cr.id=e.creative_id
  left join daily_ad_metrics m on m.entity_id=e.id and m.level='ad' and m.date between $2 and $3
  where e.brand_id=$1 and ($4::uuid is null or e.campaign_id=$4) group by e.id,c.id,g.id,cr.id order by sum(m.spend) desc nulls last`, [brandId, s.since, s.until, campaignId ?? null]);

export const productRows = (q: Q, brandId: string, s: Span) => q(`with l as (${LINE_COSTS}) select p.id, coalesce(p.title, l.title) title, count(distinct l.order_id) orders, sum(l.units) units, sum(l.net_sales) sales,
   case when bool_and(l.unit_cogs is not null or l.units=0) then sum(l.net_sales)-coalesce(sum(l.unit_cogs*l.units),0) end gross_profit,
   case when bool_and(l.unit_cogs is not null or l.units=0) then sum(l.net_sales)-coalesce(sum(l.unit_cogs*l.units),0)-sum(l.variable) end contribution,
   (select sum(quantity) from (select distinct on (i.variant_id) i.quantity from inventory i join product_variants v on v.id=i.variant_id where v.product_id=p.id and v.tracked order by i.variant_id,i.date desc) z) stock
  from l left join product_catalog p on p.id=l.product_id group by p.id, coalesce(p.title,l.title) order by sum(l.net_sales) desc`, [brandId, s.since, s.until]);

/** What Google Analytics saw per product, for all traffic. Kept apart from Shopify sales, which stay the truth for orders. */
export const itemRows = (q: Q, brandId: string, s: Span) => q(`select item_id, max(item_name) title, sum(viewed) viewed, sum(added) added, sum(purchased) purchased, sum(revenue) revenue, sum(added)/nullif(sum(viewed),0) cart_rate, sum(purchased)/nullif(sum(added),0) buy_rate
  from item_performance where brand_id=$1 and date between $2 and $3 group by item_id order by sum(viewed) desc limit 200`, [brandId, s.since, s.until]);

export const FUNNEL = ["impressions", "clicks", "landing_page_views", "product_views", "add_to_cart", "checkout", "payment_attempt", "purchase"] as const;
/**
 * Impressions/clicks/LPV come from ad platforms; product views to checkout from GA4 (all traffic);
 * payment attempts and purchases from Shopify. Ratios are only calculated between stages of the same source.
 */
export async function funnel(q: Q, brandId: string, s: Span) {
  const p = [brandId, s.since, s.until];
  const ads = (await q.one(`select sum(spend) spend, sum(impressions) impressions, sum(coalesce(link_clicks,clicks)) clicks, sum(landing_page_views) lpv, sum(view_content) vc, sum(add_to_cart) atc,
    sum(initiate_checkout) ic, sum(add_payment_info) api, sum(purchases) purchases, sum(engagements) engagements, sum(video_3s) video_3s, sum(thruplays) thruplays, sum(video_p25) p25, sum(video_p50) p50, sum(video_p75) p75, sum(video_p100) p100, sum(leads) leads,
    sum(impressions) filter (where video_3s is not null) video_impressions
    from daily_ad_metrics where brand_id=$1 and level='campaign' and platform<>'blinkit' and date between $2 and $3`, p))!;
  const ga = (await q.one(`select sum(sessions) sessions, sum(engaged_sessions) engaged, sum(returning_users) returning_users, sum(product_views) views, sum(add_to_carts) atc, sum(checkouts) ic, sum(payment_info) api, sum(purchases) purchases
    from sessions where brand_id=$1 and dimension='total' and value='' and date between $2 and $3`, p))!;
  const shop = (await q.one(`select count(*) orders, count(*) filter (where financial_status in ('PAID','PARTIALLY_PAID','PARTIALLY_REFUNDED','REFUNDED')) paid from orders o where brand_id=$1 and date between $2 and $3 and ${VALID_ORDER}`, p))!;
  const pay = (await q.one(`select count(*) attempts, count(*) filter (where status='SUCCESS') ok, count(*) filter (where status in ('FAILURE','ERROR')) failed from payment_transactions where brand_id=$1 and kind in ('SALE','AUTHORIZATION') and date between $2 and $3`, p))!;
  const ab = (await q.one(`select count(*) n, count(*) filter (where completed_at is null) open, sum(total) filter (where completed_at is null) value from abandoned_checkouts where brand_id=$1 and date between $2 and $3`, p))!;
  const events = await q("select event, source, sum(count) n from funnel_events where brand_id=$1 and date between $2 and $3 group by 1,2", p);
  return { ads, ga, shop: { orders: shop.orders, paid: shop.paid }, pay, abandoned: ab, events, useGa: ga.sessions != null };
}
export type Funnel = Awaited<ReturnType<typeof funnel>>;
export function funnelStages(f: Funnel, prev?: Funnel) {
  const vals = (x: Funnel) => {
    const g = x.useGa, site = g ? "GA4" : "Ad pixel", src = g ? x.ga : x.ads;
    return [["Impressions", x.ads.impressions, "Ad platforms"], ["Clicks", x.ads.clicks, "Ad platforms"], ["Landing page views", g ? x.ga.sessions : x.ads.lpv, g ? "GA4 sessions" : "Ad pixel"],
      ["Product views", g ? x.ga.views : x.ads.vc, site], ["Add to cart", src.atc, site], ["Checkout started", src.ic, site],
      ["Payment attempt", x.pay.attempts || null, "Shopify"], ["Purchase", g ? x.ga.purchases : x.ads.purchases, site]] as [string, number | null, string][];
  };
  const now = vals(f), before = prev ? vals(prev) : null;
  const family = (s: string) => (s.startsWith("GA4") ? "GA4" : s);
  return now.map(([name, count, source], i) => {
    // Compare with the nearest earlier stage measured by the same system.
    const base = (v: typeof now) => { for (let j = i - 1; j >= 0; j--) if (v[j][1] != null && family(v[j][2]) === family(source)) return v[j]; return null; };
    const b = base(now), pb = before ? base(before) : null;
    const rate = b ? div(count, b[1]) : null, prevRate = pb && before ? div(before[i][1], pb[1]) : null;
    return { name, count, source, from: b?.[0] ?? null, rate, drop: rate == null ? null : 1 - rate, prevRate, prevCount: before?.[i][1] ?? null, costPer: div(f.ads.spend, count) };
  });
}
