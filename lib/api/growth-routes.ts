import { z } from "zod";
import { AGENTS, runAgent } from "../agents";
import { CopyInput, matrix, MatrixInput, writeCopy, writeHooks } from "../ai/copy";
import { PROMPTS } from "../ai/prompts";
import { copyProblems } from "../brand-memory";
import { upsert, withSystem, type Q, type Row } from "../db";
import { checkoutInsight } from "../engines/checkout";
import { saveFullAudit } from "../engines/full-audit";
import { auditPage, normalUrl, snapshot } from "../engines/page-audit";
import { customerInsight, inventory, orderInsight, productDetail } from "../engines/store";
import { today } from "../engines/today";
import { AppError } from "../errors";
import { failedJobs, reconcile, retryJob, services } from "../health";
import type { Range } from "../metrics/range";
import { RESOURCES, schemaOf, type Resource } from "../resources";
import { allows, type Permission } from "../roles";
import { runWorkflow, Workflow } from "../workflows";
import type { C, Route } from "./routes";

interface H {
  route: (m: string, p: string, role: Permission | "public", doc: string, h: Route["h"], body?: z.ZodType, o?: Partial<Route>) => unknown; brandOf: (q: Q, id: string) => Promise<Row>; rangeOf: (c: C, b: Row) => Range;
  log: (q: Q, c: C, action: string, type?: string, id?: string, detail?: unknown) => Promise<unknown>; meta: (c: C, b: string, kind: string, version: string) => any; read: (p: string, doc: string, h: (q: Q, b: Row, r: Range) => Promise<unknown>) => unknown; AI: Partial<Route>;
}
const REF = { projects: "projects", milestones: "milestones", tasks: "tasks", competitors: "competitors", campaigns: "campaigns", ads: "ads" } as const, SOFT = new Set(["projects", "milestones", "tasks", "competitors"]);
/** A linked record must exist in the same brand, and a person must be in the same organization. Row level security already hides other organizations. */
async function checkRefs(q: Q, r: Resource, brandId: string, v: Row, self?: string) {
  for (const f of r.fields) { const x = v[f.key]; if (x == null) continue;
    if (f.type === "user" && !(await q.one("select 1 from memberships where user_id=$1 and org_id=$2", [x, q.orgId]))) throw new AppError(`${f.label}: this person is not in your organization.`, 422);
    if (f.type === "ref") { if (x === self) throw new AppError(`${f.label}: a record cannot point to itself.`, 422); const t = REF[f.ref!]; if (!(await q.one(`select 1 from ${t} where id=$1 and brand_id=$2${SOFT.has(t) ? " and deleted_at is null" : ""}`, [x, brandId]))) throw new AppError(`${f.label}: not found in this brand.`, 422); } }
}
/** Stages a creative reaches only after approval. */
const CLEARED = ["approved", "exported", "assigned", "analysis"];
const banned = async (q: Q, brandId: string) => ((await q.one("select prohibited_claims c from brand_profiles where brand_id=$1", [brandId]))?.c ?? []) as string[];

