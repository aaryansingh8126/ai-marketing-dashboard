import { env } from "./env";
import { audit, upsert, withOrg, type Q, type Row } from "./db";
import { decrypt, encrypt, sha256 } from "./crypto";
import { AppError } from "./errors";
import { addDays, dateIn, todayIn } from "./metrics/range";
import { metaSync } from "./connectors/meta";
import { ga4Sync, googleRefresh, googleSync, searchConsoleQueries } from "./connectors/google";
import { ensureWebhooks, shopInfo, shopifyCheckouts, shopifyOrders, shopifyProducts, shopifyRefresh } from "./connectors/shopify";
import { PlatformError } from "./connectors/http";
import type { AdData, Creds, Window } from "./connectors/types";

/** Returns working credentials, renewing them first if they are about to expire. */
export async function credentials(orgId: string, integrationId: string): Promise<{ creds: Creds; integration: Row }> {
  return withOrg(orgId, async (q) => {
    // The row lock stops two jobs from spending the same single-use refresh token.
    const i = await q.one("select * from integrations where id=$1 for update", [integrationId]);
    if (!i?.credentials_enc) throw new AppError("This integration is not connected.");
    let creds = decrypt<Creds>(i.credentials_enc);
    if (creds.expiresAt && creds.expiresAt < Date.now() + 5 * 60_000) {
      if (!creds.refreshToken) throw new PlatformError("Access has expired. Reconnect this account.", i.platform, 401, true);
      creds = i.platform === "shopify" ? await shopifyRefresh(i.external_account_id, creds) : await googleRefresh(creds);
      await q("update integrations set credentials_enc=$2,token_expires_at=$3 where id=$1", [i.id, encrypt(creds), creds.expiresAt ? new Date(creds.expiresAt) : null]);
    }
    return { creds, integration: i };
  });
}

const HISTORY_DAYS = 365, LOOKBACK_DAYS = 28; // platforms revise conversions for up to 28 days
export async function runSync(orgId: string, integrationId: string, trigger: "manual" | "schedule" | "connect", backfill?: number) {
  const start = await withOrg(orgId, async (q) => {
    const i = await q.one("select i.*,b.timezone,b.currency brand_currency from integrations i join brands b on b.id=i.brand_id where i.id=$1", [integrationId]);
    if (!i) throw new AppError("Integration not found", 404);
    if (i.method !== "oauth" || !["connected", "error"].includes(i.status)) throw new AppError(`This integration cannot sync while its status is "${i.status}".`);
    // Another sync is running. A log older than 2 hours belongs to a crashed worker.
    await q("select pg_advisory_xact_lock(hashtext($1))", [integrationId]);
    await q("update sync_logs set status='failed',error='Interrupted',finished_at=now() where integration_id=$1 and status='running' and started_at<now()-interval '2 hours'", [integrationId]);
    if (await q.one("select 1 from sync_logs where integration_id=$1 and status='running'", [integrationId])) return null;
    const until = todayIn(i.timezone), since = backfill || !i.last_success_at ? addDays(until, -(backfill ?? HISTORY_DAYS)) : addDays(i.data_through ?? until, -LOOKBACK_DAYS);
    const log = await q.one("insert into sync_logs(org_id,integration_id,kind,trigger,since,until) values($1,$2,$3,$4,$5,$6) returning id", [orgId, integrationId, backfill || !i.last_success_at ? "backfill" : "incremental", trigger, since, until]);
    await q("update integrations set last_attempt_at=now() where id=$1", [integrationId]);
    return { i, w: { since, until } as Window, log: log!.id };
  });
  if (!start) return { status: "already_running" as const, records: 0, warnings: [] as string[] };
  const { i, w, log } = start;
  try {
    const { creds } = await credentials(orgId, integrationId);
    const { records, warnings, through }: { records: number; warnings: string[]; through?: string | null } = i.platform === "shopify" ? await syncShopify(orgId, i, creds, w) : i.platform === "ga4" ? await syncGa4(orgId, i, creds, w) : i.platform === "search_console" ? await syncSearchConsole(orgId, i, creds, w) : await syncAds(orgId, i, creds, w);
    await withOrg(orgId, async (q) => {
      await q("update sync_logs set status=$2,records=$3,detail=$4,finished_at=now() where id=$1", [log, warnings.length ? "partial" : "success", records, JSON.stringify({ warnings })]);
      await q("update integrations set status='connected',last_success_at=now(),data_through=coalesce($2,data_through),last_error=null where id=$1", [integrationId, through === undefined ? w.until : through]);
    });
    return { status: "success" as const, records, warnings };
  } catch (e) {
    const message = (e as Error).message, reauth = e instanceof PlatformError && e.reauth;
    await withOrg(orgId, async (q) => {
      await q("update sync_logs set status='failed',error=$2,finished_at=now() where id=$1", [log, message.slice(0, 2000)]);
      await q("update integrations set status=$2,last_error=$3 where id=$1", [integrationId, reauth ? "reauth_required" : "error", message.slice(0, 2000)]);
    });
    throw e;
  }
}

