import { requireBrand } from "./auth";
import { withOrg, type Q } from "./db";
import { resolveRange } from "./metrics/range";
export type SP = Promise<Record<string, string | string[] | undefined>>;
/** Everything a signed-in page needs: session, brand, date range and a tenant-scoped query runner. */
export async function pageContext(searchParams: SP) {
  const raw = await searchParams, sp = Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v])) as Record<string, string | undefined>;
  const { s, brand, brands } = await requireBrand(), range = resolveRange({ range: sp.range, from: sp.from, to: sp.to }, brand.timezone);
  const qs = range.key === "30d" ? "" : range.key === "custom" ? `range=custom&from=${range.since}&to=${range.until}` : `range=${range.key}`;
  return { s, brand, brands, range, sp, qs, /** keeps the date range when linking to another page */ to: (path: string, extra?: Record<string, string>) => { const p = new URLSearchParams(qs); for (const [k, v] of Object.entries(extra ?? {})) p.set(k, v); const t = p.toString(); return t ? `${path}?${t}` : path; }, q: <T,>(fn: (q: Q) => Promise<T>) => withOrg(s.orgId, fn) };
}
