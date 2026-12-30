import type { Q, Row } from "./db";
/** What every AI call may know about a brand. Always read by brand id inside the tenant's transaction, so two brands are never mixed. */
export async function brandMemory(q: Q, brand: Row) {
  const p = (await q.one("select story,positioning,audience,voice,usps,angles,palette,typography,pricing_notes,margin_notes,goals,prohibited_claims,compliance_notes,creative_rules,approved_copy,business_type from brand_profiles where brand_id=$1", [brand.id])) ?? {};
  const personas = await q("select name,segment,problem,desire,objections,motivation,buying_trigger,trust_factor,preferred_format,message,funnel_stage from personas where brand_id=$1 and deleted_at is null order by name limit 20", [brand.id]);
  const offers = await q("select name,type,terms,ends_on::text from offers where brand_id=$1 and deleted_at is null and status in ('approved','live') limit 20", [brand.id]);
  const approved = await q("select platform,kind,body from copy_library where brand_id=$1 and deleted_at is null and status='approved' order by updated_at desc limit 25", [brand.id]);
  return { ...Object.fromEntries(Object.entries(p).filter(([, v]) => (Array.isArray(v) ? v.length : v))), personas_detail: personas, approved_offers: offers, approved_copy_examples: approved };
}
const PARTS: [string, string][] = [["story", "Brand story"], ["positioning", "Positioning"], ["audience", "Audience"], ["voice", "Voice"], ["usps", "Selling points"], ["angles", "Ad angles"], ["palette", "Colours"], ["typography", "Typography"], ["pricing_notes", "Pricing"], ["margin_notes", "Margins"], ["goals", "Goals"], ["prohibited_claims", "Claims you must not make"], ["compliance_notes", "Compliance"], ["creative_rules", "Creative rules"]];
export const completeness = (p: Row | undefined) => { const miss = PARTS.filter(([k]) => !p || (Array.isArray(p[k]) ? !p[k].length : !p[k])).map(([, l]) => l); return { share: 1 - miss.length / PARTS.length, missing: miss }; };

const RISKY: [RegExp, string][] = [[/\b(cure|cures|treats?|heals?|prevents?)\b/i, "Sounds like a medical claim"], [/\b(guaranteed?|100% (?:safe|effective|results?)|risk[- ]free)\b/i, "Promises a result"], [/\b(weight[- ]?loss|lose weight|burns? fat|fat[- ]burn\w*|detox)\b/i, "Weight or health claim: needs evidence and may be rejected"], [/\b(no\.? ?1|#1|number one|best in (?:india|the world)|clinically proven|doctor recommended)\b/i, "Needs proof you can show"], [/\bare you (?:fat|overweight|diabetic|depressed|broke|single)\b/i, "Speaks about a personal attribute; Meta rejects this"], [/\b(only \d+ left|last chance|ends tonight|hurry)\b/i, "Urgency: use only when it is true"], [/\[[^\]]{3,}\]/, "Unfinished text in brackets"], [/!{2,}|[A-Z]{12,}/, "Shouting: too many capitals or exclamation marks"]];
const LIMIT: Record<string, number> = { "meta:headline": 40, "meta:description": 30, "meta:primary_text": 500, "google:headline": 30, "google:description": 90, "google:sitelink": 25, "google:callout": 25, "retail:product_title": 150 };
/** Rule-based checks for every line of copy, whether a person or the AI wrote it. */
export function copyProblems(platform: string, kind: string, body: string, prohibited: string[] = []): string[] {
  const out: string[] = [], max = LIMIT[`${platform}:${kind}`]; if (max && [...body].length > max) out.push(`${[...body].length} characters; the limit is ${max}`);
  for (const [re, m] of RISKY) if (re.test(body)) out.push(m);
  const low = body.toLowerCase(); for (const p of prohibited) if (p.trim().length > 2 && low.includes(p.trim().toLowerCase())) out.push(`Uses a claim this brand may not make: “${p.trim()}”`);
  return out;
}