async function syncAds(orgId: string, i: Row, creds: Creds, w: Window) {
  const account = i.config.account; let fx = 1;
  if (account.currency && account.currency !== i.brand_currency) {
    fx = Number(i.config.fx_rate);
    if (!(fx > 0)) throw new AppError(`The ad account uses ${account.currency} but the brand reports in ${i.brand_currency}. Set an exchange rate for this integration first, so currencies are never mixed.`);
  }
  let records = 0; const warnings: string[] = [];
  // Entities are fetched with each window; long backfills are split so progress is saved.
  for (let until = w.until; until >= w.since; until = addDays(until, -90)) {
    const since = addDays(until, -89) > w.since ? addDays(until, -89) : w.since, d = await (i.platform === "meta" ? metaSync : googleSync)(creds, account, { since, until });
    records += await withOrg(orgId, (q) => storeAds(q, i as any, account, d, fx)); warnings.push(...d.warnings);
  }
  return { records, warnings: [...new Set(warnings)] };
}

const MONEY = ["spend", "purchase_value"];
export async function storeAds(q: Q, i: { id: string | null; brand_id: string; platform: string; timezone: string }, account: Row, d: AdData, fx = 1) {
  const b = { brand_id: i.brand_id, platform: i.platform }, conv = (r: Row, keys = MONEY) => { const o = { ...r }; for (const k of keys) if (o[k] != null) o[k] *= fx; return o; };
  const [acc] = await upsert(q, "ad_accounts", ["brand_id", "platform", "external_id"], [{ ...b, ...(i.id ? { integration_id: i.id } : {}), external_id: account.id, name: account.name, currency: account.currency, timezone: account.timezone }], ["id"]);
  // The app's own funnel_stage labels are not part of platform data, so upserts leave them alone.
  await upsert(q, "campaigns", ["ad_account_id", "external_id"], d.campaigns.map((c) => conv({ ...b, ad_account_id: acc.id, updated_at: new Date(), ...c }, ["daily_budget", "lifetime_budget"])));
  const cs = new Map((await q("select id,external_id from campaigns where ad_account_id=$1", [acc.id])).map((r) => [r.external_id, r.id]));
  await upsert(q, "ad_sets", ["campaign_id", "external_id"], d.adSets.filter((s) => cs.has(s.campaign)).map(({ campaign, ...s }) => conv({ ...b, campaign_id: cs.get(campaign), updated_at: new Date(), ...s }, ["daily_budget"])));
  const setRows = await q("select s.id,s.external_id,s.campaign_id from ad_sets s join campaigns c on c.id=s.campaign_id where c.ad_account_id=$1", [acc.id]), ss = new Map(setRows.map((r) => [r.external_id, r.id]));
  const cr = new Map((await upsert(q, "creatives", ["brand_id", "platform", "external_id"], d.creatives.map(({ assets: _a, ...c }) => ({ ...b, updated_at: new Date(), ...c })), ["id", "external_id"])).map((r) => [r.external_id, r.id]));
  await upsert(q, "creative_assets", ["creative_id", "type"], d.creatives.flatMap((c) => (c.assets ?? []).map((a: Row) => ({ creative_id: cr.get(c.external_id), ...a }))));
  await upsert(q, "ads", ["ad_set_id", "external_id"], d.ads.filter((a) => ss.has(a.adSet) && cs.has(a.campaign)).map(({ campaign, adSet, creative, ...a }) => ({ ...b, campaign_id: cs.get(campaign), ad_set_id: ss.get(adSet), creative_id: cr.get(creative) ?? null, updated_at: new Date(), ...a })));
  // The same Google ad ID can appear in several ad groups, so ads are looked up by ad group and ID.
  const adRows = await q("select a.id,a.external_id,s.external_id sx from ads a join ad_sets s on s.id=a.ad_set_id join campaigns c on c.id=a.campaign_id where c.ad_account_id=$1", [acc.id]);
  const ads = new Map<string, string>(); for (const r of adRows) { ads.set(`${r.sx}|${r.external_id}`, r.id); ads.set(r.external_id, r.id); }
  const entity = (m: Row) => (m.level === "campaign" ? cs.get(m.ext) : m.level === "ad_set" ? ss.get(m.ext) : ads.get(m.adSet ? `${m.adSet}|${m.ext}` : m.ext));
  const metrics = d.metrics.map(({ ext, campaign, adSet, ...m }) => conv({ ...b, campaign_id: cs.get(campaign), entity_id: entity({ level: m.level, ext, adSet }), updated_at: new Date(), ...m })).filter((m) => m.entity_id && m.campaign_id);
  await upsert(q, "daily_ad_metrics", ["level", "entity_id", "date"], metrics);
  await upsert(q, "ad_metric_breakdowns", ["campaign_id", "dimension", "value", "date"], d.breakdowns.filter((r) => cs.has(r.campaign)).map(({ campaign, ...r }) => conv({ ...b, campaign_id: cs.get(campaign), ...r })));
  await upsert(q, "reach_windows", ["level", "entity_id", "window_days", "as_of"], d.reach.map(({ ext, campaign: _c, ...r }) => ({ brand_id: i.brand_id, entity_id: entity({ level: r.level, ext }), ...r })).filter((r) => r.entity_id));
  if (i.id) await upsert(q, "raw_records", ["integration_id", "kind", "external_id"], d.raw.map((r) => ({ integration_id: i.id, kind: r.kind, external_id: r.id, payload: r.payload, fetched_at: new Date() })));
  await q(`insert into entity_snapshots(org_id,brand_id,level,entity_id,date,status,daily_budget) select org_id,brand_id,'campaign',id,$2,status,daily_budget from campaigns where ad_account_id=$1
    on conflict (level,entity_id,date) do update set status=excluded.status,daily_budget=excluded.daily_budget`, [acc.id, todayIn(i.timezone)]);
  return metrics.length + d.campaigns.length + d.adSets.length + d.ads.length;
}

