import ExcelJS from "exceljs";
import PDFDocument from "pdfkit";
import type { Q, Row } from "./db";
import { addDays, resolveRange, todayIn, type Range } from "./metrics/range";
import { orderChannels, productRows } from "./metrics/queries";
import { cpa, pctChange, roas } from "./metrics/formulas";
import { loadContext } from "./engines/common";
import { findLeaks } from "./engines/leaks";
import { budgetPlan } from "./engines/budget";
import { creativeLists, fatigued, patterns } from "./engines/creative";
import { horizontal } from "./engines/horizontal";
import { funnelStages } from "./metrics/queries";

export type Kind = "daily" | "weekly" | "monthly";
/** Daily = yesterday, weekly = last full Monday-Sunday week, monthly = last full calendar month. */
export function reportSpan(kind: Kind, tz: string, now = new Date()): Range {
  const t = todayIn(tz, now); let since = addDays(t, -1), until = since;
  if (kind === "weekly") { const dow = (new Date(t).getUTCDay() + 6) % 7; until = addDays(t, -dow - 1); since = addDays(until, -6); }
  if (kind === "monthly") { until = addDays(t.slice(0, 8) + "01", -1); since = until.slice(0, 8) + "01"; }
  const days = (Date.parse(until) - Date.parse(since)) / 864e5 + 1;
  const prevUntil = addDays(since, -1); return { key: kind, since, until, days, prevUntil, prevSince: kind === "monthly" ? prevUntil.slice(0, 8) + "01" : addDays(since, -days) };
}
export interface Section { title: string; columns: { key: string; label: string; type: "text" | "money" | "number" | "pct" | "x" }[]; rows: Row[]; note?: string }
export async function buildReport(q: Q, brand: Row, kind: Kind, r: Range) {
  const c = await loadContext(q, brand, r), k = c.kpi, p = c.prev, S: Section[] = [];
  const K = (m: string, now: any, was: any, type: string) => ({ metric: m, value: now, previous: was, change: pctChange(now, was), type });
  const summary = [K("Ad spend", k.spend, p.spend, "money"), K("Revenue", k.revenue, p.revenue, "money"), K("Blended ROAS", k.blendedRoas, p.blendedRoas, "x"), K("MER", k.mer, p.mer, "x"), K("Orders", k.orders, p.orders, "number"), K("AOV", k.aov, p.aov, "money"), K("CPA", k.cpa, p.cpa, "money"), K("CAC", k.cac, p.cac, "money"), K("Gross profit", k.grossProfit, p.grossProfit, "money"), K("Contribution profit", k.contributionProfit, p.contributionProfit, "money"), K("New customers", k.newCustomers, p.newCustomers, "number"), K("Returning customers", k.returningCustomers, p.returningCustomers, "number")];
  const t = (key: string, label: string, type: Section["columns"][0]["type"] = "text") => ({ key, label, type });
  const camp = c.campaigns.filter((x) => x.spend > 0).map((x) => ({ name: x.name, platform: x.platform, spend: x.spend, purchases: x.purchases, cpa: cpa(x.spend, x.purchases), roas: roas(x.value, x.spend) })), wide = kind === "daily" ? await loadContext(q, brand, resolveRange({ range: "14d" }, brand.timezone)) : c, plan = await budgetPlan(q, wide), cls = new Map(plan.recs.map((x) => [x.campaign.name, x.classification]));
  const cc = [t("name", "Campaign"), t("platform", "Platform"), t("spend", "Spend", "money"), t("purchases", "Purchases", "number"), t("cpa", "CPA", "money"), t("roas", "Platform ROAS", "x")];
  const judged = camp.filter((x) => ["Scale", "Maintain"].includes(cls.get(x.name) ?? "") && x.roas != null && x.purchases >= 3);
  S.push({ title: "Top campaigns", columns: cc, rows: judged.sort((a, b) => b.roas! - a.roas!).slice(0, 5) }, { title: "Campaigns to fix", columns: cc, rows: camp.filter((x) => ["Pause", "Reduce"].includes(cls.get(x.name) ?? "")).sort((a, b) => b.spend - a.spend).slice(0, 5) });
  const leaks = await findLeaks(q, wide);
  S.push({ title: "Main leaks", ...(kind === "daily" ? { note: "Based on the last 14 days, because one day is too short to judge" } : {}), columns: [t("severity", "Severity"), t("entity", "Where"), t("problem", "Problem"), t("evidence", "Evidence"), t("fix", "Fix")], rows: leaks.slice(0, kind === "daily" ? 5 : 10) });
  S.push({ title: "Budget actions", ...(kind === "daily" ? { note: "Based on the last 14 days" } : {}), columns: [t("name", "Campaign"), t("classification", "Action"), t("budget", "Daily budget", "money"), t("recommended", "Suggested", "money"), t("why", "Reason")], rows: plan.recs.filter((x) => ["Scale", "Reduce", "Pause"].includes(x.classification)).map((x) => ({ name: x.campaign.name, classification: x.classification, budget: x.budget, recommended: x.recommended, why: x.reasons.join(" ") })) });
  if (kind !== "daily") {
    S.push({ title: "Channels (as reported by each platform)", note: "Platforms can each claim the same order, so these sales must not be added together.", columns: [t("platform", "Platform"), t("spend", "Spend", "money"), t("purchases", "Purchases", "number"), t("value", "Attributed sales", "money"), t("roas", "ROAS", "x")], rows: k.platforms });
    S.push({ title: "Shopify orders by last channel", columns: [t("channel", "Channel"), t("orders", "Orders", "number"), t("revenue", "Net sales", "money")], rows: await orderChannels(q, brand.id, r) });
    S.push({ title: "Funnel", columns: [t("name", "Stage"), t("count", "Count", "number"), t("rate", "From earlier stage", "pct"), t("prevRate", "Previous period", "pct"), t("source", "Source")], rows: funnelStages(c.funnel, c.prevFunnel) });
    const l = creativeLists(c.ads, c, await fatigued(q, brand, r.until)), cols = [t("name", "Ad"), t("spend", "Spend", "money"), t("purchases", "Purchases", "number"), t("cpa", "CPA", "money"), t("roas", "ROAS", "x")], cut = (a: Row) => ({ name: a.name, spend: a.spend, purchases: a.purchases, cpa: a.cpa, roas: a.roas });
    S.push({ title: "Winning creatives", columns: cols, rows: l.lists.Winners.map(cut) }, { title: "Underperforming creatives", columns: cols, rows: l.ads.filter((a) => a.verdict === "underperforming").sort((a, b) => b.spend - a.spend).slice(0, 10).map(cut) });
    S.push({ title: "Products", columns: [t("title", "Product"), t("orders", "Orders", "number"), t("sales", "Net sales", "money"), t("contribution", "Contribution before ads", "money")], rows: (await productRows(q, brand.id, r)).slice(0, 15) });
    if (kind === "monthly") S.push({ title: "Creative patterns", columns: [t("dim", "Type"), t("value", "Pattern"), t("ads", "Ads", "number"), t("purchases", "Purchases", "number"), t("roas", "ROAS", "x")], rows: patterns(c.ads).filter((x) => x.enough).slice(0, 15) }, { title: "Plan for next month: where to grow", columns: [t("type", "Type"), t("title", "Idea"), t("why", "Evidence")], rows: await horizontal(q, c) });
  }
  return { kind, brand: brand.name, currency: brand.currency, since: r.since, until: r.until, summary, sections: S.map((s) => ({ ...s, rows: s.rows.map((row) => Object.fromEntries(s.columns.map((c) => [c.key, row[c.key] ?? null]))) })), notes: k.notes, generatedAt: new Date().toISOString() };
}
export type Report = Awaited<ReturnType<typeof buildReport>>;

