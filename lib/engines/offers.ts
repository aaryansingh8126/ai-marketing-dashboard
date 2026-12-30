import type { Row } from "../db";
/** Unit economics of an offer per order. Nothing is assumed: a missing input makes the result unavailable and is listed. */
export interface OfferResult { missing: string[]; revenue: number | null; baseRevenue: number | null; giveaway: number | null; contribution: number | null; baseContribution: number | null; afterAds: number | null; margin: number | null; breakEvenLift: number | null; verdict: "Profitable" | "Thin" | "Loses money" | "Incomplete"; note: string }
export function evaluateOffer(o: Row): OfferResult {
  const need: [string, string][] = [["price", "normal price"], ["unit_cost", "product cost"], ["variable_cost", "packing, shipping and fees"]], t = o.type as string;
  if (["percent_off", "first_order", "seasonal", "subscription"].includes(t) && o.discount_amount == null) need.push(["discount_pct", "discount %"]);
  if (["flat_off", "bundle"].includes(t)) need.push(["discount_amount", "discount amount"]);
  if (["bogo", "buy_x_get_y"].includes(t)) need.push(["units_free", "units free"], ["units_bought", "units paid for"]);
  if (t === "free_gift") need.push(["gift_cost", "gift cost"]);
  if (t === "threshold") need.push(["threshold", "minimum order value"]);
  if (t === "bundle") need.push(["units_bought", "units in the bundle"]);
  const missing = need.filter(([k]) => o[k] == null).map(([, l]) => l), none = { revenue: null, baseRevenue: null, giveaway: null, contribution: null, baseContribution: null, afterAds: null, margin: null, breakEvenLift: null };
  if (missing.length) return { missing, ...none, verdict: "Incomplete", note: `Add ${missing.join(", ")} to see if this offer makes money.` };
  const paid = t === "threshold" ? Math.max(1, Math.ceil(o.threshold / o.price)) : (o.units_bought ?? 1), free = ["bogo", "buy_x_get_y"].includes(t) ? o.units_free : 0, gross = paid * o.price;
  const discount = (o.discount_pct ? (gross * o.discount_pct) / 100 : 0) + (o.discount_amount ?? 0), revenue = gross - discount, cogs = (paid + free) * o.unit_cost + (o.gift_cost ?? 0);
  // Compared with the same shopper buying one unit at full price without the offer.
  const contribution = revenue - cogs - o.variable_cost, base = o.price - o.unit_cost - o.variable_cost, afterAds = o.expected_cpa == null ? null : contribution - o.expected_cpa, margin = revenue > 0 ? contribution / revenue : null;
  const lift = contribution > 0 && base > contribution ? base / contribution - 1 : contribution >= base ? 0 : null, giveaway = discount + free * o.unit_cost + (o.gift_cost ?? 0), v = afterAds ?? contribution;
  return { missing, revenue, baseRevenue: o.price, giveaway, contribution, baseContribution: base, afterAds, margin, breakEvenLift: lift, verdict: v <= 0 ? "Loses money" : (afterAds ?? contribution) / revenue < 0.1 ? "Thin" : "Profitable",
    note: v <= 0 ? `Each order loses money${afterAds != null && contribution > 0 ? " after ad cost" : ""}.` : lift === 0 ? "Each order earns at least as much as a single full-price order." : lift == null ? "" : `You need ${Math.ceil(lift * 100)}% more orders than without the offer to earn the same.` };
}
