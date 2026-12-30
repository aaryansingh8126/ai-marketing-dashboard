import { env } from "../env";
import type { Row } from "../db";
import { AppError } from "../errors";
import { call } from "./http";
import { emptyAdData, type Account, type AdData, type Creds, type Window } from "./types";

const SCOPE = { google: "https://www.googleapis.com/auth/adwords", ga4: "https://www.googleapis.com/auth/analytics.readonly", search_console: "https://www.googleapis.com/auth/webmasters.readonly" };
export function googleAuthUrl(kind: keyof typeof SCOPE, state: string, redirect: string) {
  const e = env();
  if (!e.GOOGLE_CLIENT_ID || !e.GOOGLE_CLIENT_SECRET) throw new AppError("GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are not configured on the server.", 503);
  return `https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({ client_id: e.GOOGLE_CLIENT_ID, redirect_uri: redirect, state, response_type: "code", scope: SCOPE[kind], access_type: "offline", prompt: "consent" })}`;
}
const tokenCall = (form: Record<string, string>, idempotent = false) => call(env().GOOGLE_TOKEN_URL, { platform: "google", method: "POST", idempotent, form: { client_id: env().GOOGLE_CLIENT_ID!, client_secret: env().GOOGLE_CLIENT_SECRET!, ...form }, parseError: (b) => (b?.error ? { message: `Google sign-in: ${b.error_description ?? b.error}`, reauth: b.error === "invalid_grant" } : null) });
export async function googleExchange(code: string, redirect: string): Promise<Creds> {
  const r = await tokenCall({ code, redirect_uri: redirect, grant_type: "authorization_code" });
  if (!r.refresh_token) throw new AppError("Google did not return long-term access. Remove this app at myaccount.google.com/permissions and connect again.");
  return { accessToken: r.access_token, refreshToken: r.refresh_token, expiresAt: Date.now() + r.expires_in * 1000 };
}
export async function googleRefresh(c: Creds): Promise<Creds> {
  const r = await tokenCall({ refresh_token: c.refreshToken!, grant_type: "refresh_token" }, true);
  return { ...c, accessToken: r.access_token, refreshToken: r.refresh_token ?? c.refreshToken, expiresAt: Date.now() + r.expires_in * 1000 };
}

const parseError = (b: any) => { const e = Array.isArray(b) ? b[0]?.error : b?.error; if (!e) return null; const d = e.details?.flatMap((x: Row) => x.errors ?? []) ?? []; return { message: `Google Ads: ${d.map((x: Row) => x.message).join("; ") || e.message}`, reauth: e.status === "UNAUTHENTICATED", retry: e.status === "RESOURCE_EXHAUSTED" && !d.some((x: Row) => x.errorCode?.quotaError === "RESOURCE_EXHAUSTED") }; };
/** Google retired developer tokens on 9 September 2026: access now belongs to the Google Cloud project, and the header is ignored. It is sent only if still set. */
const headers = (t: string, login?: string) => ({ Authorization: `Bearer ${t}`, ...(env().GOOGLE_ADS_DEVELOPER_TOKEN ? { "developer-token": env().GOOGLE_ADS_DEVELOPER_TOKEN! } : {}), ...(login ? { "login-customer-id": login } : {}) });
const base = () => `${env().GOOGLE_ADS_URL}/${env().GOOGLE_ADS_API_VERSION}`;
async function gaql(t: string, customer: string, query: string, login?: string): Promise<Row[]> {
  const r = await call<Row[]>(`${base()}/customers/${customer}/googleAds:searchStream`, { platform: "google", method: "POST", idempotent: true, headers: headers(t, login), body: { query }, parseError });
  return r.flatMap((c) => c.results ?? []);
}
/** Lists client accounts, including those under manager accounts the user can access. */
export async function googleAccounts(t: string): Promise<Account[]> {
  const r = await call(`${base()}/customers:listAccessibleCustomers`, { platform: "google", headers: headers(t), parseError });
  const out = new Map<string, Account>();
  for (const name of r.resourceNames ?? []) {
    const id = name.split("/")[1];
    try {
      for (const { customerClient: k } of await gaql(t, id, "SELECT customer_client.id, customer_client.descriptive_name, customer_client.currency_code, customer_client.time_zone, customer_client.manager, customer_client.status FROM customer_client WHERE customer_client.status = 'ENABLED'", id))
        if (!k.manager && !out.has(String(k.id))) out.set(String(k.id), { id: String(k.id), name: k.descriptiveName ?? String(k.id), currency: k.currencyCode, timezone: k.timeZone, extra: { login: id } });
    } catch { /* cancelled or inaccessible account; the others are still listed */ }
  }
  return [...out.values()];
}

