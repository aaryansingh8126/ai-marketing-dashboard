import { env } from "../env";
import type { Row } from "../db";
import { AppError } from "../errors";
import { call } from "./http";
import { emptyAdData, type Account, type AdData, type Creds, type Window } from "./types";

const ZERO_DECIMAL = new Set(["JPY", "KRW", "VND", "CLP", "PYG", "ISK", "TWD", "HUF", "COP", "CRC", "IDR"]);
export const minorUnits = (cur?: string) => (ZERO_DECIMAL.has(cur ?? "") ? 1 : 100);
const RATE = new Set([4, 17, 32, 613, 80000, 80003, 80004, 80014]);
const base = () => `${env().META_GRAPH_URL}/${env().META_API_VERSION}`;
const parseError = (b: any) => b?.error ? {
  message: `Meta: ${b.error.error_user_msg ?? b.error.message}`, reauth: b.error.code === 190 || b.error.code === 102,
  retry: RATE.has(b.error.code) || (b.error.is_transient === true && b.error.code !== 1), wait: undefined } : null;
const get = (path: string, token: string, params: Record<string, string> = {}) => call(`${path.startsWith("http") ? path : `${base()}/${path}`}${Object.keys(params).length ? "?" + new URLSearchParams(params) : ""}`, { platform: "meta", headers: { Authorization: `Bearer ${token}` }, parseError });
export const metaPost = (path: string, token: string, body: Row, idempotent = false) => call(`${base()}/${path}`, { platform: "meta", method: "POST", idempotent, headers: { Authorization: `Bearer ${token}` }, parseError, form: Object.fromEntries(Object.entries(body).filter(([, v]) => v !== undefined).map(([k, v]) => [k, typeof v === "object" ? JSON.stringify(v) : String(v)])) });
async function all(path: string, token: string, params: Record<string, string>): Promise<Row[]> {
  const out: Row[] = [];
  let page = await get(path, token, { limit: "200", ...params });
  for (;;) {
    out.push(...(page.data ?? []));
    const after = page.paging?.next && page.paging?.cursors?.after;
    if (!after) return out;
    page = await get(path, token, { limit: "200", ...params, after }); // rebuilt rather than following "next", which carries the token in the URL
  }
}

export const metaAuthUrl = (state: string, redirect: string) => {
  const e = env(); if (!e.META_APP_ID || !e.META_APP_SECRET) throw new AppError("META_APP_ID and META_APP_SECRET are not configured on the server.", 503);
  return `https://www.facebook.com/${e.META_API_VERSION}/dialog/oauth?${new URLSearchParams({ client_id: e.META_APP_ID, redirect_uri: redirect, state, response_type: "code", scope: "ads_read,ads_management,business_management,pages_show_list,pages_read_engagement" })}`;
};
export async function metaExchange(code: string, redirect: string): Promise<Creds> {
  const e = env(), app = { client_id: e.META_APP_ID!, client_secret: e.META_APP_SECRET! };
  const post = (form: Record<string, string>) => call(`${base()}/oauth/access_token`, { platform: "meta", method: "POST", form: { ...app, ...form }, parseError });
  const short = await post({ redirect_uri: redirect, code });
  const long = await post({ grant_type: "fb_exchange_token", fb_exchange_token: short.access_token });
  return { accessToken: long.access_token, expiresAt: Date.now() + (long.expires_in ?? 5184000) * 1000 };
}
export const metaAccounts = async (t: string): Promise<Account[]> => (await all("me/adaccounts", t, { fields: "account_id,name,currency,timezone_name,account_status" })).map((a) => ({ id: a.account_id, name: a.name, currency: a.currency, timezone: a.timezone_name }));
export async function metaPublishOptions(t: string, account: string) {
  const [pages, pixels] = await Promise.all([all("me/accounts", t, { fields: "id,name" }), all(`act_${account}/adspixels`, t, { fields: "id,name,last_fired_time" })]);
  return { pages: pages.map((p) => ({ id: p.id, name: p.name })), pixels: pixels.map((p) => ({ id: p.id, name: p.name, lastFired: p.last_fired_time })) };
}

