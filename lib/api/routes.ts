import { z } from "zod";
import { audit, withOrg, withSystem, type Q, type Row } from "../db";
import { encrypt, hashPassword, sha256, token, verifyPassword } from "../crypto";
import { createSession, destroySession, endOtherSessions, type Session } from "../auth";
import { canGrant, INVITABLE, type Permission, type Role } from "../roles";
import { AppError } from "../errors";
import { assertLimit, usage } from "../plans";
import { credentials } from "../sync";
import { enqueueSync, JOBS, saveReport, redis } from "../jobs";
import { IMPORTS, template } from "../import";
import { addSource, importFile, runSource } from "../file-import";
import { fileResponse, saveFile, sendFile } from "../creative-files";
import { MAX_VIDEO, uploadMedia, videoStatus } from "../media";
import { deleteConnection } from "../connection-data";
import { beginTwoFactor, changePassword, confirmTwoFactor, EMAIL_OK, finishChallenge, resetPassword, sendReset, startChallenge, stopTwoFactor } from "../account";
import { applyTemplate, TEMPLATES } from "../brand-templates";
import { growthRoutes } from "./growth-routes";
import { resolveRange } from "../metrics/range";
import { campaignRows, dailySeries, funnelStages, kpis, itemRows, orderChannels, productRows } from "../metrics/queries";
import { loadContext } from "../engines/common";
import { runAudit } from "../engines/audit";
import { findLeaks } from "../engines/leaks";
import { budgetPlan } from "../engines/budget";
import { creativeLists, fatigued, patterns } from "../engines/creative";
import { chat } from "../ai/chat";
import { CONCEPTS, generateAds, generateConcepts, scoreCreative } from "../ai/creative";
import { PROMPTS } from "../ai/prompts";
import { Spec, utm } from "../campaigns/spec";
import { decideAction, decideProposal, requestAction, submitProposal, type Actor } from "../campaigns/actions";
import { RuleSpec } from "../automation";
import { metaPublishOptions } from "../connectors/meta";
import { reportCsv, reportPdf, reportXlsx, toCsv, type Kind } from "../reports";
import { deliver, sendMail } from "../notify";
import { env } from "../env";

export interface C { s: Session; body: any; params: Record<string, string>; query: URLSearchParams; actor: Actor; q: <T>(fn: (q: Q) => Promise<T>) => Promise<T>; ip: string; /** The Range header, for playing video. */ range: string | null }
export interface Route { m: string; p: string; role: Permission | "public"; doc: string; body?: z.ZodType; limit?: [number, number]; ai?: boolean; /** The body is a file of at most this many bytes, not JSON. */ raw?: number; h: (c: C) => Promise<unknown> }
const uuid = z.string().uuid(), pw = z.string().min(10, "Use at least 10 characters").max(200), email = z.string().trim().toLowerCase().email();
const R: Route[] = [];
const route = (m: string, p: string, role: Route["role"], doc: string, h: Route["h"], body?: z.ZodType, o: Partial<Route> = {}) => R.push({ m, p, role, doc, h, body, ...o });
export const ROUTES = R;

const brandOf = async (q: Q, id: string) => { const b = uuid.safeParse(id).success ? await q.one("select * from brands where id=$1", [id]) : null; if (!b) throw new AppError("Brand not found", 404); return b; };
const rangeOf = (c: C, b: Row) => resolveRange({ range: c.query.get("range") ?? undefined, from: c.query.get("from") ?? undefined, to: c.query.get("to") ?? undefined }, b.timezone);
const log = (q: Q, c: C, action: string, type?: string, id?: string, detail?: unknown) => audit(q, { userId: c.s.userId, actor: c.s.email, action, type, id, detail });
export const file = (body: string | Buffer, type: string, name: string) => new Response(body as BodyInit, { headers: { "Content-Type": type, "Content-Disposition": `attachment; filename="${name.replace(/[^\w.-]+/g, "_")}"`, "Cache-Control": "no-store" } });