async function syncShopify(orgId: string, i: Row, creds: Creds, w: Window) {
  const shop = i.external_account_id, tz = i.timezone, info = await shopInfo(shop, creds); let records = 0; const warnings: string[] = [];
  if (info.currencyCode !== i.brand_currency) throw new AppError(`The store uses ${info.currencyCode} but the brand reports in ${i.brand_currency}. Set the brand currency to ${info.currencyCode} in Settings.`);
  if (info.ianaTimezone !== tz) warnings.push(`Store time zone is ${info.ianaTimezone}; the brand uses ${tz}. Daily totals will differ from Shopify until they match.`);
  const store = await withOrg(orgId, async (q) => { if (info.primaryDomain?.host) await q("update brands set approved_domains=array(select distinct unnest(approved_domains||$2::text[])) where id=$1", [i.brand_id, [info.primaryDomain.host, shop]]); return (await upsert(q, "stores", ["brand_id", "domain"], [{ brand_id: i.brand_id, integration_id: i.id, domain: shop, currency: info.currencyCode }], ["id"]))[0].id; });
  const today = todayIn(tz);
  await shopifyProducts(shop, creds, async (p) => { await withOrg(orgId, (q) => storeProducts(q, i.brand_id, p, today)); records += p.length; });
  let long = 0;
  await shopifyOrders(shop, creds, w.since, async (o, raw) => { await withOrg(orgId, async (q) => { await storeOrders(q, i.brand_id, store, o, tz); await upsert(q, "raw_records", ["integration_id", "kind", "external_id"], raw.map((r) => ({ integration_id: i.id, kind: "order", external_id: r.id, payload: { ...r, customer: null }, fetched_at: new Date() }))); }); records += o.length; long += o.filter((x) => x.truncated).length; });
  if (long) warnings.push(`${long} orders have more than 50 lines; their totals are understated.`);
  try { await shopifyCheckouts(shop, creds, w.since, async (c) => { await withOrg(orgId, (q) => upsert(q, "abandoned_checkouts", ["brand_id", "external_id"], c.map(({ created, ...x }) => ({ brand_id: i.brand_id, date: dateIn(created, tz), ...x })))); records += c.length; }); }
  catch (e) { if ((e as PlatformError).reauth) throw e; warnings.push(`Abandoned checkouts unavailable: ${(e as Error).message}`); }
  // Shopify can only call a public https address. Without one, the 3-hour schedule still brings everything in.
  if (env().APP_URL.startsWith("https://")) try { await ensureWebhooks(shop, creds, `${env().APP_URL}/api/webhooks/shopify`); } catch (e) { if ((e as PlatformError).reauth) throw e; warnings.push(`Instant order updates are off, the regular schedule still runs: ${(e as Error).message}`); }
  if (!creds.scopes?.includes("read_all_orders") && w.since < addDays(w.until, -60)) warnings.push("Shopify only shares the last 60 days of orders until it approves the read_all_orders scope for this app.");
  return { records, warnings };
}
export async function storeProducts(q: Q, brandId: string, products: Row[], date: string) {
  const ids = new Map((await upsert(q, "product_catalog", ["brand_id", "external_id"], products.map(({ variants: _v, ...p }) => ({ brand_id: brandId, updated_at: new Date(), ...p })), ["id", "external_id"])).map((r) => [r.external_id, r.id]));
  const vs = products.flatMap((p) => p.variants.map((v: Row) => ({ ...v, product_id: ids.get(p.external_id) })));
  const vid = new Map((await upsert(q, "product_variants", ["brand_id", "external_id"], vs.map(({ quantity: _q, ...v }) => ({ brand_id: brandId, ...v })), ["id", "external_id"])).map((r) => [r.external_id, r.id]));
  await upsert(q, "inventory", ["variant_id", "date"], vs.filter((v) => v.quantity != null).map((v) => ({ variant_id: vid.get(v.external_id), date, quantity: v.quantity })));
}
export async function storeOrders(q: Q, brandId: string, storeId: string | null, all: Row[], tz: string) {
  // A customer erased at Shopify's request stays erased: their orders come back without them.
  const gone = new Set((await q("select customer_hash h from privacy_requests where brand_id=$1 and topic='customers/redact' and customer_hash=any($2)", [brandId, all.filter((o) => o.customer).map((o) => sha256(o.customer.external_id))])).map((r) => r.h));
  const orders = gone.size ? all.map((o) => (o.customer && gone.has(sha256(o.customer.external_id)) ? { ...o, customer: null } : o)) : all;
  const cust = new Map((await upsert(q, "customers", ["brand_id", "external_id"], orders.filter((o) => o.customer).map((o) => ({ brand_id: brandId, ...o.customer })), ["id", "external_id"])).map((r) => [r.external_id, r.id]));
  const ids = new Map((await upsert(q, "orders", ["brand_id", "external_id"], orders.map(({ customer, items: _i, transactions: _t, attribution: _a, truncated: _x, ...o }) => ({ brand_id: brandId, store_id: storeId, customer_id: customer ? cust.get(customer.external_id) : null, date: dateIn(o.processed_at, tz), updated_at: new Date(), ...o })), ["id", "external_id"])).map((r) => [r.external_id, r.id]));
  const map = async (t: string, ext: string[]) => new Map((await q(`select id,external_id from ${t} where brand_id=$1 and external_id=any($2)`, [brandId, ext.filter(Boolean)])).map((r) => [r.external_id, r.id]));
  const items = orders.flatMap((o) => o.items.map((x: Row) => ({ ...x, order_id: ids.get(o.external_id) })));
  const p = await map("product_catalog", items.map((x) => x.product)), v = await map("product_variants", items.map((x) => x.variant));
  await upsert(q, "order_items", ["order_id", "external_id"], items.map(({ product, variant, gross: _g, before: _b, refund: _r, ...x }) => ({ ...x, product_id: p.get(product) ?? null, variant_id: v.get(variant) ?? null })));
  await upsert(q, "payment_transactions", ["brand_id", "external_id"], orders.flatMap((o) => (o.transactions ?? []).map(({ at, ...t }: Row) => ({ brand_id: brandId, order_id: ids.get(o.external_id), date: dateIn(at, tz), ...t }))));
  await upsert(q, "attribution_records", ["order_id"], orders.filter((o) => o.attribution).map((o) => ({ order_id: ids.get(o.external_id), ...o.attribution })));
}

