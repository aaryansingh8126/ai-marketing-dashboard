import type { Q, Row } from "../db";
import { div } from "../metrics/formulas";
import { addDays } from "../metrics/range";
import { productRows, VALID_ORDER, type Span } from "../metrics/queries";

/** Customers whose full history we hold. Someone with older orders outside the import would look "new", so they are left out and counted separately. */
const KNOWN = `h as (select o.customer_id, o.date, o.net_sales, o.processed_at, row_number() over (partition by o.customer_id order by o.processed_at,o.external_id) rn, count(*) over (partition by o.customer_id) held
   from orders o where o.brand_id=$1 and o.customer_id is not null and ${VALID_ORDER}),
  k as (select h.* from h join customers c on c.id=h.customer_id where c.lifetime_orders is not null and c.lifetime_orders<=h.held)`;

export async function customerInsight(q: Q, brandId: string) {
  const t = (await q.one(`with ${KNOWN}, p as (select customer_id, count(*) n, sum(net_sales) v, min(date) first, max(date) last from k group by 1)
    select count(*) customers, count(*) filter (where n>1) repeat, avg(v) ltv, avg(v) filter (where n>1) repeat_ltv, sum(n)::numeric/nullif(count(*),0) frequency,
     avg((last-first)::numeric/nullif(n-1,0)) filter (where n>1) gap, (select count(*) from customers where brand_id=$1)-count(*) unknown from p`, [brandId]))!;
  // A cohort is everyone whose first order fell in that month; cell n is the share who bought again n months later.
  const cells = await q(`with ${KNOWN}, f as (select customer_id, date_trunc('month',min(date))::date cohort from k group by 1)
    select f.cohort::text cohort, ((extract(year from k.date)-extract(year from f.cohort))*12+extract(month from k.date)-extract(month from f.cohort))::int m, count(distinct k.customer_id) n, sum(k.net_sales) v
    from k join f using(customer_id) group by 1,2 order by 1,2`, [brandId]);
  const by = new Map<string, Row>(); for (const c of cells) { const r = by.get(c.cohort) ?? { cohort: c.cohort, size: 0, value: 0, months: {} }; if (c.m === 0) r.size = c.n; r.months[c.m] = c.n; r.value += c.v; by.set(c.cohort, r); }
  // First order against second order, one pass per customer. A self-join over every order pair is far too slow for a real store.
  const next = await q(`with ${KNOWN}, r as (select o.id, o.customer_id, row_number() over (partition by o.customer_id order by o.processed_at,o.external_id) rn from orders o where o.brand_id=$1 and o.customer_id in (select customer_id from k) and ${VALID_ORDER}),
     i as materialized (select distinct r.customer_id, r.rn, coalesce(p.title,i.title) title from r join order_items i on i.order_id=r.id left join product_catalog p on p.id=i.product_id where r.rn<=2)
    select a.title first, b.title then, count(distinct a.customer_id) n from i a join i b on b.customer_id=a.customer_id and b.rn=2 where a.rn=1 and a.title<>b.title group by 1,2 having count(distinct a.customer_id)>=5 order by 3 desc limit 8`, [brandId]);
  return { ...t, repeatRate: div(t.repeat, t.customers), cohorts: [...by.values()].slice(-12), next } as Row;
}

