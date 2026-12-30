import type { Q, Row } from "../db";
import { div, twoPropP } from "../metrics/formulas";
import { VALID_ORDER } from "../metrics/queries";
import type { Range } from "../metrics/range";

/** Cash on delivery always "succeeds" at checkout, so it is kept out. Judged per attempt: a card that fails before the shopper switches to cash is still a failed payment. */
const ONLINE = "t.kind in ('SALE','AUTHORIZATION') and case when t.gateway is null then coalesce(o.is_cod,false)=false else t.gateway !~* 'cash on delivery|\\mcod\\M' end";
export async function checkoutInsight(q: Q, brandId: string, r: Range) {
  const span = async (since: string, until: string) => {
    const p = [brandId, since, until];
    const g = (await q.one("select sum(checkouts) started, sum(payment_info) payment, sum(purchases) purchases, sum(add_to_carts) carts from sessions where brand_id=$1 and dimension='total' and date between $2 and $3", p))!;
    const s = (await q.one(`select count(*) orders from orders o where brand_id=$1 and date between $2 and $3 and ${VALID_ORDER}`, p))!, a = (await q.one("select count(*) n, count(*) filter (where completed_at is null) open, sum(total) filter (where completed_at is null) value from abandoned_checkouts where brand_id=$1 and date between $2 and $3", p))!;
    const t = (await q.one(`select count(*) attempts, count(*) filter (where t.status='SUCCESS') ok, count(*) filter (where t.status in ('FAILURE','ERROR')) failed from payment_transactions t left join orders o on o.id=t.order_id where t.brand_id=$1 and t.date between $2 and $3 and ${ONLINE}`, p))!;
    // GA4 counts every started checkout. Without it, only checkouts where the shopper left contact details are known.
    const started = g.started ?? (a.n ? s.orders + a.open : null), done = g.started != null ? g.purchases : s.orders;
    return { started, done, source: g.started != null ? "GA4" : a.n ? "Shopify checkouts with contact details" : null, completion: div(done, started), carts: g.carts, attempts: t.attempts, ok: t.ok, failed: t.failed, success: t.attempts ? t.ok / t.attempts : null, open: a.open, openValue: a.value };
  };
  const now = await span(r.since, r.until), prev = await span(r.prevSince, r.prevUntil), p = [brandId, r.since, r.until];
  const gateways = (await q(`select coalesce(t.gateway,'Unknown') gateway, count(*) attempts, count(*) filter (where t.status='SUCCESS') ok, count(*) filter (where t.status in ('FAILURE','ERROR')) failed, sum(t.amount) filter (where t.status in ('FAILURE','ERROR')) failed_value from payment_transactions t left join orders o on o.id=t.order_id where t.brand_id=$1 and t.date between $2 and $3 and t.kind in ('SALE','AUTHORIZATION') group by 1 order by 2 desc`, p)).map((x): Row => ({ ...x, rate: x.ok / x.attempts }));
  const errors = await q(`select coalesce(t.error_code,'No reason given') code, count(*) n from payment_transactions t left join orders o on o.id=t.order_id where t.brand_id=$1 and t.date between $2 and $3 and t.status in ('FAILURE','ERROR') and ${ONLINE} group by 1 order by 2 desc limit 8`, p);
  const daily = (await q(`select d.date::text date, s.checkouts started, s.purchases done, t.attempts, t.ok from (select generate_series($2::date,$3::date,'1 day')::date date) d left join sessions s on s.brand_id=$1 and s.dimension='total' and s.date=d.date
     left join (select t.date, count(*) attempts, count(*) filter (where t.status='SUCCESS') ok from payment_transactions t left join orders o on o.id=t.order_id where t.brand_id=$1 and ${ONLINE} group by 1) t on t.date=d.date order by 1`, p)).map((x): Row => ({ date: x.date, completion: div(x.done, x.started), success: div(x.ok, x.attempts), attempts: x.attempts }));
  const devices = (await q("select value device, sum(sessions) sessions, sum(purchases) purchases from sessions where brand_id=$1 and dimension='device' and date between $2 and $3 group by 1 order by 2 desc", p)).map((x): Row => ({ ...x, rate: div(x.purchases, x.sessions) }));
  const worse = now.success != null && prev.success != null && now.attempts >= 50 && prev.attempts >= 50 && now.success < prev.success - 0.02 && twoPropP(now.ok, now.attempts, prev.ok, prev.attempts) < 0.05;
  const slower = now.completion != null && prev.completion != null && now.started! >= 100 && prev.started! >= 100 && now.completion < prev.completion * 0.9 && twoPropP(now.done!, now.started!, prev.done!, prev.started!) < 0.05;
  return { now, prev, gateways, errors, daily, devices, worse, slower };
}
