import { createHmac, timingSafeEqual } from "node:crypto";
import { env } from "../env";
import type { Row } from "../db";
import { AppError } from "../errors";
import { call, PlatformError } from "./http";
import type { Creds } from "./types";

export function shopDomain(s: string) {
  const d = s.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, ""), full = d.includes(".") ? d : `${d}.myshopify.com`;
  if (!/^[a-z0-9][a-z0-9-]*\.myshopify\.com$/.test(full)) throw new AppError("Enter the store's .myshopify.com address, for example my-brand.myshopify.com.");
  return full;
}
const root = (shop: string) => env().SHOPIFY_URL_OVERRIDE ?? `https://${shop}`;
export function shopifyAuthUrl(shop: string, state: string, redirect: string) {
  const e = env(); if (!e.SHOPIFY_API_KEY || !e.SHOPIFY_API_SECRET) throw new AppError("SHOPIFY_API_KEY and SHOPIFY_API_SECRET are not configured on the server.", 503);
  return `https://${shop}/admin/oauth/authorize?${new URLSearchParams({ client_id: e.SHOPIFY_API_KEY, scope: e.SHOPIFY_SCOPES, redirect_uri: redirect, state })}`;
}
/** Shopify signs the callback; an unsigned or altered callback is rejected. */
export function verifyShopifyHmac(params: URLSearchParams) {
  const given = params.get("hmac") ?? "", msg = [...params.entries()].filter(([k]) => k !== "hmac" && k !== "signature").sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => `${k}=${v}`).join("&");
  const want = createHmac("sha256", env().SHOPIFY_API_SECRET!).update(msg).digest("hex");
  return given.length === want.length && timingSafeEqual(Buffer.from(given), Buffer.from(want));
}
const tokens = (r: Row): Creds => ({ accessToken: r.access_token, scopes: r.scope, refreshToken: r.refresh_token, expiresAt: r.expires_in ? Date.now() + r.expires_in * 1000 : undefined, refreshExpiresAt: r.refresh_token_expires_in ? Date.now() + r.refresh_token_expires_in * 1000 : undefined });
const oauth = (shop: string, body: Row) => call(`${root(shop)}/admin/oauth/access_token`, { platform: "shopify", method: "POST", body: { client_id: env().SHOPIFY_API_KEY, client_secret: env().SHOPIFY_API_SECRET, ...body }, parseError: (b, s) => (s >= 400 ? { message: `Shopify sign-in failed: ${b?.error_description ?? b?.error ?? s}`, reauth: s === 400 || s === 401 } : null) });
export const shopifyExchange = async (shop: string, code: string) => tokens(await oauth(shop, { code, expiring: "1" }));
export const shopifyRefresh = async (shop: string, c: Creds) => tokens(await oauth(shop, { grant_type: "refresh_token", refresh_token: c.refreshToken }));

async function gql(shop: string, token: string, query: string, variables: Row = {}): Promise<Row> {
  for (let i = 0; ; i++) {
    const r = await call(`${root(shop)}/admin/api/${env().SHOPIFY_API_VERSION}/graphql.json`, { platform: "shopify", method: "POST", idempotent: true, headers: { "X-Shopify-Access-Token": token }, body: { query, variables } });
    if (r.errors?.length) {
      const throttled = r.errors.some((e: Row) => e.extensions?.code === "THROTTLED");
      if (throttled && i < 8) { const s = r.extensions?.cost?.throttleStatus; await new Promise((z) => setTimeout(z, Math.min(20000, (((r.extensions?.cost?.requestedQueryCost ?? 500) - (s?.currentlyAvailable ?? 0)) / (s?.restoreRate ?? 50)) * 1000 + 500))); continue; }
      const denied = r.errors.find((e: Row) => e.extensions?.code === "ACCESS_DENIED");
      throw new PlatformError(`Shopify: ${r.errors.map((e: Row) => e.message).join("; ")}`, "shopify", denied ? 403 : 400, false, r.errors);
    }
    return r.data;
  }
}
async function* pages(shop: string, token: string, field: string, query: string, vars: Row) {
  let after: string | null = null, n = 40;
  do {
    let d: Row;
    // Shopify limits the cost of one query. Shrink the page until it fits.
    try { d = (await gql(shop, token, query, { ...vars, after, n }))[field]; }
    catch (e) { if (n > 1 && ((e as PlatformError).detail as Row[] | undefined)?.some?.((x) => x.extensions?.code === "MAX_COST_EXCEEDED")) { n = Math.floor(n / 2); continue; } throw e; }
    yield d.nodes as Row[]; after = d.pageInfo.hasNextPage ? d.pageInfo.endCursor : null;
    if (!after) return;
  } while (true);
}
const TOPICS = ["ORDERS_CREATE", "ORDERS_UPDATED", "PRODUCTS_UPDATE", "APP_UNINSTALLED"];
/** Asks the store to tell this app about new and changed orders. Safe to repeat: only missing topics are added. */
export async function ensureWebhooks(shop: string, c: Creds, uri: string) {
  const have = new Set(((await gql(shop, c.accessToken, "query($uri:String){ webhookSubscriptions(first:50, uri:$uri){ nodes{ topic } } }", { uri })).webhookSubscriptions.nodes as Row[]).map((n) => n.topic));
  for (const topic of TOPICS.filter((t) => !have.has(t))) {
    const r = (await gql(shop, c.accessToken, "mutation($topic:WebhookSubscriptionTopic!,$input:WebhookSubscriptionInput!){ webhookSubscriptionCreate(topic:$topic, webhookSubscription:$input){ webhookSubscription{ id } userErrors{ message } } }", { topic, input: { uri, format: "JSON", includeFields: ["id"] } })).webhookSubscriptionCreate;
    if (r.userErrors?.length) throw new PlatformError(`Shopify: ${r.userErrors.map((e: Row) => e.message).join("; ")}`, "shopify", 422);
  }
}
export const shopInfo = async (shop: string, c: Creds) => (await gql(shop, c.accessToken, "{ shop { name currencyCode ianaTimezone primaryDomain { host } } }")).shop as Row;

