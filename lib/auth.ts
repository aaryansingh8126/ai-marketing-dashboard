import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { withOrg, withSystem, type Row } from "./db";
import { sha256, token } from "./crypto";
import { env } from "./env";

import { allows, type Permission, type Role } from "./roles";
export { type Permission, type Role };
export interface Session { userId: string; email: string; userName: string; orgId: string; orgName: string; isDemo: boolean; role: Role; superAdmin: boolean }
const COOKIE = "amcc_session";
const DAYS = 14;

export async function createSession(userId: string, orgId: string) {
  const t = token();
  await withSystem((q) => q(`insert into auth_sessions(token_hash,user_id,org_id,expires_at) values($1,$2,$3,now()+interval '${DAYS} days')`, [sha256(t), userId, orgId]));
  (await cookies()).set(COOKIE, t, { httpOnly: true, sameSite: "lax", secure: env().APP_URL.startsWith("https"), path: "/", maxAge: DAYS * 86400 });
}
export async function destroySession() {
  const jar = await cookies();
  const t = jar.get(COOKIE)?.value;
  if (t) await withSystem((q) => q("delete from auth_sessions where token_hash=$1", [sha256(t)]));
  jar.delete(COOKIE);
}
/** After a password or two-factor change: every other device has to sign in again. */
export async function endOtherSessions(userId: string) { const t = (await cookies()).get(COOKIE)?.value ?? ""; await withSystem((q) => q("delete from auth_sessions where user_id=$1 and token_hash<>$2", [userId, sha256(t)])); }
export async function getSession(): Promise<Session | null> {
  const t = (await cookies()).get(COOKIE)?.value;
  if (!t) return null;
  const r = await withSystem((q) => q.one(`select u.id,u.email,u.name,u.is_super_admin,s.org_id,o.name org_name,o.is_demo,m.role from auth_sessions s
    join users u on u.id=s.user_id join organizations o on o.id=s.org_id join memberships m on m.org_id=s.org_id and m.user_id=s.user_id
    where s.token_hash=$1 and s.expires_at>now()`, [sha256(t)]));
  return r ? { userId: r.id, email: r.email, userName: r.name, orgId: r.org_id, orgName: r.org_name, isDemo: r.is_demo, role: r.role, superAdmin: r.is_super_admin } : null;
}
export const can = (s: { role: Role }, p: Permission) => allows(s.role, p);

/** For pages: session + selected brand, or redirect. */
export async function requireBrand(): Promise<{ s: Session; brand: Row; brands: Row[] }> {
  const s = await getSession();
  if (!s) redirect("/login");
  const brands = await withOrg(s.orgId, (q) => q("select * from brands order by created_at"));
  if (!brands.length) redirect("/onboarding");
  const id = (await cookies()).get("amcc_brand")?.value;
  return { s, brands, brand: brands.find((b) => b.id === id) ?? brands[0] };
}
