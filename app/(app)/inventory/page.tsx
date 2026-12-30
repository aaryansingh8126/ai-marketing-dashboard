import { AddTask } from "@/components/actions";
import { Badge, Card, Empty, PageHead, Table } from "@/components/ui";
import { can } from "@/lib/auth";
import { inventory, type StockRow } from "@/lib/engines/store";
import { day, fmt } from "@/lib/format";
import { pageContext, type SP } from "@/lib/page";
export const metadata = { title: "Stock" };
export default async function Stock({ searchParams }: { searchParams: SP }) {
  const { s, brand, range: r, q } = await pageContext(searchParams), cur = brand.currency, rows = await q((x) => inventory(x, brand.id, r.until)), flagged = rows.filter((x) => x.flag);
  return <><PageHead title="Stock" sub={`Stock against sales speed and ad spend, up to ${day(r.until)}. Sales speed uses 14 days, ad spend uses 7.`} />
    {!rows.length ? <Card><Empty title="No products" href="/integrations" cta="Connect Shopify">Stock levels come from Shopify.</Empty></Card> : <>
      {flagged.length > 0 && <Card title="Act on these" className="mb-4" flush><ul className="divide-y border-t">{flagged.map((x) => <li key={x.id} className="flex flex-wrap items-start justify-between gap-3 px-4 py-3"><div className="min-w-0"><p className="font-medium">{x.title}: {x.flag!.text}</p><p className="text-[13px] text-sub">{x.flag!.act}</p></div>{can(s, "work") && <AddTask brandId={brand.id} task={{ title: `${x.title}: ${x.flag!.act}`.slice(0, 480), priority: x.flag!.tone === "bad" ? "high" : "medium", source: "Stock", evidence: x.flag!.text, evidence_url: "/inventory" }} />}</li>)}</ul></Card>}
      <Card title="All products" flush><Table<StockRow> rows={rows} cur={cur} cols={[{ label: "Product", wide: true, render: (x) => <span className="font-medium">{x.title}</span> }, { label: "In stock", type: "number", render: (x) => fmt(x.stock) }, { label: "Sold a day", type: "number", render: (x) => x.perDay.toFixed(1) }, { label: "Days left", type: "number", render: (x) => (x.cover == null ? "Not available" : x.cover > 365 ? "Over a year" : Math.round(x.cover)) }, { label: "Ads, 7 days", key: "adSpend", type: "money" }, { label: "Margin", key: "margin", type: "pct" }, { label: "Refunded", key: "refundRate", type: "pct" }, { label: "Status", render: (x) => (x.flag ? <Badge tone={x.flag.tone}>{x.flag.tone === "warn" ? "Watch" : "Act now"}</Badge> : <span className="text-sub">OK</span>) }]} /></Card>
      <p className="mt-2 max-w-[80ch] text-xs text-sub">Ad spend is linked to a product by the ad&apos;s landing page. Ads that open a collection or the home page are not counted here.</p></>}
  </>;
}