/** Meta returns the same purchase under several action types. The first available type is used; they are never added. */
const ACTION: Record<string, string[]> = {
  purchases: ["omni_purchase", "purchase", "offsite_conversion.fb_pixel_purchase"], add_to_cart: ["omni_add_to_cart", "add_to_cart", "offsite_conversion.fb_pixel_add_to_cart"],
  initiate_checkout: ["omni_initiated_checkout", "initiate_checkout", "offsite_conversion.fb_pixel_initiate_checkout"], view_content: ["omni_view_content", "view_content", "offsite_conversion.fb_pixel_view_content"],
  add_payment_info: ["add_payment_info", "offsite_conversion.fb_pixel_add_payment_info"], landing_page_views: ["omni_landing_page_view", "landing_page_view"], leads: ["lead", "onsite_conversion.lead_grouped"], engagements: ["post_engagement"], video_3s: ["video_view"],
};
export const pick = (list: Row[] | undefined, types: string[]) => { for (const t of types) { const a = list?.find((x) => x.action_type === t); if (a) return Number(a.value); } return 0; };
const first = (l?: Row[]) => (l?.length ? Number(l[0].value) : 0);
export function mapInsight(r: Row): Row {
  const video = r.video_p25_watched_actions != null || r.video_thruplay_watched_actions != null;
  return { spend: Number(r.spend ?? 0), impressions: Number(r.impressions ?? 0), reach: r.reach == null ? null : Number(r.reach), clicks: Number(r.clicks ?? 0), link_clicks: Number(r.inline_link_clicks ?? 0),
    ...Object.fromEntries(Object.entries(ACTION).filter(([k]) => k !== "video_3s").map(([k, t]) => [k, pick(r.actions, t)])), purchase_value: pick(r.action_values, ACTION.purchases),
    video_3s: video ? pick(r.actions, ACTION.video_3s) : null, thruplays: video ? first(r.video_thruplay_watched_actions) : null,
    video_p25: video ? first(r.video_p25_watched_actions) : null, video_p50: video ? first(r.video_p50_watched_actions) : null, video_p75: video ? first(r.video_p75_watched_actions) : null, video_p100: video ? first(r.video_p100_watched_actions) : null };
}
const FIELDS = "spend,impressions,reach,clicks,inline_link_clicks,actions,action_values,video_thruplay_watched_actions,video_p25_watched_actions,video_p50_watched_actions,video_p75_watched_actions,video_p100_watched_actions";

function mapCreative(c: Row): Row {
  const s = c.object_story_spec ?? {}, l = s.link_data, v = s.video_data, f = c.asset_feed_spec;
  const link = l?.link ?? v?.call_to_action?.value?.link ?? f?.link_urls?.[0]?.website_url ?? null;
  return { external_id: c.id, format: l?.child_attachments?.length ? "Carousel" : c.video_id || v || f?.videos?.length ? "Video" : f ? "Dynamic" : "Image",
    primary_text: c.body ?? l?.message ?? v?.message ?? f?.bodies?.[0]?.text ?? null, headline: c.title ?? l?.name ?? v?.title ?? f?.titles?.[0]?.text ?? null, description: l?.description ?? v?.link_description ?? f?.descriptions?.[0]?.text ?? null,
    cta: c.call_to_action_type ?? l?.call_to_action?.type ?? v?.call_to_action?.type ?? null, destination_url: link, attrs: { url_tags: c.url_tags ?? null, video_id: c.video_id ?? null },
    assets: [c.image_url && { type: "image", url: c.image_url }, c.thumbnail_url && { type: "thumbnail", url: c.thumbnail_url }].filter(Boolean) };
}