const M = "metrics.cost_micros, metrics.impressions, metrics.clicks, metrics.conversions, metrics.conversions_value";
const num = (v: unknown) => (v == null ? null : Number(v));
/** Google "conversions" = the actions the advertiser marked as primary. They are purchases only if set up that way. */
const metric = (m: Row): Row => ({ spend: Number(m.costMicros ?? 0) / 1e6, impressions: Number(m.impressions ?? 0), clicks: Number(m.clicks ?? 0), purchases: Number(m.conversions ?? 0), purchase_value: Number(m.conversionsValue ?? 0) });

export async function googleSync(creds: Creds, account: Account, w: Window): Promise<AdData> {
  const t = creds.accessToken, login = account.extra?.login, d = emptyAdData(), when = `segments.date BETWEEN '${w.since}' AND '${w.until}'`, q = (s: string) => gaql(t, account.id, s, login);
  for (const r of await q("SELECT campaign.id, campaign.name, campaign.status, campaign.advertising_channel_type, campaign.bidding_strategy_type, campaign.campaign_budget, campaign_budget.amount_micros, campaign_budget.explicitly_shared FROM campaign WHERE campaign.status != 'REMOVED'")) {
    const c = r.campaign, b = r.campaignBudget;
    d.campaigns.push({ external_id: String(c.id), name: c.name, status: c.status, objective: c.advertisingChannelType, bid_strategy: c.biddingStrategyType, daily_budget: b?.amountMicros ? Number(b.amountMicros) / 1e6 : null, budget_ref: c.campaignBudget, attrs: { shared_budget: !!b?.explicitlyShared } });
    d.raw.push({ kind: "campaign", id: String(c.id), payload: r });
  }
  for (const r of await q("SELECT ad_group.id, ad_group.name, ad_group.status, ad_group.type, campaign.id FROM ad_group WHERE ad_group.status != 'REMOVED' AND campaign.status != 'REMOVED'"))
    d.adSets.push({ kind: "ad_group", campaign: String(r.campaign.id), external_id: String(r.adGroup.id), name: r.adGroup.name, status: r.adGroup.status, attrs: { type: r.adGroup.type } });
  for (const r of await q("SELECT ad_group_ad.ad.id, ad_group_ad.ad.name, ad_group_ad.ad.type, ad_group_ad.ad.final_urls, ad_group_ad.ad.responsive_search_ad.headlines, ad_group_ad.ad.responsive_search_ad.descriptions, ad_group_ad.status, ad_group.id, campaign.id FROM ad_group_ad WHERE ad_group_ad.status != 'REMOVED' AND ad_group.status != 'REMOVED' AND campaign.status != 'REMOVED'")) {
    const a = r.adGroupAd.ad, rsa = a.responsiveSearchAd, id = String(a.id), h = rsa?.headlines?.map((x: Row) => x.text) ?? [], ds = rsa?.descriptions?.map((x: Row) => x.text) ?? [];
    d.ads.push({ campaign: String(r.campaign.id), adSet: String(r.adGroup.id), creative: id, external_id: id, name: a.name || h[0] || `${a.type} ${id}`, status: r.adGroupAd.status });
    d.creatives.push({ external_id: id, format: a.type === "RESPONSIVE_SEARCH_AD" ? "Search text" : a.type, headline: h.join(" | ") || null, description: ds.join(" | ") || null, destination_url: a.finalUrls?.[0] ?? null, assets: [] });
    d.raw.push({ kind: "ad", id, payload: r });
  }
  // Impression share is only valid on search campaigns, so it is requested separately from the totals.
  const share = new Map<string, Row>();
  for (const r of await q(`SELECT campaign.id, segments.date, metrics.search_impression_share, metrics.search_budget_lost_impression_share, metrics.search_rank_lost_impression_share FROM campaign WHERE ${when} AND campaign.advertising_channel_type IN ('SEARCH','SHOPPING')`))
    share.set(`${r.campaign.id}|${r.segments.date}`, { impression_share: num(r.metrics.searchImpressionShare), lost_is_budget: num(r.metrics.searchBudgetLostImpressionShare), lost_is_rank: num(r.metrics.searchRankLostImpressionShare) });
  for (const r of await q(`SELECT campaign.id, segments.date, ${M} FROM campaign WHERE ${when}`)) d.metrics.push({ level: "campaign", ext: String(r.campaign.id), campaign: String(r.campaign.id), date: r.segments.date, ...metric(r.metrics), ...share.get(`${r.campaign.id}|${r.segments.date}`) });
  for (const r of await q(`SELECT ad_group.id, campaign.id, segments.date, ${M} FROM ad_group WHERE ${when}`)) d.metrics.push({ level: "ad_set", ext: String(r.adGroup.id), campaign: String(r.campaign.id), date: r.segments.date, ...metric(r.metrics) });
  for (const r of await q(`SELECT ad_group_ad.ad.id, ad_group.id, campaign.id, segments.date, ${M} FROM ad_group_ad WHERE ${when}`)) d.metrics.push({ level: "ad", ext: String(r.adGroupAd.ad.id), adSet: String(r.adGroup.id), campaign: String(r.campaign.id), date: r.segments.date, ...metric(r.metrics) });

  const extra = async (dim: string, query: string, map: (r: Row) => [string, Row]) => {
    try {
      const m = new Map<string, Row>();
      for (const r of await q(query)) { const [value, attrs] = map(r), k = `${r.campaign.id}|${value}|${r.segments.date}`, v = metric(r.metrics), o = m.get(k); m.set(k, o ? { ...o, spend: o.spend + v.spend, impressions: o.impressions + v.impressions, clicks: o.clicks + v.clicks, purchases: o.purchases + v.purchases, purchase_value: o.purchase_value + v.purchase_value } : { campaign: String(r.campaign.id), dimension: dim, value, date: r.segments.date, attrs, ...v }); }
      d.breakdowns.push(...m.values());
    } catch (e) { if ((e as any).reauth) throw e; d.warnings.push(`${dim} report unavailable: ${(e as Error).message}`); }
  };
  await extra("keyword", `SELECT campaign.id, ad_group_criterion.keyword.text, ad_group_criterion.keyword.match_type, segments.date, ${M} FROM keyword_view WHERE ${when} AND metrics.impressions > 0`, (r) => [`${r.adGroupCriterion.keyword.text} [${r.adGroupCriterion.keyword.matchType}]`, { match_type: r.adGroupCriterion.keyword.matchType }]);
  await extra("search_term", `SELECT campaign.id, search_term_view.search_term, segments.date, ${M} FROM search_term_view WHERE ${when} AND metrics.impressions > 0`, (r) => [r.searchTermView.searchTerm, {}]);
  await extra("shopping_product", `SELECT campaign.id, segments.product_item_id, segments.product_title, segments.date, ${M} FROM shopping_performance_view WHERE ${when}`, (r) => [r.segments.productItemId, { title: r.segments.productTitle }]);
  await extra("device", `SELECT campaign.id, segments.device, segments.date, ${M} FROM campaign WHERE ${when}`, (r) => [r.segments.device, {}]);
  await extra("asset_group", `SELECT campaign.id, asset_group.name, segments.date, ${M} FROM asset_group WHERE ${when}`, (r) => [r.assetGroup.name, {}]);
  return d;
}