const M = "{ shopMoney { amount } }";
const ORDERS = `query($after:String,$q:String,$n:Int!){ orders(first:$n, after:$after, query:$q, sortKey:UPDATED_AT){ pageInfo{hasNextPage endCursor} nodes{
  id name processedAt updatedAt cancelledAt test currencyCode taxesIncluded displayFinancialStatus displayFulfillmentStatus paymentGatewayNames discountCodes
  subtotalPriceSet ${M} totalDiscountsSet ${M} totalTaxSet ${M} totalShippingPriceSet ${M} totalPriceSet ${M} totalRefundedSet ${M}
  customer{ id numberOfOrders createdAt }
  refunds(first:20){ refundLineItems(first:50){ nodes{ quantity subtotalSet ${M} totalTaxSet ${M} lineItem{id} } } }
  customerJourneySummary{ lastVisit{ source referrerUrl landingPage utmParameters{ source medium campaign content } } }
  transactions(first:20){ id kind status gateway errorCode processedAt amountSet ${M} }
  lineItems(first:50){ pageInfo{hasNextPage} nodes{ id title sku quantity currentQuantity product{id} variant{id} originalTotalSet ${M} discountAllocations{ allocatedAmountSet ${M} } taxLines{ priceSet ${M} } } } } } }`;
const PRODUCTS = `query($after:String,$n:Int!){ products(first:$n, after:$after){ pageInfo{hasNextPage endCursor} nodes{ id title handle status productType onlineStoreUrl description(truncateAt:600) featuredMedia{ preview{ image{ url } } }
  variants(first:50){ nodes{ id sku title price inventoryQuantity inventoryItem{ tracked unitCost{amount} } } } } } }`;
const CHECKOUTS = `query($after:String,$q:String,$n:Int!){ abandonedCheckouts(first:$n, after:$after, query:$q){ pageInfo{hasNextPage endCursor} nodes{ id createdAt completedAt discountCodes totalPriceSet ${M} } } }`;

const amt = (s: Row | null | undefined) => Number(s?.shopMoney?.amount ?? 0);
export const gid = (s?: string | null) => s?.split("/").pop()?.split("?")[0] ?? null;

