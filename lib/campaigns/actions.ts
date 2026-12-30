import { audit, withOrg, type Q, type Row } from "../db";
import { AppError } from "../errors";
import { sha256 } from "../crypto";
import { allows, type Role } from "../roles";
import { credentials } from "../sync";
import { metaApply, metaPublish } from "../connectors/meta";
import { googleApply, googlePublish } from "../connectors/google";
import { validateSpec } from "./validate";
import { Spec } from "./spec";

export interface Actor { userId: string | null; name: string; role: Role; isDemo: boolean }
export const ACTIVE_BUDGET = `select coalesce(sum(coalesce(c.daily_budget,(select sum(daily_budget) from ad_sets s where s.campaign_id=c.id and s.status in ('ACTIVE','ENABLED')))),0) v from campaigns c where c.brand_id=$1 and c.status in ('ACTIVE','ENABLED')`;

/** Checks run when a change is requested AND again right before it is sent. Returns the reason it is blocked, or null. */
export async function guard(q: Q, brand: Row, campaign: Row, type: string, after: Row, automated: boolean): Promise<string | null> {
  if (brand.mode === "read_only") return "This brand is in Analysis Only mode. Change it under Settings, Safety and approvals.";
  if (automated && (brand.mode !== "automation" || !brand.automation_enabled)) return "Automation is turned off.";
  if (!["meta", "google"].includes(campaign.platform)) return `${campaign.platform} campaigns cannot be changed from here.`;
  if (campaign.integration_method !== "oauth") return "This campaign came from a file. Connect the ad account to change it.";
  if (type === "set_budget") {
    const b = Number(after.daily_budget);
    if (!(b > 0)) return "Budget must be above zero.";
    if (campaign.daily_budget == null) return "This campaign has no campaign-level daily budget. Change its ad set budgets in Ads Manager.";
    if (Math.abs(b - campaign.daily_budget) / campaign.daily_budget > brand.max_budget_change_pct / 100 + 0.001) return `This brand allows budget changes of at most ${brand.max_budget_change_pct}% at a time.`;
    const today = await q.one("select 1 from optimization_actions where campaign_id=$1 and type='set_budget' and status='executed' and executed_at>now()-interval '20 hours'", [campaign.id]);
    if (today) return "This budget was already changed in the last 20 hours.";
  }
  const add = type === "set_budget" ? Number(after.daily_budget) - campaign.daily_budget : type === "resume" ? (campaign.daily_budget ?? 0) : 0;
  if (add > 0) {
    if (!brand.daily_budget_cap) return "Set a daily budget cap in Settings before increasing spend.";
    const now = (await q.one(ACTIVE_BUDGET, [brand.id]))!.v;
    if (now + add > brand.daily_budget_cap) return `Total daily budget would be ${Math.round(now + add)}, over the ${brand.daily_budget_cap} cap.`;
  }
  return null;
}
const loadCampaign = (q: Q, id: string, brandId: string) => q.one("select c.*,i.method integration_method,i.id integration_id,a.currency from campaigns c join ad_accounts a on a.id=c.ad_account_id left join integrations i on i.id=a.integration_id where c.id=$1 and c.brand_id=$2", [id, brandId]);
const loadBrand = async (q: Q, id: string) => { const b = await q.one("select * from brands where id=$1", [id]); if (!b) throw new AppError("Brand not found", 404); return b; };

