import type { Q } from "./db";
import { AppError } from "./errors";
/** Subscription plans. A billing provider only has to write organizations.plan / billing_status. */
export const PLANS = {
  starter: { label: "Starter", brands: 1, integrations: 5, users: 3, aiTokensPerMonth: 1_000_000 },
  growth: { label: "Growth", brands: 5, integrations: 25, users: 10, aiTokensPerMonth: 5_000_000 },
  scale: { label: "Scale", brands: 50, integrations: 250, users: 100, aiTokensPerMonth: 25_000_000 },
} as const;
export type Plan = keyof typeof PLANS;
export async function usage(q: Q) {
  const r = (await q.one(`select o.plan, (select count(*) from brands) brands, (select count(*) from integrations where status<>'disconnected') integrations,
    (select count(*) from memberships) users, (select coalesce(sum(input_tokens+output_tokens),0) from ai_analysis_history where created_at>=date_trunc('month',now())) "aiTokensPerMonth"
    from organizations o where id=$1`, [q.orgId]))!;
  return { plan: r.plan as Plan, limits: PLANS[r.plan as Plan], used: r as Record<string, number> };
}
export async function assertLimit(q: Q, k: "brands" | "integrations" | "users" | "aiTokensPerMonth") {
  const u = await usage(q);
  if (u.used[k] >= u.limits[k]) throw new AppError(`Your ${u.limits.label} plan allows ${u.limits[k].toLocaleString("en-IN")} ${k === "aiTokensPerMonth" ? "AI tokens per month" : k}. Upgrade to continue.`, 402);
}
