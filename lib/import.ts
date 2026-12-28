import { createHash } from "node:crypto";
import { parse } from "csv-parse/sync";
import { audit, upsert, type Q, type Row } from "./db";
import { AppError } from "./errors";
import { storeAds, storeOrders } from "./sync";
import { emptyAdData } from "./connectors/types";

type Col = { key: string; label: string; aliases: string[]; type: "text" | "number" | "date"; required?: boolean };
const c = (key: string, label: string, type: Col["type"], aliases: string[] = [], required = false): Col => ({ key, label, type, required, aliases: [label, key, ...aliases] });
const AD: Col[] = [c("date", "Date", "date", ["day", "reporting starts", "report date"], true), c("campaign", "Campaign name", "text", ["campaign"], true), c("campaign_id", "Campaign ID", "text"), c("ad_set", "Ad group name", "text", ["ad set name", "ad group", "ad set", "adgroup"]), c("ad", "Ad name", "text", ["ad", "creative name"]),
  c("spend", "Spend", "number", ["cost", "amount spent", "amount spent (inr)", "ad spend", "budget consumed", "estimated budget consumed"], true), c("impressions", "Impressions", "number", ["impr.", "impr", "total impressions"]), c("clicks", "Clicks", "number", ["link clicks", "total clicks"]), c("add_to_cart", "Add to cart", "number", ["adds to cart", "atc"]),
  c("purchases", "Orders", "number", ["purchases", "conversions", "attributed orders", "units sold", "results"]), c("purchase_value", "Sales", "number", ["attributed sales", "purchases conversion value", "conv. value", "revenue", "direct sales", "gmv", "conversion value"]),
  c("sku", "SKU", "text", ["product id", "item id"]), c("product", "Product name", "text", ["product", "item name"]), c("keyword", "Keyword", "text", ["search term", "targeting value"]), c("placement", "Placement", "text", ["page type", "ad slot"]), c("status", "Status", "text", ["campaign status"]), c("budget", "Daily budget", "number", ["budget"])];
export const IMPORTS: Record<string, { label: string; columns: Col[] }> = {
  blinkit_ads: { label: "Blinkit Ads report", columns: AD }, meta_ads: { label: "Meta Ads export", columns: AD }, google_ads: { label: "Google Ads export", columns: AD },
  blinkit_sales: { label: "Blinkit total sales and stock", columns: [c("date", "Date", "date", ["order date"], true), c("sku", "SKU", "text", ["item id", "product id"], true), c("product_name", "Product name", "text", ["item name", "product"]), c("units", "Units", "number", ["qty", "quantity", "qty sold", "units sold"]), c("net_sales", "Net sales", "number", ["sales", "revenue", "gmv", "sales value"], true), c("stock_status", "Stock status", "text", ["availability"]), c("stock_qty", "Stock quantity", "number", ["stock", "inventory"])] },
  orders: { label: "Store orders", columns: [c("order", "Order ID", "text", ["name", "order", "order name"], true), c("date", "Date", "date", ["created at", "order date"], true), c("customer", "Customer ID", "text", ["email", "customer"]), c("sku", "SKU", "text", ["lineitem sku"]), c("title", "Product", "text", ["lineitem name", "product name"]), c("quantity", "Quantity", "number", ["lineitem quantity", "qty"]), c("net_sales", "Net sales", "number", ["subtotal", "net amount"], true), c("discounts", "Discount", "number", ["discount amount"]), c("refunds", "Refunds", "number", ["refunded amount"]), c("status", "Payment status", "text", ["financial status"]), c("source", "UTM source", "text"), c("medium", "UTM medium", "text"), c("campaign", "UTM campaign", "text")] },
  ga4: { label: "GA4 daily totals", columns: [c("date", "Date", "date", [], true), c("sessions", "Sessions", "number", [], true), c("users", "Users", "number", ["total users"]), c("engaged_sessions", "Engaged sessions", "number"), c("product_views", "Product views", "number", ["items viewed"]), c("add_to_carts", "Add to carts", "number"), c("checkouts", "Checkouts", "number"), c("purchases", "Purchases", "number", ["ecommerce purchases"]), c("revenue", "Revenue", "number", ["purchase revenue"])] },
  product_costs: { label: "Product costs", columns: [c("sku", "SKU", "text", [], true), c("cogs", "Product cost", "number", ["cogs", "cost"], true), c("packaging", "Packaging", "number"), c("shipping", "Shipping", "number"), c("gateway_pct", "Gateway fee %", "number"), c("marketplace_pct", "Marketplace fee %", "number"), c("returns_pct", "Returns %", "number"), c("channel", "Channel", "text"), c("effective_from", "Effective from", "date")] },
  marketing_costs: { label: "Other marketing costs", columns: [c("date", "Date", "date", [], true), c("category", "Category", "text", ["type"], true), c("amount", "Amount", "number", ["cost"], true), c("note", "Note", "text", ["description"])] },
};
export const template = (kind: string) => "\ufeff" + IMPORTS[kind].columns.map((x) => x.label).join(",") + "\n";

