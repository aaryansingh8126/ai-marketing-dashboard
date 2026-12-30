import type Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { env } from "../env";
import { withOrg, type Q, type Row } from "../db";
import { assertLimit } from "../plans";
import { AppError } from "../errors";
import { resolveRange } from "../metrics/range";
import { campaignRows, dailySeries, funnelStages, kpis, orderChannels, productRows } from "../metrics/queries";
import { loadContext } from "../engines/common";
import { findLeaks } from "../engines/leaks";
import { budgetPlan } from "../engines/budget";
import { creativeLists, fatigued, patterns } from "../engines/creative";
import { horizontal } from "../engines/horizontal";
import { cpa, div, roas } from "../metrics/formulas";
import { aiError, anthropic, BETAS, record, type AiMeta } from "./client";
import { data, PROMPTS } from "./prompts";

const RangeIn = z.object({ range: z.enum(["today", "yesterday", "3d", "7d", "14d", "30d", "60d", "90d", "month", "lastmonth", "custom"]), from: z.string().nullable(), to: z.string().nullable() }).strict();
const round = (v: any): any => (typeof v === "number" ? Math.round(v * 10000) / 10000 : Array.isArray(v) ? v.map(round) : v && typeof v === "object" && !(v instanceof Date) ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, round(x)])) : v);
const slim = (r: Row, keys: string[]) => Object.fromEntries(keys.map((k) => [k, r[k] ?? null]));

type Run = (q: Q, brand: Row, r: ReturnType<typeof resolveRange>) => Promise<unknown>;
const TOOLS: Record<string, { description: string; run: Run }> = {
  get_overview: { description: "Business totals for a period and the previous equal period: spend, revenue, blended ROAS, MER, orders, AOV, CPA, CAC, profit, per-platform results, connection status and data notes.", run: async (q, b, r) => ({ current: await kpis(q, b.id, r), previous: await kpis(q, b.id, { since: r.prevSince, until: r.prevUntil }), targets: slim(b, ["target_roas", "target_cpa", "daily_budget_cap"]), integrations: await q("select platform,method,status,last_success_at,data_through from integrations where brand_id=$1", [b.id]) }) },
  get_daily_trend: { description: "Day-by-day spend, revenue, ROAS, orders and CAC. Use for questions about when or why something changed.", run: (q, b, r) => dailySeries(q, b.id, r) },
  get_campaigns: { description: "All campaigns with spend, platform-attributed ROAS, CPA, purchases, CTR, status and budget.", run: async (q, b, r) => (await campaignRows(q, b.id, r)).slice(0, 80).map((c) => ({ ...slim(c, ["name", "platform", "status", "objective", "funnel_stage", "daily_budget", "spend", "impressions", "clicks", "atc", "ic", "purchases", "value", "frequency_7d"]), roas: roas(c.value, c.spend), cpa: cpa(c.spend, c.purchases), ctr: div(c.clicks, c.impressions) })) },
  get_order_channels: { description: "Actual Shopify orders and net sales by last tracked channel. Use to see which channel brings real orders.", run: (q, b, r) => orderChannels(q, b.id, r) },
  get_leaks: { description: "Ranked problems across ads, website, checkout and tracking, with evidence, money at risk, cause, fix and how to verify.", run: async (q, b, r) => (await findLeaks(q, await loadContext(q, b, r))).slice(0, 25).map(({ id: _i, entityId: _e, campaignId: _c, ...f }) => f) },
  get_funnel: { description: "Funnel stages from impressions to purchase with counts, conversion, drop-off and previous period.", run: async (q, b, r) => { const c = await loadContext(q, b, r); return { stages: funnelStages(c.funnel, c.prevFunnel), payments: c.funnel.pay, abandoned_checkouts: c.funnel.abandoned }; } },
  get_budget_plan: { description: "Per-campaign Scale / Maintain / Reduce / Pause / Test classification with recommended daily budget, ROAS range and reasons, plus places to expand. Use for tomorrow's budget, what to pause and what to scale.", run: async (q, b, r) => { const c = await loadContext(q, b, r), p = await budgetPlan(q, c); return { totals: p.totals, campaigns: p.recs.map(({ campaign, ...x }) => ({ name: campaign.name, platform: campaign.platform, ...x })), expand: await horizontal(q, c) }; } },
  get_creatives: { description: "Ads grouped into winners, highest CTR, lowest CPA, fatigued, high spend without purchase and untested, plus winning patterns. Verdicts include a sample-size check.", run: async (q, b, r) => { const c = await loadContext(q, b, r), l = creativeLists(c.ads, c, await fatigued(q, b, r.until)); return { lists: Object.fromEntries(Object.entries(l.lists).map(([k, v]) => [k, v.map((a) => slim(a, ["name", "campaign_name", "status", "verdict", "format", "angle", "hook", "headline", "spend", "ctr", "cpc", "atc", "purchases", "cpa", "roas", "quality_score"]))])), patterns: patterns(c.ads).slice(0, 15) }; } },
  get_products: { description: "Products by net sales with orders, units, gross profit, contribution before ads and stock. Profit is null when product cost is missing.", run: async (q, b, r) => (await productRows(q, b.id, r)).slice(0, 40) },
};
const schema = { type: "object" as const, additionalProperties: false, required: ["range", "from", "to"], properties: { range: { type: "string", enum: RangeIn.shape.range.options, description: "'3d' to '90d' end yesterday; 'month' is this month so far, 'lastmonth' the full previous month. Use 'custom' with from and to for anything else." }, from: { type: ["string", "null"], description: "YYYY-MM-DD, only for custom" }, to: { type: ["string", "null"], description: "YYYY-MM-DD, only for custom" } } };