const mutate = (creds: Creds, a: Account, ops: Row[], validateOnly = false, idempotent = false) => call(`${base()}/customers/${a.id}/googleAds:mutate`, { platform: "google", method: "POST", idempotent: idempotent || validateOnly, headers: headers(creds.accessToken, a.extra?.login), parseError, body: { mutateOperations: ops, validateOnly } });
export async function googleApply(creds: Creds, a: Account, type: string, c: Row, after: Row) {
  if (type === "set_budget") {
    if (!c.budget_ref) throw new AppError("This campaign has no editable budget.");
    if (c.attrs?.shared_budget) throw new AppError("This campaign uses a shared budget. Changing it would affect other campaigns, so change it in Google Ads.");
    return mutate(creds, a, [{ campaignBudgetOperation: { update: { resourceName: c.budget_ref, amountMicros: String(Math.round(after.daily_budget * 100) * 10000) }, updateMask: "amount_micros" } }], false, true);
  }
  const rn = `customers/${a.id}/campaigns/${c.external_id}`;
  return mutate(creds, a, [{ campaignOperation: type === "rename" ? { update: { resourceName: rn, name: after.name }, updateMask: "name" } : { update: { resourceName: rn, status: type === "pause" ? "PAUSED" : "ENABLED" }, updateMask: "status" } }], false, true);
}
/** One atomic request: budget, campaign, ad group, keywords and responsive search ads all succeed or none do. */
export function googleOperations(id: string, spec: Row, activate: boolean): Row[] {
  const rn = (k: string, n: string) => `customers/${id}/${k}/${n}`;
  return [
    { campaignBudgetOperation: { create: { resourceName: rn("campaignBudgets", "-1"), name: `${spec.name} budget ${spec.ref}`, amountMicros: String(Math.round(spec.dailyBudget * 100) * 10000), deliveryMethod: "STANDARD", explicitlyShared: false } } },
    { campaignOperation: { create: { resourceName: rn("campaigns", "-2"), name: spec.name, status: activate ? "ENABLED" : "PAUSED", advertisingChannelType: "SEARCH", campaignBudget: rn("campaignBudgets", "-1"), containsEuPoliticalAdvertising: "DOES_NOT_CONTAIN_EU_POLITICAL_ADVERTISING",
      networkSettings: { targetGoogleSearch: true, targetSearchNetwork: false, targetContentNetwork: false }, ...(["Sales", "Leads"].includes(spec.objective) ? { maximizeConversions: {} } : { targetSpend: {} }) } } },
    ...spec.geoTargetIds.map((g: string) => ({ campaignCriterionOperation: { create: { campaign: rn("campaigns", "-2"), location: { geoTargetConstant: `geoTargetConstants/${g}` } } } })),
    { adGroupOperation: { create: { resourceName: rn("adGroups", "-3"), campaign: rn("campaigns", "-2"), name: spec.persona || "Ad group 1", status: "ENABLED", type: "SEARCH_STANDARD" } } },
    ...spec.keywords.map((k: Row) => ({ adGroupCriterionOperation: { create: { adGroup: rn("adGroups", "-3"), status: "ENABLED", keyword: { text: k.text, matchType: k.match } } } })),
    ...spec.ads.map((a: Row) => ({ adGroupAdOperation: { create: { adGroup: rn("adGroups", "-3"), status: "ENABLED", ad: { finalUrls: [a.url], finalUrlSuffix: a.utm, responsiveSearchAd: { headlines: a.headlines.map((text: string) => ({ text })), descriptions: a.descriptions.map((text: string) => ({ text })) } } } } })),
  ];
}
export async function googlePublish(creds: Creds, a: Account, spec: Row, state: Row, save: (s: Row) => Promise<void>, activate: boolean) {
  const ops = googleOperations(a.id, spec, activate);
  if (!state.campaign) {
    if (state.inFlight) throw new AppError(`An earlier publish had no clear result. Check Google Ads for "${spec.name}" before retrying, then reset this draft.`, 409);
    await mutate(creds, a, ops, true);
    state.inFlight = "campaign"; await save(state);
    try {
      const r = await mutate(creds, a, ops);
      state.campaign = r.mutateOperationResponses.find((x: Row) => x.campaignResult).campaignResult.resourceName.split("/").pop();
    } catch (e) { if ((e as any).status >= 400 && (e as any).status < 500) delete state.inFlight; await save(state); throw e; }
    delete state.inFlight; await save(state);
  }
  return { campaignId: state.campaign, url: "https://ads.google.com/aw/campaigns" };
}

