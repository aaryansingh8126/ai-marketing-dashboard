import type { Q, Row } from "./db";
import { aiReady } from "./ai/client";
import { env } from "./env";
import { queue, redis } from "./jobs";
import { addDays, todayIn } from "./metrics/range";

export interface Check { name: string; state: "ok" | "warn" | "bad" | "off"; detail: string }
const SYNC_HOURS = 3;
export const nextSync = (i: Row) => (i.method === "oauth" && ["connected", "error"].includes(i.status) ? new Date(Math.max(Date.now(), (i.last_attempt_at ? new Date(i.last_attempt_at).getTime() : 0) + SYNC_HOURS * 3.6e6)) : null);
export async function services(q: Q): Promise<Check[]> {
  const e = env(), out: Check[] = [], t = Date.now(); await q("select 1"); out.push({ name: "Database", state: "ok", detail: `Answered in ${Date.now() - t} ms` });
  try { const s = Date.now(); await redis().ping(); out.push({ name: "Job queue", state: "ok", detail: `Answered in ${Date.now() - s} ms` }); } catch { out.push({ name: "Job queue", state: "bad", detail: "Not answering. Scheduled syncs are stopped." }); }
  try { const w = await queue().getWorkersCount(); out.push({ name: "Background worker", state: w ? "ok" : "bad", detail: w ? `${w} running` : "Not running. Start the worker, or nothing syncs on schedule." }); } catch { out.push({ name: "Background worker", state: "warn", detail: "Could not be checked" }); }
  out.push({ name: "AI", state: aiReady() ? "ok" : "off", detail: aiReady() ? "Key is set" : "No ANTHROPIC_API_KEY. Audits, leaks and budgets still work." }, { name: "Email", state: e.SMTP_URL ? "ok" : "off", detail: e.SMTP_URL ? "Mail server is set" : "No SMTP_URL. Alerts stay inside the app." });
  for (const [n, on] of [["Shopify app", e.SHOPIFY_API_KEY], ["Meta app", e.META_APP_ID], ["Google app", e.GOOGLE_CLIENT_ID]] as const) out.push({ name: n, state: on ? "ok" : "off", detail: on ? "Keys are set" : "Not set up on this server. File import works." });
  return out;
}
/** Failed jobs of this organization only. The queue is shared, so other tenants' jobs are filtered out before anything is returned. */
export async function failedJobs(orgId: string, own: Set<string>) { try { return (await queue().getFailed(0, 300)).filter((j) => j.data?.orgId === orgId && (!j.data.brandId || own.has(j.data.brandId))).slice(0, 20).map((j) => ({ id: j.id!, name: j.name, error: (j.failedReason ?? "").slice(0, 300), at: j.finishedOn ? new Date(j.finishedOn).toISOString() : null, attempts: j.attemptsMade })); } catch { return []; } }
export async function retryJob(orgId: string, id: string) { const j = await queue().getJob(id); if (!j || j.data?.orgId !== orgId || !(await j.isFailed())) return false; await j.retry(); return true; }

/** Totals that must agree. A mismatch means missing or doubled data, and is shown instead of being hidden. */
export async function reconcile(q: Q, brand: Row): Promise<Check[]> {
  const y = addDays(todayIn(brand.timezone), -1), s = addDays(y, -29), p = [brand.id, s, y], out: Check[] = [];
  for (const [lvl, n] of [["ad_set", "ad set"], ["ad", "ad"]] as const) for (const r of await q(`select platform, sum(spend) filter (where level='campaign') c, sum(spend) filter (where level=$4) l from daily_ad_metrics where brand_id=$1 and date between $2 and $3 and platform='meta' group by 1`, [...p, lvl])) if (r.l != null && r.c) { const gap = Math.abs(r.c - r.l) / r.c; out.push({ name: `Meta spend: campaigns against ${n}s`, state: gap < 0.01 ? "ok" : gap < 0.05 ? "warn" : "bad", detail: `${(gap * 100).toFixed(1)}% apart over 30 days${gap < 0.01 ? "" : ". Deleted ads can explain a small gap."}` }); }
  const o = (await q.one(`select count(*) n, count(*) filter (where not exists(select 1 from order_items i where i.order_id=o.id)) bare, count(*) filter (where abs(o.net_sales-(o.gross_sales-o.discounts-o.refunds))>1) off, count(*) filter (where not exists(select 1 from attribution_records a where a.order_id=o.id and a.channel<>'Untracked')) blind from orders o where brand_id=$1 and date between $2 and $3 and cancelled_at is null and not is_test`, p))!;
  if (o.n) { out.push({ name: "Order math", state: o.off ? "bad" : "ok", detail: o.off ? `${o.off} of ${o.n} orders do not equal gross minus discounts minus refunds` : `${o.n} orders add up` }, { name: "Orders with products", state: o.bare ? "warn" : "ok", detail: o.bare ? `${o.bare} of ${o.n} orders have no line items` : "Every order has line items" }, { name: "Orders with a known channel", state: o.blind / o.n > 0.4 ? "warn" : "ok", detail: `${Math.round((1 - o.blind / o.n) * 100)}% of ${o.n} orders. The rest are shown as untracked, never spread across channels.` }); }
  const g = (await q.one("select sum(purchases) p, count(distinct date) d from sessions where brand_id=$1 and dimension='total' and date between $2 and $3", p))!; if (g.p != null && o.n) { const c = g.p / o.n; out.push({ name: "GA4 purchases against store orders", state: c > 0.8 && c < 1.1 ? "ok" : "warn", detail: `GA4 saw ${Math.round(c * 100)}% of store orders. 85% to 100% is normal.` }); }
  for (const f of await q("select name,last_error from import_sources where brand_id=$1 and last_status='failed'", [brand.id])) out.push({ name: `Scheduled file: ${f.name}`, state: "bad", detail: f.last_error ?? "Could not be read" });
  const holes = (await q.one(`select count(*) n from generate_series($2::date,$3::date,'1 day') d where exists(select 1 from daily_ad_metrics where brand_id=$1 and date<$2) and not exists(select 1 from daily_ad_metrics where brand_id=$1 and level='campaign' and date=d::date)`, p))!.n; out.push({ name: "Days without ad data", state: holes ? "warn" : "ok", detail: holes ? `${holes} of the last 30 days have no ad data` : "No gaps in 30 days" });
  return out;
}
export const aiUsage = (q: Q) => q(`select kind, count(*) calls, count(*) filter (where error is not null) failed, sum(input_tokens) input, sum(output_tokens) output, max(created_at) last from ai_analysis_history where created_at>=date_trunc('month',now()) group by 1 order by sum(input_tokens+output_tokens) desc limit 20`);
