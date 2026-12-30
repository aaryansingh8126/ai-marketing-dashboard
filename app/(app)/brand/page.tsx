import { BrandMemoryForm } from "@/components/studio";
import { Note, PageHead } from "@/components/ui";
import { can } from "@/lib/auth";
import { completeness } from "@/lib/brand-memory";
import { pageContext, type SP } from "@/lib/page";
export const metadata = { title: "Brand memory" };
export default async function Brand({ searchParams }: { searchParams: SP }) {
  const { s, brand, q } = await pageContext(searchParams), p = await q((x) => x.one("select story,positioning,audience,voice,usps,angles,palette,typography,pricing_notes,margin_notes,goals,prohibited_claims,compliance_notes,creative_rules,approved_copy,business_type from brand_profiles where brand_id=$1", [brand.id])), c = completeness(p);
  return <><PageHead title="Brand memory" sub={`What the AI and your team know about ${brand.name}. It belongs to this brand only and is never shared with another brand.`} />
    <div className="mb-6"><Note tone={c.missing.length ? "none" : "good"}>{c.missing.length ? `${Math.round(c.share * 100)}% filled in. Still empty: ${c.missing.join(", ")}.` : "Everything is filled in."}</Note></div>
    <BrandMemoryForm key={brand.id} brandId={brand.id} value={{ ...p, business_type: p?.business_type ?? "ecommerce" }} canEdit={can(s, "create")} canClaims={can(s, "manage")} /></>;
}
