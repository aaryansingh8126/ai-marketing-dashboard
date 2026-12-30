import { RecordButton } from "@/components/records";
import { Badge, Card, Empty, Facts, Note, PageHead, type Tone } from "@/components/ui";
import { can } from "@/lib/auth";
import { evaluateOffer } from "@/lib/engines/offers";
import { day, fmt } from "@/lib/format";
import { OFFER_TYPES } from "@/lib/resources";
import { pageContext, type SP } from "@/lib/page";
export const metadata = { title: "Offers" };
const V: Record<string, Tone> = { Profitable: "good", Thin: "warn", "Loses money": "bad", Incomplete: "none" };
export default async function Offers({ searchParams }: { searchParams: SP }) {
  const { s, brand, q } = await pageContext(searchParams), cur = brand.currency, rows = await q((x) => x("select * from offers where brand_id=$1 and deleted_at is null order by array_position(array['live','approved','idea','ended','rejected'],status), created_at desc", [brand.id])), edit = can(s, "create");
  const list = rows.map((o) => ({ o, e: evaluateOffer(o) })).sort((a, b) => (b.e.afterAds ?? b.e.contribution ?? -1e9) - (a.e.afterAds ?? a.e.contribution ?? -1e9));
  return <><PageHead title="Offers" sub="Compare promotions by what each order leaves after costs, not by how attractive they sound. Best first.">{edit && <RecordButton k="offers" brandId={brand.id} kind="primary" />}</PageHead>
    {list.length ? <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{list.map(({ o, e }) => <Card key={o.id} title={o.name} sub={`${OFFER_TYPES.find((t) => t[0] === o.type)?.[1]} · ${o.status}${o.ends_on ? ` · until ${day(o.ends_on)}` : ""}`} action={<span className="flex items-center gap-1"><Badge tone={V[e.verdict]}>{e.verdict}</Badge>{edit && <RecordButton k="offers" brandId={brand.id} row={o} kind="ghost" />}</span>}>
      {e.missing.length ? <p className="text-sub">{e.note}</p> : <><Facts rows={[["Customer pays", fmt(e.revenue, "money", cur)], ["Value given away", fmt(e.giveaway, "money", cur)], ["Left after costs", fmt(e.contribution, "money", cur)], ["Left after ads too", o.expected_cpa == null ? "Add ad cost per order" : fmt(e.afterAds, "money", cur)], ["Without the offer", fmt(e.baseContribution, "money", cur)]]} /><p className="mt-2 text-[13px]">{e.note}</p></>}{o.terms && <p className="mt-2 text-xs text-sub">{o.terms}</p>}</Card>)}</div> : <Card><Empty title="No offers yet">Add an offer with its price and costs. You see what each order leaves, and how many more orders you need to earn the same as today.</Empty></Card>}
    <div className="mt-4"><Note tone="none">&quot;Without the offer&quot; is one unit at full price with the same delivery cost. The app does not predict how many more people will buy.</Note></div>
  </>;
}