export async function requestAction(q: Q, a: Actor, brandId: string, r: { campaignId: string; type: string; after: Row; reason?: string; ruleId?: string }) {
  const brand = await loadBrand(q, brandId), c = await loadCampaign(q, r.campaignId, brandId);
  if (!c) throw new AppError("Campaign not found", 404);
  const stop = a.isDemo ? null : await guard(q, brand, c, r.type, r.after, !!r.ruleId); if (stop) throw new AppError(stop, 409);
  if (await q.one("select 1 from optimization_actions where campaign_id=$1 and type=$2 and status in ('pending','approved','executing')", [c.id, r.type])) throw new AppError("The same change is already waiting for this campaign.", 409);
  const before = r.type === "set_budget" ? { daily_budget: c.daily_budget } : r.type === "rename" ? { name: c.name } : { status: c.status };
  const after = r.type === "set_budget" ? { daily_budget: Number(r.after.daily_budget) } : r.type === "rename" ? { name: String(r.after.name ?? "").trim().slice(0, 200) } : { status: r.type === "pause" ? "PAUSED" : "ACTIVE" };
  if (r.type === "rename" && !after.name) throw new AppError("Enter a name.");
  const x = (await q.one("insert into optimization_actions(org_id,brand_id,campaign_id,type,before,after,reason,source,rule_id,requested_by) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) returning *", [q.orgId, brandId, c.id, r.type, before, after, r.reason ?? "", r.ruleId ? "automation" : "user", r.ruleId ?? null, a.userId]))!;
  await audit(q, { userId: a.userId, actor: a.name, action: "change.requested", type: "optimization_action", id: x.id, detail: { campaign: c.name, type: r.type, before, after, reason: r.reason } });
  return x;
}
function assertApprover(a: Actor, brand: Row, requestedBy: string | null) {
  if (!allows(a.role, "approve")) throw new AppError("Your role cannot approve changes. Ask a Marketing Director or the owner.", 403);
  if (brand.require_second_approver && a.userId === requestedBy) throw new AppError("This brand needs a second person to approve.", 403);
}
export async function decideAction(orgId: string, a: Actor, id: string, approve: boolean, note?: string) {
  await withOrg(orgId, async (q) => {
    const x = await q.one("select * from optimization_actions where id=$1 for update", [id]);
    if (!x) throw new AppError("Change not found", 404); if (x.status !== "pending") throw new AppError(`This change is already ${x.status}.`, 409);
    if (approve) assertApprover(a, await loadBrand(q, x.brand_id), x.requested_by);
    await q("insert into approvals(org_id,action_id,decision,decided_by,note) values($1,$2,$3,$4,$5)", [orgId, id, approve ? "approved" : "rejected", a.userId, note ?? null]);
    await q("update optimization_actions set status=$2 where id=$1", [id, approve ? "approved" : "rejected"]);
    await audit(q, { userId: a.userId, actor: a.name, action: approve ? "change.approved" : "change.rejected", type: "optimization_action", id, detail: { note } });
  });
  return approve ? executeAction(orgId, a, id) : { status: "rejected" };
}
export async function executeAction(orgId: string, a: Actor, id: string) {
  // Claim first, so two clicks or two workers can never send the same change twice.
  const { x, c, brand } = await withOrg(orgId, async (q) => {
    const x = await q.one("update optimization_actions set status='executing' where id=$1 and status='approved' returning *", [id]); if (!x) throw new AppError("This change is not ready to run.", 409);
    return { x, c: (await loadCampaign(q, x.campaign_id, x.brand_id))!, brand: await loadBrand(q, x.brand_id) };
  });
  try {
    if (a.isDemo) throw new AppError("Demo workspace: changes are never sent to an ad platform.", 409);
    const stop = await withOrg(orgId, (q) => guard(q, brand, c, x.type, x.after, !!x.rule_id)); if (stop) throw new AppError(stop, 409);
    const { creds, integration } = await credentials(orgId, c.integration_id), account = integration.config.account, fx = Number(integration.config.fx_rate) || 1;
    const after = x.type === "set_budget" ? { daily_budget: x.after.daily_budget / fx } : x.after;
    const result = c.platform === "meta" ? await metaApply(creds, account.currency, x.type, c.external_id, after) : await googleApply(creds, account, x.type, c, after);
    await withOrg(orgId, async (q) => {
      if (x.type === "set_budget") await q("update campaigns set daily_budget=$2 where id=$1", [c.id, x.after.daily_budget]);
      else if (x.type === "rename") await q("update campaigns set name=$2 where id=$1", [c.id, x.after.name]);
      else await q("update campaigns set status=$2 where id=$1", [c.id, x.type === "pause" ? "PAUSED" : c.platform === "google" ? "ENABLED" : "ACTIVE"]);
      await q("update optimization_actions set status='executed',executed_at=now() where id=$1", [id]);
      await audit(q, { userId: a.userId, actor: a.name, action: "change.executed", type: "optimization_action", id, detail: { campaign: c.name, before: x.before, after: x.after, result } });
    });
    return { status: "executed" };
  } catch (e) {
    await withOrg(orgId, async (q) => { await q("update optimization_actions set status='failed',error=$2 where id=$1", [id, (e as Error).message]); await audit(q, { userId: a.userId, actor: a.name, action: "change.failed", type: "optimization_action", id, detail: { error: (e as Error).message } }); });
    throw e instanceof AppError ? e : new AppError((e as Error).message, 502);
  }
}

