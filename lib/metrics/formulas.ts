/** Every metric formula in the product lives here. null means "unavailable", never zero. */
export type N = number | null | undefined;
export const div = (a: N, b: N): number | null => (a == null || b == null || b === 0 ? null : a / b);
export const pctChange = (now: N, prev: N): number | null => (now == null || prev == null || prev === 0 ? null : (now - prev) / Math.abs(prev));
export const roas = (revenue: N, spend: N) => div(revenue, spend);
export const cpa = (spend: N, purchases: N) => div(spend, purchases);
export const cac = (spend: N, newCustomers: N) => div(spend, newCustomers);
export const aov = (netSales: N, orders: N) => div(netSales, orders);
export const ctr = (clicks: N, impressions: N) => div(clicks, impressions);
export const cpc = (spend: N, clicks: N) => div(spend, clicks);
export const cpm = (spend: N, impressions: N) => { const r = div(spend, impressions); return r == null ? null : r * 1000; };
/** marginPct = contribution before ads / net sales. A non-positive margin has no break-even ROAS. */
export const breakEvenRoas = (marginPct: N) => (marginPct == null || marginPct <= 0 ? null : 1 / marginPct);

export interface UnitInput { price: number; discount: number; cogs: number; packaging: number; shipping: number; other: number; taxPct: number; gatewayPct: number; marketplacePct: number; returnsPct: number; adSpendPerOrder: number; targetProfitPerOrder: number; fixedProfitTarget: number }
/** Per-order economics. `price` is tax-inclusive (Indian MRP convention); taxPct is backed out. Percent inputs are 0-100. */
export function unitEconomics(i: UnitInput) {
  const paid = Math.max(0, i.price - i.discount);
  const exTax = paid / (1 + i.taxPct / 100);
  const returns = exTax * (i.returnsPct / 100);
  const netSales = exTax - returns;
  const grossProfit = netSales - i.cogs;
  // Fees are charged on what the customer pays, tax included.
  const fees = paid * ((i.gatewayPct + i.marketplacePct) / 100);
  const variable = i.packaging + i.shipping + i.other + fees;
  const contributionBeforeAds = grossProfit - variable;
  const marginPct = div(contributionBeforeAds, netSales);
  const after = contributionBeforeAds - i.adSpendPerOrder;
  return {
    netSales, returns, grossProfit, fees, variable, contributionBeforeAds, marginPct, breakEvenRoas: breakEvenRoas(marginPct),
    maxCpa: Math.max(0, contributionBeforeAds), targetCpa: Math.max(0, contributionBeforeAds - i.targetProfitPerOrder),
    targetRoas: contributionBeforeAds - i.targetProfitPerOrder > 0 ? netSales / (contributionBeforeAds - i.targetProfitPerOrder) : null,
    actualRoas: div(netSales, i.adSpendPerOrder), profitPerOrder: after,
    ordersForTarget: after > 0 ? Math.ceil(i.fixedProfitTarget / after) : null,
  };
}

// --- Statistics ---------------------------------------------------------------
/** P(X <= k), X ~ Poisson(mean). */
export function poissonCdf(k: number, mean: number) {
  if (k < 0) return 0;
  if (mean > 700) { const z = (k + 0.5 - mean) / Math.sqrt(mean); return normCdf(z); }
  let term = Math.exp(-mean), sum = term;
  for (let i = 1; i <= Math.floor(k); i++) { term *= mean / i; sum += term; }
  return Math.min(1, sum);
}
export function normCdf(z: number) {
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const p = 0.3989422804 * Math.exp(-z * z / 2) * t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return z > 0 ? 1 - p : p;
}
/** Two-sided p-value for a difference between two rates. */
export function twoPropP(x1: number, n1: number, x2: number, n2: number) {
  if (!n1 || !n2) return 1;
  const p = (x1 + x2) / (n1 + n2), se = Math.sqrt(p * (1 - p) * (1 / n1 + 1 / n2));
  return se ? 2 * (1 - normCdf(Math.abs(x1 / n1 - x2 / n2) / se)) : 1;
}
/** 80% interval for a Poisson count (Byar's approximation). */
export function countInterval(k: number, z = 1.2816): [number, number] {
  const lo = k > 0 ? k * (1 - 1 / (9 * k) - z / (3 * Math.sqrt(k))) ** 3 : 0;
  const k1 = k + 1;
  return [Math.max(0, lo), k1 * (1 - 1 / (9 * k1) + z / (3 * Math.sqrt(k1))) ** 3];
}
/** Uncertainty range for ROAS given purchase count; order value is treated as fixed. */
export function roasInterval(spend: number, purchases: number, value: number, fallbackAov: number | null): [number, number] | null {
  if (!spend) return null;
  const v = purchases > 0 ? value / purchases : fallbackAov;
  if (v == null) return null;
  const [lo, hi] = countInterval(purchases);
  return [(lo * v) / spend, (hi * v) / spend];
}
