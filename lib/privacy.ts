import { audit, withOrg, withSystem, type Row } from "./db";
import { sha256 } from "./crypto";
import { deleteConnection } from "./connection-data";

export const PRIVACY_TOPICS = ["customers/data_request", "customers/redact", "shop/redact"];
/** The three privacy messages Shopify requires every app to act on. Each is safe to receive twice. */
export async function handlePrivacy(topic: string, shop: string, webhookId: string, p: Row): Promise<void> {
  const list = await withSystem((q) => q("select * from integrations where platform='shopify' and method='oauth' and external_account_id=$1", [shop]));
  for (const i of list) await withOrg(i.org_id, async (q) => {
    const log = (action: string, detail: Row) => audit(q, { actor: "Shopify", action, type: "integration", id: i.id, detail });
    if (topic === "shop/redact") {
      // Sent 48 hours after removal. A connection that worked in the last day means the app was installed again.
      if (i.status === "connected" && i.last_success_at && Date.now() - new Date(i.last_success_at).getTime() < 864e5) return log("privacy.store_erasure_skipped", { shop, reason: "The store is connected again" });
      await deleteConnection(q, i); return log("privacy.store_erased", { shop });
    }
    const id = p.customer?.id == null ? null : String(p.customer.id); if (!id) return;
    const orders = await q("select o.name,o.date::text from orders o join customers c on c.id=o.customer_id where c.brand_id=$1 and c.external_id=$2 order by o.date", [i.brand_id, id]), redact = topic === "customers/redact";
    const r = await q.one("insert into privacy_requests(org_id,brand_id,external_id,topic,customer_hash,held,status,due_on,done_at) values($1,$2,$3,$4,$5,$6,$7,$8,$9) on conflict do nothing returning id", [i.org_id, i.brand_id, webhookId, topic, sha256(id), JSON.stringify(redact ? { orders: orders.length } : { customer: id, orders }), redact ? "done" : "open", redact ? null : new Date(Date.now() + 30 * 864e5), redact ? new Date() : null]);
    if (!r) return;
    if (redact) {
      // Order totals stay, because the business needs them; nothing links them to a person any more.
      await q("delete from customers where brand_id=$1 and external_id=$2", [i.brand_id, id]);
      await q("update raw_records set payload=payload||'{\"customer\":null}' where integration_id=$1 and kind='order' and payload->'customer'->>'id'=$2", [i.id, `gid://shopify/Customer/${id}`]);
      // An open request about the same person would otherwise keep the number.
      await q("update privacy_requests set held=held-'customer' where brand_id=$1 and customer_hash=$2", [i.brand_id, sha256(id)]);
    }
    await log(redact ? "privacy.customer_erased" : "privacy.data_requested", { orders: orders.length });
  });
}
