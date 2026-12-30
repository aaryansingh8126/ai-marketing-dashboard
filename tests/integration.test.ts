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
import { runAgent } from "../lib/agents";
import { writeCopy } from "../lib/ai/copy";
import { scenarios, recommend } from "../lib/engines/budget";
import { checkoutInsight } from "../lib/engines/checkout";
import { fullAudit } from "../lib/engines/full-audit";
import { evaluateOffer } from "../lib/engines/offers";
import { auditPage, checkPage, facts } from "../lib/engines/page-audit";
import { customerInsight, orderInsight } from "../lib/engines/store";
import { today } from "../lib/engines/today";
import { applyTemplate, TEMPLATES } from "../lib/brand-templates";
import { validateSpec } from "../lib/campaigns/validate";
import { runWorkflow } from "../lib/workflows";
import { addSource, importFile, runSource } from "../lib/file-import";
import { handlePrivacy } from "../lib/privacy";
import { uploadMedia, videoStatus, sniff } from "../lib/media";
import { fileResponse, saveFile, sendFile } from "../lib/creative-files";
import { itemRows } from "../lib/metrics/queries";
import { buildReport, reportPdf, reportSpan, reportXlsx } from "../lib/reports";

let mock: Awaited<ReturnType<typeof startMock>>, org: string, org2: string, user: string, brand: Row, me: Actor;
const ints: Record<string, string> = {}, B = () => brand.id as string;
const one = (sql: string, p: unknown[] = []) => withOrg(org, (q) => q.one(sql, p)) as Promise<Row>;
beforeAll(async () => {
  mock = await startMock(); const u = mock.url;
  Object.assign(process.env, { NODE_ENV: "test", DATABASE_URL: process.env.TEST_DATABASE_URL, ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64"), META_GRAPH_URL: u + "/meta", GOOGLE_ADS_URL: u + "/google", GOOGLE_TOKEN_URL: u + "/google/token", GA4_DATA_URL: u + "/ga4", GA4_ADMIN_URL: u + "/ga4", SEARCH_CONSOLE_URL: u + "/gsc", SHOPIFY_URL_OVERRIDE: u + "/shopify", GOOGLE_CLIENT_ID: "x", GOOGLE_CLIENT_SECRET: "x", SHOPIFY_API_KEY: "x", SHOPIFY_API_SECRET: "x", ANTHROPIC_API_KEY: "test", ANTHROPIC_BASE_URL: u + "/claude", RETRY_BASE_MS: "5", URL_CHECK_MOCK: "1" });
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
    const x = await ask("set_budget", { daily_budget: 1200 }); expect(mock.log).toHaveLength(0); await expect(decideAction(org, { ...me, role: "analyst" }, x.id, true)).rejects.toThrow(/cannot approve/); expect(mock.log).toHaveLength(0);
    await decideAction(org, me, x.id, true); expect(mock.log).toEqual([{ method: "POST", path: "/meta/v27.0/c1", body: { daily_budget: "120000" } }]); await expect(decideAction(org, me, x.id, true)).rejects.toThrow(/already executed/); expect((await one("select count(*) n from audit_logs where action='change.executed'")).n).toBe(1);
    await expect(ask("set_budget", { daily_budget: 1300 })).rejects.toThrow(/20 hours/);
  });
  it("blocks large steps, cap breaches and read-only brands", async () => {
    await expect(ask("set_budget", { daily_budget: 2000 }, me, "77")).rejects.toThrow(/at most 20%/); await one("update brands set daily_budget_cap=2300 where id=$1 returning id", [B()]); await expect(ask("set_budget", { daily_budget: 1150 }, me, "77")).rejects.toThrow(/cap/);
    await one("update brands set daily_budget_cap=5000,mode='read_only' where id=$1 returning id", [B()]); await expect(ask("pause")).rejects.toThrow(/Analysis Only/); await one("update brands set mode='assisted',require_second_approver=true where id=$1 returning id", [B()]);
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

describe("growth modules", () => {
  it("customers and orders: only complete histories count, and the parts add up", async () => {
    const c = await withOrg(org, (q) => customerInsight(q, B())), o = await withOrg(org, (q) => orderInsight(q, B(), { since: "2000-01-01", until: "2100-01-01" }));
    const n = await one("select count(*) n, count(*) filter (where cancelled_at is not null) x from orders where brand_id=$1 and not is_test", [B()]); expect(o.all_orders).toBe(n.n); expect(o.cancelled).toBe(n.x); expect(c.customers + c.unknown).toBe((await one("select count(*) n from customers where brand_id=$1", [B()])).n);
    expect((await withOrg(org2, (q) => customerInsight(q, B()))).customers).toBe(0);
  });
  it("checkout: payment success leaves cash on delivery out, and missing data is null", async () => {
    const id = (await one("insert into orders(org_id,brand_id,external_id,name,processed_at,date,gross_sales,net_sales,total,currency) values($1,$2,'pay1','#P1','2020-01-05','2020-01-05',100,100,100,'INR') returning id", [org, B()])).id;
    await withOrg(org, async (q) => { for (const [e, g, s] of [["a", "razorpay", "SUCCESS"], ["b", "razorpay", "FAILURE"], ["c", "razorpay", "SUCCESS"], ["d", "Cash on Delivery (COD)", "SUCCESS"]]) await q("insert into payment_transactions(org_id,brand_id,order_id,external_id,kind,status,gateway,amount,date) values($1,$2,$3,$4,'SALE',$5,$6,100,'2020-01-05')", [org, B(), id, e, s, g]); });
    const r = { key: "custom", since: "2020-01-05", until: "2020-01-05", days: 1, prevSince: "2020-01-04", prevUntil: "2020-01-04" } as any, c = await withOrg(org, (q) => checkoutInsight(q, B(), r)); expect(c.now.attempts).toBe(3); expect(c.now.success).toBeCloseTo(2 / 3); expect(c.now.completion).toBeNull(); expect(c.prev.success).toBeNull(); await withOrg(org, (q) => q("delete from orders where id=$1", [id]));
  });
  it("offers: worked out by hand", () => {
    const base = { type: "bundle", price: 449, unit_cost: 105, variable_cost: 90, units_bought: 2, discount_amount: 100, expected_cpa: 210 }, r = evaluateOffer(base); expect(r.revenue).toBe(798); expect(r.contribution).toBe(498); expect(r.afterAds).toBe(288); expect(r.baseContribution).toBe(254); expect(r.verdict).toBe("Profitable");
    expect(evaluateOffer({ ...base, unit_cost: null })).toMatchObject({ verdict: "Incomplete", contribution: null }); expect(evaluateOffer({ ...base, type: "bogo", units_bought: 1, units_free: 1, discount_amount: null })).toMatchObject({ contribution: 149, afterAds: -61, verdict: "Loses money" });
  });
  it("budget scenarios keep every cut, differ only in raises, and respect the cap", () => {
    const mk = (id: string, value: number) => recommend({ row: { id, name: id, platform: "meta", status: "ACTIVE", objective: "OUTCOME_SALES", spend: 30000, purchases: 200, value, daily_budget: 1000, frequency_7d: 1 }, days: 30, targetRoas: 3, breakEven: 2, targetCpa: 400, aov: value / 200, maxStepPct: 20, adSetBudget: null, learning: false, daysSinceChange: null, recent: { spend: 7000, value: 0 }, before: { spend: 7000, value: 0 }, stockOk: true, currency: "INR" });
    const recs = [mk("good", 180000), mk("bad", 70000)]; expect(recs.map((r) => r.classification)).toEqual(["Scale", "Reduce"]); const s = scenarios(recs, null, 20); expect(s.map((x) => x.budget)).toEqual([1800, 2000, 2240]); expect(s[2].high! > s[1].high! && s[1].high! > s[0].high!).toBe(true); expect(scenarios(recs, 1900, 20).map((x) => x.budget)).toEqual([1800, 1900, 1900]);
  });
  it("Today and the full audit answer from data, and a brand without data invents nothing", async () => {
    const t = await withOrg(org, (q) => today(q, brand)); expect(t.actions.every((a) => a.why && a.href.startsWith("/"))).toBe(true); const steps = (await withOrg(org, (q) => fullAudit(q, brand, "30d"))).steps; expect(steps).toHaveLength(12);
    const empty = await one("insert into brands(org_id,name) values($1,'Empty') returning *", [org]), e = await withOrg(org, (q) => today(q, empty)); expect(e.brief).toEqual([]); expect(e.actions).toEqual([]); expect(e.opportunity).toBeNull(); expect(e.week.revenue).toBeNull();
    const es = (await withOrg(org, (q) => fullAudit(q, empty, "30d"))).steps; expect(es.filter((x) => x.status === "done").map((x) => x.name)).toEqual([]);
  });
  it("a workflow acts once a day, never touches an ad platform, and logs its evidence", async () => {
    const w = await one("insert into workflows(org_id,brand_id,name,trigger_kind,params,actions,schedule,enabled) values($1,$2,'W','roas_below','{\"value\":100000}','[\"alert\",\"task\"]','hourly',true) returning *", [org, B()]); mock.log.length = 0;
    await runWorkflow(org, brand, w, { isDemo: false }); await runWorkflow(org, brand, w, { isDemo: false }); expect((await one("select count(*) n from tasks where brand_id=$1 and title like '%W%'", [B()])).n).toBeLessThanOrEqual(1); const runs = await withOrg(org, (q) => q("select * from workflow_runs where workflow_id=$1", [w.id])); expect(runs[0].matched).toBe(true); expect(runs[0].evidence).toMatch(/ROAS/i); expect(mock.log.filter((l) => /meta|google/.test(l.path))).toHaveLength(0);
  });
  it("page check finds what is there, and unknown is not failed", async () => {
    const html = `<html lang="en"><head><title>Ubtan Face Wash for daily use</title><meta name="viewport" content="width=device-width"><script type="application/ld+json">{"@type":"Product"}</script></head><body><h1>Ubtan</h1><button>Add to cart</button><img src="a.jpg"></body></html>`; process.env.PAGE_FETCH_MOCK = html;
    const r = await auditPage((f) => withOrg(org, f), org, B(), "https://brand.in/p", user); expect(r.error ?? null).toBeNull(); const p = await one("select * from page_audits where brand_id=$1 order by created_at desc limit 1", [B()]); expect(p.score).toBeGreaterThan(0); expect(p.checks.find((c: Row) => c.name === "Meta description").ok).toBe(false); expect(p.checks.find((c: Row) => c.name === "Page title").ok).toBe(true); delete process.env.PAGE_FETCH_MOCK;
  });
  it("asks Shopify for instant order updates once, and only with a public https address", async () => {
    const { env } = await import("../lib/env"), old = env().APP_URL; env().APP_URL = "https://app.example"; try { mock.log.length = 0; await runSync(org, ints.shopify, "manual", 2); expect(mock.state.topics).toEqual(["ORDERS_CREATE", "ORDERS_UPDATED", "PRODUCTS_UPDATE", "APP_UNINSTALLED"]); const made = mock.log.filter((l) => l.body?.query?.includes("webhookSubscriptionCreate(")); expect(made[0].body.variables.input.uri).toBe("https://app.example/api/webhooks/shopify"); await runSync(org, ints.shopify, "manual", 2); expect(mock.state.topics).toHaveLength(4); } finally { env().APP_URL = old; }
  });
  it("Excel imports match CSV, and a file that expands too far is refused", async () => {
    const { xlsxToCsv } = await import("../lib/import"), { default: Excel } = await import("exceljs"), wb = new Excel.Workbook(), ws = wb.addWorksheet("x"); ws.addRow(["Date", "Campaign name", "Spend"]); ws.addRow([new Date("2026-12-01T00:00:00Z"), 'A, "B"', 12.5]); expect(await xlsxToCsv(Buffer.from(await wb.xlsx.writeBuffer()))).toBe('Date,Campaign name,Spend\n2026-12-01,"A, ""B""",12.5');
    const { deflateRawSync } = await import("node:zlib"), z = deflateRawSync(Buffer.alloc(90_000_000)), h = Buffer.alloc(30); h.writeUInt32LE(0x04034b50); const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50); c.writeUInt16LE(8, 10); c.writeUInt32LE(z.length, 20); const e = Buffer.alloc(22); e.writeUInt32LE(0x06054b50); e.writeUInt16LE(1, 10); e.writeUInt32LE(30 + z.length, 16);
    await expect(xlsxToCsv(Buffer.concat([h, z, c, e]))).rejects.toThrow(/too large/); await expect(xlsxToCsv(Buffer.from("nope"))).rejects.toThrow(/not a readable/);
  });
  it("Search Console rows can be matched by hand", async () => {
    const u = { userId: user, email: "a@b.co" }, imp = (t: string, m?: Record<string, string>) => withOrg(org, (q) => importCsv(q, brand, "search_console", t, u, m)), csv = "Day,Term,C,I,P\n2026-12-01,ubtan,3,40,6.5\n"; await expect(imp(csv)).rejects.toMatchObject({ detail: { missing: expect.any(Array) } });
    const r = await imp(csv, { date: "Day", query: "Term", clicks: "C", impressions: "I", position: "P" }); expect(r.rows).toBe(1); expect(await one("select clicks,position from search_performance where query='ubtan'")).toMatchObject({ clicks: 3, position: 6.5 });
  });
  it("AI copy is saved as drafts and checked against banned claims; agents keep their evidence", async () => {
    await withOrg(org, (q) => q("delete from ai_analysis_history where kind='x'")); await withOrg(org, (q) => q("insert into brand_profiles(brand_id,org_id,prohibited_claims) values($1,$2,'[\"burns fat\"]')", [B(), org])); const m = { orgId: org, brandId: B(), userId: user, kind: "copy", version: "copy-1" } as any, none = { cta: [], keyword: [], sitelink: [], callout: [], product_title: [], bullet: [] };
    mock.state.reply = { primary_text: ["Drink that burns fat", "Two minutes, one can"], headline: ["Hello"], description: [], ...none, angle: "a", reasoning: "r" }; const r = await writeCopy(m, brand, { platform: "meta", productId: null, persona: "", angle: "", offer: "", funnel: "MOFU", note: "" }); expect(r).toMatchObject({ saved: 3, flagged: 1 }); expect((await one("select count(*) n from copy_library where status<>'draft'")).n).toBe(0);
    mock.state.reply = { summary: "s", findings: [{ title: "t", evidence: "e", recommendation: "r", impact: "i", confidence: "high" }], missing_data: [] }; await runAgent({ ...m, kind: "agent" }, brand, "data", resolveRange({ range: "7d" }, brand.timezone)); mock.state.reply = null; const a = await one("select status,evidence,output from agent_runs order by created_at desc limit 1"); expect(a.status).toBe("success"); expect(Object.keys(a.evidence).length).toBeGreaterThan(0); expect(a.output.findings).toHaveLength(1);
  });
  it("a campaign with a banned claim cannot pass the launch checks", async () => {
    const ad = { name: "Ad", primaryText: "This BURNS FAT", headline: "H", url: "https://brand.in/p", utm: "utm_source=a&utm_medium=b&utm_campaign=c", imageUrl: "https://brand.in/i.jpg", cta: "SHOP_NOW" }, s = Spec.parse({ platform: "meta", name: "Launch", objective: "Sales", funnel: "TOFU", url: "https://brand.in/p", dailyBudget: 100, integrationId: ints.meta, pageId: "5", pixelId: "6", ads: [ad] });
    const v = await withOrg(org, (q) => validateSpec(q, brand, s, false)); expect(v.passed).toBe(false); expect(v.checks.find((c) => /may not make/.test(c.name))!.ok).toBe(false);
  });
  it("brand workspaces start with facts only and stay apart", async () => {
    for (const t of TEMPLATES) { const b = await one("insert into brands(org_id,name) values($1,$2) returning id", [org, t.name]); await withOrg(org, (q) => applyTemplate(q, b.id, t.key, user)); expect((await one("select count(*) n from daily_ad_metrics where brand_id=$1", [b.id])).n + (await one("select count(*) n from orders where brand_id=$1", [b.id])).n).toBe(0); expect((await one("select positioning p from brand_profiles where brand_id=$1", [b.id])).p).toBeTruthy(); }
    expect((await one("select count(*) n from personas p join brands b on b.id=p.brand_id where b.name='RAVE' and p.name='Coffee replacer'")).n).toBe(0);
    await expect(withOrg(org2, (q) => q("insert into personas(org_id,brand_id,name) values($1,$2,'x')", [org2, B()]))).rejects.toThrow(/foreign key/);
  });
});

describe("access to more sources", () => {
  const who = { userId: "", email: "a@b.co", isDemo: false }, PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(50)]), MP4 = Buffer.concat([Buffer.alloc(4), Buffer.from("ftypisom"), Buffer.alloc(50)]);
  it("Search Console replaces imported days, reports the last real day, and then refuses files", async () => {
    const d = addDays(new Date().toISOString().slice(0, 10), -3); await one("insert into search_performance(org_id,brand_id,date,query,page,clicks,impressions) values($1,$2,$3,'handmade soap','/old',50,500) returning 1", [org, B(), d]);
    const id = (await one("insert into integrations(org_id,brand_id,platform,status,external_account_id,credentials_enc,config) values($1,$2,'search_console','connected','sc-domain:brand.in',$3,'{}') returning id", [org, B(), encrypt({ accessToken: "t", refreshToken: "r", expiresAt: Date.now() + 1e7 })])).id;
    for (let i = 0; i < 2; i++) expect((await runSync(org, id, "manual", 10)).records).toBe(2);
    expect(await one("select sum(clicks) c,sum(impressions) i,count(*) n from search_performance where date=$1", [d])).toEqual({ c: 13, i: 110, n: 2 }); expect((await one("select data_through::text t from integrations where id=$1", [id])).t).toBe(d);
    const q = mock.log.find((l) => l.path.includes("searchAnalytics"))!; expect(q.body.dimensions).toEqual(["date", "query"]); expect(q.body.dataState).toBe("final");
    await expect(withOrg(org, (x) => importCsv(x, brand, "search_console", `date,query,clicks,impressions\n${d},a,1,2`, who))).rejects.toThrow(/already syncing/);
  });
  it("GA4 keeps product interest per product, and repeats do not add up", async () => {
    for (let i = 0; i < 2; i++) await runSync(org, ints.ga4, "manual", 5); const r = await withOrg(org, (q) => itemRows(q, B(), { since: addDays(todayIn("Asia/Kolkata"), -10), until: todayIn("Asia/Kolkata") } as any));
    expect(r).toHaveLength(1); expect(r[0]).toMatchObject({ title: "Soap", viewed: 70, added: 12, purchased: 3 }); expect(r[0].cart_rate).toBeCloseTo(12 / 70, 4);
  });
  it("a scheduled file is read on saving, skipped when unchanged, and keeps the reason when it fails", async () => {
    who.userId = user; const url = "https://files.example-brand.in/costs.csv?key=secret", x = { kind: "marketing_costs", name: "Costs", url, everyHours: 24 }, total = async () => (await one("select coalesce(sum(amount),0) s from marketing_costs where note='sched'")).s;
    process.env.FILE_FETCH_MOCK = "nothing,useful\n1,2"; await expect(addSource(org, B(), x, who)).rejects.toMatchObject({ detail: { headers: ["nothing", "useful"] } }); expect((await one("select count(*) n from import_sources")).n).toBe(0);
    process.env.FILE_FETCH_MOCK = "Date,Category,Amount,Note\n2026-01-05,Agency,100,sched"; const s = await addSource(org, B(), x, who); expect(s.imported!.rows).toBe(1); expect(JSON.stringify(await one("select * from import_sources"))).not.toContain("secret");
    expect((await runSource(org, s.id)).status).toBe("unchanged"); process.env.FILE_FETCH_MOCK = "Date,Category,Amount,Note\n2026-01-05,Agency,150,sched"; expect((await runSource(org, s.id)).status).toBe("imported"); expect(await total()).toBe(150);
    process.env.FILE_FETCH_MOCK = "Date,Category,Amount,Note\n2026-01-05,Agency,oops,sched"; expect((await runSource(org, s.id)).status).toBe("failed"); expect((await one("select last_error e from import_sources")).e).toMatch(/not a number/); expect(await total()).toBe(150);
    expect((await runSource(org2, s.id)).status).toBe("gone"); delete process.env.FILE_FETCH_MOCK;
    await expect(addSource(org, B(), { ...x, url: "https://127.0.0.1/a.csv" }, who)).rejects.toThrow(/public internet/); await expect(addSource(org, B(), { ...x, url: "http://a.in/a.csv" }, who)).rejects.toThrow(/https/); await expect(addSource(org2, B(), x, who)).rejects.toThrow(/Brand not found/);
  });
  it("uploads to the ad account only outside Analysis Only mode, and ads use the hash", async () => {
    expect(sniff(Buffer.from("GIF89a...."))).toBeNull(); expect(sniff(MP4)).toEqual({ kind: "video", ext: "mp4" }); await expect(uploadMedia(org, ints.meta, Buffer.from("<html>"), "x.png", who)).rejects.toThrow(/JPG or PNG/);
    await one("update brands set mode='read_only' where id=$1 returning 1", [B()]); mock.log.length = 0; await expect(uploadMedia(org, ints.meta, PNG, "x.png", who)).rejects.toThrow(/Analysis Only/); expect(mock.log).toHaveLength(0); await one("update brands set mode='assisted' where id=$1 returning 1", [B()]);
    await expect(uploadMedia(org2, ints.meta, PNG, "x.png", who)).rejects.toThrow(/not found/); await expect(uploadMedia(org, ints.google, PNG, "x.png", who)).rejects.toThrow(/Meta/);
    const i = await uploadMedia(org, ints.meta, PNG, "../My ad?.png", who), v = await uploadMedia(org, ints.meta, MP4, "v.mp4", who); expect(i).toMatchObject({ id: "hash1", kind: "image", name: "_My ad_.png" }); expect(mock.log.find((l) => l.path.endsWith("/adimages"))!.body.bytes).toBe(PNG.toString("base64"));
    expect(await videoStatus(org, ints.meta, v.id)).toEqual({ ready: true, failed: false, thumbnail: "https://thumb.example/v.jpg" }); await expect(videoStatus(org, ints.meta, "999")).rejects.toThrow(/not found/);
    const ad = (o: Row) => ({ name: "A" + Math.random(), primaryText: "P", headline: "H", url: "https://brand.in/p", utm: utm("meta", "c", "a"), ...o }), spec = (id: string, ads: Row[]) => Spec.parse({ platform: "meta", name: "Upload test", objective: "Traffic", funnel: "TOFU", url: "https://brand.in/p", dailyBudget: 300, integrationId: id, pageId: "5", countries: ["IN"], ads });
    const s = spec(ints.meta, [ad({ imageHash: "hash1" }), ad({ videoId: "7701", imageUrl: "https://thumb.example/v.jpg" })]), names = async (x: any) => (await withOrg(org, (q) => validateSpec(q, brand, x, false))).checks.filter((c) => !c.ok && c.level === "error").map((c) => c.name);
    expect(await names(s)).toEqual([]); expect(await names(spec(ints.meta, [ad({ imageHash: "other" })]))).toEqual(["Uploaded images"]);
    const p = (await one("insert into campaign_proposals(org_id,brand_id,platform,name,spec,status) values($1,$2,'meta','Upload test',$3,'draft') returning id", [org, B(), JSON.stringify(s)])).id; await submitProposal(org, me, p);
    mock.state.video = "processing"; await expect(decideProposal(org, me, p, true, { activate: false, confirm: "Upload test" })).rejects.toThrow(/still preparing/); expect(mock.log.some((l) => l.path.endsWith("/campaigns"))).toBe(false);
    mock.state.video = "ready"; await submitProposal(org, me, p); await decideProposal(org, me, p, true, { activate: false, confirm: "Upload test" });
    const [a, b] = mock.log.filter((l) => l.path.endsWith("/adcreatives")).map((l) => JSON.parse(l.body.object_story_spec)); expect(a.link_data.image_hash).toBe("hash1"); expect(a.link_data.picture).toBeUndefined(); expect(b.video_data).toMatchObject({ video_id: "7701", image_url: "https://thumb.example/v.jpg" });
  });
  it("Shopify's privacy messages: report, erase a customer for good, erase a store", async () => {
    await runSync(org, ints.shopify, "manual", 10); const shop = "a.myshopify.com", c = { customer: { id: 1 } }, linked = async () => (await one("select count(*) n from orders where customer_id is not null and brand_id=$1 and external_id not like 'csv-%'", [B()])).n, before = await linked(), money = async () => (await one("select sum(net_sales) s from orders where brand_id=$1", [B()])).s, sales = await money();
    await handlePrivacy("customers/data_request", shop, "d1", c); await handlePrivacy("customers/data_request", shop, "d1", c); const r = await withOrg(org, (q) => q("select status,held from privacy_requests")); expect(r).toHaveLength(1); expect(r[0]).toMatchObject({ status: "open", held: { customer: "1", orders: [{ name: "#100" }] } });
    await handlePrivacy("customers/redact", shop, "r1", c); expect(await linked()).toBe(before - 1); await runSync(org, ints.shopify, "manual", 10); expect(await linked()).toBe(before - 1); expect(await money()).toBe(sales); expect(JSON.stringify(await withOrg(org, (q) => q("select held from privacy_requests")))).not.toContain('"customer"');
    expect((await one("select count(*) n from raw_records where kind='order' and payload->>'customer' is not null")).n).toBe(0);
    await handlePrivacy("shop/redact", shop, "s1", {}); expect((await one("select count(*) n from orders where brand_id=$1", [B()])).n).toBeGreaterThan(0); // connected and working: installed again
    await one("update integrations set status='reauth_required' where id=$1 returning 1", [ints.shopify]); await handlePrivacy("shop/redact", shop, "s2", {}); expect((await one("select (select count(*) from orders where brand_id=$1)+(select count(*) from customers where brand_id=$1)+(select count(*) from integrations where id=$2) n", [B(), ints.shopify])).n).toBe(0); expect((await one("select count(*) n from daily_ad_metrics where brand_id=$1", [B()])).n).toBeGreaterThan(0);
  });
  it("team files: kept in pieces, reused in one ad account, hidden from others, limited in total", async () => {
    who.userId = user; const vid = Buffer.concat([Buffer.alloc(4), Buffer.from("ftypisom"), Buffer.alloc(4_500_000, 7)]), f = await saveFile(org, B(), vid, "Launch film.mp4", who); expect(f).toMatchObject({ kind: "video", duplicate: false }); expect(await saveFile(org, B(), vid, "x.mp4", who)).toMatchObject({ id: f.id, duplicate: true });
    expect((await one("select count(*) n from creative_file_chunks where file_id=$1", [f.id])).n).toBe(3); expect(Buffer.from(await (await fileResponse(org, f.id, null)).arrayBuffer()).equals(vid)).toBe(true);
    const r = await fileResponse(org, f.id, "bytes=1999990-4000010"); expect(r.status).toBe(206); expect(Buffer.from(await r.arrayBuffer()).equals(vid.subarray(1999990, 4000011))).toBe(true); expect((await fileResponse(org, f.id, "bytes=99999999-")).status).toBe(416);
    await expect(fileResponse(org2, f.id, null)).rejects.toThrow(/not found/); await expect(saveFile(org2, B(), PNG, "x.png", who)).rejects.toThrow(); await expect(saveFile(org, B(), Buffer.from("<svg>"), "x.png", who)).rejects.toThrow(/JPG or PNG/);
    mock.log.length = 0; const a = await sendFile(org, f.id, ints.meta, who), b = await sendFile(org, f.id, ints.meta, who); expect(a.id).toBe("7701"); expect(b.id).toBe("7701"); expect(mock.log.filter((l) => l.path.endsWith("/advideos"))).toHaveLength(1); await expect(sendFile(org2, f.id, ints.meta, who)).rejects.toThrow(/not found/); await expect(sendFile(org, f.id, ints.meta, { ...who, isDemo: true })).rejects.toThrow(/Demo/);
    const e = (await import("../lib/env")).env(), old = e.CREATIVE_STORAGE_GB; e.CREATIVE_STORAGE_GB = 0.0045; await expect(saveFile(org, B(), PNG, "p.png", who)).rejects.toThrow(/full/); e.CREATIVE_STORAGE_GB = old;
    await one("delete from creative_files where id=$1 returning 1", [f.id]); expect((await one("select count(*) n from creative_file_chunks")).n).toBe(0);
  });
  it("scheduled and manual imports share one history", async () => { const f = Buffer.from("Date,Category,Amount\n2026-02-01,Tools,5"); await importFile(org, B(), "marketing_costs", f, { filename: "a.csv", who }); await expect(importFile(org, B(), "marketing_costs", f, { filename: "b.csv", who })).rejects.toThrow(/already imported/); });
});
