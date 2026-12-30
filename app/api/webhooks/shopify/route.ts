import { createHmac, timingSafeEqual } from "node:crypto";
import { withSystem } from "@/lib/db";
import { env } from "@/lib/env";
import { enqueueSync } from "@/lib/jobs";
import { handlePrivacy, PRIVACY_TOPICS } from "@/lib/privacy";
export const dynamic = "force-dynamic";
/** Shopify tells us that something changed; the data itself is then read through the normal sync, so one code path stores orders. */
export async function POST(req: Request) {
  const secret = env().SHOPIFY_API_SECRET, body = Buffer.from(await req.arrayBuffer()), sent = Buffer.from(req.headers.get("x-shopify-hmac-sha256") ?? "", "base64"); if (!secret) return new Response("Not set up", { status: 503 });
  const want = createHmac("sha256", secret).update(body).digest(); if (sent.length !== want.length || !timingSafeEqual(sent, want)) return new Response("Bad signature", { status: 401 });
  const shop = req.headers.get("x-shopify-shop-domain") ?? "", id = req.headers.get("x-shopify-webhook-id") ?? "", topic = req.headers.get("x-shopify-topic") ?? ""; if (!shop || !id) return new Response("Missing headers", { status: 400 });
  if (PRIVACY_TOPICS.includes(topic)) { let p; try { p = JSON.parse(body.toString("utf8")); } catch { return new Response("Bad body", { status: 400 }); } await handlePrivacy(topic, shop, id, p); return new Response("ok"); }
  const list = await withSystem(async (q) => { const l = await q("select id,org_id from integrations where platform='shopify' and method='oauth' and external_account_id=$1 and status in ('connected','error')", [shop]), out = [];
    for (const i of l) if (topic === "app/uninstalled") await q("update integrations set status='reauth_required',credentials_enc=null,last_error='The app was removed from Shopify. Connect again.' where id=$1", [i.id]);
      else if ((await q("insert into webhook_deliveries(external_id,org_id,integration_id,topic) values($1,$2,$3,$4) on conflict do nothing returning 1", [`${i.id}:${id}`, i.org_id, i.id, topic])).length) out.push(i); return out; });
  // Repeated events for one store collapse into one queued sync.
  for (const i of list) await enqueueSync(i.org_id, i.id, "webhook"); return new Response("ok");
}
