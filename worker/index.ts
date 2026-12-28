import { Worker } from "bullmq";
import { writeFileSync } from "node:fs";
import { JOBS, queue, redis } from "../lib/jobs";
import { pool } from "../lib/db";

await queue().upsertJobScheduler("tick", { every: 5 * 60_000 }, { name: "tick" });
const w = new Worker("amcc", async (job) => { const f = JOBS[job.name]; if (!f) throw new Error("Unknown job " + job.name); return f(job.data); }, { connection: redis(), concurrency: 4, lockDuration: 120_000 });
const log = (level: string, o: object) => console.log(JSON.stringify({ t: new Date().toISOString(), level, ...o }));
w.on("completed", (j, r) => log("info", { job: j.name, id: j.id, ms: (j.finishedOn ?? 0) - (j.processedOn ?? 0), result: r }));
w.on("failed", (j, e) => log("error", { job: j?.name, id: j?.id, attempt: j?.attemptsMade, error: e.message }));
w.on("error", (e) => log("error", { error: e.message }));
const beat = setInterval(() => writeFileSync("/tmp/amcc-worker-alive", String(Date.now())), 15_000); // container health check
for (const s of ["SIGTERM", "SIGINT"] as const) process.on(s, async () => { clearInterval(beat); await w.close(); await queue().close(); await pool().end(); process.exit(0); });
log("info", { msg: "worker started" });
