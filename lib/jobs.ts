import { Queue } from "bullmq";
import IORedis from "ioredis";
import { withOrg, withSystem, type Row } from "./db";
import { env } from "./env";
import { runSync } from "./sync";
import { runRules } from "./automation";
import { runWorkflows } from "./workflows";
import { detectAlerts, saveAlerts } from "./engines/alerts";
import { notifyAlerts } from "./notify";
import { buildReport, reportSpan, type Kind } from "./reports";
import { loadContext } from "./engines/common";
import { budgetPlan } from "./engines/budget";
import { resolveRange, todayIn } from "./metrics/range";
import { runSource } from "./file-import";
import { checkUrl } from "./safe-url";
import { PlatformError } from "./connectors/http";

const g = globalThis as { __redis?: IORedis; __queue?: Queue };
export const redis = () => { if (!g.__redis) { g.__redis = new IORedis(env().REDIS_URL, { maxRetriesPerRequest: null, connectTimeout: 3000 }); g.__redis.on("error", (e) => console.error("redis:", e.message)); } return g.__redis; };
export const queue = () => (g.__queue ??= new Queue("amcc", { connection: redis() }));
const OPTS = { attempts: 3, backoff: { type: "exponential", delay: 30_000 }, removeOnComplete: 500, removeOnFail: 1000 };
export const enqueueSync = (orgId: string, integrationId: string, trigger: string, backfill?: number) => queue().add("sync", { orgId, integrationId, trigger, backfill }, { ...OPTS, deduplication: { id: `sync:${integrationId}` } });