// --- GA4 ------------------------------------------------------------------------
const gaErr = (b: any) => (b?.error ? { message: `GA4: ${b.error.message}`, reauth: b.error.status === "UNAUTHENTICATED", retry: b.error.status === "RESOURCE_EXHAUSTED" && /concurrent/i.test(b.error.message) } : null);
export async function ga4Accounts(t: string): Promise<Account[]> {
  const out: Account[] = []; let page = "";
  do {
    const r = await call(`${env().GA4_ADMIN_URL}/v1beta/accountSummaries?pageSize=200${page ? `&pageToken=${page}` : ""}`, { platform: "ga4", headers: { Authorization: `Bearer ${t}` }, parseError: gaErr });
    for (const a of r.accountSummaries ?? []) for (const p of a.propertySummaries ?? []) out.push({ id: p.property.split("/")[1], name: `${a.displayName} / ${p.displayName}` });
    page = r.nextPageToken ?? "";
  } while (page);
  return out;
}
export async function ga4Sync(creds: Creds, property: string, w: Window) {
  const report = async (dims: string[], metrics: string[], filter?: Row) => {
    const rows: Row[] = [];
    for (let offset = 0; ; offset += 100000) {
      const r = await call(`${env().GA4_DATA_URL}/v1beta/properties/${property}:runReport`, { platform: "ga4", method: "POST", idempotent: true, headers: { Authorization: `Bearer ${creds.accessToken}` }, parseError: gaErr,
        body: { dateRanges: [{ startDate: w.since, endDate: w.until }], dimensions: ["date", ...dims].map((name) => ({ name })), metrics: metrics.map((name) => ({ name })), limit: 100000, offset, dimensionFilter: filter } });
      for (const x of r.rows ?? []) rows.push({ date: x.dimensionValues[0].value.replace(/(\d{4})(\d\d)(\d\d)/, "$1-$2-$3"), dims: x.dimensionValues.slice(1).map((v: Row) => v.value), m: x.metricValues.map((v: Row) => Number(v.value)) });
      if (offset + 100000 >= (r.rowCount ?? 0)) return rows;
    }
  };
  const METRICS = ["sessions", "engagedSessions", "totalUsers", "ecommercePurchases", "purchaseRevenue"];
  const EVENTS: Row = { view_item: "product_views", add_to_cart: "add_to_carts", begin_checkout: "checkouts", add_payment_info: "payment_info", sign_up: "signups", generate_lead: "leads" };
  const filter = { filter: { fieldName: "eventName", inListFilter: { values: Object.keys(EVENTS) } } };
  const rows: Row[] = [], funnel: Row[] = [], warnings: string[] = [];
  for (const [dimension, dims] of [["total", []], ["source_medium", ["sessionSourceMedium"]], ["campaign", ["sessionCampaignName"]], ["landing_page", ["landingPage"]], ["device", ["deviceCategory"]], ["country", ["country"]]] as [string, string[]][]) {
    try {
      const m = new Map<string, Row>(), key = (r: Row) => `${r.date}|${r.dims[0] ?? ""}`;
      for (const r of await report(dims, METRICS)) m.set(key(r), { date: r.date, dimension, value: r.dims[0] ?? "", sessions: r.m[0], engaged_sessions: r.m[1], users: r.m[2], purchases: r.m[3], revenue: r.m[4], returning_users: null, product_views: 0, add_to_carts: 0, checkouts: 0, payment_info: 0 });
      for (const r of await report([...dims, "eventName"], ["eventCount"], filter)) {
        const ev = r.dims[r.dims.length - 1], o = m.get(`${r.date}|${dims.length ? r.dims[0] : ""}`), col = EVENTS[ev];
        if (o && col in o) o[col] = r.m[0];
        if (dimension === "total") funnel.push({ date: r.date, source: "ga4", event: ev, count: r.m[0] });
      }
      if (dimension === "total") for (const r of await report(["newVsReturning"], ["totalUsers"])) { const o = m.get(`${r.date}|`); if (r.dims[0] === "returning" && o) o.returning_users = r.m[0]; }
      rows.push(...m.values());
    } catch (e) { if (dimension === "total" || (e as any).reauth) throw e; warnings.push(`${dimension} report unavailable: ${(e as Error).message}`); }
  }
  // Product-level numbers can only be combined with product-level fields, so they are a report of their own.
  const items: Row[] = [];
  try { for (const r of await report(["itemId", "itemName"], ["itemsViewed", "itemsAddedToCart", "itemsPurchased", "itemRevenue"])) items.push({ date: r.date, item_id: r.dims[0], item_name: r.dims[1], viewed: r.m[0], added: r.m[1], purchased: r.m[2], revenue: r.m[3] }); }
  catch (e) { if ((e as any).reauth) throw e; warnings.push(`Product report unavailable: ${(e as Error).message}`); }
  return { rows, funnel, items, warnings };
}

