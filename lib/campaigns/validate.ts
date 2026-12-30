import type { Q, Row } from "../db";
import { checkUrl, urlProblem } from "../safe-url";
import type { CampaignSpec } from "./spec";

export interface Check { name: string; ok: boolean; level: "error" | "warning"; detail: string }
export interface Validation { passed: boolean; checks: Check[]; at: string }
const BRACKET = /\[[A-Z][^\]]{3,}\]|lorem ipsum|\bTODO\b|\bTBD\b/i;

export async function validateSpec(q: Q, brand: Row, s: CampaignSpec, isDemo: boolean): Promise<Validation> {
  const checks: Check[] = [], add = (name: string, problem: string | null | false, good: string, level: Check["level"] = "error") => checks.push({ name, ok: !problem, level, detail: problem || good });
  const i = s.integrationId ? await q.one("select * from integrations where id=$1 and brand_id=$2", [s.integrationId, brand.id]) : undefined;
  if (s.platform === "blinkit") add("Publishing", "Blinkit has no verified public campaign API. Download this plan and create it in Blinkit Brand Central.", "", "warning");
  else if (!isDemo) add("Ad account", !i || i.platform !== s.platform || i.method !== "oauth" ? `Choose a connected ${s.platform === "meta" ? "Meta" : "Google Ads"} account.` : i.status !== "connected" ? `The account status is "${i.status}".` : null, i?.account_name ?? "");
  add("Ads", !s.ads.length ? "Add at least one ad." : null, `${s.ads.length} ads`);
  const names = new Set(s.ads.map((a) => a.name)); add("Ad names", names.size !== s.ads.length && "Two ads have the same name.", "All different");

  const urls = [...new Set(s.ads.map((a) => a.url))], bad = urls.map((u) => [u, urlProblem(u, brand.approved_domains)] as const).filter(([, p]) => p);
  add("Destination URLs approved", bad.length > 0 && bad.map(([u, p]) => `${u || "(empty)"}: ${p}`).join("; "), `${urls.length} URL(s) on approved websites`);
  if (!bad.length && urls.length) { const r = await Promise.all(urls.slice(0, 60).map(async (u) => [u, await checkUrl(u)] as const)), broken = r.filter(([, c]) => !c.ok); add("Destination URLs load", broken.length > 0 && broken.map(([u, c]) => `${u}: ${c.error}`).join("; "), "Every page returned a success response"); }
  add("Tracking parameters", s.ads.some((a) => !/utm_source=.+&utm_medium=.+&utm_campaign=.+/.test(a.utm)) && "Some ads have no UTM source, medium or campaign.", "UTM tags on every ad");
  const holes = s.ads.filter((a) => [a.primaryText, a.headline, a.description, ...a.headlines, ...a.descriptions].some((t) => BRACKET.test(t))); add("No unfinished text", holes.length > 0 && `Replace the text in [brackets] in: ${holes.map((a) => a.name).join(", ")}`, "No placeholders");

  const banned = ((await q.one("select prohibited_claims c from brand_profiles where brand_id=$1", [brand.id]))?.c ?? []) as string[], hits = s.ads.flatMap((a) => { const t = [a.primaryText, a.headline, a.description, ...a.headlines, ...a.descriptions].join("\n").toLowerCase(); return banned.filter((b) => b.trim().length > 2 && t.includes(b.trim().toLowerCase())).map((b) => `${a.name}: “${b.trim()}”`); });
  add("Claims this brand may not make", hits.length > 0 && `Remove these before launch. ${hits.join("; ")}`, banned.length ? `None of the ${banned.length} listed claims is used` : "No banned claims are listed in brand memory");
  if (s.platform === "meta") {
    add("Copy", s.ads.some((a) => !a.primaryText || !a.headline) && "Every ad needs primary text and a headline.", "Complete");
    add("Copy length", s.ads.some((a) => a.headline.length > 40 || a.primaryText.length > 500) && "Some headlines are over 40 or texts over 500 characters and may be cut off.", "Fits", "warning");
    const hashes = [...new Set(s.ads.map((a) => a.imageHash).filter(Boolean))], known = hashes.length ? (await q("select external_id from media_uploads where integration_id=$1 and kind='image' and external_id=any($2)", [s.integrationId, hashes])).map((r) => r.external_id) : [];
    if (hashes.length) add("Uploaded images", hashes.some((h) => !known.includes(h)) && "An image was uploaded to a different ad account. Upload it again for this one.", "Uploaded images are in this ad account");
    add("Creative asset", s.ads.some((a) => (a.imageHash ? false : a.videoId ? !a.imageUrl : !/^https:\/\//.test(a.imageUrl))) && "Every ad needs a public https image URL, or a Meta video ID with a thumbnail image URL.", "Every ad has an asset");
    add("Facebook Page", !s.pageId && "Choose the Facebook Page the ads run from.", s.pageId);
    if (["Sales", "Leads"].includes(s.objective)) add("Pixel", !s.pixelId && "Choose a pixel, so Meta can optimize for this result.", s.pixelId);
    if (s.objective === "App promotion") add("Objective", "App campaigns need an app setup that this builder does not support yet. Create it in Ads Manager.", "");
    add("Age range", s.ageMin > s.ageMax ? "Minimum age is above maximum age." : s.advantageAudience && s.ageMax < 65 ? "Advantage+ audience requires a maximum age of 65." : null, `${s.ageMin} to ${s.ageMax === 65 ? "65+" : s.ageMax}`);
    if (s.countries.some((c) => "AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE".includes(c))) add("EU transparency", "Ads shown in the EU need a beneficiary and payer. Set the defaults in Meta Ads Manager first.", "", "warning");
  }
  if (s.platform === "google") {
    add("Objective", !["Sales", "Leads", "Traffic"].includes(s.objective) && "This builder creates Google Search campaigns, which support Sales, Leads and Traffic.", "Search campaign");
    add("Search ads", s.ads.some((a) => a.headlines.length < 3 || a.descriptions.length < 2) && "Each search ad needs 3 to 15 headlines and 2 to 4 descriptions.", "Enough text");
    add("Search ad length", s.ads.some((a) => a.headlines.some((h) => h.length > 30) || a.descriptions.some((d) => d.length > 90)) && "Headlines can have 30 characters and descriptions 90.", "Fits");
    add("Different headlines", s.ads.some((a) => new Set(a.headlines.map((h) => h.toLowerCase())).size !== a.headlines.length) && "An ad repeats a headline.", "No repeats");
    add("Ads per ad group", s.ads.length > 3 && "Google allows 3 enabled responsive search ads per ad group. Keep the best 3.", `${s.ads.length} of 3`);
    add("Keywords", !s.keywords.length && "Add at least one keyword.", `${s.keywords.length} keywords`); add("Locations", !s.geoTargetIds.length && "Add at least one location.", `${s.geoTargetIds.length} location(s)`);
  }
  const active = (await q.one(`select coalesce(sum(coalesce(c.daily_budget,(select sum(daily_budget) from ad_sets s where s.campaign_id=c.id and s.status in ('ACTIVE','ENABLED')))),0) v from campaigns c where brand_id=$1 and status in ('ACTIVE','ENABLED')`, [brand.id]))!.v;
  add("Daily spending cap", !brand.daily_budget_cap ? "Set a daily budget cap in Settings before launching." : active + s.dailyBudget > brand.daily_budget_cap ? `Active budgets are ${Math.round(active)}. Adding ${s.dailyBudget} goes over the ${brand.daily_budget_cap} cap.` : null, `${Math.round(active + s.dailyBudget)} of ${brand.daily_budget_cap}`);
  if (brand.target_cpa && ["Sales", "Leads"].includes(s.objective)) add("Budget for learning", s.dailyBudget < brand.target_cpa * 2 && `At a target CPA of ${brand.target_cpa}, this budget buys fewer than 2 purchases a day, so learning will be slow.`, "Enough for learning", "warning");
  return { passed: checks.every((c) => c.ok || c.level === "warning"), checks, at: new Date().toISOString() };
}
