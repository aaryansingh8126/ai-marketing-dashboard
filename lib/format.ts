/** Display helpers that are safe in the browser. Missing values are always shown as "Not available", never as 0. */
export type Fmt = "money" | "number" | "pct" | "x" | "text";
export const NA = "Not available";
export function fmt(v: unknown, type: Fmt = "number", cur = "INR"): string {
  if (v == null || v === "" || (typeof v === "number" && !Number.isFinite(v))) return NA;
  if (type === "text") return String(v);
  const n = Number(v);
  if (type === "money") return new Intl.NumberFormat("en-IN", { style: "currency", currency: cur, maximumFractionDigits: Math.abs(n) < 100 && n % 1 ? 2 : 0 }).format(n);
  if (type === "pct") return `${(n * 100).toFixed(Math.abs(n) < 0.1 ? 2 : 1)}%`;
  if (type === "x") return `${n.toFixed(2)}x`;
  return new Intl.NumberFormat("en-IN", { maximumFractionDigits: n % 1 ? 1 : 0 }).format(n);
}
export const short = (n: number, type: Fmt = "number", cur = "INR") => type === "x" ? `${+n.toFixed(1)}x` : type === "pct" ? `${Math.round(n * 100)}%` : new Intl.NumberFormat("en-IN", { ...(type === "money" ? { style: "currency", currency: cur } : {}), notation: "compact", maximumFractionDigits: 1 } as Intl.NumberFormatOptions).format(n);
export const day = (d: string | Date | null | undefined, tz = "Asia/Kolkata") => d == null ? "" : typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d) ? new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(d + "T00:00:00Z")) : new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: tz }).format(new Date(d));
export const time = (d: string | Date | null | undefined, tz = "Asia/Kolkata") => (d == null ? "Never" : new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: tz }).format(new Date(d)));
export const PLATFORM: Record<string, string> = { meta: "Meta Ads", google: "Google Ads", blinkit: "Blinkit Ads", shopify: "Shopify", ga4: "Google Analytics 4", search_console: "Google Search Console" };
export const PLATFORM_COLOR: Record<string, string> = { meta: "#1d63b8", google: "#e07020", blinkit: "#129070" };
export const STATUS: Record<string, string> = { ACTIVE: "Active", ENABLED: "Active", PAUSED: "Paused", CAMPAIGN_PAUSED: "Campaign paused", ADSET_PAUSED: "Ad set paused", UNKNOWN: "Not in file", REMOVED: "Removed", DELETED: "Deleted", ARCHIVED: "Archived", WITH_ISSUES: "Has issues", IN_PROCESS: "Processing", PENDING_REVIEW: "In review", DISAPPROVED: "Rejected" };
