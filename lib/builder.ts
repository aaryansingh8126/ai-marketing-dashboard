import type { Q, Row } from "./db";
import { adRows } from "./metrics/queries";
import { utm } from "./campaigns/spec";
/** Data the campaign builder needs. */
export async function builderData(q: Q, brand: Row) {
  return { products: await q("select p.id,p.title,p.url,p.image_url image,(select min(price) from product_variants v where v.product_id=p.id) price from product_catalog p where brand_id=$1 and coalesce(status,'ACTIVE')='ACTIVE' order by title limit 500", [brand.id]),
    accounts: await q("select id,platform,account_name name from integrations where brand_id=$1 and platform in ('meta','google') and method='oauth' and status='connected'", [brand.id]) };
}
const OBJ: [RegExp, string][] = [[/AWARE|REACH/, "Awareness"], [/TRAFFIC|LINK/, "Traffic"], [/ENGAGE|VIDEO/, "Engagement"], [/LEAD/, "Leads"]];
/** "Duplicate" makes an editable draft with the same ads. Targeting must be chosen again, because platforms return it in a different shape. */
export async function duplicateSpec(q: Q, brand: Row, id: string): Promise<Row | null> {
  const c = await q.one("select c.*,a.integration_id from campaigns c join ad_accounts a on a.id=c.ad_account_id where c.id=$1 and c.brand_id=$2", [id, brand.id]); if (!c) return null;
  const t = new Date().toISOString().slice(0, 10), name = `${c.name} copy`.slice(0, 200), ads = (await adRows(q, brand.id, { since: t, until: t }, id)).filter((a) => a.primary_text || a.headline || a.description).slice(0, 60), seen = new Map<string, number>();
  return { platform: c.platform, name, objective: OBJ.find(([r]) => r.test(String(c.objective).toUpperCase()))?.[1] ?? "Sales", funnel: c.funnel_stage ?? "TOFU", dailyBudget: c.daily_budget ?? null, integrationId: c.integration_id, url: ads.find((a) => a.destination_url)?.destination_url?.split("?")[0] ?? "", persona: ads.find((a) => a.persona)?.persona ?? "", offer: ads.find((a) => a.offer)?.offer ?? "",
    ads: ads.map((a) => { const n = (seen.get(a.name) ?? 0) + 1; seen.set(a.name, n); const nm = (n > 1 ? `${a.name} ${n}` : a.name).slice(0, 200); return { name: nm, angle: a.angle ?? "", hook: a.hook ?? "", primaryText: a.primary_text ?? "", headline: a.headline ?? "", description: (a.description ?? "").slice(0, 255), cta: "SHOP_NOW", url: a.destination_url?.split("?")[0] ?? "", utm: utm(c.platform, name, nm), imageUrl: "", videoId: "", headlines: c.platform === "google" ? String(a.headline ?? "").split(" | ").filter(Boolean).map((x) => x.slice(0, 100)).slice(0, 15) : [], descriptions: c.platform === "google" ? String(a.description ?? "").split(" | ").filter(Boolean).map((x) => x.slice(0, 200)).slice(0, 4) : [], visualBrief: "" }; }) };
}
