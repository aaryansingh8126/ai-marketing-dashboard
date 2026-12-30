import { Reset } from "@/components/auth-forms";
export const metadata = { title: "New password", referrer: "no-referrer" as const };
export default async function Page({ searchParams }: { searchParams: Promise<{ token?: string }> }) { return <Reset token={String((await searchParams).token ?? "")} />; }