const norm = (s: string) => s.replace(/^\ufeff/, "").trim().toLowerCase().replace(/[_\s]+/g, " ");
export function parseNumber(v: string): number | null {
  const s = v.trim(); if (!s || /^(-+|n\/?a|null)$/i.test(s)) return null;
  const n = Number(s.replace(/^\((.*)\)$/, "-$1").replace(/[₹$€£,%\s]|INR|Rs\.?/gi, ""));
  if (!Number.isFinite(n)) throw new Error(`"${v}" is not a number`); return n;
}
/** Slash dates are day-first (Indian exports). A date that only works month-first is rejected rather than guessed. */
export function parseDate(v: string): string {
  const s = v.trim(); let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s), y = 0, mo = 0, d = 0;
  const MON = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ");
  if (m) [y, mo, d] = [+m[1], +m[2], +m[3]];
  else if ((m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})/.exec(s))) [d, mo, y] = [+m[1], +m[2], +m[3]];
  else if ((m = /^(\d{1,2})[ -]([A-Za-z]{3})[a-z]*[ -,]+(\d{4})/.exec(s))) [d, mo, y] = [+m[1], MON.indexOf(m[2].toLowerCase()) + 1, +m[3]];
  const out = new Date(Date.UTC(y, mo - 1, d)); if (!y || out.getUTCMonth() !== mo - 1 || out.getUTCDate() !== d) throw new Error(`"${v}" is not a date. Use YYYY-MM-DD or DD/MM/YYYY`);
  return out.toISOString().slice(0, 10);
}
export function readCsv(kind: string, text: string) {
  const def = IMPORTS[kind]; if (!def) throw new AppError("Unknown import type");
  let table: string[][]; try { table = parse(text, { bom: true, relax_column_count: true, skip_empty_lines: true }); } catch (e) { throw new AppError(`This file is not valid CSV: ${(e as Error).message}`); }
  // Exports often have title lines above the header; use the first line that has every required column.
  const find = (r: string[]) => def.columns.map((col) => { const h = r.map(norm); for (const a of col.aliases) { const i = h.indexOf(norm(a)); if (i >= 0) return i; } return -1; });
  const at = table.slice(0, 20).findIndex((r) => { const ix = find(r); return def.columns.every((col, i) => !col.required || ix[i] >= 0); });
  if (at < 0) { const ix = find(table[0] ?? []); throw new AppError(`Missing columns: ${def.columns.filter((col, i) => col.required && ix[i] < 0).map((col) => col.label).join(", ")}. Download the template for the expected names.`); }
  const ix = find(table[at]), rows: Row[] = [], errors: string[] = [];
  table.slice(at + 1).forEach((r, n) => {
    if (/^(grand )?total/i.test(r[0]?.trim() ?? "")) return;
    try { rows.push(Object.fromEntries(def.columns.map((col, i) => { const raw = ix[i] < 0 ? "" : r[ix[i]] ?? ""; if (!raw.trim()) { if (col.required) throw new Error(`${col.label} is empty`); return [col.key, null]; } return [col.key, col.type === "number" ? parseNumber(raw) : col.type === "date" ? parseDate(raw) : raw.trim()]; }))); }
    catch (e) { errors.push(`Row ${at + n + 2}: ${(e as Error).message}`); }
  });
  return { rows, errors, missing: def.columns.filter((_, i) => ix[i] < 0).map((x) => x.label) };
}

const sum = (rows: Row[], k: string) => (rows.every((r) => r[k] == null) ? null : rows.reduce((a, r) => a + (r[k] ?? 0), 0));
const group = (rows: Row[], key: (r: Row) => string) => { const m = new Map<string, Row[]>(); for (const r of rows) { const k = key(r); m.set(k, [...(m.get(k) ?? []), r]); } return [...m.values()]; };
const hash = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 32);