export async function metaSync(creds: Creds, account: Account, w: Window, chunkDays = 15): Promise<AdData> {
  const t = creds.accessToken, act = `act_${account.id}`, d = emptyAdData(), unit = minorUnits(account.currency);
  const budget = (v?: string) => (v && Number(v) > 0 ? Number(v) / unit : null);
  const live = { effective_status: JSON.stringify(["ACTIVE", "PAUSED", "CAMPAIGN_PAUSED", "ADSET_PAUSED", "ARCHIVED", "IN_PROCESS", "WITH_ISSUES"]) };
  const status = (r: Row) => (["CAMPAIGN_PAUSED", "ADSET_PAUSED"].includes(r.effective_status) ? "PAUSED" : r.effective_status);
  const [cs, ss, as] = await Promise.all([
    all(`${act}/campaigns`, t, { fields: "id,name,objective,status,effective_status,daily_budget,lifetime_budget,bid_strategy,created_time" , effective_status: JSON.stringify(["ACTIVE", "PAUSED", "ARCHIVED", "IN_PROCESS", "WITH_ISSUES"]) }),
    all(`${act}/adsets`, t, { fields: "id,name,campaign_id,effective_status,daily_budget,optimization_goal,bid_strategy,targeting,learning_stage_info,attribution_spec,destination_type", effective_status: JSON.stringify(["ACTIVE", "PAUSED", "CAMPAIGN_PAUSED", "ARCHIVED", "IN_PROCESS", "WITH_ISSUES"]) }),
    all(`${act}/ads`, t, { limit: "100", fields: "id,name,adset_id,campaign_id,effective_status,creative{id,name,title,body,video_id,image_url,thumbnail_url,call_to_action_type,object_story_spec,asset_feed_spec,url_tags}", ...live }),
  ]);
  d.campaigns = cs.map((c) => ({ external_id: c.id, name: c.name, status: status(c), objective: c.objective, daily_budget: budget(c.daily_budget), lifetime_budget: budget(c.lifetime_budget), bid_strategy: c.bid_strategy ?? null, created_time: c.created_time }));
  d.adSets = ss.map((s) => ({ kind: "ad_set", campaign: s.campaign_id, external_id: s.id, name: s.name, status: status(s), daily_budget: budget(s.daily_budget), optimization_goal: s.optimization_goal, bid_strategy: s.bid_strategy ?? null, learning_status: s.learning_stage_info?.status ?? null, targeting: s.targeting ?? null, attrs: { attribution: s.attribution_spec ?? null, destination_type: s.destination_type ?? null } }));
  for (const a of as) {
    d.ads.push({ campaign: a.campaign_id, adSet: a.adset_id, creative: a.creative?.id, external_id: a.id, name: a.name, status: status(a), attrs: { url_tags: a.creative?.url_tags ?? null } });
    if (a.creative) d.creatives.push(mapCreative(a.creative));
    d.raw.push({ kind: "ad", id: a.id, payload: a });
  }
  for (const c of cs) d.raw.push({ kind: "campaign", id: c.id, payload: c });
  for (const s of ss) d.raw.push({ kind: "ad_set", id: s.id, payload: s });

  const idField = { campaign: "campaign_id", ad_set: "adset_id", ad: "ad_id" } as const, apiLevel = { campaign: "campaign", ad_set: "adset", ad: "ad" } as const;
  for (let s = Date.parse(w.since); s <= Date.parse(w.until); s += chunkDays * 864e5) {
    const range = JSON.stringify({ since: new Date(s).toISOString().slice(0, 10), until: new Date(Math.min(Date.parse(w.until), s + (chunkDays - 1) * 864e5)).toISOString().slice(0, 10) });
    for (const level of ["campaign", "ad_set", "ad"] as const) for (const r of await all(`${act}/insights`, t, { level: apiLevel[level], time_increment: "1", time_range: range, fields: `${idField[level]},campaign_id,${FIELDS}`, limit: "500" }))
      d.metrics.push({ level, ext: r[idField[level]], campaign: r.campaign_id, date: r.date_start, ...mapInsight(r) });
    for (const [dim, breakdowns, value] of [["placement", "publisher_platform,platform_position", (r: Row) => `${r.publisher_platform} / ${r.platform_position}`], ["age_gender", "age,gender", (r: Row) => `${r.age} ${r.gender}`], ["device", "impression_device", (r: Row) => r.impression_device], ["region", "region", (r: Row) => r.region]] as const) {
      try {
        for (const r of await all(`${act}/insights`, t, { level: "campaign", time_increment: "1", time_range: range, breakdowns, fields: "campaign_id,spend,impressions,clicks,actions,action_values", limit: "500" }))
          d.breakdowns.push({ campaign: r.campaign_id, dimension: dim, value: value(r), date: r.date_start, spend: Number(r.spend), impressions: Number(r.impressions), clicks: Number(r.clicks), purchases: dim === "region" && !r.actions ? null : pick(r.actions, ACTION.purchases), purchase_value: dim === "region" && !r.action_values ? null : pick(r.action_values, ACTION.purchases) });
      } catch (e) { if ((e as any).reauth) throw e; d.warnings.push(`${dim} breakdown unavailable: ${(e as Error).message}`); }
    }
  }
  for (const level of ["campaign", "ad_set"] as const) for (const r of await all(`${act}/insights`, t, { level: apiLevel[level], time_range: JSON.stringify({ since: new Date(Date.parse(w.until) - 6 * 864e5).toISOString().slice(0, 10), until: w.until }), fields: `${idField[level]},campaign_id,reach,impressions,frequency` }))
    d.reach.push({ level, ext: r[idField[level]], campaign: r.campaign_id, window_days: 7, as_of: w.until, reach: Number(r.reach), impressions: Number(r.impressions), frequency: Number(r.frequency) });
  return d;
}

