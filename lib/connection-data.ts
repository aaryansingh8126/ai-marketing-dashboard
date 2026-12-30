import type { Q, Row } from "./db";
/** Deletes everything one connection imported, then the connection. Data from other sources is left alone. */
export async function deleteConnection(q: Q, i: Row) {
  if (["meta", "google", "blinkit"].includes(i.platform)) {
    await q("delete from ad_accounts where brand_id=$1 and platform=$2 and external_id=$3", [i.brand_id, i.platform, i.external_account_id]);
    await q("delete from creatives c where brand_id=$1 and platform=$2 and not exists(select 1 from ads a where a.creative_id=c.id)", [i.brand_id, i.platform]);
    if (i.platform === "blinkit") await q("delete from marketplace_sales where brand_id=$1 and channel='blinkit'", [i.brand_id]);
  } else if (i.platform === "ga4") { for (const t of ["sessions", "item_performance"]) await q(`delete from ${t} where brand_id=$1`, [i.brand_id]); await q("delete from funnel_events where brand_id=$1 and source='ga4'", [i.brand_id]); }
  else if (i.platform === "search_console") await q("delete from search_performance where brand_id=$1", [i.brand_id]);
  else if (i.platform === "shopify") for (const t of ["orders", "customers", "abandoned_checkouts", "product_catalog", "stores"]) await q(`delete from ${t} where brand_id=$1`, [i.brand_id]);
  else throw new Error("No deletion rule for " + i.platform);
  await q("delete from integrations where id=$1", [i.id]);
}
