import type Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { withOrg, type Row } from "../db";
import { AppError } from "../errors";
import { resolveRange } from "../metrics/range";
import { loadContext } from "../engines/common";
import { creativeLists, patterns } from "../engines/creative";
import { structured, type AiMeta } from "./client";
import { data, PROMPTS } from "./prompts";
import { brandMemory } from "../brand-memory";

const pts = z.object({ points: z.number(), reason: z.string() });
const Score = z.object({ hook: pts, visual: pts.nullable(), persona_relevance: pts, product_clarity: pts, offer_cta: pts, copy: pts, funnel_fit: pts, strengths: z.array(z.string()), improvements: z.array(z.string()),
  tags: z.object({ hook: z.string().nullable(), angle: z.string().nullable(), persona: z.string().nullable(), product: z.string().nullable(), offer: z.string().nullable(), funnel_stage: z.enum(["TOFU", "MOFU", "BOFU"]).nullable() }) });
export const MAX_POINTS = { hook: 15, visual: 15, persona_relevance: 15, product_clarity: 15, offer_cta: 10, copy: 10, funnel_fit: 10 } as const;

/** Creative quality out of 100, from seven criteria worth 90 points. Performance is never an input. */
export function qualityScore(s: Row) {
  let got = 0, max = 0;
  for (const [k, m] of Object.entries(MAX_POINTS)) if (s[k]) { got += Math.min(m, Math.max(0, s[k].points)); max += m; }
  return Math.round((got / max) * 100);
}
async function image(url: string | null): Promise<Anthropic.Beta.BetaContentBlockParam[]> {
  // Only the ad platforms' own image hosts are fetched.
  if (!url || !/^https:\/\/([a-z0-9-]+\.)*(fbcdn\.net|fbsbx\.com|cdninstagram\.com|googleusercontent\.com|shopify\.com)\//i.test(url)) return [];
  try {
    const r = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(15000) }), type = r.headers.get("content-type")?.split(";")[0] ?? "";
    if (!r.ok || !["image/jpeg", "image/png", "image/webp", "image/gif"].includes(type)) return [];
    const b = Buffer.from(await r.arrayBuffer()); return b.length > 4_500_000 ? [] : [{ type: "image", source: { type: "base64", media_type: type as "image/png", data: b.toString("base64") } }];
  } catch { return []; }
}
export async function scoreCreative(m: AiMeta, creativeId: string) {
  const c = await withOrg(m.orgId, (q) => q.one("select c.*,(select url from creative_assets a where a.creative_id=c.id and url is not null order by type limit 1) img from creatives c where id=$1 and brand_id=$2", [creativeId, m.brandId]));
  if (!c) throw new AppError("Creative not found", 404);
  const img = await image(c.img), v = await structured({ ...m, kind: "creative_score", version: PROMPTS.score.version }, { system: PROMPTS.score.system, schema: Score, input: { creativeId, image: img.length > 0 }, content: [...img, { type: "text", text: `${img.length ? "The image above is this ad." : "No image is available for this ad."}\n${data({ format: c.format, primary_text: c.primary_text, headline: c.headline, description: c.description, cta: c.cta, destination_url: c.destination_url })}` }] });
  if (!img.length) v.visual = null;
  const score = qualityScore(v), t = v.tags;
  // Tags a person set by hand are kept.
  await withOrg(m.orgId, (q) => q(`update creatives set quality=$2,quality_score=$3,analysed_at=now(),hook=case when tags_source='user' then hook else $4 end,angle=case when tags_source='user' then angle else $5 end,persona=case when tags_source='user' then persona else $6 end,
    product=case when tags_source='user' then product else $7 end,offer=case when tags_source='user' then offer else $8 end,funnel_stage=case when tags_source='user' then funnel_stage else $9 end,tags_source=coalesce(tags_source,'ai') where id=$1`, [creativeId, JSON.stringify(v), score, t.hook, t.angle, t.persona, t.product, t.offer, t.funnel_stage]));
  return { score, ...v };
}