export const JOBS: Record<string, (d: Row) => Promise<unknown>> = {
  /** Every 5 minutes: queue whatever is due. */
  async tick() {
    const due = await withSystem((q) => q(`select i.org_id,i.id from integrations i join organizations o on o.id=i.org_id where i.method='oauth' and not o.is_demo and i.status in ('connected','error') and coalesce(i.last_attempt_at,'epoch')<now()-interval '3 hours'`));
    for (const i of due) await enqueueSync(i.org_id, i.id, "schedule");
    const brands = await withSystem((q) => q("select b.id,b.org_id,b.timezone,o.is_demo from brands b join organizations o on o.id=b.org_id")), hour = Math.floor(Date.now() / 3.6e6);
    for (const b of brands) {
      await queue().add("analyse", { orgId: b.org_id, brandId: b.id }, { ...OPTS, jobId: `analyse-${b.id}-${hour}` });
      if (Number(new Intl.DateTimeFormat("en-GB", { timeZone: b.timezone, hour: "2-digit", hour12: false }).format(new Date())) >= 6) await queue().add("daily", { orgId: b.org_id, brandId: b.id }, { ...OPTS, jobId: `daily-${b.id}-${todayIn(b.timezone)}` });
    }
    // A file that failed is tried again after 6 hours, not only the next day.
    const files = await withSystem((q) => q("select s.org_id,s.id from import_sources s join organizations o on o.id=s.org_id where not o.is_demo and s.last_run_at<now()-(case when s.last_status='failed' then 6 else s.every_hours end)*interval '1 hour'"));
    for (const f of files) await queue().add("file", { orgId: f.org_id, sourceId: f.id }, { removeOnComplete: 200, removeOnFail: 200, deduplication: { id: `file:${f.id}` } });
    await withSystem(async (q) => { for (const t of ["password_resets", "login_challenges"]) await q(`delete from ${t} where expires_at<now()-interval '1 hour'`); await q("delete from auth_sessions where expires_at<now()"); await q("delete from oauth_states where expires_at<now()"); });
  },
  async sync({ orgId, integrationId, trigger, backfill }) {
    // Only temporary failures are worth another attempt.
    try { const r = await runSync(orgId, integrationId, trigger, backfill); const b = await withOrg(orgId, (q) => q.one("select brand_id from integrations where id=$1", [integrationId])); if (b && r.status === "success") await JOBS.analyse({ orgId, brandId: b.brand_id }); return r; }
    catch (e) { if (e instanceof PlatformError && (e.status === 0 || e.status >= 500 || e.status === 429)) throw e; console.error("sync failed", integrationId, (e as Error).message); return { status: "failed", error: (e as Error).message }; }
  },
  file: ({ orgId, sourceId }) => runSource(orgId, sourceId),
  async analyse({ orgId, brandId }) {
    const { fresh, brand, demo } = await withOrg(orgId, async (q) => {
      const brand = (await q.one("select b.*,o.is_demo from brands b join organizations o on o.id=b.org_id where b.id=$1", [brandId]))!;
      return { fresh: await saveAlerts(q, brandId, await detectAlerts(q, brand)), brand, demo: brand.is_demo };
    });
    if (fresh.length && !demo) await notifyAlerts(orgId, brand.name, fresh);
    return { alerts: fresh.length, automated: await runRules(orgId, brandId, demo), workflows: await runWorkflows(orgId, brand, "hourly", demo) };
  },
  async daily({ orgId, brandId }) {
    const demo = await withOrg(orgId, (q) => q.one("select b.*,o.is_demo from brands b join organizations o on o.id=b.org_id where b.id=$1", [brandId])); if (!demo) return;
    if (!demo.is_demo) await JOBS.links({ orgId, brandId });
    await runWorkflows(orgId, demo, "daily", demo.is_demo);
    const t = todayIn(demo.timezone), kinds: Kind[] = ["daily", ...(new Date(t).getUTCDay() === 1 ? ["weekly" as const] : []), ...(t.endsWith("-01") ? ["monthly" as const] : [])];
    await withOrg(orgId, async (q) => {
      for (const k of kinds) await saveReport(q, demo, k);
      const plan = await budgetPlan(q, await loadContext(q, demo, resolveRange({ range: "14d" }, demo.timezone)));
      for (const r of plan.recs) await q(`insert into campaign_recommendations(org_id,brand_id,campaign_id,date,classification,current_budget,recommended_budget,detail) values($1,$2,$3,$4,$5,$6,$7,$8) on conflict (campaign_id,date) do update set classification=excluded.classification,current_budget=excluded.current_budget,recommended_budget=excluded.recommended_budget,detail=excluded.detail`,
        [orgId, brandId, r.campaign.id, t, r.classification, r.budget, r.recommended, JSON.stringify({ reasons: r.reasons, roas: r.roas, cpa: r.cpa, interval: r.interval })]);
    });
  },
  async links({ orgId, brandId }) {
    const ads = await withOrg(orgId, (q) => q("select a.id,c.destination_url url from ads a join creatives c on c.id=a.creative_id where a.brand_id=$1 and a.status in ('ACTIVE','ENABLED') and c.destination_url is not null", [brandId]));
    const urls = [...new Set(ads.map((a) => a.url as string))].slice(0, 200);
    for (let i = 0; i < urls.length; i += 5) await Promise.all(urls.slice(i, i + 5).map(async (u) => {
      const r = await checkUrl(u), unsure = !r.ok && ![404, 410].includes(r.status) && r.status < 500 && r.status !== 0; // 403 or 429 usually means the site blocks bots, not that it is broken
      await withOrg(orgId, (q) => q("update ads set destination_ok=$2,destination_checked_at=now(),destination_error=$3 where id=any($1)", [ads.filter((a) => a.url === u).map((a) => a.id), unsure ? null : r.ok, r.error ?? null]));
    }));
    return { checked: urls.length };
  },
};
export async function saveReport(q: any, brand: Row, kind: Kind) {
  const r = reportSpan(kind, brand.timezone), d = await buildReport(q, brand, kind, r);
  return q.one("insert into reports(org_id,brand_id,kind,since,until,data) values($1,$2,$3,$4,$5,$6) on conflict (brand_id,kind,since,until) do update set data=excluded.data,created_at=now() returning id", [q.orgId, brand.id, kind, r.since, r.until, JSON.stringify(d)]);
}