// --- Account ------------------------------------------------------------------------
route("POST", "auth/signup", "public", "Create a user and organization, and sign in", async ({ body: b }) => {
  const hash = await hashPassword(b.password);
  const ids = await withSystem(async (q) => {
    const u = await q.one("insert into users(email,name,password_hash) values($1,$2,$3) on conflict (email) do nothing returning id", [b.email, b.name, hash]);
    if (!u) throw new AppError("An account with this email already exists. Sign in instead.", 409);
    const o = (await q.one("insert into organizations(name) values($1) returning id", [b.organization]))!;
    await q("insert into memberships(org_id,user_id,role) values($1,$2,'owner')", [o.id, u.id]); return { u: u.id, o: o.id };
  });
  await createSession(ids.u, ids.o); return { ok: true };
}, z.object({ name: z.string().trim().min(1).max(100), organization: z.string().trim().min(1).max(100), email, password: pw }), { limit: [5, 3600] });
const DUMMY = hashPassword("not-a-real-password");
route("POST", "auth/login", "public", "Sign in", async ({ body: b }) => {
  const u = await withSystem((q) => q.one("select u.*,(select org_id from memberships m where m.user_id=u.id order by created_at limit 1) org_id from users u where email=$1", [b.email]));
  const ok = await verifyPassword(b.password, u?.password_hash ?? (await DUMMY)); // same work for unknown emails, so timing reveals nothing
  if (!u || !ok) throw new AppError("Wrong email or password.", 401); if (!u.org_id) throw new AppError("This account is not in any organization.", 403);
  if (u.totp_enabled_at) return startChallenge(u.id, u.org_id);
  await createSession(u.id, u.org_id); return { ok: true };
}, z.object({ email, password: z.string().max(200) }), { limit: [10, 900] });
route("POST", "auth/two-factor", "public", "Second step of signing in: a code from the authenticator app, or a recovery code", async ({ body: b }) => { const r = await finishChallenge(b.challenge, b.code); await createSession(r.userId, r.orgId); const u = await withSystem((q) => q.one("select email from users where id=$1", [r.userId])); await redis().del(`rl:auth/login:${u!.email}`); return { ok: true }; }, z.object({ challenge: z.string().max(200), code: z.string().max(40) }), { limit: [20, 900] });
route("POST", "auth/forgot", "public", "Email a link to choose a new password. The answer is the same whether or not the address has an account", async ({ body: b }) => {
  if (!EMAIL_OK()) throw new AppError("This server cannot send email yet. Ask the person who runs it for a reset link.", 503);
  void sendReset(b.email).catch((e) => console.error("reset email failed:", (e as Error).message)); return { ok: true }; // not awaited, so the answer time says nothing either
}, z.object({ email }), { limit: [5, 3600] });
route("POST", "auth/reset", "public", "Choose a new password with the emailed link. Every device is signed out", async ({ body: b }) => { await resetPassword(b.token, b.password); return { ok: true }; }, z.object({ token: z.string().max(200), password: pw }), { limit: [10, 900] });
route("POST", "auth/logout", "read", "Sign out", async () => { await destroySession(); return { ok: true }; });
route("POST", "auth/accept-invite", "public", "Join an organization with an invitation token", async ({ body: b }) => {
  const r = await withSystem(async (q) => {
    const i = await q.one("select * from invitations where token_hash=$1 and accepted_at is null and expires_at>now() for update", [sha256(b.token)]); if (!i) throw new AppError("This invitation is not valid any more. Ask for a new one.", 410);
    let u = await q.one("select * from users where email=$1", [i.email]);
    if (u) { if (!(await verifyPassword(b.password, u.password_hash))) throw new AppError("You already have an account. Enter its password.", 401); }
    else u = await q.one("insert into users(email,name,password_hash) values($1,$2,$3) returning *", [i.email, b.name || i.email, await hashPassword(pw.parse(b.password))]);
    await q("insert into memberships(org_id,user_id,role) values($1,$2,$3) on conflict do nothing", [i.org_id, u!.id, i.role]); await q("update invitations set accepted_at=now() where id=$1", [i.id]); return { u: u!.id, o: i.org_id, second: !!u!.totp_enabled_at };
  });
  if (r.second) return startChallenge(r.u, r.o);
  await createSession(r.u, r.o); return { ok: true };
}, z.object({ token: z.string().max(200), name: z.string().max(100).default(""), password: z.string().max(200) }), { limit: [10, 900] });
route("GET", "me", "read", "Current user, organizations and plan usage", async (c) => ({ user: c.s, organizations: await withSystem((q) => q("select o.id,o.name,m.role from memberships m join organizations o on o.id=m.org_id where m.user_id=$1", [c.s.userId])), usage: await c.q(usage) }));
route("POST", "me/switch-organization", "read", "Switch to another organization you belong to", async (c) => { if (!(await withSystem((q) => q.one("select 1 from memberships where org_id=$1 and user_id=$2", [c.body.orgId, c.s.userId])))) throw new AppError("Organization not found", 404); await destroySession(); await createSession(c.s.userId, c.body.orgId); return { ok: true }; }, z.object({ orgId: uuid }));

const ownAccount = (c: C) => { if (c.s.isDemo) throw new AppError("The demo account is shared, so its sign-in cannot be changed.", 409); };
route("POST", "me/password", "read", "Change your password. Your other devices are signed out", async (c) => { ownAccount(c); await changePassword(c.s.userId, c.body.current, c.body.password); await endOtherSessions(c.s.userId); await c.q((q) => log(q, c, "account.password_changed")); return { ok: true }; }, z.object({ current: z.string().max(200), password: pw }), { limit: [20, 900] });
route("POST", "me/two-factor/start", "read", "Begin two-factor setup. Returns the key and a QR code; nothing changes until it is confirmed", async (c) => { ownAccount(c); return beginTwoFactor(c.s.userId, c.body.password); }, z.object({ password: z.string().max(200) }), { limit: [20, 900] });
route("POST", "me/two-factor/confirm", "read", "Turn two-factor on with a first code. Returns ten recovery codes, shown only once", async (c) => { ownAccount(c); const r = await confirmTwoFactor(c.s.userId, c.body.code); await endOtherSessions(c.s.userId); await c.q((q) => log(q, c, "account.two_factor_on")); return r; }, z.object({ code: z.string().max(20) }), { limit: [20, 900] });
route("POST", "me/two-factor/off", "read", "Turn two-factor off. Needs the password and a code", async (c) => { ownAccount(c); await stopTwoFactor(c.s.userId, c.body.password, c.body.code); await endOtherSessions(c.s.userId); await c.q((q) => log(q, c, "account.two_factor_off")); return { ok: true }; }, z.object({ password: z.string().max(200), code: z.string().max(40) }), { limit: [10, 900] });

// --- Team ---------------------------------------------------------------------------
route("POST", "invitations", "manage", "Invite a teammate. Returns a link; also emailed when SMTP is configured", async (c) => {
  if (!canGrant(c.s.role, c.body.role)) throw new AppError("You cannot give a role that can do more than your own.", 403);
  const t = token(); await c.q(async (q) => { await assertLimit(q, "users"); await q("insert into invitations(org_id,email,role,token_hash,expires_at) values($1,$2,$3,$4,now()+interval '7 days')", [c.s.orgId, c.body.email, c.body.role, sha256(t)]); await log(q, c, "team.invited", "user", c.body.email, { role: c.body.role }); });
  const link = `${env().APP_URL}/invite?token=${t}`; let emailed = false; try { await sendMail(c.body.email, `Join ${c.s.orgName}`, `${c.s.userName} invited you to ${c.s.orgName}.\n\n${link}\n\nThe link works for 7 days.`); emailed = true; } catch { /* the link is shown to the admin instead */ }
  return { link, emailed };
}, z.object({ email, role: z.enum(INVITABLE) }));
route("PATCH", "members/:id", "manage", "Change a teammate's role", (c) => c.q(async (q) => {
  const m = await q.one("select role from memberships where user_id=$1", [c.params.id]); if (!m) throw new AppError("Member not found", 404);
  if (m.role === "owner" || !canGrant(c.s.role, m.role) || !canGrant(c.s.role, c.body.role)) throw new AppError("You cannot change this role.", 403);
  await q("update memberships set role=$2 where user_id=$1", [c.params.id, c.body.role]); await log(q, c, "team.role_changed", "user", c.params.id, { from: m.role, to: c.body.role }); return { ok: true };
}), z.object({ role: z.enum(INVITABLE) }));
route("DELETE", "members/:id", "manage", "Remove a teammate and end their sessions", (c) => c.q(async (q) => { const m = await q.one("delete from memberships where user_id=$1 and role<>'owner' returning user_id", [c.params.id]); if (!m) throw new AppError("This member cannot be removed.", 409); await q("delete from auth_sessions where user_id=$1", [c.params.id]); await log(q, c, "team.removed", "user", c.params.id); return { ok: true }; }));