// --- Search Console ----------------------------------------------------------------
const gscErr = (b: any) => (b?.error ? { message: `Search Console: ${b.error.message ?? b.error}`, reauth: b.error.code === 401, retry: b.error.code === 429 } : null);
export async function searchConsoleSites(t: string): Promise<Account[]> {
  const r = await call(`${env().SEARCH_CONSOLE_URL}/webmasters/v3/sites`, { platform: "search_console", headers: { Authorization: `Bearer ${t}` }, parseError: gscErr });
  return (r.siteEntry ?? []).filter((s: Row) => s.permissionLevel !== "siteUnverifiedUser").map((s: Row) => ({ id: s.siteUrl, name: s.siteUrl.replace(/^sc-domain:/, "").replace(/\/$/, "") + (s.siteUrl.startsWith("sc-domain:") ? " (whole domain)" : "") }));
}
const PAGE = 25_000;
/** Searches by day, counted for the whole site, the same way as the Queries tab. Google leaves out rare searches for privacy, so these never add up to the site total. */
export async function searchConsoleQueries(creds: Creds, site: string, w: Window) {
  const rows: Row[] = [];
  for (let startRow = 0; ; startRow += PAGE) {
    const r = await call(`${env().SEARCH_CONSOLE_URL}/webmasters/v3/sites/${encodeURIComponent(site)}/searchAnalytics/query`, { platform: "search_console", method: "POST", idempotent: true, headers: { Authorization: `Bearer ${creds.accessToken}` }, parseError: gscErr,
      body: { startDate: w.since, endDate: w.until, dimensions: ["date", "query"], type: "web", dataState: "final", rowLimit: PAGE, startRow } });
    for (const x of r.rows ?? []) rows.push({ date: x.keys[0], query: String(x.keys[1]).slice(0, 500), page: "", clicks: x.clicks, impressions: x.impressions, position: x.position });
    if ((r.rows?.length ?? 0) < PAGE) return rows;
  }
}
