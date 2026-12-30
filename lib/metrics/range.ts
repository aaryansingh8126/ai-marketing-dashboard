export interface Range { key: string; since: string; until: string; days: number; prevSince: string; prevUntil: string }
export const addDays = (d: string, n: number) => new Date(Date.parse(d + "T00:00:00Z") + n * 86400000).toISOString().slice(0, 10);
export const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
export const todayIn = (tz: string, now = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(now);
export const dateIn = (iso: string, tz: string) => todayIn(tz, new Date(iso));
export const PRESETS = [["today", "Today"], ["yesterday", "Yesterday"], ["3d", "Last 3 days"], ["7d", "Last 7 days"], ["14d", "Last 14 days"], ["30d", "Last 30 days"], ["60d", "Last 60 days"], ["90d", "Last 90 days"], ["month", "This month"], ["lastmonth", "Last month"]] as const;
const isDate = (s?: string) => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));

/** "Last N days" ends yesterday so a partial day never drags averages. The previous period has equal length. */
export function resolveRange(p: { range?: string; from?: string; to?: string }, tz: string, now = new Date()): Range {
  const today = todayIn(tz, now), y = addDays(today, -1);
  let key = p.range ?? "30d", since: string, until = y;
  if (key === "custom" && isDate(p.from) && isDate(p.to) && p.from! <= p.to! && daysBetween(p.from!, p.to!) <= 730) { since = p.from!; until = p.to!; }
  else if (key === "today") { since = until = today; }
  else if (key === "yesterday") since = y;
  else if (key === "month") { since = today.slice(0, 8) + "01"; until = since === today ? today : y; }
  else if (key === "lastmonth") { until = addDays(today.slice(0, 8) + "01", -1); since = until.slice(0, 8) + "01"; const pu = addDays(since, -1); return { key, since, until, days: daysBetween(since, until) + 1, prevSince: pu.slice(0, 8) + "01", prevUntil: pu }; }
  else { const n = Number(/^(3|7|14|30|60|90)d$/.exec(key)?.[1] ?? 30); key = `${n}d`; since = addDays(y, 1 - n); }
  const days = daysBetween(since, until) + 1;
  return { key, since, until, days, prevSince: addDays(since, -days), prevUntil: addDays(since, -1) };
}