// --- Brands -------------------------------------------------------------------------
const domain = z.string().trim().toLowerCase().transform((s) => s.replace(/^https?:\/\//, "").replace(/\/.*$/, "")).pipe(z.string().regex(/^[a-z0-9.-]+\.[a-z]{2,}$/, "Enter a website such as mybrand.com"));
const tz = z.string().refine((v) => { try { new Intl.DateTimeFormat("en", { timeZone: v }); return true; } catch { return false; } }, "Unknown time zone");
const Brand = z.object({ name: z.string().trim().min(1).max(100), website: domain.nullable().optional(), currency: z.string().regex(/^[A-Z]{3}$/), timezone: tz, target_roas: z.number().positive().nullable(), target_cpa: z.number().positive().nullable(), daily_budget_cap: z.number().positive().nullable(), guidelines: z.string().max(10000), offers: z.string().max(5000), reviews: z.string().max(20000), personas: z.array(z.string().max(300)).max(30), approved_domains: z.array(domain).max(20) }).partial();
route("GET", "brands", "read", "List brands", (c) => c.q((q) => q("select * from brands order by created_at")));
route("POST", "brands", "manage", "Add a brand", (c) => c.q(async (q) => {
  await assertLimit(q, "brands"); const b = c.body, d = b.website ? [b.website] : [];
  const r = (await q.one("insert into brands(org_id,name,website,currency,timezone,approved_domains) values($1,$2,$3,$4,$5,$6) on conflict (org_id,name) do nothing returning id", [q.orgId, b.name, b.website ?? null, b.currency ?? "INR", b.timezone ?? "Asia/Kolkata", d])); if (!r) throw new AppError("A brand with this name already exists.", 409);
  if (b.template) await applyTemplate(q, r.id, b.template, c.s.userId); else await q("insert into brand_profiles(brand_id,org_id) values($1,$2)", [r.id, q.orgId]);
  await log(q, c, "brand.created", "brand", r.id, { name: b.name, template: b.template }); return r;
}), Brand.required({ name: true }).extend({ template: z.enum(TEMPLATES.map((t) => t.key) as [string, ...string[]]).nullable().optional() }));
route("PATCH", "brands/:id", "manage", "Update brand details, targets and guidelines", (c) => c.q(async (q) => {
  const b = await brandOf(q, c.params.id), e = Object.entries(c.body).filter(([, v]) => v !== undefined); if (!e.length) return { ok: true };
  if (c.body.currency && c.body.currency !== b.currency && (await q.one("select 1 from orders where brand_id=$1 union all select 1 from daily_ad_metrics where brand_id=$1 limit 1", [b.id]))) throw new AppError("The currency cannot change after data has been imported. Add a new brand instead.", 409);
  await q(`update brands set ${e.map(([k], i) => `${k}=$${i + 2}`).join(",")} where id=$1`, [b.id, ...e.map(([k, v]) => (k === "personas" ? JSON.stringify(v) : v))]); await log(q, c, "brand.updated", "brand", b.id, c.body); return { ok: true };
}), Brand.strict());
route("PUT", "brands/:id/safety", "manage", "Set operating mode, step limit and second approver", (c) => c.q(async (q) => { const b = await brandOf(q, c.params.id), x = c.body; await q("update brands set mode=$2,max_budget_change_pct=$3,require_second_approver=$4,automation_enabled=$5 where id=$1", [b.id, x.mode, x.max_budget_change_pct, x.require_second_approver, x.mode === "automation" && x.automation_enabled]); await log(q, c, "brand.safety_changed", "brand", b.id, { from: { mode: b.mode, automation: b.automation_enabled }, to: x }); return { ok: true }; }), z.object({ mode: z.enum(["read_only", "assisted", "automation"]), max_budget_change_pct: z.number().min(1).max(100), require_second_approver: z.boolean(), automation_enabled: z.boolean() }));
route("POST", "brands/:id/stop-automation", "work", "Emergency stop: turns automation off immediately", (c) => c.q(async (q) => { const b = await brandOf(q, c.params.id); await q("update brands set automation_enabled=false where id=$1", [b.id]); await log(q, c, "automation.stopped", "brand", b.id); return { ok: true }; }));

// --- Integrations and data ------------------------------------------------------------
route("GET", "brands/:id/integrations", "read", "Connection status, freshness and last error", (c) => c.q(async (q) => { await brandOf(q, c.params.id); return q("select id,platform,method,status,account_name,external_account_id,last_success_at,last_attempt_at,data_through,last_error,token_expires_at from integrations where brand_id=$1", [c.params.id]); }));
route("POST", "integrations/:id/select-account", "connect", "Choose the ad account or property after OAuth", async (c) => {
  await c.q(async (q) => {
    const i = await q.one("select i.*,b.currency bc from integrations i join brands b on b.id=i.brand_id where i.id=$1", [c.params.id]); const a = i?.config.accounts?.find((x: Row) => x.id === c.body.accountId); if (!i || !a) throw new AppError("Account not found", 404);
    if (a.currency && a.currency !== i.bc && !c.body.fxRate) throw new AppError(`This account uses ${a.currency} and the brand reports in ${i.bc}. Enter how many ${i.bc} equal 1 ${a.currency}.`, 422, { needsFx: true });
    if (await q.one("select 1 from integrations where brand_id=$1 and platform=$2 and external_account_id=$3 and id<>$4", [i.brand_id, i.platform, a.id, i.id])) throw new AppError("This account is already connected.", 409);
    if (["ga4", "search_console"].includes(i.platform) && (await q.one("select 1 from integrations where brand_id=$1 and platform=$2 and method='oauth' and status in ('connected','error','reauth_required') and id<>$3", [i.brand_id, i.platform, i.id]))) throw new AppError("This brand already has one connected. A second one would count the same visits twice. Disconnect the first one.", 409);
    if (i.platform !== "ga4" && (await q.one("select 1 from ad_accounts where brand_id=$1 and platform=$2 and external_id='csv'", [i.brand_id, i.platform]))) throw new AppError("Imported CSV data exists for this platform. Delete it under Data sources first, so spend is not counted twice.", 409);
    await q("update integrations set external_account_id=$2,account_name=$3,status='connected',config=$4 where id=$1", [i.id, a.id, a.name, JSON.stringify({ account: a, fx_rate: c.body.fxRate ?? null })]); await log(q, c, "integration.connected", "integration", i.id, { platform: i.platform, account: a.name });
  });
  await enqueueSync(c.s.orgId, c.params.id, "connect"); return { ok: true };
}, z.object({ accountId: z.string().max(100), fxRate: z.number().positive().nullable().optional() }));
route("POST", "integrations/:id/sync", "data", "Refresh now. Pass backfillDays to import history again", async (c) => { if (c.s.isDemo) throw new AppError("Demo workspace: there is no live connection to sync.", 409); await c.q(async (q) => { if (!(await q.one("select 1 from integrations where id=$1 and method='oauth' and status in ('connected','error')", [c.params.id]))) throw new AppError("Reconnect this integration first.", 409); await log(q, c, "sync.requested", "integration", c.params.id, c.body); }); await enqueueSync(c.s.orgId, c.params.id, "manual", c.body.backfillDays); return { queued: true }; }, z.object({ backfillDays: z.number().int().min(1).max(1095).optional() }));
route("GET", "integrations/:id/logs", "read", "Sync history with errors and warnings", (c) => c.q((q) => q("select * from sync_logs where integration_id=$1 order by id desc limit 50", [c.params.id])));
route("DELETE", "integrations/:id", "connect", "Disconnect. Deletes saved access; add ?data=1 to delete imported data for this connection", (c) => c.q(async (q) => {
  const i = await q.one("select * from integrations where id=$1", [c.params.id]); if (!i) throw new AppError("Integration not found", 404);
  if (c.query.get("data") === "1") { await deleteConnection(q, i);
  } else await q("update integrations set status='disconnected',credentials_enc=null,token_expires_at=null where id=$1", [i.id]);
  await log(q, c, "integration.disconnected", "integration", i.id, { platform: i.platform, deletedData: c.query.get("data") === "1" }); return { ok: true };
}));
route("GET", "integrations/:id/publish-options", "campaigns", "Pages and pixels available for new Meta campaigns", async (c) => { const { creds, integration } = await credentials(c.s.orgId, c.params.id); if (integration.platform !== "meta") return { pages: [], pixels: [] }; return metaPublishOptions(creds.accessToken, integration.config.account.id); });
route("GET", "imports/:kind/template", "read", "Download a CSV template", async (c) => { if (!IMPORTS[c.params.kind]) throw new AppError("Unknown import type", 404); return file(template(c.params.kind), "text/csv; charset=utf-8", `${c.params.kind}_template.csv`); });
route("POST", "brands/:id/imports/:kind", "data", "Import a CSV (csv) or Excel file (xlsx, base64). All-or-nothing; re-importing replaces the same dates. mapping matches our columns to the file's headers; force imports a file that was imported before", async (c) => {
  const x = c.body; if (c.s.isDemo) throw new AppError("Demo workspace: create your own organization to import data.", 409); if (!x.csv === !x.xlsx) throw new AppError("Send either csv or xlsx.", 422); await c.q((q) => brandOf(q, c.params.id));
  return importFile(c.s.orgId, c.params.id, c.params.kind, x.xlsx ? Buffer.from(x.xlsx, "base64") : Buffer.from(x.csv), { filename: x.filename, mapping: x.mapping, force: x.force, who: c.s });
}, z.object({ csv: z.string().min(1).max(20_000_000).optional(), xlsx: z.string().min(1).max(14_000_000).optional(), filename: z.string().max(300).default("file"), mapping: z.record(z.string().max(50), z.string().max(200)).optional(), force: z.boolean().optional() }));

const MAPPING = z.record(z.string().max(50), z.string().max(200)).optional();
route("GET", "brands/:id/import-sources", "read", "Files read from a web address on a schedule. The address itself is never returned, only its website", (c) => c.q(async (q) => { await brandOf(q, c.params.id); return q("select id,kind,name,host,every_hours,last_run_at,last_success_at,last_status,last_error from import_sources where brand_id=$1 order by created_at", [c.params.id]); }));
route("POST", "brands/:id/import-sources", "data", "Read a CSV or Excel file from a public https address every day (24) or week (168). It is read once now, and saved only if that works", async (c) => { if (c.s.isDemo) throw new AppError("Demo workspace: create your own organization to import data.", 409); await c.q((q) => brandOf(q, c.params.id)); return addSource(c.s.orgId, c.params.id, c.body, c.s); },
  z.object({ kind: z.string().refine((k) => Object.hasOwn(IMPORTS, k), "Unknown import type"), name: z.string().trim().min(1).max(100), url: z.string().trim().max(4000), mapping: MAPPING, everyHours: z.union([z.literal(24), z.literal(168)]).default(24) }), { limit: [30, 3600] });
route("POST", "import-sources/:id/run", "data", "Read the file now", async (c) => { if (c.s.isDemo) throw new AppError("Demo workspace: there is nothing to import.", 409); const r = await runSource(c.s.orgId, c.params.id); if (r.status === "gone") throw new AppError("Not found", 404); if (r.status === "failed") throw new AppError(r.error!, 422); return r; }, undefined, { limit: [30, 3600] });
route("DELETE", "import-sources/:id", "data", "Stop reading a file. Data already imported stays", (c) => c.q(async (q) => { const r = await q.one("delete from import_sources where id=$1 returning name,host", [c.params.id]); if (!r) throw new AppError("Not found", 404); await log(q, c, "import_source.removed", "import_source", c.params.id, r); return { ok: true }; }));
route("GET", "privacy-requests", "connect", "Requests from Shopify to see or erase a customer's data", (c) => c.q((q) => q("select r.id,r.topic,r.status,r.held,r.due_on::text,r.done_at,r.created_at,b.name brand from privacy_requests r join brands b on b.id=r.brand_id order by r.created_at desc limit 200")));
route("POST", "privacy-requests/:id/done", "connect", "Mark a data request as answered. The copy of the customer number kept for it is deleted", (c) => c.q(async (q) => { const r = await q.one("update privacy_requests set status='done',done_at=now(),held=held-'customer' where id=$1 and status='open' returning id", [c.params.id]); if (!r) throw new AppError("Not found", 404); await log(q, c, "privacy.request_answered", "privacy_request", r.id); return { ok: true }; }));
route("POST", "integrations/:id/media", "campaigns", "Upload one image or video to the Meta ad account's library. Send the file itself as the body, with its name in ?name=. Refused in Analysis Only mode", (c) => uploadMedia(c.s.orgId, c.params.id, c.body, c.query.get("name") ?? "", c.s), undefined, { limit: [60, 3600], raw: MAX_VIDEO });
route("POST", "brands/:id/files", "create", "Keep an image or video for the team. Send the file itself as the body, with its name in ?name=. Nothing is sent to an ad platform", async (c) => { await c.q((q) => brandOf(q, c.params.id)); return saveFile(c.s.orgId, c.params.id, c.body, c.query.get("name") ?? "", c.s); }, undefined, { limit: [200, 3600], raw: MAX_VIDEO });
route("GET", "brands/:id/files", "read", "Images and videos uploaded by the team", (c) => c.q(async (q) => { await brandOf(q, c.params.id); return q("select id,kind,name,bytes,created_at from creative_files where brand_id=$1 order by created_at desc limit 500", [c.params.id]); }));
route("GET", "files/:id/content", "read", "The file itself. Supports Range, so a video can start anywhere", (c) => fileResponse(c.s.orgId, c.params.id, c.range));
route("PATCH", "files/:id", "create", "Rename a file", (c) => c.q(async (q) => { const r = await q.one("update creative_files set name=$2 where id=$1 returning id,name", [c.params.id, c.body.name]); if (!r) throw new AppError("File not found", 404); return r; }), z.object({ name: z.string().trim().min(1).max(120) }));
route("DELETE", "files/:id", "create", "Delete a file here. A copy already sent to an ad account stays there", (c) => c.q(async (q) => { const r = await q.one("delete from creative_files where id=$1 returning id,name", [c.params.id]); if (!r) throw new AppError("File not found", 404); await log(q, c, "file.deleted", "creative_file", r.id, { name: r.name }); return { ok: true }; }));
route("POST", "files/:id/send", "campaigns", "Copy a file to a Meta ad account's library, for use in an ad. Refused in Analysis Only mode", (c) => sendFile(c.s.orgId, c.params.id, c.body.integrationId, c.s), z.object({ integrationId: uuid }), { limit: [60, 3600] });
route("GET", "integrations/:id/media", "read", "Files uploaded from here to this ad account", (c) => c.q((q) => q("select kind,external_id id,url,name,bytes,created_at from media_uploads where integration_id=$1 order by created_at desc limit 60", [c.params.id])));
route("GET", "integrations/:id/media/:video", "campaigns", "Whether Meta has finished preparing a video, and its thumbnail", (c) => videoStatus(c.s.orgId, c.params.id, c.params.video));

// --- Analytics ------------------------------------------------------------------------
const read = (p: string, doc: string, h: (q: Q, b: Row, r: ReturnType<typeof resolveRange>) => Promise<unknown>) => route("GET", `brands/:id/${p}`, "read", `${doc}. Query: range=today|yesterday|3d|7d|14d|30d|60d|90d|month|lastmonth|custom, from, to`, (c) => c.q(async (q) => { const b = await brandOf(q, c.params.id), r = rangeOf(c, b); return { range: r, data: await h(q, b, r) }; }));
read("overview", "KPIs for the period and the previous one", async (q, b, r) => ({ current: await kpis(q, b.id, r), previous: await kpis(q, b.id, { since: r.prevSince, until: r.prevUntil }), daily: await dailySeries(q, b.id, r), channels: await orderChannels(q, b.id, r) }));
read("campaigns", "Campaigns with metrics", (q, b, r) => campaignRows(q, b.id, r));
read("audit", "Campaign, ad set and ad audit", async (q, b, r) => runAudit(await loadContext(q, b, r)));
read("leaks", "Ranked leaks across ads, site, checkout and tracking", async (q, b, r) => findLeaks(q, await loadContext(q, b, r)));
read("funnel", "Funnel stages", async (q, b, r) => { const c = await loadContext(q, b, r); return funnelStages(c.funnel, c.prevFunnel); });
read("budget-plan", "Budget recommendations", async (q, b, r) => budgetPlan(q, await loadContext(q, b, r)));
read("creatives", "Creative rankings and patterns", async (q, b, r) => { const c = await loadContext(q, b, r); return { ...creativeLists(c.ads, c, await fatigued(q, b, r.until)), patterns: patterns(c.ads) }; });
read("product-interest", "Product views, carts and purchases that Google Analytics recorded", (q, b, r) => itemRows(q, b.id, r));
read("products", "Product sales and profit", (q, b, r) => productRows(q, b.id, r));
route("GET", "brands/:id/export/:what", "export", "CSV download of orders, campaigns or products for the period", (c) => c.q(async (q) => {
  const b = await brandOf(q, c.params.id), r = rangeOf(c, b), w = c.params.what;
  const rows: Row[] | null = w === "orders" ? await q("select name,date::text,gross_sales,discounts,refunds,net_sales,taxes,shipping,total,financial_status,fulfillment_status,gateway,cancelled_at from orders where brand_id=$1 and date between $2 and $3 and not is_test order by processed_at", [b.id, r.since, r.until]) : w === "campaigns" ? (await campaignRows(q, b.id, r)).map(({ name, platform, status, objective, daily_budget, spend, impressions, clicks, purchases, value }) => ({ name, platform, status, objective, daily_budget, spend, impressions, clicks, purchases, platform_attributed_sales: value })) : w === "products" ? await productRows(q, b.id, r) : null;
  if (!rows) throw new AppError("Unknown export", 404); const k = Object.keys(rows[0] ?? {}); return file(toCsv([k, ...rows.map((x) => k.map((y) => (x[y] instanceof Date ? x[y].toISOString() : x[y])))]), "text/csv; charset=utf-8", `${b.name}_${w}_${r.since}_${r.until}.csv`);
}));

// --- Costs ----------------------------------------------------------------------------
route("PUT", "brands/:id/costs", "data", "Add or change a cost. Null SKU = default for every product; null channel = every channel", (c) => c.q(async (q) => { const b = await brandOf(q, c.params.id), x = c.body; if (x.cogs == null && x.cogs_pct == null) throw new AppError("Enter a product cost, or a cost as % of sales.", 422);
  await q(`insert into product_costs(org_id,brand_id,sku,channel,effective_from,cogs,cogs_pct,packaging,shipping,other,gateway_pct,marketplace_pct,returns_pct) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) on conflict (brand_id,sku,channel,effective_from) do update set cogs=excluded.cogs,cogs_pct=excluded.cogs_pct,packaging=excluded.packaging,shipping=excluded.shipping,other=excluded.other,gateway_pct=excluded.gateway_pct,marketplace_pct=excluded.marketplace_pct,returns_pct=excluded.returns_pct`, [q.orgId, b.id, x.sku, x.channel, x.effective_from, x.cogs, x.cogs_pct, x.packaging, x.shipping, x.other, x.gateway_pct, x.marketplace_pct, x.returns_pct]); await log(q, c, "cost.saved", "product_cost", x.sku ?? "default", x); return { ok: true }; }),
  z.object({ sku: z.string().max(200).nullable(), channel: z.enum(["shopify", "blinkit"]).nullable(), effective_from: z.string().date().default("2000-01-01"), cogs: z.number().min(0).nullable(), cogs_pct: z.number().min(0).max(100).nullable(), packaging: z.number().min(0).default(0), shipping: z.number().min(0).default(0), other: z.number().min(0).default(0), gateway_pct: z.number().min(0).max(100).default(0), marketplace_pct: z.number().min(0).max(100).default(0), returns_pct: z.number().min(0).max(100).default(0) }));
route("DELETE", "costs/:id", "data", "Delete a cost", (c) => c.q(async (q) => { await q("delete from product_costs where id=$1", [c.params.id]); await log(q, c, "cost.deleted", "product_cost", c.params.id); return { ok: true }; }));

// --- Changes, drafts, automation ---------------------------------------------------------
const Act = z.object({ campaignIds: z.array(uuid).min(1).max(50), type: z.enum(["pause", "resume", "set_budget", "rename"]), daily_budget: z.number().positive().optional(), changePct: z.number().min(-100).max(100).optional(), name: z.string().max(200).optional(), reason: z.string().max(1000).default("") });
route("GET", "brands/:id/changes", "read", "Requested changes and what happened to them, newest first", (c) => c.q(async (q) => { await brandOf(q, c.params.id); return q("select x.*,k.name campaign from optimization_actions x join campaigns k on k.id=x.campaign_id where x.brand_id=$1 order by x.created_at desc limit 200", [c.params.id]); }));
route("POST", "brands/:id/changes", "campaigns", "Request a change on one or more campaigns. Nothing is sent until it is approved", (c) => c.q(async (q) => {
  const b = await brandOf(q, c.params.id), out: Row[] = [];
  for (const id of c.body.campaignIds) {
    try { const k = await q.one("select daily_budget from campaigns where id=$1 and brand_id=$2", [id, b.id]); const daily_budget = c.body.changePct != null && k?.daily_budget ? Math.round(k.daily_budget * (1 + c.body.changePct / 100)) : c.body.daily_budget; const x = await requestAction(q, c.actor, b.id, { campaignId: id, type: c.body.type, after: { daily_budget, name: c.body.name }, reason: c.body.reason }); out.push({ campaignId: id, actionId: x.id }); }
    catch (e) { if (!(e instanceof AppError)) throw e; out.push({ campaignId: id, error: e.message }); }
  }
  if (out.length === 1 && out[0].error) throw new AppError(out[0].error, 409); return out;
}), Act);
route("POST", "changes/:id/decision", "approve", "Approve (and send) or reject a change", (c) => decideAction(c.s.orgId, c.actor, c.params.id, c.body.approve, c.body.note), z.object({ approve: z.boolean(), note: z.string().max(1000).optional() }));
route("POST", "brands/:id/drafts", "campaigns", "Save a new campaign draft", (c) => c.q(async (q) => { const b = await brandOf(q, c.params.id), x = await q.one("insert into campaign_proposals(org_id,brand_id,platform,name,spec,created_by) values($1,$2,$3,$4,$5,$6) returning id", [q.orgId, b.id, c.body.platform, c.body.name, JSON.stringify(c.body), c.s.userId]); await log(q, c, "campaign.drafted", "campaign_proposal", x!.id, { name: c.body.name }); return x; }), Spec);
route("PUT", "drafts/:id", "campaigns", "Edit a draft. Any edit removes an earlier validation", (c) => c.q(async (q) => { const x = await q.one("update campaign_proposals set spec=$2,name=$3,platform=$4,status='draft',validation=null,updated_at=now() where id=$1 and status in ('draft','rejected','pending_approval','failed') and publish_state='{}' returning id", [c.params.id, JSON.stringify(c.body), c.body.name, c.body.platform]); if (!x) throw new AppError("This campaign can no longer be edited.", 409); return x; }), Spec);
route("DELETE", "drafts/:id", "campaigns", "Delete a draft that was not published", (c) => c.q(async (q) => { if (!(await q.one("delete from campaign_proposals where id=$1 and status in ('draft','rejected','pending_approval','failed') returning id", [c.params.id]))) throw new AppError("This campaign cannot be deleted.", 409); await log(q, c, "campaign.draft_deleted", "campaign_proposal", c.params.id); return { ok: true }; }));
route("POST", "drafts/:id/validate", "campaigns", "Check URLs, copy, assets, targeting and budget, then submit for approval", (c) => submitProposal(c.s.orgId, c.actor, c.params.id));
route("POST", "drafts/:id/decision", "approve", "Final approval. Publishes through the platform API; confirm must equal the campaign name", (c) => decideProposal(c.s.orgId, c.actor, c.params.id, c.body.approve, c.body), z.object({ approve: z.boolean(), activate: z.boolean().default(false), confirm: z.string().optional(), note: z.string().max(1000).optional() }));
route("POST", "drafts/:id/reset", "approve", "Clear an unclear publish result after checking the ad platform by hand", (c) => c.q(async (q) => { const x = await q.one("update campaign_proposals set publish_state=publish_state-'inFlight',status='draft',error=null where id=$1 and status='failed' or (id=$1 and status='publishing' and updated_at<now()-interval '15 minutes') returning id", [c.params.id]); if (!x) throw new AppError("Nothing to reset.", 409); await log(q, c, "campaign.publish_reset", "campaign_proposal", c.params.id); return x; }));
route("GET", "drafts/:id/export", "export", "Download a campaign plan as CSV (used for Blinkit)", (c) => c.q(async (q) => { const p = await q.one("select * from campaign_proposals where id=$1", [c.params.id]); if (!p) throw new AppError("Draft not found", 404); const s = p.spec; return file(toCsv([["Campaign", "Objective", "Funnel", "Persona", "Product", "Offer", "Daily budget", "Ad", "Primary text", "Headline", "Description", "CTA", "URL", "UTM", "Image"], ...s.ads.map((a: Row) => [s.name, s.objective, s.funnel, s.persona, s.product, s.offer, s.dailyBudget, a.name, a.primaryText, a.headline || a.headlines.join(" | "), a.description || a.descriptions.join(" | "), a.cta, a.url, a.utm, a.imageUrl])]), "text/csv; charset=utf-8", `${p.name}.csv`); }));
route("POST", "brands/:id/rules", "manage", "Create an automation rule. It starts turned off", (c) => c.q(async (q) => { const b = await brandOf(q, c.params.id), x = await q.one("insert into automation_rules(org_id,brand_id,name,spec) values($1,$2,$3,$4) returning id", [q.orgId, b.id, c.body.name, JSON.stringify(c.body.spec)]); await log(q, c, "rule.created", "automation_rule", x!.id, c.body); return x; }), z.object({ name: z.string().trim().min(1).max(100), spec: RuleSpec }));
route("PATCH", "rules/:id", "manage", "Approve and turn on, or turn off, a rule", (c) => c.q(async (q) => { await q("update automation_rules set enabled=$2,approved_by=case when $2 then $3::uuid else approved_by end,approved_at=case when $2 then now() else approved_at end where id=$1", [c.params.id, c.body.enabled, c.s.userId]); await log(q, c, c.body.enabled ? "rule.approved" : "rule.disabled", "automation_rule", c.params.id); return { ok: true }; }), z.object({ enabled: z.boolean() }));
route("DELETE", "rules/:id", "manage", "Delete a rule", (c) => c.q(async (q) => { await q("delete from automation_rules where id=$1", [c.params.id]); await log(q, c, "rule.deleted", "automation_rule", c.params.id); return { ok: true }; }));

// --- AI -------------------------------------------------------------------------------
const AI: Partial<Route> = { ai: true, limit: [30, 600] };
const meta = (c: C, brandId: string, kind: string, version: string) => ({ orgId: c.s.orgId, brandId, userId: c.s.userId, kind, version });
route("POST", "brands/:id/chat", "read", "Ask the assistant. Answers use live account data through read-only tools", async (c) => { const b = await c.q((q) => brandOf(q, c.params.id)); return chat(meta(c, b.id, "chat", PROMPTS.chat.version), b, c.body.messages); }, z.object({ messages: z.array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().min(1).max(20000) })).min(1).max(30).refine((m) => m[m.length - 1].role === "user" && m[0].role === "user", "The first and last messages must be from the user") }), AI);
route("POST", "brands/:id/concepts", "create", "Generate creative concepts from winning patterns", async (c) => { const b = await c.q((q) => brandOf(q, c.params.id)); return generateConcepts(meta(c, b.id, "concepts", PROMPTS.concepts.version), b, c.body.type, c.body.count, c.body.productId, c.body.note); }, z.object({ type: z.enum(Object.keys(CONCEPTS) as [keyof typeof CONCEPTS]), count: z.number().int().min(1).max(20).default(10), productId: uuid.optional(), note: z.string().max(1000).optional() }), AI);
route("POST", "brands/:id/creatives/:creativeId/score", "create", "Score one creative's quality with AI", async (c) => { const b = await c.q((q) => brandOf(q, c.params.id)); return scoreCreative(meta(c, b.id, "creative_score", PROMPTS.score.version), c.params.creativeId); }, undefined, { ai: true, limit: [200, 3600] });
route("PATCH", "creatives/:id", "create", "Set creative tags by hand", (c) => c.q(async (q) => { const x = c.body; await q("update creatives set hook=$2,angle=$3,persona=$4,product=$5,offer=$6,funnel_stage=$7,tags_source='user' where id=$1", [c.params.id, x.hook, x.angle, x.persona, x.product, x.offer, x.funnel_stage]); return { ok: true }; }), z.object({ hook: z.string().max(300).nullable(), angle: z.string().max(100).nullable(), persona: z.string().max(100).nullable(), product: z.string().max(200).nullable(), offer: z.string().max(200).nullable(), funnel_stage: z.enum(["TOFU", "MOFU", "BOFU"]).nullable() }));
route("PATCH", "campaigns/:id", "campaigns", "Label a campaign's funnel stage (kept in this app only)", (c) => c.q(async (q) => { await q("update campaigns set funnel_stage=$2 where id=$1", [c.params.id, c.body.funnel_stage]); return { ok: true }; }), z.object({ funnel_stage: z.enum(["TOFU", "MOFU", "BOFU"]).nullable() }));
route("POST", "brands/:id/generate-ads", "campaigns", "Write ads for a new campaign", async (c) => {
  const b = await c.q((q) => brandOf(q, c.params.id)), x = c.body, r = await generateAds(meta(c, b.id, "campaign_ads", PROMPTS.campaign.version), b, x);
  return { rationale: r.rationale, audienceNote: r.audience_note, keywords: r.keywords, ads: r.ads.map((a, i) => { const name = `${String(i + 1).padStart(2, "0")} ${a.name}`.slice(0, 200); return { name, angle: a.angle, hook: a.hook, primaryText: a.primary_text, headline: a.headline, description: a.description, cta: a.cta, url: x.url, utm: utm(x.platform, x.name, name), imageUrl: "", videoId: "", headlines: a.headlines.slice(0, 15), descriptions: a.descriptions.slice(0, 4), visualBrief: a.visual_brief }; }) };
}, z.object({ platform: z.enum(["meta", "google", "blinkit"]), name: z.string().min(3).max(200), objective: z.string().max(50), funnel: z.enum(["TOFU", "MOFU", "BOFU"]), persona: z.string().max(300), productId: uuid.nullable().optional(), offer: z.string().max(500), url: z.string().url().max(2000), count: z.number().int().min(1).max(60) }), AI);

