import { audit, withOrg, withSystem, type Row } from "./db";
import { encrypt, sha256, token } from "./crypto";
import type { Session } from "./auth";
import { env } from "./env";
import { AppError } from "./errors";
import { assertLimit } from "./plans";
import { enqueueSync } from "./jobs";
import { metaAccounts, metaAuthUrl, metaExchange } from "./connectors/meta";
import { ga4Accounts, googleAccounts, googleAuthUrl, googleExchange, searchConsoleSites } from "./connectors/google";
import { shopDomain, shopifyAuthUrl, shopifyExchange, shopInfo, verifyShopifyHmac } from "./connectors/shopify";
import type { Account, Creds } from "./connectors/types";

const redirectUri = (p: string) => `${env().APP_URL}/api/oauth/${p}/callback`;
export async function startOAuth(s: Session, platform: string, brandId: string, shopIn?: string | null) {
  if (s.isDemo) throw new AppError("Demo workspace: create your own organization to connect accounts.");
  const state = token(), shop = platform === "shopify" ? shopDomain(shopIn ?? "") : null, uri = redirectUri(platform);
  const url = platform === "meta" ? metaAuthUrl(state, uri) : platform === "google" || platform === "ga4" || platform === "search_console" ? googleAuthUrl(platform, state, uri) : platform === "shopify" ? shopifyAuthUrl(shop!, state, uri) : null;
  if (!url) throw new AppError("Unknown platform", 404);
  await withOrg(s.orgId, async (q) => { if (!(await q.one("select 1 from brands where id=$1", [brandId]))) throw new AppError("Brand not found", 404); await q("insert into oauth_states(state_hash,org_id,brand_id,user_id,platform,shop,expires_at) values($1,$2,$3,$4,$5,$6,now()+interval '15 minutes')", [sha256(state), s.orgId, brandId, s.userId, platform, shop]); });
  return url;
}
export async function finishOAuth(s: Session, platform: string, p: URLSearchParams) {
  if (p.get("error")) throw new AppError(`Connection was cancelled: ${p.get("error_description") ?? p.get("error")}`);
  // One-time state, tied to the same signed-in user.
  const st = await withSystem((q) => q.one("delete from oauth_states where state_hash=$1 and expires_at>now() returning *", [sha256(p.get("state") ?? "")]));
  if (!st || st.user_id !== s.userId || st.org_id !== s.orgId || st.platform !== platform) throw new AppError("This connection attempt has expired. Start again.");
  if (platform === "shopify" && (!verifyShopifyHmac(p) || p.get("shop") !== st.shop)) throw new AppError("Shopify's signature did not match. Start again.");
  const code = p.get("code"); if (!code) throw new AppError("The platform did not return a code.");
  let creds: Creds, accounts: Account[];
  if (platform === "shopify") { creds = await shopifyExchange(st.shop, code); const i = await shopInfo(st.shop, creds); accounts = [{ id: st.shop, name: i.name, currency: i.currencyCode, timezone: i.ianaTimezone }]; }
  else if (platform === "meta") { creds = await metaExchange(code, redirectUri(platform)); accounts = await metaAccounts(creds.accessToken); }
  else { creds = await googleExchange(code, redirectUri(platform)); accounts = await (platform === "ga4" ? ga4Accounts : platform === "search_console" ? searchConsoleSites : googleAccounts)(creds.accessToken); }
  if (!accounts.length) throw new AppError("This login has no accounts to connect.");
  const sync = await withOrg(s.orgId, async (q) => {
    // Reconnecting refreshes existing connections that this login can still access.
    const ids = accounts.map((a) => a.id), old = await q("select * from integrations where brand_id=$1 and platform=$2 and method='oauth' and external_account_id=any($3)", [st.brand_id, platform, ids]), exp = creds.expiresAt ? new Date(creds.expiresAt) : null, again: string[] = [];
    for (const i of old) { await q("update integrations set credentials_enc=$2,token_expires_at=$3,status='connected',last_error=null where id=$1", [i.id, encrypt(creds), exp]); again.push(i.id); }
    if (old.length) { await audit(q, { userId: s.userId, actor: s.email, action: "integration.reconnected", type: "integration", id: old[0].id, detail: { platform } }); if (platform === "shopify" || accounts.length === old.length) return again; }
    await assertLimit(q, "integrations");
    if (platform === "shopify" && (await q.one("select 1 from orders where brand_id=$1 and external_id like 'csv-%' limit 1", [st.brand_id]))) throw new AppError("Imported CSV orders exist for this brand. Delete them under Data sources first, so sales are not counted twice.");
    const one = platform === "shopify" ? accounts[0] : null;
    await q("delete from integrations where brand_id=$1 and platform=$2 and status='select_account'", [st.brand_id, platform]);
    const n = (await q.one("insert into integrations(org_id,brand_id,platform,status,external_account_id,account_name,credentials_enc,token_expires_at,config) values($1,$2,$3,$4,$5,$6,$7,$8,$9) returning id", [s.orgId, st.brand_id, platform, one ? "connected" : "select_account", one?.id ?? null, one?.name ?? null, encrypt(creds), exp, JSON.stringify(one ? { account: one } : { accounts })]))!;
    await audit(q, { userId: s.userId, actor: s.email, action: "integration.authorized", type: "integration", id: n.id, detail: { platform } }); return one ? [n.id as string] : again;
  });
  for (const id of sync) await enqueueSync(s.orgId, id, "connect");
}
export type { Row };
