import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import type { z } from "zod";
import { env } from "../env";
import { withOrg, type Row } from "../db";
import { AppError } from "../errors";
import { assertLimit } from "../plans";

export const aiReady = () => !!env().ANTHROPIC_API_KEY;
export function anthropic() {
  if (!aiReady()) throw new AppError("AI is not configured. Add ANTHROPIC_API_KEY to the server environment. Audits, leaks, budgets and rankings work without it.", 503);
  return new Anthropic({ apiKey: env().ANTHROPIC_API_KEY });
}
export interface AiMeta { orgId: string; brandId: string; userId: string | null; kind: string; version: string }
export const BETAS = { betas: ["server-side-fallback-2026-07-01" as const], fallbacks: "default" as const };

export async function record(m: AiMeta, o: { model: string; usage?: Row | null; input?: unknown; output?: unknown; error?: string }) {
  return withOrg(m.orgId, (q) => q.one(`insert into ai_analysis_history(org_id,brand_id,user_id,kind,prompt_version,model,input,output,input_tokens,output_tokens,cache_read_tokens,error) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) returning id`,
    [m.orgId, m.brandId, m.userId, m.kind, m.version, o.model, JSON.stringify(o.input ?? null), JSON.stringify(o.output ?? null), (o.usage?.input_tokens ?? 0) + (o.usage?.cache_creation_input_tokens ?? 0), o.usage?.output_tokens ?? 0, o.usage?.cache_read_input_tokens ?? 0, o.error ?? null]));
}
export const aiError = (e: unknown) => {
  if (e instanceof AppError) return e;
  if (e instanceof Anthropic.AuthenticationError) return new AppError("The AI key was rejected. Check ANTHROPIC_API_KEY.", 503);
  if (e instanceof Anthropic.RateLimitError) return new AppError("The AI service is busy. Try again in a minute.", 503);
  if (e instanceof Anthropic.APIError) return new AppError(`The AI service returned an error: ${e.message}`, 502);
  return new AppError("The AI reply could not be used. Try again.", 502);
};

/** One structured call: schema-validated output, usage logged, plan limit enforced. */
export async function structured<T extends z.ZodType>(m: AiMeta, a: { system: string; content: Anthropic.Beta.BetaContentBlockParam[]; schema: T; effort?: "low" | "medium" | "high"; input?: unknown }): Promise<z.infer<T>> {
  await withOrg(m.orgId, (q) => assertLimit(q, "aiTokensPerMonth"));
  const client = anthropic(), model = env().ANTHROPIC_MODEL;
  try {
    const stream = client.beta.messages.stream({ model, max_tokens: 32000, ...BETAS, system: a.system, messages: [{ role: "user", content: a.content }], output_config: { effort: a.effort ?? "medium", format: zodOutputFormat(a.schema) as any } });
    const r = await stream.finalMessage();
    const text = r.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
    if (r.stop_reason !== "end_turn") { await record(m, { model: r.model, usage: r.usage as any, input: a.input, error: `stopped: ${r.stop_reason}` }); throw new AppError(r.stop_reason === "refusal" ? "The AI declined this request." : "The AI reply was incomplete. Try again with fewer items.", 502); }
    const parsed = a.schema.safeParse(JSON.parse(text));
    if (!parsed.success) { await record(m, { model: r.model, usage: r.usage as any, input: a.input, error: "schema mismatch" }); throw new AppError("The AI reply did not match the expected format. Try again.", 502); }
    await record(m, { model: r.model, usage: r.usage as any, input: a.input, output: parsed.data });
    return parsed.data;
  } catch (e) { throw aiError(e); }
}
