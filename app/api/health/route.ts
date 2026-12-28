import { withSystem } from "@/lib/db";
import { redis } from "@/lib/jobs";
export const dynamic = "force-dynamic";
export async function GET() {
  const r = await Promise.allSettled([withSystem((q) => q("select 1")), Promise.race([redis().ping(), new Promise((_, no) => setTimeout(() => no(new Error("timeout")), 2000))])]);
  const ok = r.every((x) => x.status === "fulfilled");
  return Response.json({ ok, database: r[0].status === "fulfilled", redis: r[1].status === "fulfilled" }, { status: ok ? 200 : 503 });
}