export async function orderInsight(q: Q, brandId: string, s: Span) {
  const p = [brandId, s.since, s.until];
  const t = (await q.one(`select count(*) all_orders, count(*) filter (where cancelled_at is not null) cancelled, count(*) filter (where refunds>0 and cancelled_at is null) refunded, count(*) filter (where discounts>0 and cancelled_at is null) discounted,
     count(*) filter (where is_cod and cancelled_at is null) cod, count(*) filter (where is_cod=false and cancelled_at is null) prepaid, count(*) filter (where cancelled_at is null) valid,
     sum(net_sales) filter (where is_cod and cancelled_at is null) cod_sales, sum(net_sales) filter (where is_cod=false and cancelled_at is null) prepaid_sales,
     count(*) filter (where is_cod and refunds>0 and cancelled_at is null) cod_refunded, count(*) filter (where is_cod=false and refunds>0 and cancelled_at is null) prepaid_refunded,
     count(*) filter (where is_cod and cancelled_at is not null) cod_cancelled, count(*) filter (where is_cod=false and cancelled_at is not null) prepaid_cancelled,
     sum(gross_sales) filter (where cancelled_at is null) gross, sum(discounts) filter (where cancelled_at is null) discounts, sum(refunds) filter (where cancelled_at is null) refunds from orders where brand_id=$1 and not is_test and date between $2 and $3`, p))!;
  const pairs = await q(`with l as (select distinct o.id, coalesce(p.title,i.title) title from orders o join order_items i on i.order_id=o.id left join product_catalog p on p.id=i.product_id where o.brand_id=$1 and o.date between $2 and $3 and ${VALID_ORDER}),
     n as (select title, count(*) c from l group by 1) select a.title a, b.title b, count(*) n, count(*)::numeric/na.c share from l a join l b on b.id=a.id and a.title<b.title join n na on na.title=a.title group by 1,2,na.c having count(*)>=5 order by 3 desc limit 8`, p);
  return { ...t, pairs, cancelRate: div(t.cancelled, t.all_orders), refundRate: div(t.refunded, t.valid), refundValueRate: div(t.refunds, t.gross), discountRate: div(t.discounts, t.gross), codShare: div(t.cod, t.cod + t.prepaid) } as Row;
}

/** Product lists that say why each product is on them. Traffic per product comes from GA4, see `fewCarts`. */
/** Products many people open but few add to the cart: under 60% of the average rate, with at least 100 views. */
export function fewCarts(items: Row[]) { const v = items.reduce((n, r) => n + r.viewed, 0), avg = div(items.reduce((n, r) => n + r.added, 0), v); return { avg, rows: avg ? items.filter((r) => r.viewed >= 100 && r.cart_rate < avg * 0.6).slice(0, 5) : [] }; }
export function productLists(rows: Row[]) {
  const own = rows.filter((r) => r.id), sold = own.filter((r) => r.units >= 10), m = (r: Row) => div(r.contribution, r.sales);
  const top = (xs: Row[], v: (r: Row) => number | null) => xs.filter((r) => v(r) != null).sort((a, b) => v(b)! - v(a)!).slice(0, 5);
  return { best: top(own, (r) => r.sales), margin: top(sold, m), returned: top(sold.filter((r) => r.refund_rate > 0.05), (r) => r.refund_rate), low: top(sold.filter((r) => (m(r) ?? 1) < 0.25), (r) => -(m(r) ?? 0)) };
}
export async function productDetail(q: Q, brandId: string, s: Span) {
  const rows = await productRows(q, brandId, s), ref = await q(`select i.product_id id, sum(i.refunded_quantity)::numeric/nullif(sum(i.quantity),0) r, count(distinct o.customer_id) buyers,
     count(distinct o.customer_id) filter (where exists(select 1 from orders z join order_items y on y.order_id=z.id where z.customer_id=o.customer_id and y.product_id=i.product_id and z.processed_at<o.processed_at)) again
     from order_items i join orders o on o.id=i.order_id where o.brand_id=$1 and o.date between $2 and $3 and ${VALID_ORDER} group by 1`, [brandId, s.since, s.until]), by = new Map(ref.map((r) => [r.id, r]));
  return rows.map((r): Row => { const x = by.get(r.id); return { ...r, refund_rate: x?.r ?? null, buyers: x?.buyers ?? null, repeat_rate: div(x?.again, x?.buyers), margin: div(r.contribution, r.sales) }; });
}