// --- Alerts, reports, notifications ------------------------------------------------------
route("POST", "alerts/:id/resolve", "work", "Mark an alert as handled. It opens again if the problem is still there", (c) => c.q(async (q) => { await q("update alerts set status='resolved',resolved_at=now() where id=$1", [c.params.id]); await log(q, c, "alert.resolved", "alert", c.params.id); return { ok: true }; }));
route("POST", "brands/:id/analyse", "data", "Run alert detection now", async (c) => { await c.q((q) => brandOf(q, c.params.id)); return JOBS.analyse({ orgId: c.s.orgId, brandId: c.params.id }); }, undefined, { limit: [10, 600] });
route("POST", "brands/:id/check-links", "data", "Check every active ad's destination URL now", async (c) => { if (c.s.isDemo) throw new AppError("Demo workspace: ad links are sample data and are not checked.", 409); await c.q((q) => brandOf(q, c.params.id)); return JOBS.links({ orgId: c.s.orgId, brandId: c.params.id }); }, undefined, { limit: [5, 600] });
route("POST", "brands/:id/reports", "data", "Create or refresh a daily, weekly or monthly report", (c) => c.q(async (q) => saveReport(q, await brandOf(q, c.params.id), c.body.kind as Kind)), z.object({ kind: z.enum(["daily", "weekly", "monthly"]) }));
route("GET", "reports/:id/:format", "export", "Download a report: json, csv, xlsx or pdf", async (c) => { const r = await c.q((q) => q.one("select * from reports where id=$1", [c.params.id])); if (!r) throw new AppError("Report not found", 404); const n = `${r.data.brand}_${r.kind}_${r.since}`, f = c.params.format; if (f === "json") return r.data; if (f === "csv") return file(reportCsv(r.data), "text/csv; charset=utf-8", n + ".csv"); if (f === "xlsx") return file(await reportXlsx(r.data), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", n + ".xlsx"); if (f === "pdf") return file(await reportPdf(r.data), "application/pdf", n + ".pdf"); throw new AppError("Unknown format", 404); });
route("POST", "notification-channels", "manage", "Add an email or Slack destination and send a test message", async (c) => { const x = c.body; if (x.type === "email") email.parse(x.target); else if (!/^https:\/\/hooks\.slack\.com\/(services|workflows)\/[\w/]+$/.test(x.target)) throw new AppError("Enter a Slack webhook URL that starts with https://hooks.slack.com/", 422); const enc = encrypt(x.target); try { await deliver({ type: x.type, target_enc: enc }, "Growth OS", "Alerts will arrive here."); } catch (e) { throw new AppError(`The test message failed: ${(e as Error).message}`, 422); } return c.q(async (q) => { const r = await q.one("insert into notification_channels(org_id,type,target_enc,label,min_level) values($1,$2,$3,$4,$5) returning id", [q.orgId, x.type, enc, x.type === "email" ? x.target : "Slack webhook", x.min_level]); await log(q, c, "notification.added", "notification_channel", r!.id); return r; }); }, z.object({ type: z.enum(["email", "slack"]), target: z.string().max(500), min_level: z.enum(["critical", "high", "medium", "info"]).default("high") }));
route("DELETE", "notification-channels/:id", "manage", "Remove a destination", (c) => c.q(async (q) => { await q("delete from notification_channels where id=$1", [c.params.id]); await log(q, c, "notification.removed", "notification_channel", c.params.id); return { ok: true }; }));

growthRoutes({ route, brandOf, rangeOf, log, meta, read, AI });
