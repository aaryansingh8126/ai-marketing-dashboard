import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { startMock } from "./mock-platforms";
import { migrate } from "../scripts/migrate";
import { pool, withOrg, withSystem, type Row } from "../lib/db";
import { encrypt, decrypt } from "../lib/crypto";
import { runSync } from "../lib/sync";
import { importCsv } from "../lib/import";
import { kpis } from "../lib/metrics/queries";
import { addDays, resolveRange, todayIn } from "../lib/metrics/range";
import { decideAction, decideProposal, requestAction, submitProposal, type Actor } from "../lib/campaigns/actions";
import { runRules } from "../lib/automation";
import { Spec, utm } from "../lib/campaigns/spec";
import { chat } from "../lib/ai/chat";
import { generateConcepts } from "../lib/ai/creative";
import { buildReport, reportPdf, reportSpan, reportXlsx } from "../lib/reports";

let mock: Awaited<ReturnType<typeof startMock>>, org: string, org2: string, user: string, brand: Row, me: Actor;
const ints: Record<string, string> = {}, B = () => brand.id as string;
const one = (sql: string, p: unknown[] = []) => withOrg(org, (q) => q.one(sql, p)) as Promise<Row>;
beforeAll(async () => {
  mock = await startMock(); const u = mock.url;
  Object.assign(process.env, { NODE_ENV: "test", DATABASE_URL: process.env.TEST_DATABASE_URL, ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64"), META_GRAPH_URL: u + "/meta", GOOGLE_ADS_URL: u + "/google", GOOGLE_TOKEN_URL: u + "/google/token", GA4_DATA_URL: u + "/ga4", GA4_ADMIN_URL: u + "/ga4", SHOPIFY_URL_OVERRIDE: u + "/shopify", GOOGLE_CLIENT_ID: "x", GOOGLE_CLIENT_SECRET: "x", SHOPIFY_API_KEY: "x", SHOPIFY_API_SECRET: "x", ANTHROPIC_API_KEY: "test", ANTHROPIC_BASE_URL: u + "/claude", RETRY_BASE_MS: "5", URL_CHECK_MOCK: "1" });
  const c = pool(); await c.query("drop schema public cascade; create schema public"); await migrate(process.env.TEST_DATABASE_URL!);
  [org, org2, user] = await withSystem(async (q) => { const o = await q("insert into organizations(name,plan) values('A','growth'),('B','growth') returning id"), x = (await q.one("insert into users(email,name,password_hash) values('a@b.co','A','x') returning id"))!; await q("insert into memberships values($1,$2,'owner')", [o[0].id, x.id]); return [o[0].id, o[1].id, x.id]; });
  me = { userId: user, name: "a@b.co", role: "owner", isDemo: false };
  brand = (await one("insert into brands(org_id,name,target_roas,target_cpa,daily_budget_cap,mode,approved_domains) values($1,'Brand',3,400,5000,'assisted','{brand.in}') returning *", [org]));
  const add = async (platform: string, id: string, creds: object, account: object) => { ints[platform] = (await one("insert into integrations(org_id,brand_id,platform,status,external_account_id,credentials_enc,config) values($1,$2,$3,'connected',$4,$5,$6) returning id", [org, B(), platform, id, encrypt(creds), JSON.stringify({ account })])).id; };
  await add("meta", "1", { accessToken: "t" }, { id: "1", name: "M", currency: "INR" }); await add("google", "1", { accessToken: "old", refreshToken: "r", expiresAt: 1 }, { id: "1", name: "G", currency: "INR" });
  await add("shopify", "a.myshopify.com", { accessToken: "s", refreshToken: "r", expiresAt: 1, scopes: "read_orders" }, { id: "a.myshopify.com" }); await add("ga4", "9", { accessToken: "t", refreshToken: "r", expiresAt: Date.now() + 1e7 }, { id: "9" });
});
afterAll(async () => { mock?.close(); await pool().end(); });
beforeEach(() => { mock.log.length = 0; Object.assign(mock.state, { rateLimitOnce: false, metaAuthFail: false, failAdAt: 0, hangCampaign: false, googleReject: false, ads: 0 }); });

describe("sync", () => {
  it("Meta: pages, survives a rate limit, does not duplicate on repeat", async () => {
    mock.state.rateLimitOnce = true; await runSync(org, ints.meta, "manual", 10); const a = await one("select count(*) n,sum(spend) s,sum(purchases) p from daily_ad_metrics where platform='meta' and level='campaign'");
    await runSync(org, ints.meta, "manual", 10); expect(await one("select count(*) n,sum(spend) s,sum(purchases) p from daily_ad_metrics where platform='meta' and level='campaign'")).toEqual(a); expect(a.s).toBe(500.5); expect(a.p).toBe(3);
    expect((await one("select count(*) n from campaigns where platform='meta'")).n).toBe(2); expect((await one("select daily_budget b from campaigns where external_id='c1'")).b).toBe(1000);
  });
  it("Google: renews an expired token and stores impression share", async () => { await runSync(org, ints.google, "manual", 10); expect(decrypt((await one("select credentials_enc c from integrations where id=$1", [ints.google])).c).accessToken).toBe("new-access"); expect(await one("select spend,lost_is_budget from daily_ad_metrics where platform='google' and level='campaign'")).toEqual({ spend: 250, lost_is_budget: 0.3 }); });
  it("GA4: stores sessions and events", async () => { await runSync(org, ints.ga4, "manual", 5); expect(await one("select sessions,product_views,add_to_carts,checkouts,purchases,returning_users from sessions where dimension='total'")).toEqual({ sessions: 100, product_views: 70, add_to_carts: 12, checkouts: 6, purchases: 3, returning_users: 20 }); });
  it("Shopify: reconciles net sales, tax, refunds, cancellations, tests and customer type", async () => {
    const r = await runSync(org, ints.shopify, "manual", 30); expect(r.warnings).toHaveLength(0);
    const o = await one("select gross_sales g,discounts d,refunds r,net_sales n from orders where external_id='100'"); // 236 incl. 18% tax = 200; -10% = 180; one of two returned = 90
    expect(o.g).toBeCloseTo(200); expect(o.d).toBeCloseTo(20); expect(o.r).toBeCloseTo(90); expect(o.n).toBeCloseTo(90);
    const s = resolveRange({ range: "7d" }, brand.timezone), k = await withOrg(org, (q) => kpis(q, B(), s));
    expect(k.orders).toBe(2); expect(k.shopify).toBeCloseTo(270); expect(k.newCustomers).toBe(1); expect(k.returningCustomers).toBe(1); // customer 2 has 4 lifetime orders, so is not new
    expect(k.profit.cogs).toBeCloseTo(90); // 3 kept units x 30 cost from Shopify
    const f = await one("select count(*) filter (where status='FAILURE') f from payment_transactions"); expect(f.f).toBe(1); expect((await one("select channel from attribution_records limit 1")).channel).toBe("Meta Ads");
  });
  it("keeps business revenue separate from platform-attributed revenue", async () => { const t = todayIn(brand.timezone), k = await withOrg(org, (q) => kpis(q, B(), { since: addDays(t, -9), until: t })); expect(k.spend).toBeCloseTo(750.5); expect(k.revenue).toBeCloseTo(270); expect(k.blendedRoas).toBeCloseTo(270 / 750.5); expect(k.platforms.reduce((a, p) => a + p.value, 0)).toBe(2700); });
  it("asks for reconnection when access is revoked", async () => { mock.state.metaAuthFail = true; await expect(runSync(org, ints.meta, "schedule")).rejects.toThrow(/access token/); const i = await one("select status,last_error from integrations where id=$1", [ints.meta]); expect(i.status).toBe("reauth_required"); await one("update integrations set status='connected' where id=$1 returning id", [ints.meta]); });
});
describe("tenant isolation", () => {
  it("hides and protects another organization's rows", async () => {
    expect((await withOrg(org2, (q) => q.one("select count(*) n from orders")))!.n).toBe(0); expect(await withOrg(org2, (q) => q("update brands set name='x' where id=$1 returning id", [B()]))).toHaveLength(0);
    await expect(withOrg(org2, (q) => q("insert into brands(org_id,name) values($1,'evil')", [org]))).rejects.toThrow(/row-level security/); const c = await pool().connect(); try { expect((await c.query("select count(*) n from brands")).rows[0].n).toBe(0); } finally { c.release(); }
    const t = (await one("select count(*) n from information_schema.columns c join information_schema.tables b using(table_schema,table_name) where table_schema='public' and column_name='org_id' and table_type='BASE TABLE'")).n, p = (await one("select count(*) n from pg_class where relforcerowsecurity")).n; expect(p).toBe(t);
  });
  it("audit log cannot be edited", async () => { await withOrg(org, (q) => q("insert into audit_logs(org_id,actor,action) values($1,'x','y')", [org])); await expect(withOrg(org, (q) => q("update audit_logs set action='z'"))).rejects.toThrow(/append-only/); });
});
describe("imports", () => {
  const imp = (kind: string, csv: string) => withOrg(org, async (q) => importCsv(q, (await q.one("select * from brands where id=$1", [B()]))!, kind, csv, { userId: user, email: "a@b.co" }));
  it("Blinkit: replaces the same dates and keeps missing fields unavailable", async () => { const csv = "Date,Campaign Name,Spend,Attributed Sales\n2026-01-01,A,100,400\n2026-01-01,A,50,100\n"; await imp("blinkit_ads", csv); const r = await imp("blinkit_ads", csv); expect(r.missing).toContain("Clicks"); expect(await one("select count(*) n,sum(spend) s,sum(clicks) c from daily_ad_metrics where platform='blinkit'")).toEqual({ n: 1, s: 150, c: null }); });
  it("rejects a file with a bad row completely", async () => { await expect(imp("blinkit_sales", "Date,SKU,Net sales\n2026-01-01,A,100\nnot-a-date,B,5\n")).rejects.toThrow(/Nothing was imported/); expect((await one("select count(*) n from marketplace_sales")).n).toBe(0); });
  it("refuses CSV data that would double count a live connection", async () => { await expect(imp("meta_ads", "Date,Campaign Name,Spend\n2026-01-01,A,1\n")).rejects.toThrow(/twice/); await expect(imp("orders", "Order ID,Date,Net sales\n1,2026-01-01,1\n")).rejects.toThrow(/twice/); });
});
describe("changes need approval and pass guardrails", () => {
  const camp = async (x = "c1") => (await one("select id from campaigns where external_id=$1", [x])).id, ask = async (type: string, after: Row = {}, a = me, x = "c1") => { const id = await camp(x); return withOrg(org, (q) => requestAction(q, a, B(), { campaignId: id, type, after })); };
  it("sends nothing until approved, then exactly the approved budget", async () => {
    const x = await ask("set_budget", { daily_budget: 1200 }); expect(mock.log).toHaveLength(0); await expect(decideAction(org, { ...me, role: "analyst" }, x.id, true)).rejects.toThrow(/managers/); expect(mock.log).toHaveLength(0);
    await decideAction(org, me, x.id, true); expect(mock.log).toEqual([{ method: "POST", path: "/meta/v27.0/c1", body: { daily_budget: "120000" } }]); await expect(decideAction(org, me, x.id, true)).rejects.toThrow(/already executed/); expect((await one("select count(*) n from audit_logs where action='change.executed'")).n).toBe(1);
    await expect(ask("set_budget", { daily_budget: 1300 })).rejects.toThrow(/20 hours/);
  });
  it("blocks large steps, cap breaches and read-only brands", async () => {
    await expect(ask("set_budget", { daily_budget: 2000 }, me, "77")).rejects.toThrow(/at most 20%/); await one("update brands set daily_budget_cap=2300 where id=$1 returning id", [B()]); await expect(ask("set_budget", { daily_budget: 1150 }, me, "77")).rejects.toThrow(/cap/);
    await one("update brands set daily_budget_cap=5000,mode='read_only' where id=$1 returning id", [B()]); await expect(ask("pause")).rejects.toThrow(/Read-only/); await one("update brands set mode='assisted',require_second_approver=true where id=$1 returning id", [B()]);
    const x = await ask("pause", {}, me, "77"); await expect(decideAction(org, me, x.id, true)).rejects.toThrow(/second person/); await decideAction(org, me, x.id, false); await one("update brands set require_second_approver=false where id=$1 returning id", [B()]); expect(mock.log).toHaveLength(0);
  });
  it("automation runs only approved rules in automation mode and stops at once", async () => {
    await one("insert into automation_rules(org_id,brand_id,name,spec,enabled) values($1,$2,'R',$3,true) returning id", [org, B(), JSON.stringify({ metric: "roas", operator: "below", value: 100, action: "pause", platform: "google", days: 7 })]);
    await withOrg(org, (q) => q("update daily_ad_metrics set date=date-1 where platform='google'"));
    expect(await runRules(org, B(), false)).toBe(0); await one("update brands set mode='automation',automation_enabled=true where id=$1 returning id", [B()]); expect(await runRules(org, B(), false)).toBe(0); // rule not approved
    await one("update automation_rules set approved_at=now(),approved_by=$1 returning id", [user]); await one("update brands set automation_enabled=false where id=$1 returning id", [B()]); expect(await runRules(org, B(), false)).toBe(0); expect(mock.log).toHaveLength(0);
    await one("update brands set automation_enabled=true where id=$1 returning id", [B()]); expect(await runRules(org, B(), false)).toBe(1); expect(mock.log[0].body.mutateOperations[0].campaignOperation.update.status).toBe("PAUSED"); expect(await runRules(org, B(), false)).toBe(0); await one("update brands set mode='assisted' where id=$1 returning id", [B()]);
  });
});
describe("campaign publishing", () => {
  const ad = (n: number, o = {}) => ({ name: `Ad ${n}`, primaryText: "Text", headline: "Head", description: "D", cta: "SHOP_NOW" as const, url: "https://brand.in/p", utm: utm("meta", "Launch", `Ad ${n}`), imageUrl: "https://cdn.brand.in/a.jpg", ...o });
  const draft = async (o: Row = {}) => { const s = Spec.parse({ platform: "meta", name: "Launch", objective: "Sales", funnel: "TOFU", url: "https://brand.in/p", dailyBudget: 500, integrationId: ints.meta, pageId: "5", pixelId: "6", ads: [ad(1), ad(2)], ...o }); return (await one("insert into campaign_proposals(org_id,brand_id,platform,name,spec,created_by) values($1,$2,$3,$4,$5,$6) returning id", [org, B(), s.platform, s.name, JSON.stringify(s), user])).id as string; };
  const ok = { activate: false, confirm: "Launch" };
  it("stops placeholders, broken pages, foreign sites and missing assets", async () => { for (const [a, m] of [[{ url: "https://example.com/p" }, /placeholder/i], [{ url: "https://brand.in/broken" }, /404/], [{ url: "https://other.in" }, /not an approved/], [{ imageUrl: "" }, /image/], [{ primaryText: "[REAL CUSTOMER QUOTE NEEDED]" }, /brackets/]] as const) { const id = await draft({ ads: [ad(1, a)] }), v = await submitProposal(org, me, id); expect(v.passed).toBe(false); expect(v.checks.filter((c) => !c.ok).map((c) => c.detail).join()).toMatch(m); await expect(decideProposal(org, me, id, true, ok)).rejects.toThrow(/Validate/); } expect(mock.log).toHaveLength(0); });
  it("publishes paused after typed confirmation", async () => {
    const id = await draft(); expect((await submitProposal(org, me, id)).passed).toBe(true); await expect(decideProposal(org, me, id, true, { activate: false, confirm: "nope" })).rejects.toThrow(/exactly/); expect(mock.log).toHaveLength(0);
    await decideProposal(org, me, id, true, ok); const w = mock.log.filter((l) => !l.body.execution_options); expect(w.map((l) => l.path.split("/").pop())).toEqual(["campaigns", "adsets", "adcreatives", "ads", "adcreatives", "ads"]); expect(w.filter((l) => l.body.status).every((l) => l.body.status === "PAUSED")).toBe(true); expect(w[2].body.url_tags).toContain("utm_campaign=launch");
  });
  it("activates the campaign last, only when asked", async () => { const id = await draft(); await submitProposal(org, me, id); await decideProposal(org, me, id, true, { ...ok, activate: true }); const live = mock.log.filter((l) => l.body.status === "ACTIVE"); expect(live).toHaveLength(4); expect(live[3].path).toMatch(/campaigns_/); });
  it("resumes after a failure without creating anything twice", async () => { const id = await draft(); await submitProposal(org, me, id); mock.state.failAdAt = 2; await expect(decideProposal(org, me, id, true, ok)).rejects.toThrow(/Invalid parameter/); mock.state.failAdAt = 0; mock.log.length = 0; await submitProposal(org, me, id); await decideProposal(org, me, id, true, ok); expect(mock.log.map((l) => l.path.split("/").pop())).toEqual(["ads"]); });
  it("stops instead of duplicating when a create has no clear result", async () => { const id = await draft(); await submitProposal(org, me, id); mock.state.hangCampaign = true; await expect(decideProposal(org, me, id, true, ok)).rejects.toThrow(); mock.state.hangCampaign = false; mock.log.length = 0; await submitProposal(org, me, id); await expect(decideProposal(org, me, id, true, ok)).rejects.toThrow(/no clear result/); expect(mock.log).toHaveLength(0); });
  it("Google: dry run first, then one atomic request", async () => { const id = await draft({ platform: "google", integrationId: ints.google, keywords: [{ text: "soap", match: "EXACT" }], ads: [ad(1, { headlines: ["One", "Two", "Three"], descriptions: ["Aa", "Bb"] })] }); const v = await submitProposal(org, me, id); expect(v.passed, JSON.stringify(v.checks.filter((c) => !c.ok))).toBe(true); await decideProposal(org, me, id, true, ok); expect(mock.log.map((l) => l.body.validateOnly)).toEqual([true, false]); });
  it("demo workspaces never publish", async () => { const id = await draft(), d = { ...me, isDemo: true }; await submitProposal(org, d, id); await expect(decideProposal(org, d, id, true, ok)).rejects.toThrow(/Demo/); expect(mock.log).toHaveLength(0); });
});
describe("AI and reports", () => {
  const m = () => ({ orgId: org, brandId: B(), userId: user, kind: "chat", version: "t" });
  it("chat reads real data through tools and logs usage", async () => { mock.state.chat = 0; const r = await chat(m(), brand, [{ role: "user", content: "How are we doing?" }]); expect(r.sources[0].tool).toBe("get_overview"); const second = mock.log.filter((l) => l.path.includes("claude"))[1].body, tr = second.messages.at(-1).content[0].content; expect(tr).toContain("blendedRoas"); expect(second.model).toBe("claude-opus-5-6"); expect((await one("select input_tokens i from ai_analysis_history where kind='chat'")).i).toBe(200); });
  it("concepts are schema-checked", async () => expect((await generateConcepts(m(), brand, "hooks", 1)).concepts[0].title).toBe("T"));
  it("stops at the plan's AI limit", async () => { await withOrg(org, (q) => q("insert into ai_analysis_history(org_id,kind,prompt_version,model,input_tokens) values($1,'x','x','x',5000000)", [org])); await expect(chat(m(), brand, [{ role: "user", content: "x" }])).rejects.toThrow(/plan allows/); });
  it("builds monthly PDF and Excel files", async () => { const r = await withOrg(org, (q) => buildReport(q, brand, "monthly", reportSpan("monthly", brand.timezone))); expect((await reportPdf(r)).subarray(0, 4).toString()).toBe("%PDF"); expect((await reportXlsx(r)).subarray(0, 2).toString()).toBe("PK"); });
});