export const CONCEPTS = { hooks: "short opening lines (first 3 seconds or first line)", static: "static image ads", ugc: "UGC-style video ads", founder: "founder-story ads", demo: "product demonstration ads", comparison: "comparison ads against the usual alternative (name no competitor)", testimonial: "testimonial ads built on real reviews" } as const;
const Concepts = z.object({ rationale: z.string(), concepts: z.array(z.object({ title: z.string(), hook: z.string(), visual: z.string(), script: z.string(), primary_text: z.string(), headline: z.string(), cta: z.string(), persona: z.string(), funnel_stage: z.enum(["TOFU", "MOFU", "BOFU"]), why: z.string() })) });
export async function brandFacts(orgId: string, brand: Row, productId?: string) {
  return withOrg(orgId, async (q) => {
    const c = await loadContext(q, brand, resolveRange({ range: "90d" }, brand.timezone)), l = creativeLists(c.ads, c, []), keep = (a: Row) => ({ name: a.name, hook: a.hook, angle: a.angle, format: a.format, persona: a.persona, headline: a.headline, primary_text: a.primary_text, roas: a.roas, purchases: a.purchases });
    const products = await q("select p.title,p.description,p.url,p.product_type,(select min(price) from product_variants v where v.product_id=p.id) price from product_catalog p where brand_id=$1 and ($2::uuid is null or id=$2) and coalesce(status,'ACTIVE')='ACTIVE' limit 15", [brand.id, productId ?? null]);
    return { brand: brand.name, brand_memory: await brandMemory(q, brand), currency: brand.currency, website: brand.website, guidelines: brand.guidelines, offers: brand.offers, personas: brand.personas, real_reviews: brand.reviews, products, proven_winners: l.lists.Winners.map(keep), proven_failures: l.ads.filter((a) => a.verdict === "underperforming").slice(0, 8).map(keep), patterns: patterns(c.ads).filter((p) => p.enough).slice(0, 10) };
  });
}
export async function generateConcepts(m: AiMeta, brand: Row, type: keyof typeof CONCEPTS, count: number, productId?: string, note?: string) {
  const facts = await brandFacts(m.orgId, brand, productId);
  return structured({ ...m, kind: `concepts_${type}`, version: PROMPTS.concepts.version }, { system: PROMPTS.concepts.system, schema: Concepts, input: { type, count, productId, note }, content: [{ type: "text", text: `${data(facts)}\n\nWrite exactly ${count} ${CONCEPTS[type]}.${type === "hooks" ? " Keep script, visual and primary_text to one line each." : ""}${note ? `\nRequest from the user: ${note}` : ""}` }] });
}

const AdCopy = z.object({ ads: z.array(z.object({ name: z.string(), angle: z.string(), hook: z.string(), primary_text: z.string(), headline: z.string(), description: z.string(), cta: z.enum(["SHOP_NOW", "LEARN_MORE", "SIGN_UP", "GET_OFFER", "ORDER_NOW", "CONTACT_US"]), headlines: z.array(z.string()), descriptions: z.array(z.string()), visual_brief: z.string() })), keywords: z.array(z.object({ text: z.string(), match: z.enum(["EXACT", "PHRASE", "BROAD"]) })), audience_note: z.string(), rationale: z.string() });
export async function generateAds(m: AiMeta, brand: Row, s: Row) {
  const facts = await brandFacts(m.orgId, brand, s.productId || undefined), out: z.infer<typeof AdCopy>["ads"] = []; let first: z.infer<typeof AdCopy> | undefined;
  // Batches of 10 keep each reply complete; earlier angles are passed on so later ones differ.
  while (out.length < s.count) {
    const n = Math.min(10, s.count - out.length), r = await structured({ ...m, kind: "campaign_ads", version: PROMPTS.campaign.version }, { system: PROMPTS.campaign.system, schema: AdCopy, input: { ...s, batch: n }, content: [{ type: "text", text: `${data({ ...facts, campaign: s, already_written: out.map((a) => a.hook) })}\n\nWrite exactly ${n} different ${s.platform === "google" ? "Google responsive search ads, and 10 to 20 keywords with buying intent. Leave primary_text empty" : "Meta ads. Leave headlines, descriptions and keywords as empty lists"}.` }] });
    if (!r.ads.length) throw new AppError("The AI returned no ads. Try again.", 502);
    first ??= r; out.push(...r.ads.slice(0, n));
  }
  return { ...first!, ads: out };
}