/** All-or-nothing: any bad row rejects the file, so totals are never silently short. Re-importing a file replaces the same days. */
export async function importCsv(q: Q, brand: Row, kind: string, text: string, user: { userId: string; email: string }) {
  const { rows, errors, missing } = readCsv(kind, text);
  if (errors.length) throw new AppError(`${errors.length} row(s) could not be read. Nothing was imported. ${errors.slice(0, 5).join("; ")}`, 422, errors.slice(0, 100));
  if (!rows.length) throw new AppError("The file has no data rows.", 422);
  const dates = rows.map((r) => r.date).filter(Boolean).sort(), B = { brand_id: brand.id };
  if (kind.endsWith("_ads")) {
    const platform = kind.split("_")[0];
    if (await q.one("select 1 from integrations where brand_id=$1 and platform=$2 and method='oauth' and last_success_at is not null", [brand.id, platform])) throw new AppError(`${platform} is already syncing through its API. Importing a file as well would count spend twice.`, 409);
    const d = emptyAdData(), cid = (r: Row) => r.campaign_id ?? hash(r.campaign), gid = (r: Row) => hash(cid(r) + "|" + (r.ad_set ?? "")), aid = (r: Row) => hash(gid(r) + "|" + r.ad);
    const vals = (g: Row[]) => ({ date: g[0].date, spend: sum(g, "spend"), impressions: sum(g, "impressions"), clicks: sum(g, "clicks"), link_clicks: null, add_to_cart: sum(g, "add_to_cart"), purchases: sum(g, "purchases"), purchase_value: sum(g, "purchase_value") });
    const sales = platform === "blinkit" ? { objective: "SALES" } : { objective: null };
    for (const g of group(rows, cid)) { const l = g[g.length - 1]; d.campaigns.push({ external_id: cid(l), name: l.campaign, status: (l.status ?? "UNKNOWN").toUpperCase(), daily_budget: l.budget, ...sales }); }
    for (const g of group(rows, (r) => cid(r) + r.date)) d.metrics.push({ level: "campaign", ext: cid(g[0]), campaign: cid(g[0]), ...vals(g) });
    const sets = rows.filter((r) => r.ad_set || r.ad);
    for (const g of group(sets, gid)) d.adSets.push({ kind: platform === "meta" ? "ad_set" : "ad_group", campaign: cid(g[0]), external_id: gid(g[0]), name: g[0].ad_set ?? "(not in file)", status: "UNKNOWN" });
    for (const g of group(sets, (r) => gid(r) + r.date)) d.metrics.push({ level: "ad_set", ext: gid(g[0]), campaign: cid(g[0]), ...vals(g) });
    const ads = rows.filter((r) => r.ad);
    for (const g of group(ads, aid)) d.ads.push({ campaign: cid(g[0]), adSet: gid(g[0]), external_id: aid(g[0]), name: g[0].ad, status: "UNKNOWN" });
    for (const g of group(ads, (r) => aid(r) + r.date)) d.metrics.push({ level: "ad", ext: aid(g[0]), adSet: gid(g[0]), campaign: cid(g[0]), ...vals(g) });
    for (const [dim, key] of [["sku", "sku"], ["keyword", "keyword"], ["placement", "placement"]]) for (const g of group(rows.filter((r) => r[key]), (r) => cid(r) + r.date + r[key])) { const { link_clicks: _l, add_to_cart: _a, ...v } = vals(g); d.breakdowns.push({ campaign: cid(g[0]), dimension: dim, value: g[0][key], attrs: g[0].product ? { title: g[0].product } : {}, ...v }); }
    // Replace the covered days, so a corrected file does not leave old rows behind.
    for (const t of ["daily_ad_metrics", "ad_metric_breakdowns"]) await q(`delete from ${t} where brand_id=$1 and platform=$2 and date between $3 and $4`, [brand.id, platform, dates[0], dates[dates.length - 1]]);
    await storeAds(q, { id: null, brand_id: brand.id, platform, timezone: brand.timezone }, { id: "csv", name: `${platform} (CSV)`, currency: brand.currency }, d);
  } else if (kind === "blinkit_sales") {
    await q("delete from marketplace_sales where brand_id=$1 and channel='blinkit' and date between $2 and $3", [brand.id, dates[0], dates[dates.length - 1]]);
    await upsert(q, "marketplace_sales", ["brand_id", "channel", "date", "sku"], group(rows, (r) => r.date + r.sku).map((g) => ({ ...B, channel: "blinkit", date: g[0].date, sku: g[0].sku, product_name: g[0].product_name, units: sum(g, "units"), net_sales: sum(g, "net_sales"), stock_status: g[g.length - 1].stock_status, stock_qty: g[g.length - 1].stock_qty })));
  } else if (kind === "orders") {
    if (await q.one("select 1 from integrations where brand_id=$1 and platform='shopify' and method='oauth' and last_success_at is not null", [brand.id])) throw new AppError("Shopify is already syncing. Importing orders as well would count sales twice.", 409);
    const { channel } = await import("./connectors/shopify");
    await storeOrders(q, brand.id, null, group(rows, (r) => r.order).map((g) => { const net = sum(g, "net_sales")!, disc = sum(g, "discounts") ?? 0, ref = sum(g, "refunds") ?? 0; return { external_id: `csv-${g[0].order}`, name: g[0].order, processed_at: `${g[0].date}T12:00:00Z`, currency: brand.currency, gross_sales: net + disc, discounts: disc, refunds: ref, net_sales: net - ref, total: net - ref, financial_status: (g[0].status ?? "UNKNOWN").toUpperCase(),
      customer: g[0].customer ? { external_id: `csv-${hash(g[0].customer.toLowerCase())}`, lifetime_orders: null } : null, items: g.map((r, n) => ({ external_id: String(n), sku: r.sku, title: r.title ?? "Unknown product", quantity: r.quantity ?? 1, refunded_quantity: 0, net_sales: (r.net_sales ?? 0) - (r.refunds ?? 0) })), attribution: g[0].source ? { channel: channel(g[0].source, g[0].medium), source: g[0].source, medium: g[0].medium, campaign: g[0].campaign, method: "csv" } : null }; }), "UTC");
  } else if (kind === "ga4") await upsert(q, "sessions", ["brand_id", "date", "dimension", "value"], rows.map((r) => ({ ...B, dimension: "total", value: "", ...r })));
  else if (kind === "product_costs") await upsert(q, "product_costs", ["brand_id", "sku", "channel", "effective_from"], rows.map((r) => ({ ...B, ...r, channel: r.channel?.toLowerCase() ?? null, effective_from: r.effective_from ?? "2000-01-01", ...Object.fromEntries(["packaging", "shipping", "gateway_pct", "marketplace_pct", "returns_pct"].map((k) => [k, r[k] ?? 0])) })));
  else if (kind === "marketing_costs") await upsert(q, "marketing_costs", ["brand_id", "date", "category", "note"], group(rows, (r) => r.date + r.category + r.note).map((g) => ({ ...B, date: g[0].date, category: g[0].category, note: g[0].note ?? "", amount: sum(g, "amount") })));

  const platform = { blinkit_ads: "blinkit", blinkit_sales: "blinkit", meta_ads: "meta", google_ads: "google", orders: "shopify", ga4: "ga4" }[kind];
  if (platform) {
    const through = dates[dates.length - 1];
    let i = await q.one("select id from integrations where brand_id=$1 and platform=$2 and method='csv'", [brand.id, platform]);
    i ??= await q.one("insert into integrations(org_id,brand_id,platform,method,status,external_account_id,account_name) values($1,$2,$3,'csv','connected','csv','CSV imports') returning id", [q.orgId, brand.id, platform]);
    await q("update integrations set status='connected',last_attempt_at=now(),last_success_at=now(),data_through=greatest(data_through,$2),config=config||$3 where id=$1", [i!.id, through, JSON.stringify({ missing_fields: missing })]);
    await q("insert into sync_logs(org_id,integration_id,kind,trigger,since,until,status,records,finished_at,detail) values($1,$2,$3,'import',$4,$5,'success',$6,now(),$7)", [q.orgId, i!.id, kind, dates[0], through, rows.length, JSON.stringify({ missing })]);
  }
  await audit(q, { userId: user.userId, actor: user.email, action: "data.imported", type: kind, detail: { rows: rows.length, from: dates[0], to: dates[dates.length - 1] } });
  return { rows: rows.length, from: dates[0] ?? null, to: dates[dates.length - 1] ?? null, missing };
}
