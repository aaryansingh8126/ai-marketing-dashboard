import { Invite } from "@/components/auth-forms";
export const metadata = { title: "Join your team" };
export default async function Page({ searchParams }: { searchParams: Promise<{ token?: string }> }) { return <Invite token={String((await searchParams).token ?? "")} />; }