/** Channel of the last tracked visit before the order. Paid only when the tags say so. */
export function channel(source?: string | null, medium?: string | null, referrer?: string | null): string {
  const s = (source ?? "").toLowerCase(), m = (medium ?? "").toLowerCase(), paid = /cpc|ppc|paid|ads?$|pmax|shopping/.test(m), r = (referrer ?? "").toLowerCase();
  if (/facebook|instagram|^fb|^ig$|meta/.test(s)) return paid ? "Meta Ads" : "Social (unpaid or untagged)";
  if (/google|adwords|youtube/.test(s)) return paid ? "Google Ads" : "Organic search";
  if (/email|klaviyo|newsletter/.test(s + m)) return "Email"; if (/whatsapp|sms/.test(s + m)) return "WhatsApp / SMS";
  if (/facebook\.|instagram\./.test(r)) return "Social (unpaid or untagged)"; if (/google\.|bing\./.test(r)) return "Organic search";
  if (s === "direct") return "Direct"; return s ? (paid ? "Other paid" : "Referral") : "Untracked";
}
/** Net sales = line totals after every discount and returned items, excluding tax and shipping. Matches Shopify's "Net sales". */
export function mapOrder(o: Row): Row {
  const inc = o.taxesIncluded, refundLines: Row[] = (o.refunds ?? []).flatMap((r: Row) => r.refundLineItems.nodes);
  const items = o.lineItems.nodes.map((l: Row): Row => {
    const tax = l.taxLines.reduce((a: number, t: Row) => a + amt(t.priceSet), 0), orig = amt(l.originalTotalSet), disc = orig - l.discountAllocations.reduce((a: number, x: Row) => a + amt(x.allocatedAmountSet), 0), rf = refundLines.filter((r) => r.lineItem?.id === l.id);
    const refund = rf.reduce((a, r) => a + amt(r.subtotalSet) - (inc ? amt(r.totalTaxSet) : 0), 0), net = disc - (inc ? tax : 0);
    // Tax is backed out of gross at the line's effective rate so gross - discounts - refunds = net.
    const rate = inc && disc ? tax / disc : 0;
    return { external_id: gid(l.id), title: l.title, sku: l.sku || null, product: gid(l.product?.id), variant: gid(l.variant?.id), quantity: l.quantity, refunded_quantity: l.quantity - l.currentQuantity, gross: orig * (1 - rate), before: net, refund, net_sales: net - refund };
  });
  const s = (k: string) => items.reduce((a: number, i: Row) => a + i[k], 0), gross = s("gross"), net = s("net_sales"), refunds = s("refund"), v = o.customerJourneySummary?.lastVisit, u = v?.utmParameters;
  const gateway = (o.paymentGatewayNames ?? []).join(", ");
  return { external_id: gid(o.id), name: o.name, processed_at: o.processedAt, currency: o.currencyCode, gross_sales: gross, discounts: gross - refunds - net, refunds, net_sales: net, taxes: amt(o.totalTaxSet), shipping: amt(o.totalShippingPriceSet), total: amt(o.totalPriceSet),
    financial_status: o.displayFinancialStatus, fulfillment_status: o.displayFulfillmentStatus, gateway, is_cod: /cash on delivery|\bcod\b/i.test(gateway), discount_codes: o.discountCodes ?? [], cancelled_at: o.cancelledAt, is_test: o.test,
    customer: o.customer && { external_id: gid(o.customer.id), lifetime_orders: Number(o.customer.numberOfOrders), created_time: o.customer.createdAt }, items, truncated: o.lineItems.pageInfo?.hasNextPage ?? false,
    transactions: (o.transactions ?? []).map((t: Row) => ({ external_id: gid(t.id), kind: t.kind, status: t.status, gateway: t.gateway, error_code: t.errorCode, amount: amt(t.amountSet), at: t.processedAt ?? o.processedAt })),
    attribution: { channel: channel(u?.source ?? v?.source, u?.medium, v?.referrerUrl), source: u?.source ?? v?.source ?? null, medium: u?.medium ?? null, campaign: u?.campaign ?? null, content: u?.content ?? null, landing_page: v?.landingPage ?? null, method: "shopify_last_visit" } };
}
export async function shopifyProducts(shop: string, c: Creds, each: (p: Row[]) => Promise<void>) {
  for await (const p of pages(shop, c.accessToken, "products", PRODUCTS, {})) await each(p.map((x) => ({ external_id: gid(x.id), title: x.title, handle: x.handle, url: x.onlineStoreUrl, status: x.status, product_type: x.productType || null, description: x.description, image_url: x.featuredMedia?.preview?.image?.url ?? null,
    variants: x.variants.nodes.map((v: Row) => ({ external_id: gid(v.id), sku: v.sku || null, title: v.title === "Default Title" ? null : v.title, price: Number(v.price), quantity: v.inventoryQuantity, tracked: v.inventoryItem?.tracked ?? false, unit_cost: v.inventoryItem?.unitCost ? Number(v.inventoryItem.unitCost.amount) : null })) })));
}
export async function shopifyOrders(shop: string, c: Creds, updatedSince: string, each: (o: Row[], raw: Row[]) => Promise<void>) {
  for await (const p of pages(shop, c.accessToken, "orders", ORDERS, { q: `updated_at:>='${updatedSince}'` })) await each(p.map(mapOrder), p);
}
export async function shopifyCheckouts(shop: string, c: Creds, since: string, each: (o: Row[]) => Promise<void>) {
  for await (const p of pages(shop, c.accessToken, "abandonedCheckouts", CHECKOUTS, { q: `created_at:>='${since}'` })) await each(p.map((x) => ({ external_id: gid(x.id), created: x.createdAt, completed_at: x.completedAt, discount_codes: x.discountCodes ?? [], total: amt(x.totalPriceSet) })));
}
