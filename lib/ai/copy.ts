import { z } from "zod";
import { copyProblems } from "../brand-memory";
import { upsert, withOrg, type Row } from "../db";
import { structured, type AiMeta } from "./client";
import { brandFacts } from "./creative";
import { data, PROMPTS } from "./prompts";

const list = z.array(z.string());
const Copy = z.object({ primary_text: list, headline: list, description: list, cta: list, keyword: list, sitelink: list, callout: list, product_title: list, bullet: list, angle: z.string(), reasoning: z.string() });
const ASK: Record<string, string> = {
  meta: "Meta ads: exactly 5 primary_text (hook in the first 125 characters), 5 headline (at most 40 characters), 3 description (at most 30 characters) and 2 cta. Leave the other lists empty.",
  google: "Google Search: 15 headline (at most 30 characters), 4 description (at most 90 characters), 15 keyword grouped by buying intent, 4 sitelink and 6 callout (at most 25 characters). Leave the other lists empty.",
  retail: "Retail media listing: 3 product_title (at most 150 characters), 5 bullet, 5 keyword and 3 headline. Leave the other lists empty.",
};
export const CopyInput = z.object({ platform: z.enum(["meta", "google", "retail"]), productId: z.string().uuid().nullable().default(null), persona: z.string().max(200).default(""), angle: z.string().max(200).default(""), offer: z.string().max(500).default(""), funnel: z.enum(["TOFU", "MOFU", "BOFU"]).default("MOFU"), note: z.string().max(1000).default("") });
export async function writeCopy(m: AiMeta, brand: Row, i: z.infer<typeof CopyInput>) {
  const facts = await brandFacts(m.orgId, brand, i.productId ?? undefined), r = await structured({ ...m, kind: "copy", version: PROMPTS.copy.version }, { system: PROMPTS.copy.system, schema: Copy, input: i, content: [{ type: "text", text: `${data({ ...facts, request: i })}\n\n${ASK[i.platform]}` }] });
  return withOrg(m.orgId, async (q) => {
    const banned = ((await q.one("select prohibited_claims c from brand_profiles where brand_id=$1", [brand.id]))?.c ?? []) as string[], rows = (Object.entries(r) as [string, unknown][]).flatMap(([kind, v]) => (Array.isArray(v) ? [...new Set(v as string[])].map((body) => ({ kind, body: body.trim() })) : [])).filter((x) => x.body).map((x) => ({ id: crypto.randomUUID(), brand_id: brand.id, platform: i.platform, ...x, angle: r.angle, persona: i.persona || null, source: "ai", problems: copyProblems(i.platform, x.kind, x.body, banned), created_by: m.userId }));
    await upsert(q, "copy_library", ["id"], rows); return { saved: rows.length, flagged: rows.filter((x) => x.problems.length).length, reasoning: r.reasoning };
  });
}

const Hooks = z.object({ hooks: z.array(z.object({ hook: z.string(), why: z.string() })) });
export async function writeHooks(m: AiMeta, brand: Row, n: number, note: string) {
  const facts = await brandFacts(m.orgId, brand); return (await structured({ ...m, kind: "hooks", version: PROMPTS.concepts.version }, { system: PROMPTS.concepts.system, schema: Hooks, input: { n, note }, content: [{ type: "text", text: `${data({ ...facts, note })}\n\nWrite exactly ${n} different opening hooks, each under 12 words.` }] })).hooks.slice(0, n).map((h) => h.hook);
}
export const MatrixInput = z.object({ name: z.string().trim().min(1).max(100), hooks: z.array(z.string().trim().min(1).max(200)).min(1).max(10), angles: z.array(z.string().trim().min(1).max(120)).min(1).max(6), format: z.string().max(60).default("UGC video"), persona: z.string().max(200).default(""), funnel: z.enum(["TOFU", "MOFU", "BOFU"]).default("TOFU"), metric: z.string().max(100).default("cost per purchase") });
/** Hooks × angles, one variable changed at a time, each cell with its own hypothesis and tracking code. */
export function matrix(i: z.infer<typeof MatrixInput>) {
  const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 24);
  return i.hooks.flatMap((hook, h) => i.angles.map((angle, a) => ({ title: `H${h + 1}·A${a + 1} ${hook}`.slice(0, 200), batch: i.name, stage: "idea", format: i.format, hook, angle, persona: i.persona || null, funnel_stage: i.funnel, utm_content: `${slug(i.name)}_h${h + 1}_a${a + 1}`,
    hypothesis: `If ${i.persona || "this audience"} sees “${hook}” with the ${angle.toLowerCase()} angle, ${i.metric} will be better than the batch average, because the opening matches what they already care about. Compare with the other angles in H${h + 1} to judge the angle, and the other hooks in A${a + 1} to judge the hook.` })));
}
