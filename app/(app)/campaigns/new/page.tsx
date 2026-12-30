import { Builder } from "@/components/builder";
import { Note, PageHead } from "@/components/ui";
import { aiReady } from "@/lib/ai/client";
import { can } from "@/lib/auth";
import { builderData, duplicateSpec } from "@/lib/builder";
import { pageContext, type SP } from "@/lib/page";
export const metadata = { title: "New campaign" };
export default async function New({ searchParams }: { searchParams: SP }) {
  const { s, brand, sp, q } = await pageContext(searchParams); if (!can(s, "campaigns")) return <Note tone="warn">Your role can view campaigns but not create them.</Note>;
  const d = await q((x) => builderData(x, brand)), from = sp.from && /^[0-9a-f-]{36}$/i.test(sp.from) ? await q((x) => duplicateSpec(x, brand, sp.from!)) : null;
  return <><PageHead title={from ? "Duplicate campaign" : "New campaign"} sub="Build it here, check it, and publish after final approval. Nothing reaches an ad account before that." /><Builder initial={from ?? { offer: brand.offers.split("\n")[0]?.slice(0, 500) ?? "" }} brand={{ id: brand.id, currency: brand.currency, personas: brand.personas, website: brand.website, cap: brand.daily_budget_cap }} {...(d as any)} ai={aiReady()} canApprove={can(s, "approve")} isDemo={s.isDemo} canEdit /></>;
}
