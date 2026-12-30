import http from "node:http";
import type { AddressInfo } from "node:net";

/** Minimal local stand-ins for the platform APIs. They record every write so tests can assert on exactly what would be sent. */
export async function startMock() {
  const log: { method: string; path: string; body: any }[] = [], state = { rateLimitOnce: false, metaAuthFail: false, failAdAt: 0, hangCampaign: false, googleReject: false, ads: 0, id: 1000, chat: 0, reply: null as unknown, topics: ["ORDERS_CREATE"] as string[], video: "ready" };
  const server = http.createServer(async (req, res) => {
    let raw = ""; for await (const c of req) raw += c;
    const u = new URL(req.url!, "http://x"), p = u.pathname, body = raw ? (req.headers["content-type"]?.includes("urlencoded") ? Object.fromEntries(new URLSearchParams(raw)) : req.headers["content-type"]?.includes("multipart") ? { multipart: raw.length } : JSON.parse(raw)) : null;
    const send = (v: unknown, status = 200, h = {}) => { res.writeHead(status, { "Content-Type": "application/json", ...h }); res.end(JSON.stringify(v)); };
    if (req.method === "POST") log.push({ method: "POST", path: p, body });
    if (p.startsWith("/meta/")) {
      if (state.metaAuthFail) return send({ error: { code: 190, message: "Error validating access token" } }, 400);
      if (state.rateLimitOnce) { state.rateLimitOnce = false; return send({ error: { code: 17, message: "User request limit reached" } }, 400); }
      const e = p.split("/").pop()!;
      if (e === "access_token") return send({ access_token: "meta-long", expires_in: 5184000 });
      if (e === "adaccounts") return send({ data: [{ id: "act_1", account_id: "1", name: "Main", currency: "INR", timezone_name: "Asia/Kolkata" }, { id: "act_2", account_id: "2", name: "Dollar", currency: "USD", timezone_name: "UTC" }] });
      if (req.method === "GET") {
        if (e === "campaigns") return u.searchParams.get("after") ? send({ data: [{ id: "c2", name: "Second", objective: "OUTCOME_SALES", effective_status: "PAUSED" }] }) : send({ data: [{ id: "c1", name: "First", objective: "OUTCOME_SALES", effective_status: "ACTIVE", daily_budget: "100000" }], paging: { cursors: { after: "x" }, next: "https://evil.invalid/steal" } });
        if (e === "adsets") return send({ data: [{ id: "s1", campaign_id: "c1", name: "Set", effective_status: "ACTIVE", optimization_goal: "OFFSITE_CONVERSIONS" }] });
        if (e === "ads") return send({ data: [{ id: "a1", adset_id: "s1", campaign_id: "c1", name: "Ad", effective_status: "ACTIVE", creative: { id: "cr1", body: "Text", title: "Head", object_story_spec: { link_data: { link: "https://brand.in/p" } } } }] });
        if (e === "insights") {
          const lvl = u.searchParams.get("level"), day = JSON.parse(u.searchParams.get("time_range")!).until;
          if (u.searchParams.get("breakdowns")) return send({ data: [] }); if (!u.searchParams.get("time_increment")) return send({ data: [{ campaign_id: "c1", adset_id: "s1", reach: "500", impressions: "1000", frequency: "2" }] });
          return send({ data: [{ campaign_id: "c1", adset_id: "s1", ad_id: "a1", date_start: day, spend: "500.50", impressions: "1000", reach: "800", clicks: "30", inline_link_clicks: "20", _l: lvl,
            actions: [{ action_type: "purchase", value: "3" }, { action_type: "omni_purchase", value: "3" }, { action_type: "offsite_conversion.fb_pixel_purchase", value: "3" }, { action_type: "add_to_cart", value: "9" }], action_values: [{ action_type: "omni_purchase", value: "1500" }, { action_type: "purchase", value: "1500" }] }] });
        }
        if (/^77\d+$/.test(e)) return send({ id: e, status: { video_status: state.video }, picture: "https://thumb.example/v.jpg" });
        return send({ id: e, status: "PAUSED" });
      }
      if (e === "adimages") return send({ images: { bytes: { hash: "hash1", url: "https://img.example/1.png" } } }); if (e === "advideos") return send({ id: "7701" });
      if (body?.execution_options) return send({ success: true });
      if (e === "campaigns" && state.hangCampaign) return send({ error: { code: 2, message: "Service temporarily unavailable" } }, 500);
      if (e === "ads" && state.failAdAt && ++state.ads === state.failAdAt) return send({ error: { code: 100, message: "Invalid parameter" } }, 400);
      if (["campaigns", "adsets", "adcreatives", "ads"].includes(e)) return send({ id: `${e}_${state.id++}` });
      return send({ success: true });
    }
    if (p === "/google/token") return send({ access_token: "new-access", refresh_token: "ref", expires_in: 3600 });
    if (p.endsWith("customers:listAccessibleCustomers")) return send({ resourceNames: ["customers/1"] });
    if (p.endsWith("/accountSummaries")) return send({ accountSummaries: [{ displayName: "Acc", propertySummaries: [{ property: "properties/9", displayName: "Site" }] }] });
    if (p.endsWith("googleAds:searchStream")) {
      const q = body.query as string, w = /BETWEEN '([\d-]+)' AND '([\d-]+)'/.exec(q)?.[2], c = { id: "77" }, m = { costMicros: "250000000", impressions: "1000", clicks: "50", conversions: 2, conversionsValue: 1200 };
      if (/FROM customer_client/.test(q)) return send([{ results: [{ customerClient: { id: "1", descriptiveName: "G", currencyCode: "INR", timeZone: "Asia/Kolkata", manager: false, status: "ENABLED" } }] }]);
      const results = /FROM campaign WHERE campaign.status/.test(q) ? [{ campaign: { ...c, name: "Search", status: "ENABLED", advertisingChannelType: "SEARCH", campaignBudget: "customers/1/campaignBudgets/5" }, campaignBudget: { amountMicros: "1000000000", explicitlyShared: false } }]
        : /FROM ad_group WHERE ad_group/.test(q) ? [{ adGroup: { id: "8", name: "AG", status: "ENABLED" }, campaign: c }] : /search_impression_share/.test(q) ? [{ campaign: c, segments: { date: w }, metrics: { searchImpressionShare: 0.6, searchBudgetLostImpressionShare: 0.3 } }] : /FROM campaign WHERE segments/.test(q) && !/segments.device/.test(q) ? [{ campaign: c, segments: { date: w }, metrics: m }] : [];
      return send([{ results }]);
    }
    if (p.endsWith("googleAds:mutate")) return state.googleReject ? send({ error: { message: "bad", details: [{ errors: [{ message: "Policy violation", errorCode: {} }] }] } }, 400) : send({ mutateOperationResponses: body.validateOnly ? [] : body.mutateOperations.map((o: any) => (o.campaignOperation ? { campaignResult: { resourceName: "customers/1/campaigns/555" } } : {})) });
    if (p === "/gsc/webmasters/v3/sites") return send({ siteEntry: [{ siteUrl: "sc-domain:brand.in", permissionLevel: "siteOwner" }, { siteUrl: "https://not-mine.in/", permissionLevel: "siteUnverifiedUser" }] });
    if (p.startsWith("/gsc/") && p.endsWith("/searchAnalytics/query")) { const d = new Date(Date.now() - 3 * 864e5).toISOString().slice(0, 10); return send(d >= body.startDate && d <= body.endDate ? { rows: [{ keys: [d, "handmade soap"], clicks: 4, impressions: 90, ctr: 0.04, position: 6.5 }, { keys: [d, "brand soap"], clicks: 9, impressions: 20, ctr: 0.45, position: 1.2 }] } : {}); }
    if (p.includes(":runReport") && body.dimensions.some((x: any) => x.name === "itemId")) return send({ rows: [{ dimensionValues: [body.dateRanges[0].endDate.replaceAll("-", ""), "shopify_IN_1_11", "Soap"].map((value) => ({ value })), metricValues: [70, 12, 3, 354].map((v) => ({ value: String(v) })) }], rowCount: 1 });
    if (p.includes(":runReport")) {
      const dims = body.dimensions.map((d: any) => d.name), day = body.dateRanges[0].endDate.replaceAll("-", ""), row = (d: string[], m: number[]) => ({ dimensionValues: [day, ...d].map((value) => ({ value })), metricValues: m.map((v) => ({ value: String(v) })) });
      const other = dims.slice(1).filter((d: string) => d !== "eventName").map(() => "x"), rows = dims.includes("eventName") ? [row([...other, "view_item"], [70]), row([...other, "add_to_cart"], [12]), row([...other, "begin_checkout"], [6])] : dims.includes("newVsReturning") ? [row(["returning"], [20])] : [row(other, [100, 60, 90, 3, 1500])];
      return send({ rows, rowCount: rows.length });
    }
    if (p === "/shopify/admin/oauth/access_token") return send({ access_token: "shp-2", refresh_token: "r-2", expires_in: 3600, refresh_token_expires_in: 7776000, scope: "read_orders" });
    if (p.startsWith("/shopify/")) {
      const q = body.query as string, $ = (n: number) => ({ shopMoney: { amount: n.toFixed(2) } }), page = { hasNextPage: false, endCursor: null };
      if (q.includes("orders(") && body.variables.n > 20) return send({ errors: [{ message: "cost too high", extensions: { code: "MAX_COST_EXCEEDED" } }] });
      if (q.includes("shop {")) return send({ data: { shop: { name: "Brand", currencyCode: "INR", ianaTimezone: "Asia/Kolkata", primaryDomain: { host: "brand.in" } } } });
      if (q.includes("webhookSubscriptions(")) return send({ data: { webhookSubscriptions: { nodes: state.topics.map((topic) => ({ topic })) } } });
      if (q.includes("webhookSubscriptionCreate(")) { state.topics.push(body.variables.topic); return send({ data: { webhookSubscriptionCreate: { webhookSubscription: { id: "1" }, userErrors: [] } } }); }
      if (q.includes("products(")) return send({ data: { products: { pageInfo: page, nodes: [{ id: "gid://shopify/Product/1", title: "Soap", handle: "soap", status: "ACTIVE", productType: "", variants: { nodes: [{ id: "gid://shopify/ProductVariant/11", sku: "S1", title: "Default Title", price: "118.00", inventoryQuantity: 9, inventoryItem: { tracked: true, unitCost: { amount: "30" } } }] } }] } } });
      if (q.includes("abandonedCheckouts(")) return send({ data: { abandonedCheckouts: { pageInfo: page, nodes: [] } } });
      const at = new Date(Date.now() - 2 * 864e5).toISOString();
      // 2 x 118 tax-inclusive, 10% off, one unit refunded.
      const line = { id: "gid://shopify/LineItem/5", title: "Soap", sku: "S1", quantity: 2, currentQuantity: 1, product: { id: "gid://shopify/Product/1" }, variant: { id: "gid://shopify/ProductVariant/11" }, originalTotalSet: $(236), discountAllocations: [{ allocatedAmountSet: $(23.6) }], taxLines: [{ priceSet: $(32.4) }] };
      const li = (n: number) => ({ pageInfo: { hasNextPage: false }, nodes: [{ ...line, id: `gid://shopify/LineItem/${n}`, currentQuantity: 2 }] }); // line item ids are globally unique at Shopify
      const base = { processedAt: at, updatedAt: at, test: false, currencyCode: "INR", taxesIncluded: true, displayFinancialStatus: "PAID", displayFulfillmentStatus: "FULFILLED", paymentGatewayNames: ["razorpay"], discountCodes: ["TEN"], totalTaxSet: $(32.4), totalShippingPriceSet: $(0), totalPriceSet: $(212.4), lineItems: { pageInfo: { hasNextPage: false }, nodes: [line] }, refunds: [], transactions: [], customerJourneySummary: { lastVisit: { source: "facebook", utmParameters: { source: "facebook", medium: "paid", campaign: "first" } } } };
      return send({ data: { orders: { pageInfo: page, nodes: [
        { ...base, id: "gid://shopify/Order/100", name: "#100", customer: { id: "gid://shopify/Customer/1", numberOfOrders: "1", createdAt: at }, refunds: [{ refundLineItems: { nodes: [{ quantity: 1, subtotalSet: $(106.2), totalTaxSet: $(16.2), lineItem: { id: line.id } }] } }], transactions: [{ id: "gid://shopify/OrderTransaction/1", kind: "SALE", status: "FAILURE", gateway: "razorpay", errorCode: "CARD_DECLINED", processedAt: at, amountSet: $(212.4) }, { id: "gid://shopify/OrderTransaction/2", kind: "SALE", status: "SUCCESS", gateway: "razorpay", processedAt: at, amountSet: $(212.4) }] },
        { ...base, id: "gid://shopify/Order/101", lineItems: li(6), name: "#101", customer: { id: "gid://shopify/Customer/2", numberOfOrders: "4", createdAt: at } },
        { ...base, id: "gid://shopify/Order/102", lineItems: li(7), name: "#102", cancelledAt: at, customer: null }, { ...base, id: "gid://shopify/Order/103", lineItems: li(8), name: "#103", test: true, customer: null }] } } });
    }
    if (p === "/claude/v1/messages") {
      const msg = (content: any[], stop_reason: string) => ({ id: "msg_1", type: "message", role: "assistant", model: body.model, content, stop_reason, stop_sequence: null, usage: { input_tokens: 100, output_tokens: 20 } });
      if (body.stream) {
        const good = { rationale: "r", concepts: [{ title: "T", hook: "H", visual: "V", script: "S", primary_text: "P", headline: "H", cta: "Shop", persona: "x", funnel_stage: "TOFU", why: "w" }] }, text = JSON.stringify(state.reply ?? good);
        res.writeHead(200, { "Content-Type": "text/event-stream" }); const ev = (o: any) => res.write(`event: ${o.type}\ndata: ${JSON.stringify(o)}\n\n`);
        ev({ type: "message_start", message: { ...msg([], null as any) } }); ev({ type: "content_block_start", index: 0, content_block: { type: "text", text: "" } }); ev({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text } }); ev({ type: "content_block_stop", index: 0 }); ev({ type: "message_delta", delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { output_tokens: 50 } }); ev({ type: "message_stop" }); return res.end();
      }
      return send(state.chat++ === 0 ? msg([{ type: "tool_use", id: "tu1", name: "get_overview", input: { range: "7d", from: null, to: null } }], "tool_use") : msg([{ type: "text", text: "**Answer** ok" }], "end_turn"));
    }
    send({ error: { message: "no mock for " + p } }, 404);
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, log, state, close: () => server.close() };
}