const fmt = (v: any, type: string, cur: string) => v == null ? "n/a" : type === "money" ? `${cur} ${Math.round(v).toLocaleString("en-IN")}` : type === "x" ? `${v.toFixed(2)}x` : type === "pct" ? `${(v * 100).toFixed(1)}%` : type === "number" ? Math.round(v).toLocaleString("en-IN") : String(v);
/** Stops spreadsheet programs from running a cell as a formula. */
export const safeCell = (v: unknown) => (typeof v === "string" && /^[=+\-@\t\r]/.test(v) ? "'" + v : v);
const csvCell = (v: unknown) => { const s = String(safeCell(v) ?? ""); return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
export const toCsv = (rows: unknown[][]) => "\ufeff" + rows.map((r) => r.map(csvCell).join(",")).join("\r\n");
export const reportCsv = (r: Report) => toCsv([[`${r.brand} ${r.kind} report`, r.since, r.until], [], ["Metric", "Value", "Previous", "Change"], ...r.summary.map((s) => [s.metric, s.value, s.previous, s.change]), ...r.sections.flatMap((s) => [[], [s.title], s.columns.map((c) => c.label), ...s.rows.map((x) => s.columns.map((c) => x[c.key]))])]);
export async function reportXlsx(r: Report): Promise<Buffer> {
  const wb = new ExcelJS.Workbook(), nf: Record<string, string> = { money: "#,##0", number: "#,##0", pct: "0.0%", x: '0.00"x"', text: "@" };
  const sheet = (title: string, cols: { label: string; type: string }[], rows: unknown[][]) => { const w = wb.addWorksheet(title.replace(/[\\/*?:[\]]/g, " ").slice(0, 31)); w.addRow(cols.map((c) => c.label)).font = { bold: true }; w.views = [{ state: "frozen", ySplit: 1 }]; rows.forEach((x) => w.addRow(x.map(safeCell))); cols.forEach((c, i) => { w.getColumn(i + 1).numFmt = nf[c.type]; w.getColumn(i + 1).width = c.type === "text" ? 32 : 16; }); return w; };
  const w = sheet("Summary", ["Metric", `Value (${r.currency})`, "Previous", "Change"].map((label, i) => ({ label, type: i === 3 ? "pct" : i ? "number" : "text" })), r.summary.map((s) => [s.metric, s.value, s.previous, s.change]));
  r.summary.forEach((s, i) => { for (const c of [2, 3]) w.getRow(i + 2).getCell(c).numFmt = nf[s.type]; });
  for (const s of r.sections) sheet(s.title, s.columns, s.rows.map((x) => s.columns.map((c) => x[c.key])));
  return Buffer.from(await wb.xlsx.writeBuffer());
}
export function reportPdf(r: Report): Promise<Buffer> {
  return new Promise((ok, no) => {
    const d = new PDFDocument({ size: "A4", margin: 40, bufferPages: true }), out: Buffer[] = [], W = 515; d.on("data", (b) => out.push(b)); d.on("end", () => ok(Buffer.concat(out))); d.on("error", no);
    const clean = (s: string) => s.replace(/₹/g, "INR ").replace(/[^\x20-\x7e\xa0-\xff]/g, "?"); // built-in PDF fonts are Latin only
    d.font("Helvetica-Bold").fontSize(18).fillColor("#111").text(clean(r.brand)).font("Helvetica").fontSize(11).fillColor("#555").text(`${r.kind[0].toUpperCase() + r.kind.slice(1)} report, ${r.since} to ${r.until}`).moveDown();
    const table = (cols: { label: string; type: string }[], rows: string[][]) => {
      const text = cols.filter((c) => c.type === "text").length, num = cols.length - text, nw = num ? Math.min(82, (W * 0.6) / num) : 0, tw = (W - nw * num) / Math.max(1, text), ws = cols.map((c) => (c.type === "text" ? tw : nw));
      const line = (cells: string[], bold: boolean) => { d.font(bold ? "Helvetica-Bold" : "Helvetica").fontSize(8).fillColor("#222"); const h = Math.max(...cells.map((s, i) => d.heightOfString(s, { width: ws[i] - 6 }))) + 6; if (d.y + h > 790) d.addPage(); const y = d.y; let x = 40; cells.forEach((s, i) => { d.text(s, x, y + 3, { width: ws[i] - 6, align: cols[i].type === "text" ? "left" : "right" }); x += ws[i]; }); d.moveTo(40, y + h).lineTo(555, y + h).lineWidth(0.5).strokeColor("#ddd").stroke(); d.x = 40; d.y = y + h; };
      line(cols.map((c) => clean(c.label)), true); rows.forEach((x) => line(x.map(clean), false)); d.moveDown();
    };
    table([{ label: "Metric", type: "text" }, { label: "Value", type: "money" }, { label: "Previous", type: "money" }, { label: "Change", type: "pct" }], r.summary.map((s) => [s.metric, fmt(s.value, s.type, r.currency), fmt(s.previous, s.type, r.currency), fmt(s.change, "pct", "")]));
    for (const s of r.sections) { if (d.y > 700) d.addPage(); d.font("Helvetica-Bold").fontSize(12).fillColor("#111").text(clean(s.title), 40).moveDown(0.3); if (s.note) d.font("Helvetica").fontSize(8).fillColor("#666").text(clean(s.note)).moveDown(0.3); if (s.rows.length) table(s.columns, s.rows.map((x) => s.columns.map((c) => fmt(x[c.key], c.type, r.currency)))); else d.font("Helvetica").fontSize(9).fillColor("#666").text("Nothing to show for this period.").moveDown(); }
    if (r.notes.length) d.font("Helvetica").fontSize(8).fillColor("#666").text("Data notes: " + clean(r.notes.join(" ")), 40);
    d.end();
  });
}
