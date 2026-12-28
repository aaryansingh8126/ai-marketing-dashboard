import pg from "pg";
import { env } from "./env";

pg.types.setTypeParser(1082, (v) => v); // date -> 'YYYY-MM-DD'
pg.types.setTypeParser(1700, Number); // numeric
pg.types.setTypeParser(20, Number); // bigint

const g = globalThis as { __pool?: pg.Pool };
export const pool = () => (g.__pool ??= new pg.Pool({ connectionString: env().DATABASE_URL, max: 15 }));

export type Row = Record<string, any>;
export interface Q {
  (sql: string, params?: unknown[]): Promise<Row[]>;
  one(sql: string, params?: unknown[]): Promise<Row | undefined>;
  orgId: string;
}

async function run<T>(setting: string, value: string, fn: (q: Q) => Promise<T>): Promise<T> {
  const c = await pool().connect();
  try {
    await c.query("begin");
    await c.query("select set_config($1,$2,true)", [setting, value]);
    const q = (async (sql: string, params: unknown[] = []) => (await c.query(sql, params)).rows) as Q;
    q.one = async (sql, params = []) => (await c.query(sql, params)).rows[0];
    q.orgId = setting === "app.org_id" ? value : "";
    const out = await fn(q);
    await c.query("commit");
    return out;
  } catch (e) {
    await c.query("rollback").catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}
/** Tenant-scoped transaction. Row level security hides every other organization. */
export const withOrg = <T>(orgId: string, fn: (q: Q) => Promise<T>) => run("app.org_id", orgId, fn);
/** Cross-tenant access. Only for login, invitations, OAuth state lookup and worker scheduling. */
export const withSystem = <T>(fn: (q: Q) => Promise<T>) => run("app.system", "on", fn);

const ident = (s: string) => { if (!/^[a-z_0-9]+$/.test(s)) throw new Error("bad identifier " + s); return s; };
/** Bulk upsert. Rows are deduplicated on the conflict key (last wins), so a repeated page never duplicates data. */
export async function upsert(q: Q, table: string, conflict: string[], rows: Row[], returning?: string[]): Promise<Row[]> {
  if (!rows.length) return [];
  const map = new Map(rows.map((r) => [JSON.stringify(conflict.map((c) => r[c])), r]));
  const list = [...map.values()].map((r): Row => ({ org_id: q.orgId, ...r }));
  const cols = [...new Set(list.flatMap((r) => Object.keys(r)))].map(ident);
  const update = cols.filter((c) => !conflict.includes(c) && c !== "org_id");
  const out: Row[] = [];
  const size = Math.max(1, Math.floor(30000 / cols.length));
  for (let i = 0; i < list.length; i += size) {
    const params: unknown[] = [];
    const values = list.slice(i, i + size).map((r) => "(" + cols.map((c) => {
      const v = r[c];
      params.push(v === undefined ? null : v !== null && typeof v === "object" && !(v instanceof Date) && !(Array.isArray(v) && ["discount_codes", "approved_domains"].includes(c)) ? JSON.stringify(v) : v);
      return `$${params.length}`;
    }).join(",") + ")");
    const set = update.length ? "do update set " + update.map((c) => `${c}=excluded.${c}`).join(",") : "do nothing";
    out.push(...await q(`insert into ${ident(table)}(${cols.join(",")}) values ${values.join(",")} on conflict (${conflict.map(ident).join(",")}) ${set} ${returning ? "returning " + returning.map(ident).join(",") : ""}`, params));
  }
  return out;
}

export async function audit(q: Q, a: { userId?: string | null; actor: string; action: string; type?: string; id?: string; detail?: unknown }) {
  await q("insert into audit_logs(org_id,user_id,actor,action,entity_type,entity_id,detail) values($1,$2,$3,$4,$5,$6,$7)",
    [q.orgId, a.userId ?? null, a.actor, a.action, a.type ?? null, a.id ?? null, JSON.stringify(a.detail ?? {})]);
}
