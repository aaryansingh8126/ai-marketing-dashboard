import { withOrg, withSystem, pool, upsert, type Row } from "../lib/db";
import { hashPassword } from "../lib/crypto";
import { storeAds, storeOrders, storeProducts } from "../lib/sync";
import { emptyAdData } from "../lib/connectors/types";
import { addDays, todayIn } from "../lib/metrics/range";
import { JOBS } from "../lib/jobs";

/** Fictional brand for product tours. The organization is flagged is_demo: a banner shows on every page and nothing can be published. */
let seed = 42; const rnd = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
const between = (a: number, b: number) => a + rnd() * (b - a), int = (a: number, b: number) => Math.floor(between(a, b + 1)), pois = (m: number) => { if (m > 60) return Math.max(0, Math.round(m + Math.sqrt(m) * (rnd() + rnd() + rnd() + rnd() - 2) * 1.7)); let k = 0, p = Math.exp(-m), s = p; const u = rnd(); while (u > s && k < 200) { k++; p *= m / k; s += p; } return k; };
const TZ = "Asia/Kolkata", DAYS = 95, EMAIL = "demo@example.com";
export async function seedDemo(password: string) {
  const today = todayIn(TZ), hash = await hashPassword(password);
  const { org, user } = await withSystem(async (q) => {
    await q("delete from organizations where is_demo"); await q("delete from users where email=$1", [EMAIL]);
    const org = (await q.one("insert into organizations(name,plan,is_demo) values('Demo organization','growth',true) returning id"))!.id, user = (await q.one("insert into users(email,name,password_hash) values($1,'Demo user',$2) returning id", [EMAIL, hash]))!.id;
    await q("insert into memberships values($1,$2,'owner')", [org, user]); return { org, user };
  });
  const brandId = await withOrg(org, async (q) => {
    const b = (await q.one(`insert into brands(org_id,name,website,currency,timezone,target_roas,target_cpa,daily_budget_cap,mode,guidelines,offers,personas,approved_domains,reviews) values($1,'Kesar & Clay (demo)','kesarandclay.example','INR',$2,3,450,30000,'assisted','Warm, honest, no medical claims.','Free shipping above ₹799','["Working women 25-40","New mothers","Gift buyers"]','{kesarandclay.example}','Demo brand: no real reviews.') returning id`, [org, TZ]))!.id;
    const P = [["Ubtan Face Wash", 449, 105, 900], ["Kumkumadi Night Oil", 899, 210, 420], ["Rose Clay Mask", 599, 140, 38], ["Glow Starter Kit", 1299, 360, 300], ["Hibiscus Hair Oil", 549, 130, 0]] as const;
    await storeProducts(q, b, P.map(([title, price, cost, stock], i) => ({ external_id: `p${i}`, title, handle: title.toLowerCase().replace(/ /g, "-"), url: `https://kesarandclay.example/products/${title.toLowerCase().replace(/ /g, "-")}`, status: "ACTIVE", product_type: "Skincare", variants: [{ external_id: `v${i}`, sku: `KC-${i + 1}`, title: null, price, unit_cost: cost, tracked: true, quantity: stock }] })), addDays(today, -1));
    await q("insert into product_costs(org_id,brand_id,sku,channel,cogs_pct,packaging,shipping,gateway_pct,returns_pct) values($1,$2,null,'shopify',24,18,62,2.2,3),($1,$2,null,'blinkit',24,12,0,0,1)", [org, b]);
    await q("update product_costs set marketplace_pct=28 where brand_id=$1 and channel='blinkit'", [b]);
    // name, objective, funnel, budget, ads: [name, format, angle, persona, ctr, cvr, share, fatigue]
    const META: [string, string, string, number, [string, string, string, string, number, number, number, boolean?][]][] = [
      ["Sales | Ubtan | Prospecting", "OUTCOME_SALES", "TOFU_S", 5200, [["Tan lines before-after demo", "Video", "Demonstration", "Working women 25-40", 0.019, 0.052, 0.45], ["Office commute tan story", "Video", "Problem/solution", "Working women 25-40", 0.017, 0.047, 0.35], ["Flat lay ingredients", "Image", "Ingredients", "Gift buyers", 0.009, 0.016, 0.2]]],
      ["Sales | Night Oil | Broad", "OUTCOME_SALES", "MOFU", 3400, [["Founder kitchen story", "Video", "Founder story", "New mothers", 0.015, 0.034, 0.5], ["7 night routine", "Carousel", "Demonstration", "Working women 25-40", 0.016, 0.03, 0.5, true]]],
      ["Sales | Kit | Interest stack", "OUTCOME_SALES", "MOFU", 2600, [["Kit unboxing trend", "Video", "Offer", "Gift buyers", 0.026, 0.006, 0.6], ["Festive gift static", "Image", "Offer", "Gift buyers", 0.011, 0.008, 0.4]]],
      ["Retargeting | Cart 14d", "OUTCOME_SALES", "BOFU", 1500, [["You left this behind", "Dynamic", "Reminder", "Working women 25-40", 0.024, 0.09, 1]]],
      ["Awareness | Reels reach", "OUTCOME_AWARENESS", "TOFU", 900, [["Clay pit film", "Video", "Brand story", "Working women 25-40", 0.004, 0.002, 1]]],
      ["Test | Hair Oil", "OUTCOME_SALES", "MOFU", 650, [["Hair fall question", "Video", "Problem/solution", "New mothers", 0.008, 0.0, 1]]]];
    const day = (i: number) => addDays(today, i - DAYS), wk = (d: string) => ([0, 6].includes(new Date(d).getUTCDay()) ? 1.18 : 1), d = emptyAdData(), buyers: Row[] = [];
    META.forEach(([name, objective, funnel, budget, ads], ci) => {
      const cid = `m${ci}`, sid = `ms${ci}`, start = ci === 5 ? DAYS - 12 : 0;
      d.campaigns.push({ external_id: cid, name, status: "ACTIVE", objective, daily_budget: budget, bid_strategy: "LOWEST_COST_WITHOUT_CAP", funnel_stage: funnel === "TOFU_S" ? null : funnel });
      d.adSets.push({ kind: "ad_set", campaign: cid, external_id: sid, name: `${ads[0][3]} | India`, status: "ACTIVE", optimization_goal: objective === "OUTCOME_AWARENESS" ? "REACH" : ci === 2 ? "LANDING_PAGE_VIEWS" : "OFFSITE_CONVERSIONS", learning_status: ci === 5 ? "FAIL" : "SUCCESS", targeting: { age_min: 22, age_max: 45, geo_locations: { countries: ["IN"] } } });
      const tot = new Map<string, Row>();
      ads.forEach(([an, format, angle, persona, ctr, cvr, share, tired], ai) => {
        const aid = `${cid}a${ai}`, product = ci === 0 ? 0 : ci === 1 ? 1 : ci === 2 ? 3 : ci === 5 ? 4 : int(0, 3), url = `https://kesarandclay.example/products/${P[product][0].toLowerCase().replace(/ /g, "-")}`;
        d.ads.push({ campaign: cid, adSet: sid, creative: aid, external_id: aid, name: an, status: "ACTIVE", attrs: ci === 5 ? {} : { url_tags: "utm_source=facebook&utm_medium=paid" } });
        d.creatives.push({ external_id: aid, format, angle, persona, funnel_stage: funnel.slice(0, 4), product: P[product][0], hook: an, tags_source: "user", primary_text: `Sample copy for "${an}". This is a fictional ad in the demo workspace.`, headline: P[product][0], cta: "SHOP_NOW", destination_url: url, assets: [] });
        for (let i = start; i < DAYS; i++) {
          const spend = budget * share * between(0.88, 1.06), imp = Math.round((spend / between(150, 190)) * 1000 * (ci === 3 ? 0.7 : ci === 4 ? 2 : 1)), decay = tired && i > DAYS - 9 ? 0.55 : 1, clicks = pois(imp * ctr * decay), lpv = Math.round(clicks * between(0.74, 0.84)), atc = pois(clicks * Math.max(cvr * 3.2, 0.02) * 1.1), ic = pois(atc * 0.55), pur = Math.min(ic, pois(clicks * cvr)), price = P[product][1] * 1.18;
          for (let k = 0; k < pur; k++) if (rnd() < 0.86) buyers.push({ day: day(i), product, ch: "Meta Ads", source: "facebook", medium: "paid", campaign: name });
          const vid = format === "Video", m: Row = { spend, impressions: imp, reach: Math.round(imp / 1.25), clicks: Math.round(clicks * 1.15), link_clicks: clicks, landing_page_views: lpv, view_content: Math.round(lpv * 0.8), add_to_cart: atc, initiate_checkout: ic, purchases: pur, purchase_value: pur * price, engagements: clicks * 3, video_3s: vid ? Math.round(imp * (ai === 0 ? 0.31 : 0.22)) : null, thruplays: vid ? Math.round(imp * 0.07) : null, video_p25: vid ? Math.round(imp * 0.16) : null, video_p50: vid ? Math.round(imp * 0.09) : null, video_p75: vid ? Math.round(imp * 0.05) : null, video_p100: vid ? Math.round(imp * 0.03) : null };
          d.metrics.push({ level: "ad", ext: aid, campaign: cid, date: day(i), ...m });
          const t = tot.get(day(i)) ?? {}; for (const [k, v] of Object.entries(m)) if (v != null) t[k] = (t[k] ?? 0) + v; tot.set(day(i), t);
        }
      });
      for (const [date, t] of tot) { d.metrics.push({ level: "campaign", ext: cid, campaign: cid, date, ...t }, { level: "ad_set", ext: sid, campaign: cid, date, ...t }); let left = 1; [["instagram / instagram_reels", 0.48], ["instagram / feed", 0.27], ["facebook / feed", 0.17], ["audience_network / classic", 0.08]].forEach(([value, s], n) => { left -= s as number; const buy = Math.round((t.purchases ?? 0) * [0.58, 0.26, 0.16, 0][n]); d.breakdowns.push({ campaign: cid, dimension: "placement", value, date, spend: t.spend * (s as number), impressions: Math.round(t.impressions * (s as number)), clicks: Math.round(t.clicks * (s as number)), purchases: buy, purchase_value: t.purchases ? (t.purchase_value / t.purchases) * buy : 0 }); }); }
      d.reach.push({ level: "campaign", ext: cid, campaign: cid, window_days: 7, as_of: addDays(today, -1), reach: 40000, impressions: 90000, frequency: ci === 3 ? 6.4 : 1.9 }, { level: "ad_set", ext: sid, campaign: cid, window_days: 7, as_of: addDays(today, -1), reach: 40000, impressions: 90000, frequency: ci === 3 ? 6.4 : 1.9 });
    });
    const base = { id: null, brand_id: b, timezone: TZ }; await storeAds(q, { ...base, platform: "meta" }, { id: "demo-meta", name: "Demo Meta account", currency: "INR", timezone: TZ }, d);
    const g = emptyAdData();
    ([["Brand search", 700, 0.21, 0.11, 6, "SEARCH", 0.34], ["Non-brand | face wash", 1900, 0.05, 0.022, 17, "SEARCH", 0.08], ["PMax | All products", 2400, 0.012, 0.03, 8, "PERFORMANCE_MAX", null]] as const).forEach(([name, budget, ctr, cvr, cpcv, type, lost], ci) => {
      const cid = `g${ci}`; g.campaigns.push({ external_id: cid, name, status: "ENABLED", objective: type, daily_budget: budget, bid_strategy: "MAXIMIZE_CONVERSION_VALUE", attrs: {} });
      if (type === "SEARCH") { g.adSets.push({ kind: "ad_group", campaign: cid, external_id: `gs${ci}`, name: `${name} ad group`, status: "ENABLED" }); g.ads.push({ campaign: cid, adSet: `gs${ci}`, creative: `ga${ci}`, external_id: `ga${ci}`, name: `${name} RSA`, status: "ENABLED" }); g.creatives.push({ external_id: `ga${ci}`, format: "Search text", headline: "Ubtan Face Wash | Kesar & Clay", destination_url: "https://kesarandclay.example/", assets: [] }); }
      for (let i = 0; i < DAYS; i++) { const spend = budget * between(0.85, 1.02), clicks = Math.round(spend / between(cpcv * 0.9, cpcv * 1.1)), pur = pois(clicks * cvr), m = { spend, impressions: Math.round(clicks / ctr), clicks, purchases: pur, purchase_value: pur * between(640, 820) }; for (let k = 0; k < pur; k++) if (rnd() < 0.88) buyers.push({ day: day(i), product: int(0, 3), ch: "Google Ads", source: "google", medium: "cpc", campaign: name });
        g.metrics.push({ level: "campaign", ext: cid, campaign: cid, date: day(i), ...m, ...(lost != null ? { impression_share: 0.9 - lost, lost_is_budget: lost, lost_is_rank: 0.1 } : {}) }); if (type === "SEARCH") g.metrics.push({ level: "ad_set", ext: `gs${ci}`, campaign: cid, date: day(i), ...m }, { level: "ad", ext: `ga${ci}`, adSet: `gs${ci}`, campaign: cid, date: day(i), ...m });
        if (ci === 1) for (const [value, s, c] of [["ubtan face wash", 0.4, 0.75], ["face wash for tan", 0.32, 0.25], ["free face wash sample", 0.28, 0]] as const) g.breakdowns.push({ campaign: cid, dimension: "search_term", value, date: day(i), spend: spend * s, impressions: Math.round(m.impressions * s), clicks: Math.round(clicks * s), purchases: Math.round(pur * c), purchase_value: Math.round(pur * c) * 700 }); }
    });
    await storeAds(q, { ...base, platform: "google" }, { id: "demo-google", name: "Demo Google account", currency: "INR", timezone: TZ }, g);
    const bl = emptyAdData(), sales: Row[] = []; bl.campaigns.push({ external_id: "b0", name: "Blinkit | Face wash search", status: "ACTIVE", objective: "SALES", daily_budget: 1200 });
    for (let i = 0; i < DAYS; i++) { const spend = between(1000, 1200), pur = pois(12); bl.metrics.push({ level: "campaign", ext: "b0", campaign: "b0", date: day(i), spend, impressions: int(9000, 12000), clicks: int(130, 180), purchases: pur, purchase_value: pur * 381 }); bl.breakdowns.push({ campaign: "b0", dimension: "sku", value: "KC-1", date: day(i), spend, impressions: 10000, clicks: 150, purchases: pur, purchase_value: pur * 381, attrs: { title: "Ubtan Face Wash" } }); const u = pois(24); sales.push({ brand_id: b, channel: "blinkit", date: day(i), sku: "KC-1", product_name: "Ubtan Face Wash", units: u, net_sales: u * 381, stock_status: "In stock" }); }
    await storeAds(q, { ...base, platform: "blinkit" }, { id: "demo-blinkit", name: "Demo Blinkit report", currency: "INR", timezone: TZ }, bl); await upsert(q, "marketplace_sales", ["brand_id", "channel", "date", "sku"], sales);
    for (let i = 0; i < DAYS; i++) for (let k = pois(11 * wk(day(i))); k > 0; k--) { const [ch, source, medium] = ([["Organic search", "google", null], ["Email", "klaviyo", "email"], ["Direct", "direct", null], ["WhatsApp / SMS", "whatsapp", "broadcast"], ["Untracked", null, null]] as const)[int(0, 4)]; buyers.push({ day: day(i), product: int(0, 3), ch, source, medium, campaign: null }); }
    buyers.sort((x, y) => (x.day < y.day ? -1 : 1)); const counts = new Map<string, number>(), pool: string[] = [], sess = new Map<string, number>(); let n = 0;
    const orders = buyers.map((x): Row => {
      const back = pool.length > 50 && rnd() < 0.27, c = back ? pool[int(0, pool.length - 1)] : `c${n}`; if (!back) pool.push(c); counts.set(c, (counts.get(c) ?? 0) + 1); sess.set(x.day, (sess.get(x.day) ?? 0) + 1);
      const [title, price] = P[x.product], qty = rnd() < 0.18 ? 2 : 1, gross = (price * qty) / 1.18, disc = rnd() < 0.35 ? gross * 0.1 : 0, ref = rnd() < 0.03 ? gross - disc : 0, net = gross - disc - ref, cod = rnd() < 0.38, ext = `d${n++}`, recent = x.day > addDays(today, -6), ok = { kind: "SALE", gateway: cod ? "Cash on Delivery (COD)" : "razorpay", amount: net, at: `${x.day}T08:00:00Z` };
      const fail = cod ? 0 : pois(recent ? 0.55 : 0.12);
      return { external_id: ext, name: `#${1000 + n}`, processed_at: `${x.day}T08:${String(n % 60).padStart(2, "0")}:00Z`, currency: "INR", gross_sales: gross, discounts: disc, refunds: ref, net_sales: net, taxes: net * 0.18, shipping: 0, total: net * 1.18, financial_status: ref ? "REFUNDED" : cod && recent ? "PENDING" : "PAID", fulfillment_status: "FULFILLED", gateway: ok.gateway, is_cod: cod, customer: { external_id: c, lifetime_orders: null as number | null }, items: [{ external_id: ext, title, sku: `KC-${x.product + 1}`, product: `p${x.product}`, variant: `v${x.product}`, quantity: qty, refunded_quantity: ref ? qty : 0, net_sales: net }],
        transactions: [...Array.from({ length: fail }, (_, f) => ({ ...ok, external_id: `${ext}f${f}`, status: "FAILURE", error_code: rnd() < 0.7 ? "PROCESSING_ERROR" : "CARD_DECLINED" })), { ...ok, external_id: `${ext}t`, status: "SUCCESS" }], attribution: { channel: x.ch, source: x.source, medium: x.medium, campaign: x.campaign, method: "demo" } };
    });
    for (const o of orders) o.customer.lifetime_orders = counts.get(o.customer.external_id)!;
    for (let i = 0; i < orders.length; i += 500) await storeOrders(q, b, null, orders.slice(i, i + 500), TZ);
    await upsert(q, "sessions", ["brand_id", "date", "dimension", "value"], [...sess].map(([date, o]) => { const dip = date > addDays(today, -6) ? 0.82 : 1, p = Math.round(o * 0.93), ic = Math.round(p / (0.5 * dip)), atc = Math.round(ic / 0.52), views = Math.round(atc / 0.115), s = Math.round(views / 0.68); return { brand_id: b, date, dimension: "total", value: "", sessions: s, engaged_sessions: Math.round(s * 0.57), users: Math.round(s * 0.86), returning_users: Math.round(s * 0.21), product_views: views, add_to_carts: atc, checkouts: ic, payment_info: Math.round(ic * 0.7), purchases: p, revenue: p * 620 }; }));
    await upsert(q, "abandoned_checkouts", ["brand_id", "external_id"], [...sess].flatMap(([date, o]) => Array.from({ length: Math.round(o * 0.5) }, (_, k) => ({ brand_id: b, external_id: `${date}-${k}`, date, total: int(449, 1500), completed_at: rnd() < 0.14 ? new Date(date) : null }))));
    await upsert(q, "marketing_costs", ["brand_id", "date", "category", "note"], [0, 30, 60].map((k) => ({ brand_id: b, date: addDays(today, -k - 2), category: "Agency and influencers", amount: 25000, note: "demo" })));
    for (const [platform, account] of [["meta", "Demo Meta account"], ["google", "Demo Google account"], ["shopify", "Demo store"], ["ga4", "Demo property"], ["blinkit", "Demo Blinkit report"]]) await q("insert into integrations(org_id,brand_id,platform,method,status,external_account_id,account_name,last_success_at,data_through) values($1,$2,$3,'csv','connected','demo',$4,now(),$5)", [org, b, platform, account, addDays(today, -1)]);
    return b as string;
  });
  await JOBS.analyse({ orgId: org, brandId }); await JOBS.daily({ orgId: org, brandId });
  return { org, user, brandId };
}
if (process.argv[1]?.endsWith("seed-demo.ts")) {
  const pw = process.env.DEMO_PASSWORD; if (!pw || pw.length < 10) { console.error("Set DEMO_PASSWORD (10+ characters)"); process.exit(1); }
  await seedDemo(pw); console.log(`Demo workspace ready. Sign in as ${EMAIL} with DEMO_PASSWORD.`); await pool().end(); process.exit(0);
}