export interface StockRow { id: string; title: string; stock: number | null; perDay: number; cover: number | null; adSpend: number; adClicks: number; adPurchases: number | null; margin: number | null; refundRate: number | null; flag: { tone: "bad" | "serious" | "warn"; text: string; act: string } | null }
/** Joins stock, sales speed and ad spend. Spend is linked through the ad's landing page, so ads that point to a collection or the home page are not counted. */
export async function inventory(q: Q, brandId: string, until: string): Promise<StockRow[]> {
  const s14 = addDays(until, -13), s7 = addDays(until, -6);
  const rows = await q(`with st as (select distinct on (i.variant_id) i.variant_id, i.quantity from inventory i join product_variants v on v.id=i.variant_id where v.brand_id=$1 order by i.variant_id,i.date desc),
     sk as (select v.product_id, sum(greatest(st.quantity,0)) qty from st join product_variants v on v.id=st.variant_id where v.tracked group by 1),
     sl as (select i.product_id, sum(i.quantity) n from order_items i join orders o on o.id=i.order_id where o.brand_id=$1 and o.date between $2 and $3 and ${VALID_ORDER} group by 1),
     ad as (select p.id product_id, sum(m.spend) spend, sum(coalesce(m.link_clicks,m.clicks)) clicks, sum(m.purchases) purchases from ads a join creatives c on c.id=a.creative_id join daily_ad_metrics m on m.entity_id=a.id and m.level='ad' and m.date between $4 and $3
       join product_catalog p on p.brand_id=$1 and p.handle is not null and split_part(split_part(c.destination_url,'?',1),'/products/',2)=p.handle where a.brand_id=$1 group by 1)
    select p.id,p.title,sk.qty stock,coalesce(sl.n,0)/14.0 perday,coalesce(ad.spend,0) spend,coalesce(ad.clicks,0) clicks,ad.purchases from product_catalog p left join sk on sk.product_id=p.id left join sl on sl.product_id=p.id left join ad on ad.product_id=p.id
    where p.brand_id=$1 and coalesce(p.status,'ACTIVE')='ACTIVE' order by coalesce(sl.n,0) desc, p.title limit 500`, [brandId, s14, until, s7]);
  const detail = new Map((await productDetail(q, brandId, { since: addDays(until, -29), until })).map((r) => [r.id, r])), avg = rows.reduce((a, r) => a + r.perday, 0) / (rows.length || 1);
  const clicks = rows.reduce((a, r) => a + (r.purchases != null ? r.clicks : 0), 0), buys = rows.reduce((a, r) => a + (r.purchases ?? 0), 0), base = div(buys, clicks);
  return rows.map((r) => {
    const d = detail.get(r.id), cover = r.stock == null || !r.perday ? null : r.stock / r.perday, margin = d?.margin ?? null; let flag: StockRow["flag"] = null;
    if (r.stock === 0 && r.spend > 0) flag = { tone: "bad", text: "Ads are paying for an out-of-stock product", act: "Pause these ads or send them to a product you can ship." };
    else if (cover != null && cover < 7 && r.perday >= avg) flag = { tone: "serious", text: `Best seller runs out in about ${Math.max(0, Math.floor(cover))} days`, act: "Reorder now, and do not raise its ad budget." };
    else if (cover != null && cover < 14) flag = { tone: "warn", text: `Runs out in about ${Math.floor(cover)} days`, act: "Plan a reorder." };
    else if (margin != null && margin < 0.2 && r.spend > 0) flag = { tone: "warn", text: "Low-margin product is being advertised", act: "Advertise a bundle or a higher-margin product instead." };
    else if (base && r.purchases != null && r.clicks >= 300 && r.purchases / r.clicks < base * 0.4) flag = { tone: "warn", text: "Many ad clicks, few orders", act: "Check price, reviews and the product page before spending more." };
    return { id: r.id, title: r.title, stock: r.stock, perDay: r.perday, cover, adSpend: r.spend, adClicks: r.clicks, adPurchases: r.purchases, margin, refundRate: d?.refund_rate ?? null, flag };
  }).sort((a, b) => (b.flag ? { bad: 3, serious: 2, warn: 1 }[b.flag.tone] : 0) - (a.flag ? { bad: 3, serious: 2, warn: 1 }[a.flag.tone] : 0) || (a.cover ?? 1e9) - (b.cover ?? 1e9));
}
