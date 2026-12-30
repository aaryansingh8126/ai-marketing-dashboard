import { spawn, type ChildProcess } from "node:child_process";
import { createHmac } from "node:crypto";
import { existsSync } from "node:fs";
import IORedis from "ioredis";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { migrate } from "../scripts/migrate";
import { ROUTES } from "../lib/api/routes";
import { can } from "../lib/auth";
import { startMock } from "./mock-platforms";

/** Runs the production build and the worker against a clean database, clean Redis database and local platform stand-ins. Needs `npm run build` first. */
const DB = process.env.HTTP_TEST_DATABASE_URL, REDIS = process.env.HTTP_TEST_REDIS_URL ?? "redis://localhost:6379/9", PORT = 3199, APP = `http://localhost:${PORT}`, SECRET = "shopify-secret";
const procs: ChildProcess[] = [], out: string[] = [];
let mock: Awaited<ReturnType<typeof startMock>>, db: pg.Pool, brand = "", other = "";
class User {
  jar = new Map<string, string>();
  constructor(public ip = `10.0.0.${Math.ceil(Math.random() * 250)}`) {}
  async go(method: string, path: string, body?: unknown, origin: string | null = APP) {
    const r = await fetch(path.startsWith("http") ? path : APP + (path.startsWith("/") ? path : `/api/v1/${path}`), { method, redirect: "manual", headers: { cookie: [...this.jar].map(([k, v]) => `${k}=${v}`).join("; "), "x-forwarded-for": this.ip, ...(origin ? { origin } : {}), ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
    for (const c of r.headers.getSetCookie()) { const [k, v] = c.split(";")[0].split("="); this.jar.set(k, v); }
    const text = await r.text(); let json: any = null; try { json = JSON.parse(text); } catch {} return { status: r.status, json, text, headers: r.headers };
  }
}
const owner = new User(), viewer = new User(), analyst = new User(), stranger = new User();
const until = async (f: () => Promise<any>, ms = 8_000) => { const end = Date.now() + ms; for (;;) { const v = await f().catch(() => null); if (v) return v; if (Date.now() > end) throw new Error("timed out\n" + out.slice(-15).join("")); await new Promise((r) => setTimeout(r, 150)); } };

describe.skipIf(!DB)("HTTP API, OAuth and worker", () => {
  beforeAll(async () => {
    if (!existsSync(".next/standalone/server.js")) throw new Error("Run npm run build first");
    db = new pg.Pool({ connectionString: DB }); await db.query("drop schema public cascade; create schema public"); await migrate(DB!);
    const r = new IORedis(REDIS); await r.flushdb(); await r.quit(); mock = await startMock(); const u = mock.url;
    const env = { ...process.env, NODE_ENV: "production", PORT: String(PORT), HOSTNAME: "127.0.0.1", DATABASE_URL: DB, REDIS_URL: REDIS, APP_URL: APP, PROXY_ORIGINS: "https://proxy.example", ENCRYPTION_KEY: Buffer.alloc(32, 9).toString("base64"), META_APP_ID: "m", META_APP_SECRET: "m", GOOGLE_CLIENT_ID: "g", GOOGLE_CLIENT_SECRET: "g", SHOPIFY_API_KEY: "s", SHOPIFY_API_SECRET: SECRET, META_GRAPH_URL: u + "/meta", GOOGLE_ADS_URL: u + "/google", GOOGLE_TOKEN_URL: u + "/google/token", GA4_DATA_URL: u + "/ga4", GA4_ADMIN_URL: u + "/ga4", SHOPIFY_URL_OVERRIDE: u + "/shopify", ANTHROPIC_API_KEY: "" } as NodeJS.ProcessEnv;
    for (const args of [[".next/standalone/server.js"], ["--import", "tsx", "worker/index.ts"]]) { const p = spawn(process.execPath, args, { env }); p.stdout!.on("data", (d) => out.push(String(d))); p.stderr!.on("data", (d) => out.push(String(d))); procs.push(p); }
    await until(async () => (await fetch(APP + "/api/health")).ok);
  });
  afterAll(async () => { for (const p of procs) p.kill(); mock?.close(); await db?.end(); });

  it("signs up, blocks weak passwords and foreign origins", async () => {
    const b = { name: "O", organization: "Org", email: "o@x.co", password: "long-password-1" };
    expect((await owner.go("POST", "auth/signup", { ...b, password: "short" })).status).toBe(422);
    expect((await owner.go("POST", "auth/signup", b, "https://evil.example")).status).toBe(403); expect((await owner.go("POST", "auth/signup", b, null)).status).toBe(403);
    const r = await owner.go("POST", "auth/signup", b); expect(r.status).toBe(200); const c = r.headers.getSetCookie()[0]; expect(c).toMatch(/HttpOnly/i); expect(c).toMatch(/SameSite=lax/i);
    expect((await stranger.go("POST", "auth/signup", b)).status).toBe(409);
    await stranger.go("POST", "auth/signup", { ...b, organization: "Other", email: "s@x.co" });
    brand = (await owner.go("POST", "brands", { name: "B", website: "brand.in", currency: "INR", timezone: "Asia/Kolkata" })).json.id; other = (await stranger.go("POST", "brands", { name: "S", website: null, currency: "INR", timezone: "Asia/Kolkata" })).json.id;
    expect(brand).toBeTruthy(); expect((await db.query("select set_config('app.system','on',false)")).rowCount).toBe(1);
  });
  it("accepts a proxy's origin only when the browser says the request is same-origin", async () => {
    const go = (h: Record<string, string>) => fetch(APP + "/api/v1/auth/login", { method: "POST", headers: { "content-type": "application/json", ...h }, body: JSON.stringify({ email: "s@x.co", password: "long-password-1" }) }).then((r) => r.status), o = "https://proxy.example";
    expect(await go({ origin: o, "sec-fetch-site": "same-origin" })).toBe(200); expect(await go({ origin: o, "sec-fetch-site": "cross-site" })).toBe(403); expect(await go({ origin: o })).toBe(403);
    expect(await go({ origin: "https://evil.example", "sec-fetch-site": "same-origin" })).toBe(403);
  });
  it("invites work once and give exactly the invited role", async () => {
    for (const [u, role] of [[viewer, "viewer"], [analyst, "analyst"]] as const) {
      const link = (await owner.go("POST", "invitations", { email: `${role}@x.co`, role })).json.link as string, token = new URL(link).searchParams.get("token");
      expect((await u.go("POST", "auth/accept-invite", { token, name: role, password: "long-password-2" })).status).toBe(200);
      expect((await new User().go("POST", "auth/accept-invite", { token, name: "x", password: "long-password-2" })).status).toBe(410); expect((await u.go("GET", "me")).json.user.role).toBe(role);
    }
  });
  it("every route refuses anonymous users and roles below its minimum", async () => {
    const anon = new User(), id = "00000000-0000-4000-8000-000000000000", bad: string[] = [];
    for (const r of ROUTES.filter((x) => x.role !== "public")) {
      const p = r.p.replace(/:(id|creativeId)\b/g, id).replace(/:\w+/g, "x"), body = r.m === "GET" || r.m === "DELETE" ? undefined : {};
      if ((await anon.go(r.m, p, body)).status !== 401) bad.push(`anon ${r.m} ${r.p}`);
      for (const [u, role] of [[viewer, "viewer"], [analyst, "analyst"]] as const) if (!can({ role } as any, r.role as any) && (await u.go(r.m, p, body)).status !== 403) bad.push(`${role} ${r.m} ${r.p}`);
    }
    expect(bad).toEqual([]);
  });
  it("another organization's brand is invisible on every brand route", async () => {
    const bad: string[] = [];
    for (const r of ROUTES.filter((x) => x.m === "GET" && x.p.startsWith("brands/:id"))) { const x = await stranger.go("GET", r.p.replace(":id", brand).replace(/:\w+/g, "orders")); if (x.status !== 404) bad.push(`${x.status} ${r.p}`); }
    expect(bad).toEqual([]); expect((await stranger.go("PATCH", `brands/${brand}`, { name: "hacked" })).status).toBe(404); expect((await owner.go("GET", `brands/${other}/overview`)).status).toBe(404);
  });
  it("connects Meta with OAuth, asks for a rate on a foreign currency, and the worker imports", async () => {
    const start = await owner.go("GET", `/api/oauth/meta/start?brand=${brand}`), state = new URL(start.headers.get("location")!).searchParams.get("state")!; expect(start.status).toBe(303);
    expect((await stranger.go("GET", `/api/oauth/meta/callback?code=c&state=${state}`)).headers.get("location")).toMatch(/error=/); // a stolen state is useless and is burnt
    const s2 = new URL((await owner.go("GET", `/api/oauth/meta/start?brand=${brand}`)).headers.get("location")!).searchParams.get("state")!;
    expect((await owner.go("GET", `/api/oauth/meta/callback?code=c&state=${s2}`)).headers.get("location")).toMatch(/connected=meta/);
    expect((await owner.go("GET", `/api/oauth/meta/callback?code=c&state=${s2}`)).headers.get("location")).toMatch(/error=/);
    const list = await owner.go("GET", `brands/${brand}/integrations`), i = list.json.find((x: any) => x.platform === "meta") ; expect(list.text).not.toContain("meta-long"); expect(list.text).not.toContain("credentials");
    expect((await owner.go("POST", `integrations/${i.id}/select-account`, { accountId: "2", fxRate: null })).json.detail.needsFx).toBeTruthy();
    expect((await owner.go("POST", `integrations/${i.id}/select-account`, { accountId: "1", fxRate: null })).status).toBe(200);
    await until(async () => (await owner.go("GET", `brands/${brand}/integrations`)).json.find((x: any) => x.platform === "meta" && x.last_success_at));
    const o = await owner.go("GET", `brands/${brand}/overview?range=today`); expect(o.json.data.current.spend).toBe(500.5);
  });
  it("Shopify callback needs a valid signature", async () => {
    const start = async () => new URL((await owner.go("GET", `/api/oauth/shopify/start?brand=${brand}&shop=a.myshopify.com`)).headers.get("location")!).searchParams.get("state")!;
    const sign = (p: Record<string, string>) => { const q = new URLSearchParams(p); q.set("hmac", createHmac("sha256", SECRET).update(Object.entries(p).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => `${k}=${v}`).join("&")).digest("hex")); return q; };
    expect((await owner.go("GET", `/api/oauth/shopify/callback?code=c&shop=a.myshopify.com&hmac=00&state=${await start()}`)).headers.get("location")).toMatch(/error=/);
    expect((await owner.go("GET", `/api/oauth/shopify/callback?${sign({ code: "c", shop: "evil.myshopify.com", state: await start(), timestamp: "1" })}`)).headers.get("location")).toMatch(/error=/);
    expect((await owner.go("GET", `/api/oauth/shopify/start?brand=${brand}&shop=evil.com/x`)).headers.get("location")).toMatch(/error=/);
    expect((await owner.go("GET", `/api/oauth/shopify/callback?${sign({ code: "c", shop: "a.myshopify.com", state: await start(), timestamp: "1" })}`)).headers.get("location")).toMatch(/connected=shopify/);
    await until(async () => (await owner.go("GET", `brands/${brand}/overview?range=30d`)).json.data.current.orders === 2);
  });
  it.each(["google", "ga4"])("connects %s with OAuth and imports", async (p) => {
    const s = new URL((await owner.go("GET", `/api/oauth/${p}/start?brand=${brand}`)).headers.get("location")!).searchParams.get("state")!; expect((await owner.go("GET", `/api/oauth/${p}/callback?code=c&state=${s}`)).headers.get("location")).toContain(`connected=${p}`);
    const get = async () => (await owner.go("GET", `brands/${brand}/integrations`)).json.find((x: any) => x.platform === p); const i = await get(); if (i.status === "select_account") expect((await owner.go("POST", `integrations/${i.id}/select-account`, { accountId: p === "google" ? "1" : "9", fxRate: null })).status).toBe(200);
    await until(async () => (await get()).last_success_at);
  });
  it("a new brand is read-only; a change needs a request, then a manager's approval, and only then is sent", async () => {
    const id = (await owner.go("GET", `brands/${brand}/campaigns`)).json.data.find((x: any) => x.name === "First").id, ask = { campaignIds: [id], type: "pause", reason: "test" }; mock.log.length = 0;
    expect((await analyst.go("POST", `brands/${brand}/changes`, ask)).status).toBe(403); // an Analyst reads; a Performance Marketer may ask
    await db.query("update memberships set role='performance_marketer' where user_id=(select id from users where email=$1)", [(await db.query("select email from users u join memberships m on m.user_id=u.id where m.role='analyst' limit 1")).rows[0].email]);
    const blocked = await analyst.go("POST", `brands/${brand}/changes`, ask); expect(blocked.text).toMatch(/Analysis Only/);
    expect((await owner.go("PUT", `brands/${brand}/safety`, { mode: "assisted", max_budget_change_pct: 20, require_second_approver: true, automation_enabled: false })).status).toBe(200);
    expect((await analyst.go("POST", `brands/${brand}/changes`, ask)).status).toBe(200); expect(mock.log.filter((l) => l.path.startsWith("/meta"))).toHaveLength(0);
    const x = (await owner.go("GET", `brands/${brand}/changes`)).json[0]; expect((await analyst.go("POST", `changes/${x.id}/decision`, { approve: true })).status).toBe(403);
    expect((await owner.go("POST", `changes/${x.id}/decision`, { approve: true })).status).toBe(200); expect(mock.log.filter((l) => l.path.endsWith("/c1")).at(-1)?.body.status).toBe("PAUSED");
  });
  it("imports a CSV, reports the bad row, and exports files", async () => {
    const csv = "Date,Campaign name,Spend,Clicks\n2026-12-01,BK,100,5\n", bad = await analyst.go("POST", `brands/${brand}/imports/blinkit_ads`, { csv: csv + "nope,BK,1,1\n" }); expect(bad.status).toBeGreaterThanOrEqual(400); expect(bad.text).toMatch(/3/);
    const ok = await analyst.go("POST", `brands/${brand}/imports/blinkit_ads`, { csv }); expect(ok.json).toMatchObject({ rows: 1, from: "2026-12-01" }); expect(ok.json.missing).toContain("Impressions");
    const rep = await analyst.go("POST", `brands/${brand}/reports`, { kind: "weekly" }); for (const [f, t] of [["pdf", "application/pdf"], ["xlsx", "spreadsheetml"], ["csv", "text/csv"]]) { const r = await owner.go("GET", `reports/${rep.json.id}/${f}`); expect(r.status).toBe(200); expect(r.headers.get("content-type")).toContain(t); }
    expect((await stranger.go("GET", `reports/${rep.json.id}/pdf`)).status).toBe(404); expect((await owner.go("GET", `brands/${brand}/export/orders`)).text.split("\n").length).toBeGreaterThan(1);
  });
  it("records: created, changed, checked and removed with the right role", async () => {
    expect((await viewer.go("POST", `brands/${brand}/tasks`, { title: "x" })).status).toBe(403); expect((await analyst.go("POST", `brands/${brand}/tasks`, { title: "x", nope: 1 })).status).toBe(422);
    const first = (await analyst.go("POST", `brands/${brand}/tasks`, { title: "First" })).json, second = (await analyst.go("POST", `brands/${brand}/tasks`, { title: "Second", depends_on: first.id })).json;
    expect((await analyst.go("PATCH", `tasks/${second.id}`, { status: "in_progress" })).status).toBe(409); expect((await analyst.go("PATCH", `tasks/${first.id}`, { status: "completed" })).status).toBe(200); expect((await analyst.go("PATCH", `tasks/${second.id}`, { status: "in_progress" })).status).toBe(200);
    expect((await stranger.go("PATCH", `tasks/${first.id}`, { title: "mine" })).status).toBe(404); expect((await stranger.go("DELETE", `tasks/${first.id}`)).status).toBe(404);
    const sid = (await stranger.go("GET", "me")).json?.user?.id ?? (await db.query("select id from users where email='s@x.co'")).rows[0].id; expect((await owner.go("POST", `brands/${brand}/tasks`, { title: "x", assignee_id: sid })).status).toBe(422);
    const away = (await stranger.go("POST", `brands/${other}/projects`, { name: "Secret", type: "seo" })).json; expect((await owner.go("POST", `brands/${brand}/tasks`, { title: "x", project_id: away.id })).status).toBe(422);
    expect((await owner.go("DELETE", `tasks/${second.id}`)).status).toBe(200); expect((await owner.go("GET", `brands/${brand}/tasks`)).json.map((t: any) => t.id)).not.toContain(second.id);
  });
  it("banned claims and creative need someone with approval rights", async () => {
    expect((await analyst.go("PUT", `brands/${brand}/memory`, { prohibited_claims: [] })).status).toBe(403); expect((await owner.go("PUT", `brands/${brand}/memory`, { prohibited_claims: ["burns fat"], voice: "Plain" })).status).toBe(200);
    const line = (await analyst.go("POST", `brands/${brand}/copy`, { platform: "meta", kind: "headline", body: "Burns fat while you sleep" })).json; expect(line.problems.join()).toMatch(/burns fat/);
    expect((await analyst.go("PATCH", `copy/${line.id}`, { status: "approved" })).status).toBe(403); expect((await analyst.go("PATCH", `copy/${line.id}`, { body: "Ready in two minutes", status: "approved" })).status).toBe(200); expect((await analyst.go("PATCH", `copy/${line.id}`, { body: "It burns fat" })).status).toBe(403);
    expect((await analyst.go("POST", `brands/${brand}/briefs`, { title: "A", stage: "approved" })).status).toBe(403); const br = (await analyst.go("POST", `brands/${brand}/briefs`, { title: "A" })).json; for (const stage of ["approved", "analysis"]) expect((await analyst.go("PATCH", `briefs/${br.id}`, { stage })).status).toBe(403); expect((await owner.go("PATCH", `briefs/${br.id}`, { stage: "approved" })).status).toBe(200);
    const m = await analyst.go("POST", `brands/${brand}/test-matrix`, { name: "T", hooks: ["a", "b"], angles: ["x", "y", "z"] }); expect(m.status).toBe(200); expect((await owner.go("GET", `brands/${brand}/briefs`)).json.filter((b: any) => b.batch === "T")).toHaveLength(6); expect((await analyst.go("POST", `brands/${brand}/test-matrix`, { name: "T", hooks: ["a"], angles: ["x"] })).status).toBe(409);
  });
  it("Shopify webhooks need a valid signature and count once", async () => {
    const body = "{}", send = (sig: string, id = "w1") => fetch(APP + "/api/webhooks/shopify", { method: "POST", body, headers: { "x-shopify-hmac-sha256": sig, "x-shopify-shop-domain": "a.myshopify.com", "x-shopify-webhook-id": id, "x-shopify-topic": "orders/create" } }), good = createHmac("sha256", SECRET).update(body).digest("base64");
    expect((await send("bad")).status).toBe(401); expect((await send(good)).status).toBe(200); expect((await send(good)).status).toBe(200); expect((await db.query("select count(*)::int n from webhook_deliveries where external_id like '%:w1'")).rows[0].n).toBeLessThanOrEqual(1);
  });
  it("the full audit is saved, and plans can be changed only by the operator", async () => {
    const a = await owner.go("POST", `brands/${brand}/full-audit`, { range: "30d" }); expect(a.status).toBe(200); expect((await viewer.go("GET", `audits/${a.json.id}`)).json.steps).toHaveLength(12); expect((await stranger.go("GET", `audits/${a.json.id}`)).status).toBe(404);
    const p = (await owner.go("GET", "plans")).json[0], { key, sort: _s, updated_at: _u, ...rest } = p; expect((await owner.go("PUT", `plans/${key}`, rest)).status).toBe(403); await db.query("update users set is_super_admin=true where email='o@x.co'"); expect((await owner.go("PUT", `plans/${key}`, { ...rest, price_monthly: 999 })).status).toBe(200); expect((await owner.go("GET", `brands/${other}/overview`)).status).toBe(404);
  });
  it("says plainly that AI is off when there is no key", async () => { const r = await analyst.go("POST", `brands/${brand}/chat`, { messages: [{ role: "user", content: "hi" }] }); expect(r.status).toBeGreaterThanOrEqual(400); expect(r.json.error).toMatch(/AI|key/i); });
  it("lets an office behind one address sign in many times", async () => { for (let i = 0; i < 15; i++) expect((await new User("10.2.2.2").go("POST", "auth/login", { email: "s@x.co", password: "long-password-1" })).status).toBe(200); });
  it("limits sign-in attempts and ends the session on sign-out", async () => {
    const codes: number[] = []; for (let i = 0; i < 12; i++) codes.push((await new User(`10.1.1.${i}`).go("POST", "auth/login", { email: "o@x.co", password: "wrong" })).status); expect(codes.slice(0, 10)).toEqual(Array(10).fill(401)); expect(codes.at(-1)).toBe(429);
    const old = new User(); old.jar = new Map(viewer.jar); await viewer.go("POST", "auth/logout", {}); expect((await old.go("GET", "me")).status).toBe(401);
  });
  it("pages send security headers and redirect anonymous visitors", async () => { const r = await new User().go("GET", "/overview"); expect([303, 307]).toContain(r.status); const h = (await new User().go("GET", "/login")).headers; expect(h.get("content-security-policy")).toContain("frame-ancestors 'none'"); expect(h.get("x-content-type-options")).toBe("nosniff"); });
});
