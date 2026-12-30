import { Suspense } from "react";
import { Shell } from "@/components/shell";
import { requireBrand } from "@/lib/auth";
import { withOrg } from "@/lib/db";
import { ROLES, type Role } from "@/lib/roles";
export const dynamic = "force-dynamic";
export default async function Layout({ children }: { children: React.ReactNode }) {
  const { s, brand, brands } = await requireBrand();
  const n = (await withOrg(s.orgId, (q) => q.one(`select (select count(*) from alerts where brand_id=$1 and status='open') alerts, (select count(*) from optimization_actions where brand_id=$1 and status='pending')+(select count(*) from campaign_proposals where brand_id=$1 and status='pending_approval') approvals`, [brand.id])))!;
  return <Suspense><Shell brands={brands.map((b) => ({ id: b.id, name: b.name }))} brandId={brand.id} user={{ name: s.userName, org: s.orgName, role: ROLES[s.role as Role].label }} alerts={n.alerts} approvals={n.approvals} isDemo={s.isDemo}>{children}</Shell></Suspense>;
}
