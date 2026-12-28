import type { Q, Row } from "../db";
import { div, twoPropP } from "../metrics/formulas";
import { VALID_ORDER } from "../metrics/queries";
import { runAudit } from "./audit";
import { fatigued } from "./creative";
import { collapse, linkClicks, money, pct, rank, type Ctx, type Finding } from "./common";

/** Drops that would be surprising for a direct-to-consumer store. Used only when the account has no better history. */
const FLOOR = { atc: 0.03, checkout: 0.3, purchase: 0.35, paySuccess: 0.85, lpv: 0.65 };

export async function findLeaks(q: Q, c: Ctx): Promise<Finding[]> {
  const out: Finding[] = collapse(runAudit(c)).filter((f) => f.severity !== "low"), cur = c.brand.currency, days = `${c.range.since} to ${c.range.until}`;
  const add = (f: Partial<Finding> & Pick<Finding, "id" | "area" | "problem" | "evidence" | "severity" | "fix" | "confidence" | "cause" | "impact" | "verify">) =>
    out.push({ level: f.area === "tracking" ? "Tracking" : f.area === "checkout" ? "Checkout" : f.area === "website" ? "Website" : "Account", entity: "Whole store", sample: days, moneyAtRisk: null, ...f });
  const f = c.funnel, g = f.ga, pg = c.prevFunnel.ga, aov = c.aov ?? 0;

  // Website and checkout, measured in GA4.
  const step = (id: string, area: Finding["area"], label: string, a: number | null, b: number | null, pa: number | null, pb: number | null, floor: number, next: number, fix: string, cause: string) => {
    if (a == null || b == null || a < 200) return;
    const rate = b / a, prev = div(pb, pa);
    const fell = prev != null && pa! >= 200 && rate < prev * 0.8 && twoPropP(b, a, pb!, pa!) < 0.05;
    const low = rate < floor;
    if (!fell && !low) return;
    const goal = fell ? prev! : floor, lost = Math.max(0, (goal - rate) * a * next * aov);
    add({ id, area, problem: label, evidence: `${pct(rate)} (${b.toLocaleString("en-IN")} of ${a.toLocaleString("en-IN")})${prev != null ? `; previous period ${pct(prev)}` : ""}${low && !fell ? `; reference level ${pct(floor, 0)}` : ""}.`, severity: fell && low ? "critical" : "high", confidence: fell ? "high" : "medium", moneyAtRisk: lost || null, fix, cause,
      impact: lost ? `Returning to ${pct(goal)} is worth about ${money(lost * 0.5, cur)} to ${money(lost, cur)} in sales over a similar period.` : "More orders from the same traffic.", verify: `Rate returns to ${pct(goal)} over at least 200 visitors at this step.` });
  };
  const icBuy = div(g.purchases, g.ic) ?? 0, atcIc = div(g.ic, g.atc) ?? 0;
  step("site-atc", "website", "Product viewers do not add to cart", g.views, g.atc, pg.views, pg.atc, FLOOR.atc, atcIc * icBuy, "Review the top product pages on mobile: price, delivery time, reviews, images and one clear button.", "Unclear price or value, weak images or missing trust signals. Open the pages to confirm; analytics cannot see which.");
  step("site-ic", "website", "Carts do not start checkout", g.atc, g.ic, pg.atc, pg.ic, FLOOR.checkout, icBuy, "Show shipping cost and delivery date in the cart, and remove distractions before checkout.", "Unexpected shipping cost or a coupon search.");
  step("co-buy", "checkout", "Checkouts do not become purchases", g.ic, g.purchases, pg.ic, pg.purchases, FLOOR.purchase, 1, "Place a test order with UPI, card and COD, then fix the first step that fails.", "Payment failures, surprise costs or missing payment methods.");

  const meta = c.campaigns.filter((r) => r.platform === "meta" && r.lpv != null);
  const mc = meta.reduce((a, r) => a + linkClicks(r), 0), ml = meta.reduce((a, r) => a + r.lpv, 0);
  if (mc >= 500 && ml / mc < FLOOR.lpv) add({ id: "lpv", area: "website", problem: "Ad clicks leave before the page loads", evidence: `${pct(ml / mc)} of ${mc.toLocaleString("en-IN")} Meta link clicks reach the page (reference level ${pct(FLOOR.lpv, 0)}).`, severity: "high", confidence: "medium", moneyAtRisk: meta.reduce((a, r) => a + r.spend, 0) * (FLOOR.lpv - ml / mc), fix: "Test the top landing page in PageSpeed Insights on mobile; compress images and remove unused apps.", cause: "Slow mobile loading, or a pixel that fires late.", impact: "More visits from the same spend.", verify: `Landing page views reach ${pct(FLOOR.lpv, 0)} of link clicks.` });

  // Payments, from Shopify transactions.
  if (f.pay.attempts >= 30) {
    const ok = f.pay.ok / f.pay.attempts, pp = c.prevFunnel.pay, prev = div(pp.ok, pp.attempts);
    if (ok < FLOOR.paySuccess || (prev && ok < prev - 0.05 && twoPropP(f.pay.ok, f.pay.attempts, pp.ok, pp.attempts) < 0.05)) {
      const top = await q("select coalesce(gateway,'unknown') gateway, coalesce(error_code,'no code') code, count(*) n from payment_transactions where brand_id=$1 and date between $2 and $3 and status in ('FAILURE','ERROR') group by 1,2 order by 3 desc limit 3", [c.brand.id, c.range.since, c.range.until]);
      add({ id: "pay", area: "checkout", problem: "Payments are failing", evidence: `${pct(ok)} of ${f.pay.attempts} attempts succeed${prev ? ` (previously ${pct(prev)})` : ""}. Most common: ${top.map((t) => `${t.gateway} ${t.code} (${t.n})`).join(", ")}.`, severity: "critical", confidence: "high", moneyAtRisk: f.pay.failed * aov, fix: "Send the gateway these error codes and enable a backup payment method.", cause: "Gateway errors, declined cards or timeouts.", impact: "Some failed buyers retry, so recovery is a part of the amount shown.", verify: `Payment success is above ${pct(FLOOR.paySuccess, 0)}.` });
    }
  }
  if (f.abandoned.n >= 30 && f.abandoned.open / f.abandoned.n > 0.75) add({ id: "abandon", area: "checkout", problem: "Many saved checkouts are never completed", evidence: `${f.abandoned.open} of ${f.abandoned.n} abandoned checkouts were not recovered, worth ${money(f.abandoned.value, cur)}.`, severity: "medium", confidence: "medium", moneyAtRisk: f.abandoned.value, fix: "Send a WhatsApp or email reminder within 1 hour and again after 24 hours.", cause: "No recovery flow, or a weak one.", impact: "Typically a small part of this value can be recovered.", verify: "Recovered checkouts increase." });

  // Out of stock products that are still advertised or selling.
  const oos = await q(`with stock as (select distinct on (i.variant_id) i.variant_id, i.quantity from inventory i join product_variants v on v.id=i.variant_id where v.brand_id=$1 and v.tracked order by i.variant_id,i.date desc)
    select p.title, v.title variant, sum(i.quantity) units, sum(i.net_sales) sales from order_items i join orders o on o.id=i.order_id join product_variants v on v.id=i.variant_id join product_catalog p on p.id=v.product_id join stock s on s.variant_id=v.id
    where o.brand_id=$1 and o.date between $2 and $3 and ${VALID_ORDER} and s.quantity<=0 group by 1,2 order by 4 desc limit 10`, [c.brand.id, c.range.since, c.range.until]);
  if (oos.length) add({ id: "oos", area: "checkout", problem: "Selling variants are out of stock", evidence: oos.map((o) => `${o.title}${o.variant ? ` / ${o.variant}` : ""}: ${o.units} sold in this period`).slice(0, 4).join("; ") + ".", severity: "high", confidence: "high", moneyAtRisk: oos.reduce((a, o) => a + o.sales, 0), fix: "Restock, or stop ads that send people to these variants.", cause: "Demand was higher than stock.", impact: "Protects sales at the recent rate.", verify: "Stock is above zero." });

  // Tracking.
  const adBuy = c.kpi.platforms.filter((p) => p.platform === "meta");
  const orders = c.kpi.orders ?? 0;
  if (g.purchases != null && orders >= 20) {
    const r = g.purchases / orders;
    if (r < 0.8 || r > 1.1) add({ id: "ga4", area: "tracking", problem: r < 0.8 ? "GA4 is missing purchases" : "GA4 counts purchases more than once", evidence: `GA4 has ${g.purchases} purchases and Shopify has ${orders} orders (${pct(r, 0)}).`, severity: r < 0.5 || r > 1.3 ? "high" : "medium", confidence: "high", fix: r < 0.8 ? "Check the GA4 purchase tag on the thank-you page, including COD orders and consent settings." : "Send transaction_id with every purchase and remove the second GA4 tag.", cause: r < 0.8 ? "Consent, ad blockers, or a missing tag." : "Two tags, or thank-you page reloads.", impact: "Correct channel decisions. This does not change sales.", verify: "GA4 purchases are 80% to 110% of Shopify orders." });
  }
  for (const m of adBuy) if (orders >= 20 && m.purchases != null && m.purchases > orders * 1.05) add({ id: "meta-over", area: "tracking", problem: "Meta reports more purchases than Shopify has orders", evidence: `Meta ${m.purchases}, Shopify ${orders}.`, severity: "high", confidence: "high", fix: "Send the same event_id from the Pixel and the Conversions API so Meta can remove duplicates.", cause: "Pixel and CAPI events are not deduplicated, or another store uses the same pixel.", impact: "Meta ROAS becomes trustworthy.", verify: "Meta purchases are below Shopify orders." });
  const gone = await q(`select c.platform, sum(m.spend) spend, sum(m.purchases) p from daily_ad_metrics m join campaigns c on c.id=m.campaign_id where m.brand_id=$1 and m.level='campaign' and m.date between $3::date-2 and $3::date and c.platform='meta' group by 1
    having coalesce(sum(m.purchases),0)=0 and sum(m.spend)>0 and (select coalesce(sum(purchases),0) from daily_ad_metrics where brand_id=$1 and level='campaign' and platform='meta' and date between $2::date and $3::date-3)>=10`, [c.brand.id, c.range.since, c.range.until]);
  if (gone.length && c.range.days >= 7) add({ id: "pixel-stop", area: "tracking", problem: "Meta purchase events stopped", evidence: `No purchases reported in the last 3 days of this range on ${money(gone[0].spend, cur)} spend, after a steady history.`, severity: "critical", confidence: "high", moneyAtRisk: gone[0].spend, fix: "Open Events Manager, use Test Events, and place a test order.", cause: "The pixel or Conversions API was removed or its token expired.", impact: "Meta cannot optimize for buyers without this event.", verify: "A test purchase appears in Events Manager." });
  const untagged = c.ads.filter((a) => a.spend > 0 && a.platform === "meta" && a.destination_url && !/utm_source=/i.test(a.destination_url + (a.attrs?.url_tags ?? "")));
  if (untagged.length) add({ id: "utm", area: "tracking", problem: "Ads without UTM tags", evidence: `${untagged.length} ads with spend have no utm_source, for example "${untagged[0].name}".`, severity: "medium", confidence: "high", fix: "Add URL parameters: utm_source=facebook&utm_medium=paid&utm_campaign={{campaign.name}}&utm_content={{ad.name}}.", cause: "URL parameters were not set when the ads were created.", impact: "Shopify orders can be matched to campaigns.", verify: "New orders show the campaign name in Shopify." });
  const un = (await q.one(`select count(*) n, count(*) filter (where a.order_id is null or a.channel in ('Untracked')) u from orders o left join attribution_records a on a.order_id=o.id where o.brand_id=$1 and o.date between $2 and $3 and ${VALID_ORDER}`, [c.brand.id, c.range.since, c.range.until]))!;
  if (un.n >= 50 && un.u / un.n > 0.4) add({ id: "attr", area: "tracking", problem: "Many orders have no traffic source", evidence: `${pct(un.u / un.n, 0)} of ${un.n} orders have no source.`, severity: "medium", confidence: "high", fix: "Check UTM tags and whether a third-party checkout drops them.", cause: "Missing UTMs or a checkout that loses the referrer.", impact: "Clearer channel decisions. This does not change sales.", verify: "Fewer than 25% of orders have no source." });

  for (const a of await fatigued(q, c.brand, c.range.until)) add({ id: `fatigue:${a.id}`, area: "advertising", level: "Ad", entity: a.name, entityId: a.id, campaignId: a.campaign_id, problem: "Creative fatigue", evidence: `CTR fell from ${pct(a.ctr_before, 2)} to ${pct(a.ctr_now, 2)} between the previous and last 7 days.`, sample: `${a.imp_now.toLocaleString("en-IN")} impressions in the last 7 days`, severity: "medium", confidence: a.p < 0.01 ? "high" : "medium", moneyAtRisk: a.spend_now * (1 - a.ctr_now / a.ctr_before), fix: "Launch 2 or 3 new variations of the same angle with a new opening.", cause: "The audience has seen this ad too often.", impact: "Brings CPC back towards its earlier level.", verify: "New variation beats the current CTR." });
  return rank(out);
}