async function syncGa4(orgId: string, i: Row, creds: Creds, w: Window) {
  const d = await ga4Sync(creds, i.external_account_id, w);
  await withOrg(orgId, async (q) => {
    await upsert(q, "sessions", ["brand_id", "date", "dimension", "value"], d.rows.map((r) => ({ brand_id: i.brand_id, ...r })));
    await upsert(q, "funnel_events", ["brand_id", "date", "source", "event"], d.funnel.map((r) => ({ brand_id: i.brand_id, ...r })));
    await upsert(q, "item_performance", ["brand_id", "date", "item_id", "item_name"], d.items.map((r) => ({ brand_id: i.brand_id, ...r })));
  });
  return { records: d.rows.length, warnings: d.warnings };
}
/** Search Console finishes a day two or three days later, so "data covers up to" is the last day it really returned. */
async function syncSearchConsole(orgId: string, i: Row, creds: Creds, w: Window) {
  let records = 0, through: string | null = null;
  for (let until = w.until; until >= w.since; until = addDays(until, -7)) {
    const since = addDays(until, -6) > w.since ? addDays(until, -6) : w.since, rows = await searchConsoleQueries(creds, i.external_account_id, { since, until }); if (!rows.length) continue;
    // Replaces those days, so an earlier file import is not counted on top.
    await withOrg(orgId, async (q) => { await q("delete from search_performance where brand_id=$1 and date=any($2::date[])", [i.brand_id, [...new Set(rows.map((r) => r.date))]]); await upsert(q, "search_performance", ["brand_id", "date", "query", "page"], rows.map((r) => ({ brand_id: i.brand_id, ...r }))); });
    records += rows.length; const last = rows.reduce((a, r) => (r.date > a ? r.date : a), ""); if (!through || last > through) through = last;
  }
  return { records, warnings: [] as string[], through };
}
export const auditSync = (q: Q, userId: string, email: string, id: string) => audit(q, { userId, actor: email, action: "sync.requested", type: "integration", id });