// --- Campaign drafts --------------------------------------------------------------
const hash = (spec: unknown) => sha256(JSON.stringify(spec, (_k, v) => (v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([x], [y]) => (x < y ? -1 : 1))) : v)));
export async function submitProposal(orgId: string, a: Actor, id: string) {
  const { p, brand, v } = await withOrg(orgId, async (q) => {
    const p = await q.one("select * from campaign_proposals where id=$1", [id]); if (!p) throw new AppError("Draft not found", 404);
    if (!["draft", "rejected", "pending_approval", "failed"].includes(p.status)) throw new AppError(`This campaign is ${p.status}.`, 409);
    const brand = await loadBrand(q, p.brand_id); return { p, brand, v: await validateSpec(q, brand, Spec.parse(p.spec), a.isDemo) };
  });
  // A failed publish keeps its state so it can resume; it must be approved again.
  await withOrg(orgId, async (q) => { await q("update campaign_proposals set validation=$2,status=$3,updated_at=now() where id=$1", [id, JSON.stringify(v), v.passed && p.platform !== "blinkit" ? "pending_approval" : p.status === "failed" ? "failed" : "draft"]); await audit(q, { userId: a.userId, actor: a.name, action: "campaign.validated", type: "campaign_proposal", id, detail: { passed: v.passed, brand: brand.name } }); });
  return v;
}
export async function decideProposal(orgId: string, a: Actor, id: string, approve: boolean, o: { activate: boolean; confirm?: string; note?: string }) {
  const spec = await withOrg(orgId, async (q) => {
    const p = await q.one("select * from campaign_proposals where id=$1 for update", [id]); if (!p) throw new AppError("Draft not found", 404);
    if (p.status !== "pending_approval") throw new AppError("Validate this campaign first.", 409);
    const brand = await loadBrand(q, p.brand_id);
    if (approve) { assertApprover(a, brand, p.created_by); if (brand.mode === "read_only" && !a.isDemo) throw new AppError("This brand is in Analysis Only mode. Change it under Settings, Safety and approvals.", 409); if (o.confirm !== p.name) throw new AppError("Type the campaign name exactly to confirm.", 422); }
    await q("insert into approvals(org_id,proposal_id,decision,decided_by,spec_hash,note) values($1,$2,$3,$4,$5,$6)", [orgId, id, approve ? "approved" : "rejected", a.userId, hash(p.spec), o.note ?? null]);
    await q("update campaign_proposals set status=$2,updated_at=now() where id=$1", [id, approve ? "approved" : "rejected"]);
    await audit(q, { userId: a.userId, actor: a.name, action: approve ? "campaign.approved" : "campaign.rejected", type: "campaign_proposal", id, detail: { activate: o.activate, note: o.note } });
    return p.spec;
  });
  return approve ? publishProposal(orgId, a, id, o.activate, hash(spec)) : { status: "rejected" };
}
async function publishProposal(orgId: string, a: Actor, id: string, activate: boolean, approvedHash: string) {
  const { p, brand } = await withOrg(orgId, async (q) => {
    const p = await q.one("update campaign_proposals set status='publishing',error=null where id=$1 and status='approved' returning *", [id]); if (!p) throw new AppError("This campaign is not approved.", 409);
    return { p, brand: await loadBrand(q, p.brand_id) };
  });
  const save = (s: Row) => withOrg(orgId, (q) => q("update campaign_proposals set publish_state=$2 where id=$1", [id, JSON.stringify(s)])).then(() => {});
  try {
    if (hash(p.spec) !== approvedHash) throw new AppError("The campaign changed after approval. Approve it again.", 409);
    if (a.isDemo) throw new AppError("Demo workspace: campaigns are never sent to an ad platform.", 409);
    const spec = Spec.parse(p.spec), v = await withOrg(orgId, (q) => validateSpec(q, brand, spec, false));
    if (!v.passed) throw new AppError("Validation no longer passes: " + v.checks.filter((c) => !c.ok && c.level === "error").map((c) => c.detail).join("; "), 409);
    const { creds, integration } = await credentials(orgId, spec.integrationId!), fx = Number(integration.config.fx_rate) || 1, s = { ...spec, dailyBudget: spec.dailyBudget / fx, ref: spec.ref || id.slice(0, 8) };
    const r = await (spec.platform === "meta" ? metaPublish : googlePublish)(creds, integration.config.account, s, p.publish_state, save, activate);
    await withOrg(orgId, async (q) => { await q("update campaign_proposals set status='published',publish_state=publish_state||$2,updated_at=now() where id=$1", [id, JSON.stringify({ result: r, activated: activate })]); await audit(q, { userId: a.userId, actor: a.name, action: "campaign.published", type: "campaign_proposal", id, detail: { ...r, activate } }); });
    return { status: "published", ...r };
  } catch (e) {
    await withOrg(orgId, async (q) => { await q("update campaign_proposals set status='failed',error=$2,updated_at=now() where id=$1", [id, (e as Error).message]); await audit(q, { userId: a.userId, actor: a.name, action: "campaign.publish_failed", type: "campaign_proposal", id, detail: { error: (e as Error).message } }); });
    throw e instanceof AppError ? e : new AppError((e as Error).message, 502);
  }
}