export async function chat(m: AiMeta, brand: Row, history: { role: "user" | "assistant"; content: string }[]) {
  await withOrg(m.orgId, (q) => assertLimit(q, "aiTokensPerMonth"));
  const client = anthropic(), model = env().ANTHROPIC_MODEL, today = resolveRange({ range: "today" }, brand.timezone).since;
  const last = history[history.length - 1];
  const messages: Anthropic.Beta.BetaMessageParam[] = [...history.slice(0, -1), { role: "user", content: `${data({ brand: brand.name, currency: brand.currency, timezone: brand.timezone, today })}\n\n${last.content}` }];
  const tools = Object.entries(TOOLS).map(([name, t]) => ({ name, description: t.description, input_schema: schema, strict: true }));
  const total = { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0 }, sources: { tool: string; since: string; until: string }[] = [];
  try {
    for (let turn = 0; turn < 10; turn++) {
      const r = await client.beta.messages.create({ model, max_tokens: 16000, ...BETAS, cache_control: { type: "ephemeral" }, system: PROMPTS.chat.system, tools, messages, output_config: { effort: "medium" } });
      total.input_tokens += r.usage.input_tokens + (r.usage.cache_creation_input_tokens ?? 0); total.output_tokens += r.usage.output_tokens; total.cache_read_input_tokens += r.usage.cache_read_input_tokens ?? 0;
      if (r.stop_reason === "end_turn") {
        const answer = r.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("\n").trim();
        await record(m, { model: r.model, usage: total, input: { question: last.content }, output: { answer, sources } });
        return { answer, sources };
      }
      if (r.stop_reason !== "tool_use") throw new AppError(r.stop_reason === "refusal" ? "The AI declined this question." : "The answer was cut off. Ask a narrower question.", 502);
      messages.push({ role: "assistant", content: r.content as Anthropic.Beta.BetaContentBlockParam[] });
      const results: Anthropic.Beta.BetaToolResultBlockParam[] = [];
      for (const b of r.content) if (b.type === "tool_use") {
        const input = RangeIn.safeParse(b.input), tool = TOOLS[b.name];
        if (!input.success || !tool) { results.push({ type: "tool_result", tool_use_id: b.id, is_error: true, content: "Invalid tool or input" }); continue; }
        try {
          const range = resolveRange({ range: input.data.range, from: input.data.from ?? undefined, to: input.data.to ?? undefined }, brand.timezone);
          // Tenant isolation: every tool runs inside this user's organization; the model cannot choose another one.
          const out = await withOrg(m.orgId, (q) => tool.run(q, brand, range)); sources.push({ tool: b.name, since: range.since, until: range.until });
          results.push({ type: "tool_result", tool_use_id: b.id, content: data({ period: { since: range.since, until: range.until }, previous: { since: range.prevSince, until: range.prevUntil }, result: round(out) }) });
        } catch (e) { console.error("chat tool", b.name, e); results.push({ type: "tool_result", tool_use_id: b.id, is_error: true, content: "This data could not be loaded." }); }
      }
      messages.push({ role: "user", content: results });
    }
    throw new AppError("This question needs too many steps. Ask a narrower one.", 502);
  } catch (e) { await record(m, { model, usage: total, input: { question: last.content }, error: (e as Error).message }); throw aiError(e); }
}
