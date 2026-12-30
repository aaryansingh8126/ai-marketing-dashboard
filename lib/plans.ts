import type { Q } from "./db";
import { AppError } from "./errors";
/** Limits come from the `plans` table, so a super admin can change them without a release. A billing provider only has to write organizations.plan / billing_status. */
export type LimitKey = "brands" | "integrations" | "users" | "aiTokensPerMonth" | "storageMb";
export async function usage(q: Q) {
  const r = (await q.one(`select o.plan, o.trial_ends_at, o.billing_status, p.label, p.brands l_brands, p.integrations l_integrations, p.users l_users, p.ai_tokens l_ai, p.storage_mb l_storage, p.price_monthly, p.price_currency,
    (select count(*) from brands) brands, (select count(*) from integrations where status<>'disconnected') integrations, (select count(*) from memberships) users,
    (select coalesce(sum(input_tokens+output_tokens),0) from ai_analysis_history where created_at>=date_trunc('month',now())) "aiTokensPerMonth",
    (select coalesce(sum(bytes),0)/1048576.0 from import_files) "storageMb"
    from organizations o join plans p on p.key=o.plan where o.id=$1`, [q.orgId]))!;
  return { plan: r.plan as string, trialEndsAt: r.trial_ends_at as Date | null, billing: r.billing_status as string, price: r.price_monthly as number | null, currency: r.price_currency as string,
    limits: { label: r.label as string, brands: r.l_brands, integrations: r.l_integrations, users: r.l_users, aiTokensPerMonth: r.l_ai, storageMb: r.l_storage } as Record<LimitKey, number> & { label: string }, used: r as Record<string, number> };
}
const NAME: Record<LimitKey, string> = { brands: "brands", integrations: "integrations", users: "users", aiTokensPerMonth: "AI tokens per month", storageMb: "MB of imported files" };
export async function assertLimit(q: Q, k: LimitKey) {
  const u = await usage(q);
  if (u.used[k] >= u.limits[k]) throw new AppError(`Your ${u.limits.label} plan allows ${u.limits[k].toLocaleString("en-IN")} ${NAME[k]}. Upgrade to continue.`, 402);
}