export function growthRoutes({ route, brandOf, rangeOf, log, meta, read, AI }: H) {
  // --- Records: one set of routes per type, generated from lib/resources.ts ---------------
  for (const [key, res] of Object.entries(RESOURCES) as [string, Resource][]) {
    const t = res.table;
    route("GET", `brands/:id/${key}`, "read", `List: ${res.many.toLowerCase()}`, (c) => c.q(async (q) => { await brandOf(q, c.params.id); return q(`select * from ${t} where brand_id=$1 and deleted_at is null order by ${res.order ?? "created_at desc"} limit 1000`, [c.params.id]); }));
    route("POST", `brands/:id/${key}`, res.perm, `Add a ${res.one}`, (c) => c.q(async (q) => {
      await brandOf(q, c.params.id); const v: Row = Object.fromEntries(Object.entries(c.body).filter(([, x]) => x != null)); await checkRefs(q, res, c.params.id, v); if (t === "copy_library") v.problems = JSON.stringify(copyProblems(v.platform, v.kind, v.body, await banned(q, c.params.id)));
      if (v.status === "approved" && t === "copy_library" && JSON.parse(v.problems).length && !allows(c.s.role, "approve")) throw new AppError("This copy has open warnings. Someone with approval rights has to approve it.", 403);
      if (t === "creative_briefs" && CLEARED.includes(v.stage) && !allows(c.s.role, "approve")) throw new AppError("A Marketing Director or the owner approves creative.", 403);
      const k = Object.keys(v); let r: Row | undefined; try { r = await q.one(`insert into ${t}(org_id,brand_id,created_by${k.map((x) => "," + x).join("")}) values($1,$2,$3${k.map((_, i) => `,$${i + 4}`).join("")}) returning *`, [q.orgId, c.params.id, c.s.userId, ...Object.values(v)]); } catch (e: any) { if (e.code === "23505") throw new AppError(`This ${res.one} already exists.`, 409); throw e; }
      await log(q, c, `${res.one.replaceAll(" ", "_")}.created`, t, r!.id, { title: String(r![res.title] ?? "").slice(0, 200) }); return r;
    }), schemaOf(res, false));
    route("PATCH", `${key}/:id`, res.perm, `Change a ${res.one}`, (c) => c.q(async (q) => {
      const old = await q.one(`select * from ${t} where id=$1 and deleted_at is null for update`, [c.params.id]); if (!old) throw new AppError("Not found", 404); const e = Object.entries(c.body as Row).filter(([, x]) => x !== undefined); if (!e.length) return old; await checkRefs(q, res, old.brand_id, c.body, old.id);
      if (t === "copy_library") { const n = { ...old, ...Object.fromEntries(e) } as Row, p = copyProblems(n.platform, n.kind, n.body, await banned(q, old.brand_id)); e.push(["problems", JSON.stringify(p)]); if (n.status === "approved" && p.length && !allows(c.s.role, "approve")) throw new AppError("This copy has open warnings. Someone with approval rights has to approve it.", 403); }
      if (t === "creative_briefs" && c.body.stage && CLEARED.includes(c.body.stage) && !CLEARED.includes(old.stage) && !allows(c.s.role, "approve")) throw new AppError("A Marketing Director or the owner approves creative.", 403);
      if (t === "tasks" && ["in_progress", "in_review", "completed"].includes(c.body.status)) { const w = old.depends_on && (await q.one("select title from tasks where id=$1 and status not in ('completed','approved') and deleted_at is null", [c.body.depends_on === undefined ? old.depends_on : c.body.depends_on])); if (w) throw new AppError(`This task waits for “${w.title}”. Finish that one first.`, 409); }
      let r: Row | undefined; try { r = await q.one(`update ${t} set ${e.map(([k], i) => `${k}=$${i + 2}`).join(",")} where id=$1 returning *`, [old.id, ...e.map(([, x]) => x)]); } catch (x: any) { if (x.code === "23505") throw new AppError(`This ${res.one} already exists.`, 409); if (x.code === "23502") throw new AppError("This field cannot be empty.", 422); throw x; }
      await log(q, c, `${res.one.replaceAll(" ", "_")}.changed`, t, old.id, Object.fromEntries(e.filter(([k]) => k !== "problems").map(([k, x]) => [k, { from: old[k] instanceof Date ? old[k].toISOString() : typeof old[k] === "string" ? old[k].slice(0, 120) : old[k], to: typeof x === "string" ? x.slice(0, 120) : x }]))); return r;
    }), schemaOf(res, true));
    route("DELETE", `${key}/:id`, res.perm, `Remove a ${res.one} (kept in the database, hidden from the app)`, (c) => c.q(async (q) => { const r = await q.one(`update ${t} set deleted_at=now() where id=$1 and deleted_at is null returning id`, [c.params.id]); if (!r) throw new AppError("Not found", 404); if (t === "projects") for (const x of ["tasks", "milestones", "project_links", "comments"]) await q(`update ${x} set deleted_at=now() where project_id=$1 and deleted_at is null`, [r.id]); await log(q, c, `${res.one.replaceAll(" ", "_")}.removed`, t, r.id); return { ok: true }; }));
  }

  // --- Brand memory --------------------------------------------------------------------
  const lines = z.array(z.string().trim().min(1).max(300)).max(50), long = z.string().max(8000);
  const Profile = z.object({ story: long, positioning: long, audience: long, voice: long, usps: lines, angles: lines, palette: lines, typography: z.string().max(1000), pricing_notes: long, margin_notes: long, goals: long, prohibited_claims: lines, compliance_notes: long, creative_rules: long, approved_copy: long, business_type: z.enum(["ecommerce", "lead_generation", "local_service"]) }).partial().strict();
  route("GET", "brands/:id/memory", "read", "Brand memory used by every AI request", (c) => c.q(async (q) => { await brandOf(q, c.params.id); return (await q.one("select * from brand_profiles where brand_id=$1", [c.params.id])) ?? {}; }));
  route("PUT", "brands/:id/memory", "create", "Save brand memory", (c) => c.q(async (q) => { await brandOf(q, c.params.id); if (!allows(c.s.role, "manage") && (c.body.prohibited_claims || c.body.compliance_notes !== undefined)) throw new AppError("Only a Marketing Director or the owner can change claim and compliance rules.", 403); await upsert(q, "brand_profiles", ["brand_id"], [{ brand_id: c.params.id, ...c.body }]); await log(q, c, "brand_memory.saved", "brand", c.params.id, { fields: Object.keys(c.body) }); return { ok: true }; }), Profile);

  // --- Insight ---------------------------------------------------------------------------
  route("GET", "brands/:id/today", "read", "What is happening today: figures, biggest leak, biggest opportunity and ranked actions", (c) => c.q(async (q) => { const { ctx: _c, plan, ...t } = await today(q, await brandOf(q, c.params.id)); return { ...t, budget: plan.totals }; }));
  read("customers", "Lifetime value, repeat rate, cohorts and next purchases (all time)", (q, b) => customerInsight(q, b.id));
  read("orders-summary", "Cancellations, refunds, discounts, cash on delivery and products bought together", (q, b, r) => orderInsight(q, b.id, r));
  read("product-performance", "Products with margin, refund rate and repeat rate", (q, b, r) => productDetail(q, b.id, r));
  read("inventory", "Stock, days of cover and ad spend per product", (q, b, r) => inventory(q, b.id, r.until));
  read("checkout", "Checkout completion, payment success by gateway and failure reasons", (q, b, r) => checkoutInsight(q, b.id, r));
  route("POST", "brands/:id/full-audit", "data", "Run the 12-step marketing audit and save the report", (c) => c.q(async (q) => { const b = await brandOf(q, c.params.id), r = await saveFullAudit(q, b, c.s.userId, c.body.range); await log(q, c, "audit.ran", "audit_run", r.id); return r; }), z.object({ range: z.enum(["7d", "14d", "30d", "60d", "90d"]).default("30d") }), { limit: [20, 3600] });
  route("GET", "audits/:id", "read", "One saved audit report", (c) => c.q(async (q) => { const r = await q.one("select * from audit_runs where id=$1", [c.params.id]); if (!r) throw new AppError("Not found", 404); return r; }));

  // --- Agents and copy ----------------------------------------------------------------------
  route("GET", "agents", "read", "The specialist agents and what each may do", async () => AGENTS.map(({ evidence: _e, focus: _f, ...a }) => a));
  route("POST", "brands/:id/agents/:agent/run", "data", "Run one agent. Its evidence is always saved; without an AI key the run is marked evidence_only", async (c) => { if (!AGENTS.some((a) => a.key === c.params.agent)) throw new AppError("Unknown agent", 404); const b = await c.q((q) => brandOf(q, c.params.id)); return runAgent(meta(c, b.id, "agent", PROMPTS.agent.version), b, c.params.agent, rangeOf(c, b)); }, undefined, AI);
  route("POST", "brands/:id/write-copy", "create", "Write Meta, Google or retail copy and save it to the library as drafts", async (c) => { const b = await c.q((q) => brandOf(q, c.params.id)); return writeCopy(meta(c, b.id, "copy", PROMPTS.copy.version), b, c.body); }, CopyInput, AI);
  route("POST", "brands/:id/write-hooks", "create", "Suggest opening hooks for a test", async (c) => { const b = await c.q((q) => brandOf(q, c.params.id)); return { hooks: await writeHooks(meta(c, b.id, "hooks", PROMPTS.concepts.version), b, c.body.count, c.body.note) }; }, z.object({ count: z.number().int().min(1).max(10).default(10), note: z.string().max(500).default("") }), AI);
  route("POST", "brands/:id/test-matrix", "create", "Create one brief per hook and angle (up to 10 × 6), each with a hypothesis and UTM code", (c) => c.q(async (q) => { await brandOf(q, c.params.id); if (await q.one("select 1 from creative_briefs where brand_id=$1 and batch=$2 and deleted_at is null", [c.params.id, c.body.name])) throw new AppError("A test with this name exists. Choose another name.", 409); const rows = matrix(c.body); await upsert(q, "creative_briefs", ["id"], rows.map((r) => ({ id: crypto.randomUUID(), brand_id: c.params.id, created_by: c.s.userId, ...r }))); await log(q, c, "test_matrix.created", "creative_briefs", undefined, { name: c.body.name, briefs: rows.length }); return { created: rows.length }; }), MatrixInput);

  // --- Website and competitors ------------------------------------------------------------------
  const web = z.string().trim().min(4).max(2000).transform((v, x) => { try { return normalUrl(v); } catch { x.addIssue({ code: "custom", message: "Enter a page address" }); return z.NEVER; } });
  route("POST", "brands/:id/page-audits", "create", "Read one public page and check conversion, trust, search and speed basics", async (c) => { await c.q((q) => brandOf(q, c.params.id)); return auditPage(c.q, c.s.orgId, c.params.id, c.body.url, c.s.userId); }, z.object({ url: web }), { limit: [40, 3600] });
  route("POST", "competitors/:id/snapshot", "create", "Read the competitor's public home page and record what changed", async (c) => {
    const { k, last } = await c.q(async (q) => ({ k: await q.one("select * from competitors where id=$1 and deleted_at is null", [c.params.id]), last: await q.one("select facts from competitor_snapshots where competitor_id=$1 and error is null order by created_at desc limit 1", [c.params.id]) })); if (!k) throw new AppError("Not found", 404); if (!k.website) throw new AppError("Add the competitor's website first.", 422);
    let facts: Row = {}, changes: string[] = [], error: string | null = null; try { ({ facts, changes } = await snapshot(k.website, last?.facts)); } catch (e) { error = (e as Error).message; }
    await c.q((q) => q("insert into competitor_snapshots(org_id,brand_id,competitor_id,url,facts,changes,error) values($1,$2,$3,$4,$5,$6,$7)", [c.s.orgId, k.brand_id, k.id, k.website, JSON.stringify(facts), JSON.stringify(changes), error])); if (error) throw new AppError(`The page could not be read: ${error}`, 502); return { changes: changes.length, first: !last };
  }, undefined, { limit: [40, 3600] });

  // --- Workflows ------------------------------------------------------------------------------------
  route("GET", "brands/:id/workflows", "read", "Workflows and their last result", (c) => c.q(async (q) => { await brandOf(q, c.params.id); return q("select * from workflows where brand_id=$1 and deleted_at is null order by created_at", [c.params.id]); }));
  route("POST", "brands/:id/workflows", "manage", "Create an IF → THEN workflow. It starts turned off", (c) => c.q(async (q) => { await brandOf(q, c.params.id); const w = c.body, r = (await q.one("insert into workflows(org_id,brand_id,name,trigger_kind,params,actions,schedule,created_by) values($1,$2,$3,$4,$5,$6,$7,$8) returning *", [q.orgId, c.params.id, w.name, w.trigger_kind, JSON.stringify({ value: w.value }), JSON.stringify(w.actions), w.schedule, c.s.userId]))!; await log(q, c, "workflow.created", "workflow", r.id, w); return r; }), Workflow);
  route("PATCH", "workflows/:id", "manage", "Turn a workflow on or off", (c) => c.q(async (q) => { const r = await q.one("update workflows set enabled=$2 where id=$1 and deleted_at is null returning id,name", [c.params.id, c.body.enabled]); if (!r) throw new AppError("Not found", 404); await log(q, c, c.body.enabled ? "workflow.enabled" : "workflow.disabled", "workflow", r.id, { name: r.name }); return { ok: true }; }), z.object({ enabled: z.boolean() }));
  route("DELETE", "workflows/:id", "manage", "Remove a workflow", (c) => c.q(async (q) => { const r = await q.one("update workflows set deleted_at=now(),enabled=false where id=$1 and deleted_at is null returning id", [c.params.id]); if (!r) throw new AppError("Not found", 404); await log(q, c, "workflow.removed", "workflow", r.id); return { ok: true }; }));
  route("POST", "workflows/:id/run", "manage", "Run a workflow now", async (c) => { const { w, b } = await c.q(async (q) => { const w = await q.one("select * from workflows where id=$1 and deleted_at is null", [c.params.id]); return { w, b: w && (await q.one("select * from brands where id=$1", [w.brand_id])) }; }); if (!w || !b) throw new AppError("Not found", 404); return runWorkflow(c.s.orgId, b, w, { manual: true, userId: c.s.userId, isDemo: c.s.isDemo }); }, undefined, { limit: [30, 600] });

  // --- Health and plans ----------------------------------------------------------------------------------
  route("GET", "brands/:id/health", "read", "Services, data checks and failed jobs of this organization", async (c) => { const own = new Set((await c.q((q) => q("select id from brands"))).map((b) => b.id as string)); return c.q(async (q) => { const b = await brandOf(q, c.params.id); return { services: await services(q), data: await reconcile(q, b), failedJobs: await failedJobs(c.s.orgId, own) }; }); });
  route("POST", "jobs/:job/retry", "data", "Run a failed job of your organization again", async (c) => { if (!(await retryJob(c.s.orgId, c.params.job))) throw new AppError("This job was not found or is not failed any more.", 404); return { ok: true }; });
  route("GET", "plans", "read", "Plans and their limits", (c) => c.q((q) => q("select * from plans order by sort")));
  route("PUT", "plans/:plan", "billing", "Change a plan's limits or price (super admin only)", async (c) => { if (!c.s.superAdmin) throw new AppError("Only the operator of this installation can change plans.", 403); const x = c.body; const r = await withSystem((q) => q.one("update plans set label=$2,brands=$3,integrations=$4,users=$5,ai_tokens=$6,storage_mb=$7,price_monthly=$8,price_currency=$9,trial_days=$10 where key=$1 returning key", [c.params.plan, x.label, x.brands, x.integrations, x.users, x.ai_tokens, x.storage_mb, x.price_monthly, x.price_currency, x.trial_days])); if (!r) throw new AppError("Plan not found", 404); await c.q((q) => log(q, c, "plan.changed", "plan", r.key, x)); return { ok: true }; }, z.object({ label: z.string().trim().min(1).max(60), brands: z.number().int().min(1), integrations: z.number().int().min(1), users: z.number().int().min(1), ai_tokens: z.number().int().min(0), storage_mb: z.number().int().min(1), price_monthly: z.number().min(0).nullable(), price_currency: z.string().regex(/^[A-Z]{3}$/), trial_days: z.number().int().min(0).max(365) }));
}
