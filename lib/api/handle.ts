import { ZodError } from "zod";
import { withOrg } from "../db";
import { getSession } from "../auth";
import { can } from "../auth";
import { AppError } from "../errors";
import { env } from "../env";
import { redis } from "../jobs";
import { PlatformError } from "../connectors/http";
import { PERMISSIONS, ROLES } from "../roles";
import { ROUTES, type C } from "./routes";

const json = (v: unknown, status = 200, h = {}) => Response.json(v, { status, headers: { "Cache-Control": "no-store", ...h } });
async function limited(key: string, [max, secs]: [number, number]) {
  const k = `rl:${key}`, r = await redis().multi().incr(k).expire(k, secs, "NX").exec(); return Number(r?.[0]?.[1]) > max;
}
/** A rewritten Origin proves nothing alone, so the browser itself must also say the request came from this site. */
function sameOrigin(req: Request) {
  const o = req.headers.get("origin"); if (!o) return false;
  return o === new URL(env().APP_URL).origin || (!!env().PROXY_ORIGINS?.split(",").includes(o) && req.headers.get("sec-fetch-site") === "same-origin");
}

/** Reads a file body, and stops as soon as it is too long instead of after it has filled the memory. */
async function readCapped(req: Request, max: number) {
  const big = () => new AppError(`The file is over ${Math.round(max / 1e6)} MB.`, 413); if (Number(req.headers.get("content-length")) > max) throw big();
  const parts: Uint8Array[] = []; let n = 0; if (req.body) for await (const c of req.body as unknown as AsyncIterable<Uint8Array>) { if ((n += c.length) > max) throw big(); parts.push(c); }
  if (!n) throw new AppError("No file was sent."); return Buffer.concat(parts, n);
}

export async function handle(req: Request, path: string[]): Promise<Response> {
  let params: Record<string, string> = {};
  const route = ROUTES.find((r) => { const p = r.p.split("/"); if (r.m !== req.method || p.length !== path.length) return false; const o: Record<string, string> = {}; const ok = p.every((x, i) => (x[0] === ":" ? ((o[x.slice(1)] = path[i]), true) : x === path[i])); if (ok) params = o; return ok; });
  try {
    if (!route) throw new AppError("Not found", 404);
    // Cookie auth: reject cross-site writes in addition to SameSite=Lax.
    if (req.method !== "GET") { if (!sameOrigin(req)) throw new AppError("Request blocked: wrong origin", 403); }
    for (const [k, v] of Object.entries(params)) if ((k === "id" || k === "creativeId") && !/^[0-9a-f-]{36}$/i.test(v)) throw new AppError("Not found", 404);
    const s = await getSession(), ip = req.headers.get("x-forwarded-for")?.split(",").pop()?.trim() ?? "local";
    if (route.role !== "public") { if (!s) throw new AppError("Sign in to continue.", 401); if (!can(s, route.role)) throw new AppError(`Your role (${ROLES[s!.role].label}) does not allow this. It needs the "${PERMISSIONS[route.role]}" permission.`, 403); }
    let body: any; if (route.raw) body = await readCapped(req, route.raw); else if (req.method !== "GET" && req.method !== "DELETE") { const text = await req.text(); if (text.length > 21_000_000) throw new AppError("The file is over 20 MB.", 413); try { body = text ? JSON.parse(text) : {}; } catch { throw new AppError("Invalid JSON"); } if (route.body) body = route.body.parse(body); }
    // Sign-in attempts are also limited per email, so changing IP address does not help. The address limit is five times higher, because an office shares one.
    if (route.limit) for (const [k, max] of (route.role === "public" ? [[ip, route.limit[0] * 5], ...(body?.email ? [[body.email, route.limit[0]]] : [])] : [[s!.orgId, route.limit[0]]]) as [string, number][]) if (await limited(`${route.p}:${k}`, [max, route.limit[1]])) return json({ error: "Too many requests. Try again later." }, 429, { "Retry-After": String(route.limit[1]) });
    const c: C = { s: s!, body, params, query: new URL(req.url).searchParams, ip, range: req.headers.get("range"), actor: s ? { userId: s.userId, name: s.email, role: s.role, isDemo: s.isDemo } : (null as any), q: (fn) => withOrg(s!.orgId, fn) };
    const out = await route.h(c); if (route.p === "auth/login" && !(out as { twoFactor?: boolean })?.twoFactor) await redis().del(`rl:auth/login:${body.email}`); return out instanceof Response ? out : json(out ?? { ok: true });
  } catch (e) {
    if (e instanceof ZodError) return json({ error: e.issues.map((i) => `${i.path.join(".") ? i.path.join(".") + ": " : ""}${i.message}`).join("; ") }, 422);
    if (e instanceof AppError) return json({ error: e.message, detail: e.detail }, e.status);
    if (e instanceof PlatformError) return json({ error: e.message }, 502);
    const id = crypto.randomUUID().slice(0, 8); console.error(JSON.stringify({ level: "error", id, path: route?.p, error: (e as Error).stack })); return json({ error: `Something went wrong (reference ${id}).` }, 500);
  }
}
