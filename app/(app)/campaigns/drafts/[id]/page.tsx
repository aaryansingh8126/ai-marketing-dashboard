import { notFound } from "next/navigation";
import { Builder } from "@/components/builder";
import { Badge, DRAFT, PageHead } from "@/components/ui";
import { aiReady } from "@/lib/ai/client";
import { can } from "@/lib/auth";
import { builderData } from "@/lib/builder";
import { time } from "@/lib/format";
import { pageContext, type SP } from "@/lib/page";
export const metadata = { title: "Campaign draft" };
export default async function Draft({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SP }) {
  const id = (await params).id, { s, brand, q } = await pageContext(searchParams); if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const p = await q((x) => x.one("select p.*,u.name author from campaign_proposals p left join users u on u.id=p.created_by where p.id=$1 and p.brand_id=$2", [id, brand.id])); if (!p) notFound(); const d = await q((x) => builderData(x, brand));
  return <><PageHead title={p.name} sub={<><Badge tone={DRAFT[p.status][0]}>{DRAFT[p.status][1]}</Badge> By {p.author ?? "a former member"}, updated {time(p.updated_at, brand.timezone)}</>} /><Builder key={p.status + p.updated_at.toISOString()} draft={{ id, status: p.status, validation: p.validation, error: p.error, result: p.publish_state?.result ?? null, inFlight: !!p.publish_state?.inFlight, started: Object.keys(p.publish_state ?? {}).length > 0 }} initial={p.spec} brand={{ id: brand.id, currency: brand.currency, personas: brand.personas, website: brand.website, cap: brand.daily_budget_cap }} {...(d as any)} ai={aiReady()} canApprove={can(s, "approve")} isDemo={s.isDemo} canEdit={can(s, "campaigns")} /></>;
}
