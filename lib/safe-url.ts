import { AppError } from "./errors";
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

export interface Page { status: number; finalUrl: string; html: string; bytes: number; ms: number; truncated: boolean }
/** Reads one public HTML page with the same address checks as checkUrl. Bodies are cut at 2 MB. */
export async function fetchPage(url: string, hops = 5): Promise<Page> {
  const t0 = Date.now(); let u: URL; try { u = new URL(url); } catch { throw new Error("Not a valid URL"); }
  if (u.protocol !== "https:" && u.protocol !== "http:") throw new Error("Unsupported protocol");
  if (process.env.PAGE_FETCH_MOCK && process.env.NODE_ENV === "test") return { status: 200, finalUrl: url, html: process.env.PAGE_FETCH_MOCK, bytes: process.env.PAGE_FETCH_MOCK.length, ms: 1, truncated: false };
  const host = u.hostname.replace(/^\[|\]$/g, ""), addrs = isIP(host) ? [{ address: host, family: isIP(host) }] : await lookup(host, { all: true }).catch(() => { throw new Error("The website address was not found"); });
  if (!addrs.length || addrs.some((a) => isPrivateIp(a.address))) throw new Error("Address is not public");
  const a = addrs[0], lib = u.protocol === "https:" ? https : http, MAX = 2_000_000;
  const r = await new Promise<Page & { location?: string }>((ok, no) => {
    const req = lib.get(u, { timeout: 15_000, headers: { "User-Agent": "Mozilla/5.0 (compatible; GrowthOS page check)", Accept: "text/html", "Accept-Encoding": "identity" }, lookup: ((_h: string, o: any, cb: any) => (o?.all ? cb(null, [a]) : cb(null, a.address, a.family))) as any }, (m) => {
      const chunks: Buffer[] = []; let n = 0, cut = false; const done = () => ok({ status: m.statusCode ?? 0, finalUrl: url, html: Buffer.concat(chunks).toString("utf8"), bytes: n, ms: Date.now() - t0, truncated: cut, location: m.headers.location });
      if ((m.statusCode ?? 0) >= 300 && (m.statusCode ?? 0) < 400) { done(); m.destroy(); return; }
      if (!/html/i.test(m.headers["content-type"] ?? "")) { m.destroy(); return no(new Error("This address does not return a web page")); }
      m.on("data", (b: Buffer) => { n += b.length; chunks.push(b); if (n > MAX) { cut = true; done(); m.destroy(); } }); m.on("end", done); m.on("error", (e) => (cut ? undefined : no(e)));
    });
    const kill = setTimeout(() => req.destroy(new Error("Timed out after 25 seconds")), 25_000); req.on("close", () => clearTimeout(kill)); req.on("timeout", () => req.destroy(new Error("Timed out after 15 seconds"))); req.on("error", no);
  });
  if (r.status >= 300 && r.status < 400 && r.location) { if (!hops) throw new Error("Too many redirects"); return { ...(await fetchPage(new URL(r.location, u).href, hops - 1)), ms: Date.now() - t0 }; }
  return r;
}

const FILE_MAX = 20_000_000;
/** Reads one file from a public https address, with the same address checks. Error texts never repeat the address, which may hold a key. */
export async function fetchFile(url: string, hops = 5): Promise<Buffer> {
  const bad = (m: string) => new AppError(m, 422); let u: URL; try { u = new URL(url); } catch { throw bad("That is not a valid web address."); }
  if (u.protocol !== "https:") throw bad("The address must start with https://"); if (u.username || u.password) throw bad("Leave the login out of the address. Use a link that opens without one.");
  if (process.env.FILE_FETCH_MOCK !== undefined && process.env.NODE_ENV === "test") return Buffer.from(process.env.FILE_FETCH_MOCK);
  const host = u.hostname.replace(/^\[|\]$/g, ""), addrs = isIP(host) ? [{ address: host, family: isIP(host) }] : await lookup(host, { all: true }).catch(() => { throw bad("The website address was not found."); });
  if (!addrs.length || addrs.some((a) => isPrivateIp(a.address))) throw bad("This address is not on the public internet.");
  const a = addrs[0], r = await new Promise<{ status: number; location?: string; type: string; body: Buffer }>((ok, no) => {
    const req = https.get(u, { timeout: 20_000, headers: { "User-Agent": "Mozilla/5.0 (compatible; GrowthOS file import)", "Accept-Encoding": "identity" }, lookup: ((_h: string, o: any, cb: any) => (o?.all ? cb(null, [a]) : cb(null, a.address, a.family))) as any }, (m) => {
      const chunks: Buffer[] = [], status = m.statusCode ?? 0, end = () => ok({ status, location: m.headers.location, type: m.headers["content-type"] ?? "", body: Buffer.concat(chunks) }); let n = 0;
      if (status !== 200) { end(); m.destroy(); return; }
      m.on("data", (b: Buffer) => { n += b.length; if (n > FILE_MAX) { no(bad("The file is over 20 MB.")); m.destroy(); } else chunks.push(b); }); m.on("end", end); m.on("error", no);
    });
    const kill = setTimeout(() => req.destroy(new Error("timeout")), 90_000); req.on("close", () => clearTimeout(kill)); req.on("timeout", () => req.destroy(new Error("timeout"))); req.on("error", no);
  }).catch((e) => { throw e instanceof AppError ? e : bad(/timeout/.test(e.message) ? "The website took too long to answer." : "The website could not be reached."); });
  if (r.status >= 300 && r.status < 400 && r.location) { if (!hops) throw bad("The address redirects too many times."); return fetchFile(new URL(r.location, u).href, hops - 1); }
  if (r.status !== 200) throw bad(`The website answered with HTTP ${r.status}${[401, 403].includes(r.status) ? ". The link has to open without signing in" : ""}.`);
  if (/html/i.test(r.type) || /^\s*<(!doctype|html)/i.test(r.body.subarray(0, 200).toString("utf8"))) throw bad("This address opens a web page, not a file. For Google Sheets use File → Share → Publish to web, choose the sheet and CSV, and paste that link.");
  if (!r.body.length) throw bad("The file is empty."); return r.body;
}
