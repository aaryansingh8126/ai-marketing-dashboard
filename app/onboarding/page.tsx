import { redirect } from "next/navigation";
import { NewBrand } from "@/components/auth-forms";
import { Note } from "@/components/ui";
import Auth from "../(auth)/layout";
import { TEMPLATES } from "@/lib/brand-templates";
import { can, getSession } from "@/lib/auth";
import { withOrg } from "@/lib/db";
export const metadata = { title: "Add a brand" }; export const dynamic = "force-dynamic";
export default async function Page({ searchParams }: { searchParams: Promise<{ new?: string }> }) { const s = await getSession(); if (!s) redirect("/login"); const has = await withOrg(s.orgId, (q) => q.one("select 1 from brands limit 1")); if (has && !(await searchParams).new) redirect("/overview"); return <Auth>{can(s, "manage") ? <NewBrand first={!has} templates={TEMPLATES.map(({ key, name, note, website }) => ({ key, name, note, website }))} /> : <Note tone="warn">Your role cannot add a brand. Ask a Marketing Director or the owner.</Note>}</Auth>; }