export async function metaApply(creds: Creds, currency: string, type: string, extId: string, after: Row) {
  const body: Row = type === "pause" ? { status: "PAUSED" } : type === "resume" ? { status: "ACTIVE" } : type === "rename" ? { name: after.name } : { daily_budget: Math.round(after.daily_budget * minorUnits(currency)) };
  await metaPost(extId, creds.accessToken, body, true);
  return get(extId, creds.accessToken, { fields: "id,name,status,daily_budget" });
}

/** The hash, not the web address, is what an ad refers to: addresses expire. */
export async function metaUploadImage(creds: Creds, account: string, b: Buffer, name: string) {
  const r = await metaPost(`act_${account}/adimages`, creds.accessToken, { name, bytes: b.toString("base64") }, true), i = Object.values(r.images ?? {})[0] as Row | undefined; // the same image always gets the same hash, so repeating is safe
  if (!i?.hash) throw new AppError("Meta did not accept this image.", 502); return { id: i.hash as string, url: (i.url ?? null) as string | null };
}
export async function metaUploadVideo(creds: Creds, account: string, b: Buffer, name: string) {
  const f = new FormData(); f.set("name", name); f.set("source", new Blob([new Uint8Array(b)], { type: "video/mp4" }), name);
  const r = await call(`${base()}/act_${account}/advideos`, { platform: "meta", method: "POST", headers: { Authorization: `Bearer ${creds.accessToken}` }, multipart: f, timeout: 600_000, parseError });
  if (!r.id) throw new AppError("Meta did not accept this video.", 502); return { id: String(r.id), url: null as string | null };
}
export async function metaVideo(creds: Creds, id: string) {
  const v = await get(id, creds.accessToken, { fields: "status,picture" }), s = v.status?.video_status as string | undefined;
  return { ready: s === "ready", failed: s === "error" || s === "expired", thumbnail: s === "ready" ? ((v.picture ?? null) as string | null) : null };
}
export const META_OBJECTIVE: Record<string, string> = { Awareness: "OUTCOME_AWARENESS", Traffic: "OUTCOME_TRAFFIC", Engagement: "OUTCOME_ENGAGEMENT", Leads: "OUTCOME_LEADS", Sales: "OUTCOME_SALES", "App promotion": "OUTCOME_APP_PROMOTION" };
const GOAL: Record<string, string> = { Awareness: "REACH", Traffic: "LANDING_PAGE_VIEWS", Engagement: "POST_ENGAGEMENT", Leads: "OFFSITE_CONVERSIONS", Sales: "OFFSITE_CONVERSIONS" };
/** Builds the exact Graph API payloads. Everything is created PAUSED. */
export function metaPayloads(spec: Row, currency: string) {
  const conv = ["Sales", "Leads"].includes(spec.objective);
  return {
    campaign: { name: spec.name, objective: META_OBJECTIVE[spec.objective], status: "PAUSED", special_ad_categories: spec.specialAdCategories ?? [], buying_type: "AUCTION", daily_budget: Math.round(spec.dailyBudget * minorUnits(currency)), bid_strategy: "LOWEST_COST_WITHOUT_CAP" },
    adSet: (campaignId: string) => ({ name: `${spec.persona || "Broad"} | ${spec.funnel}`, campaign_id: campaignId, status: "PAUSED", billing_event: "IMPRESSIONS", optimization_goal: GOAL[spec.objective],
      ...(conv ? { promoted_object: { pixel_id: spec.pixelId, custom_event_type: spec.objective === "Leads" ? "LEAD" : "PURCHASE" }, destination_type: "WEBSITE" } : {}),
      targeting: { geo_locations: { countries: spec.countries }, age_min: spec.ageMin, age_max: spec.ageMax, ...(spec.gender === "female" ? { genders: [2] } : spec.gender === "male" ? { genders: [1] } : {}), ...(spec.audienceIds?.length ? { custom_audiences: spec.audienceIds.map((id: string) => ({ id })) } : {}),
        ...(spec.placements?.length ? { publisher_platforms: spec.placements } : {}), targeting_automation: { advantage_audience: spec.advantageAudience ? 1 : 0 } } }),
    creative: (a: Row) => ({ name: a.name, url_tags: a.utm, object_story_spec: { page_id: spec.pageId, ...(a.videoId
      ? { video_data: { video_id: a.videoId, ...(a.imageHash ? { image_hash: a.imageHash } : { image_url: a.imageUrl }), message: a.primaryText, title: a.headline, link_description: a.description, call_to_action: { type: a.cta, value: { link: a.url } } } }
      : { link_data: { link: a.url, message: a.primaryText, name: a.headline, description: a.description, ...(a.imageHash ? { image_hash: a.imageHash } : { picture: a.imageUrl }), call_to_action: { type: a.cta, value: { link: a.url } } } }) } }),
    ad: (adSetId: string, creativeId: string, a: Row) => ({ name: a.name, adset_id: adSetId, creative: { creative_id: creativeId }, status: "PAUSED" }),
  };
}
/** Resumable: `state` keeps every created ID, and `save` runs after each step so a retry never repeats one. */
export async function metaPublish(creds: Creds, account: Account, spec: Row, state: Row, save: (s: Row) => Promise<void>, activate: boolean) {
  const p = metaPayloads(spec, account.currency ?? "INR"), act = `act_${account.id}`, t = creds.accessToken;
  // Each create is marked before it is sent. If the outcome is unknown, a retry stops instead of duplicating.
  const create = async (key: string, path: string, body: Row) => {
    if (state[key]) return state[key] as string;
    if (state.inFlight) throw new AppError(`An earlier attempt to create "${state.inFlight}" had no clear result. Check Ads Manager for "${spec.name}" before retrying, then reset this draft.`, 409);
    state.inFlight = key; await save(state);
    try { state[key] = (await metaPost(path, t, body)).id; } catch (e) { if ((e as any).status >= 400 && (e as any).status < 500) delete state.inFlight; await save(state); throw e; }
    delete state.inFlight; await save(state); return state[key] as string;
  };
  for (const v of new Set((spec.ads as Row[]).map((a) => a.videoId).filter(Boolean))) if ((await get(v, t, { fields: "status" })).status?.video_status === "processing") throw new AppError("Meta is still preparing a video in this campaign. Try again in a few minutes.", 409);
  if (!state.checked) { await metaPost(`${act}/campaigns`, t, { ...p.campaign, execution_options: ["validate_only"] }); state.checked = true; }
  const cid = await create("campaign", `${act}/campaigns`, p.campaign), sid = await create("adSet", `${act}/adsets`, p.adSet(cid)), adIds: string[] = [];
  for (const [i, a] of (spec.ads as Row[]).entries()) { const cr = await create(`creative_${i}`, `${act}/adcreatives`, p.creative(a)); adIds.push(await create(`ad_${i}`, `${act}/ads`, p.ad(sid, cr, a))); }
  if (activate) for (const id of [...adIds, sid, cid]) if (!state[`live_${id}`]) { await metaPost(id, t, { status: "ACTIVE" }, true); state[`live_${id}`] = true; await save(state); } // campaign last, so nothing delivers half-built
  return { campaignId: cid, url: `https://adsmanager.facebook.com/adsmanager/manage/campaigns?act=${account.id}&selected_campaign_ids=${cid}` };
}
