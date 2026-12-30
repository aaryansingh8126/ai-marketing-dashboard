import { redirect } from "next/navigation";
import { Login } from "@/components/auth-forms";
import { getSession } from "@/lib/auth";
import { withSystem } from "@/lib/db";
export const metadata = { title: "Sign in" }; export const dynamic = "force-dynamic";
export default async function Page({ searchParams }: { searchParams: Promise<{ reset?: string }> }) { if (await getSession()) redirect("/overview"); return <Login reset={(await searchParams).reset === "1"} demo={!!(await withSystem((q) => q.one("select 1 from users where email='demo@example.com'")))} />; }
