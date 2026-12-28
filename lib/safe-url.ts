import { lookup } from "node:dns/promises";
import { BlockList, isIP } from "node:net";
import http from "node:http";
import https from "node:https";

const blocked = new BlockList();
for (const [a, n] of [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["224.0.0.0", 4], ["240.0.0.0", 4]] as const) blocked.addSubnet(a, n, "ipv4");
for (const [a, n] of [["::", 128], ["::1", 128], ["fc00::", 7], ["fe80::", 10], ["ff00::", 8], ["64:ff9b::", 96]] as const) blocked.addSubnet(a, n, "ipv6");
export function isPrivateIp(ip: string) {
  const m = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip), v = m ? m[1] : ip;
  return /^::ffff:/i.test(v) || blocked.check(v, isIP(v) === 6 ? "ipv6" : "ipv4");
}
const PLACEHOLDER = /example\.(com|org|net)|yourstore|your-?(site|domain|brand|store)|placeholder|\{\{|\[url|lorem|localhost|\.test$|\.invalid$|todo/i;
export function urlProblem(url: string, approved: string[]): string | null {
  let u: URL; try { u = new URL(url); } catch { return "Not a valid URL"; }
  if (u.protocol !== "https:") return "URL must start with https://";
  if (PLACEHOLDER.test(u.hostname) || PLACEHOLDER.test(decodeURIComponent(u.pathname))) return "Looks like a placeholder URL";
  if (u.username || u.password || (u.port && u.port !== "443")) return "URL must not contain a login or port";
  const h = u.hostname.replace(/^www\./, "");
  if (!approved.some((a) => { const d = a.toLowerCase().replace(/^www\./, ""); return h === d || h.endsWith("." + d); })) return `${u.hostname} is not an approved website for this brand (Settings > Brand)`;
  return null;
}
/** Loads a public page. The address is checked and then pinned for the connection, on every redirect, so it cannot reach internal services. */
export async function checkUrl(url: string, hops = 5): Promise<{ ok: boolean; status: number; finalUrl: string; error?: string; ms: number }> {
  const t0 = Date.now(), fail = (error: string, status = 0) => ({ ok: false, status, finalUrl: url, error, ms: Date.now() - t0 });
  if (process.env.URL_CHECK_MOCK === "1" && process.env.NODE_ENV === "test") return /broken/.test(url) ? fail("HTTP 404", 404) : { ok: true, status: 200, finalUrl: url, ms: 1 };
  let u: URL; try { u = new URL(url); } catch { return fail("Not a valid URL"); }
  if (!["http:", "https:"].includes(u.protocol)) return fail("Unsupported protocol");
  try {
    const host = u.hostname.replace(/^\[|\]$/g, ""), addrs = isIP(host) ? [{ address: host, family: isIP(host) }] : await lookup(host, { all: true });
    if (!addrs.length || addrs.some((a) => isPrivateIp(a.address))) return fail("Address is not public");
    const a = addrs[0], lib = u.protocol === "https:" ? https : http;
    const res = await new Promise<{ status: number; location?: string }>((ok, no) => {
      const r = lib.get(u, { timeout: 10_000, headers: { "User-Agent": "Mozilla/5.0 (compatible; MarketingCommandCenter link check)" }, lookup: ((_h: string, o: any, cb: any) => (o?.all ? cb(null, [a]) : cb(null, a.address, a.family))) as any }, (m) => { ok({ status: m.statusCode ?? 0, location: m.headers.location }); m.destroy(); });
      r.on("timeout", () => r.destroy(new Error("Timed out after 10 seconds"))); r.on("error", no);
    });
    if (res.status >= 300 && res.status < 400 && res.location) { if (!hops) return fail("Too many redirects", res.status); return { ...(await checkUrl(new URL(res.location, u).href, hops - 1)), ms: Date.now() - t0 }; }
    return res.status >= 200 && res.status < 300 ? { ok: true, status: res.status, finalUrl: url, ms: Date.now() - t0 } : fail(`HTTP ${res.status}`, res.status);
  } catch (e) { return fail((e as Error).message || "Could not connect"); }
}
