import { parse } from "node-html-parser";
import type { Q, Row } from "../db";
import { fetchPage, type Page } from "../safe-url";

export interface PageCheck { area: "Conversion" | "Trust" | "Search" | "AI answers" | "Speed"; name: string; ok: boolean | null; detail: string; fix: string; weight: number }
export interface PageFacts { title: string | null; description: string | null; h1: string[]; headings: string[]; words: number; images: number; noAlt: number; schema: string[]; prices: string[]; offers: string[]; canonical: string | null; bytes: number; ms: number; scripts: number; kind: "product" | "service" | "other" }
const clean = (s: string | null | undefined) => (s ?? "").replace(/&nbsp;|&#160;/g, " ").replace(/&amp;/g, "&").replace(/&#39;|&#x27;|&rsquo;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, " ").trim();
export const PRICE = /(?:₹|Rs\.?|INR|\$|£|€|AED)\s?\d[\d,]*(?:\.\d{1,2})?/g, OFFER = /(?:\b(?:up ?to|flat|extra|save)\s+)?(?:₹|Rs\.?\s?|\$)?\d[\d,]*%?\s?(?:%\s?)?off\b|buy \d+ get \d+(?: free)?|\bbogo\b|free (?:shipping|delivery|gift)[^.<\n]{0,40}/gi;

export function facts(p: Page): PageFacts & { text: string; has: (sel: string) => boolean; robots: string; lang: string | null; viewport: boolean; og: boolean; links: string[] } {
  const d = parse(p.html, { comment: false }), attr = (sel: string, a: string) => clean(d.querySelector(sel)?.getAttribute(a)) || null, schema = new Set<string>();
  const walk = (v: any): void => { if (Array.isArray(v)) v.forEach(walk); else if (v && typeof v === "object") { for (const t of [v["@type"]].flat()) if (typeof t === "string") schema.add(t); for (const x of Object.values(v)) if (x && typeof x === "object") walk(x); } };
  for (const s of d.querySelectorAll('script[type="application/ld+json"]')) try { walk(JSON.parse(s.rawText)); } catch { schema.add("(unreadable)"); }
  const imgs = d.querySelectorAll("img"), scripts = d.querySelectorAll("script[src]").length, title = clean(d.querySelector("title")?.text) || null, description = attr('meta[name="description"]', "content"), canonical = attr('link[rel="canonical"]', "href"), robots = attr('meta[name="robots"]', "content") ?? "", lang = attr("html", "lang"), viewport = !!d.querySelector('meta[name="viewport"]'), og = !!d.querySelector('meta[property="og:title"]'), links = d.querySelectorAll("a[href]").map((a) => a.getAttribute("href")!);
  const has = (sel: string) => !!d.querySelector(sel), h = (sel: string) => d.querySelectorAll(sel).map((x) => clean(x.text)).filter(Boolean), h1 = h("h1"), headings = h("h2, h3").slice(0, 40), cart = has('form[action*="/cart/add"], [name="add"], [data-add-to-cart], .add-to-cart, #AddToCart');
  for (const x of d.querySelectorAll("script, style, noscript, template, svg")) x.remove();
  const text = clean((d.querySelector("body") ?? d).structuredText);
  return { title, description, h1, headings, words: text ? text.split(" ").length : 0, images: imgs.length, noAlt: imgs.filter((i) => i.getAttribute("alt") == null).length, schema: [...schema], prices: [...new Set(text.match(PRICE) ?? [])].slice(0, 20), offers: [...new Set((text.match(OFFER) ?? []).map((s) => clean(s).toLowerCase()))].slice(0, 15), canonical, bytes: p.bytes, ms: p.ms, scripts, kind: cart || schema.has("Product") || schema.has("ProductGroup") || /\/products\//.test(p.finalUrl) ? "product" : schema.has("LocalBusiness") || /service/i.test(p.finalUrl) ? "service" : "other", text, has: (sel) => (sel === "cart" ? cart : has(sel)), robots, lang, viewport, og, links };
}
/** Only what the HTML shows. Layout, real phone speed and how the page feels need a person or a lab tool, and are not scored. */
export function checkPage(p: Page): { score: number; checks: PageCheck[]; facts: PageFacts } {
  const f = facts(p), t = f.text, out: PageCheck[] = [], add = (area: PageCheck["area"], name: string, ok: boolean | null, detail: string, fix: string, weight = 1) => out.push({ area, name, ok, detail, fix, weight }), prod = f.kind === "product", first = t.slice(0, 1500);
  add("Conversion", "One clear main heading", f.h1.length === 1, f.h1.length ? `${f.h1.length} H1: “${f.h1[0].slice(0, 90)}”` : "No H1 found", "Use one H1 that says what this is and who it is for.", 2);
  if (prod) { add("Conversion", "Add to cart button", f.has("cart"), f.has("cart") ? "Found in the page code" : "Not found in the page code. It may be added by a script.", "Make the button visible without scrolling and keep it in reach on mobile.", 3); add("Conversion", "Price is shown", f.prices.length > 0, f.prices.length ? f.prices.slice(0, 3).join(", ") : "No price in the page text", "Show the price near the title.", 2); }
  else add("Conversion", "Clear next step", /\b(book|get a quote|contact|call|enquire|enquiry|schedule|shop|buy|order|whatsapp|request)\b/i.test(t), "Looks for an action such as shop, book, call or enquire", "Add one main action and repeat it down the page.", 3);
  add("Conversion", "Questions answered on the page", f.schema.includes("FAQPage") || /\bfaqs?\b|frequently asked/i.test(t), "Looks for an FAQ section", "Answer the 5 questions support gets most often.");
  add("Trust", "Reviews or ratings", f.schema.some((s) => /Review|AggregateRating/.test(s)) || /\b(reviews?|ratings?|testimonials?)\b/i.test(t), "Looks for reviews in the text or structured data", "Show real reviews with names and dates. Never invent them.", 2);
  if (prod) add("Trust", "Delivery and returns", /\b(shipping|delivery|deliver)\b/i.test(t) && /\b(returns?|refunds?|exchange|replacement)\b/i.test(t), "Looks for both delivery and returns wording", "State delivery time, cost and the return window near the button.", 2);
  add("Trust", "Way to reach you", /mailto:|tel:|wa\.me|whatsapp/i.test(f.links.join(" ")) || /\bcontact\b/i.test(t), "Looks for a phone, email, WhatsApp or contact link", "Add a contact option in the header or footer.");
  add("Search", "Page title", !!f.title && f.title.length >= 20 && f.title.length <= 65, f.title ? `${f.title.length} characters: “${f.title.slice(0, 90)}”` : "Missing", "Write 20 to 65 characters with the main keyword first.", 2);
  add("Search", "Meta description", !!f.description && f.description.length >= 70 && f.description.length <= 165, f.description ? `${f.description.length} characters` : "Missing", "Write 70 to 165 characters with a reason to click.", 2);
  add("Search", "Allowed in search", !/noindex/i.test(f.robots), f.robots ? `robots: ${f.robots}` : "No blocking tag", "Remove noindex if this page should rank.", 3);
  add("Search", "Canonical address", !!f.canonical, f.canonical ?? "Missing", "Add a canonical link so copies of the page do not compete.");
  add("Search", "Images described", f.images === 0 ? null : f.noAlt / f.images <= 0.1, `${f.noAlt} of ${f.images} images have no alt attribute`, "Describe each meaningful image in a few words.");
  add("Search", "Enough content", f.words >= (prod ? 200 : 400), `${f.words} words`, "Explain use, benefits, ingredients or materials, and comparisons in plain words.");
  add("Search", "Sharing preview", f.og, f.og ? "Open Graph title found" : "Missing", "Add Open Graph title, description and image.");
  const want = prod ? /^Product/ : f.kind === "service" ? /LocalBusiness|Service|Organization/ : /Organization|WebSite|Article|BreadcrumbList|LocalBusiness/; add("AI answers", "Structured data", f.schema.some((s) => want.test(s)), f.schema.length ? f.schema.slice(0, 8).join(", ") : "None found", prod ? "Add Product data with price, availability and rating." : "Add Organization or LocalBusiness data.", 2);
  add("AI answers", "Question-style headings", f.headings.some((x) => /\?$|^(how|what|why|which|when|is|can|does)\b/i.test(x)), `${f.headings.length} section headings`, "Use real customer questions as headings and answer each in the first sentence.");
  add("AI answers", "Says what it is early", !!f.h1[0] && first.split(/[.!?]/).some((s) => s.trim().split(" ").length >= 8), "Looks for a full sentence near the top", "Open with one factual sentence: what it is, for whom, and what makes it different.");
  add("Speed", "Server answers quickly", p.ms < 1500, `${p.ms} ms from this server, including redirects`, "Check hosting, apps and redirects.", 2);
  add("Speed", "Page weight", p.bytes < 700_000 && f.scripts < 45, `${Math.round(p.bytes / 1024)} KB of HTML, ${f.scripts} script files`, "Remove unused apps and scripts.");
  add("Speed", "Made for phones", f.viewport, f.viewport ? "Viewport tag found" : "Viewport tag missing", "Add a responsive viewport tag.", 2);
  const used = out.filter((c) => c.ok != null), score = Math.round((100 * used.reduce((a, c) => a + (c.ok ? c.weight : 0), 0)) / used.reduce((a, c) => a + c.weight, 0)); const { text: _t, has: _h, robots: _r, lang: _l, viewport: _v, og: _o, links: _k, ...keep } = f;
  return { score, checks: out, facts: keep };
}
export const normalUrl = (u: string) => { const s = u.trim(); const x = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`); x.hash = ""; return x.href; };
export async function auditPage(q: <T>(fn: (q: Q) => Promise<T>) => Promise<T>, orgId: string, brandId: string, url: string, userId: string | null) {
  let r: ReturnType<typeof checkPage> | null = null, final: string | null = null, error: string | null = null;
  try { const p = await fetchPage(url); final = p.finalUrl; if (p.status >= 400) error = `The page answered with HTTP ${p.status}.${[401, 403, 429].includes(p.status) ? " The site may block automated visits." : ""}`; else r = checkPage(p); } catch (e) { error = (e as Error).message || "The page could not be loaded."; }
  return q(async (x) => (await x.one("insert into page_audits(org_id,brand_id,url,final_url,score,checks,facts,error,created_by) values($1,$2,$3,$4,$5,$6,$7,$8,$9) returning id,score,error", [orgId, brandId, url, final, r?.score ?? null, JSON.stringify(r?.checks ?? []), JSON.stringify(r?.facts ?? {}), error, userId]))!);
}
/** Public facts of a competitor's page, compared with the previous visit. */
export async function snapshot(url: string, before: Row | undefined) {
  const p = await fetchPage(url); if (p.status >= 400) throw new Error(`The site answered with HTTP ${p.status}. It may block automated visits.`);
  const f = facts(p), now = { title: f.title, description: f.description, h1: f.h1.slice(0, 3), headings: f.headings.slice(0, 15), prices: f.prices, offers: f.offers }, changes: string[] = [];
  if (before) { for (const k of ["title", "description"] as const) if (before[k] !== now[k]) changes.push(`${k === "title" ? "Title" : "Description"} changed to “${(now[k] ?? "nothing").slice(0, 140)}”`); for (const [k, l] of [["offers", "offer"], ["prices", "price"], ["headings", "section"]] as const) { const a = new Set<string>(before[k] ?? []), b = new Set<string>(now[k]); for (const v of b) if (!a.has(v)) changes.push(`New ${l}: ${v}`); for (const v of a) if (!b.has(v)) changes.push(`Removed ${l}: ${v}`); } }
  return { facts: now, changes: changes.slice(0, 30) };
}
