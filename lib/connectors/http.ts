export class PlatformError extends Error {
  constructor(message: string, public platform: string, public status: number, public reauth = false, public detail?: unknown) { super(message); }
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
export interface Call { platform: string; method?: string; headers?: Record<string, string>; body?: unknown; form?: Record<string, string>; multipart?: FormData; timeout?: number; idempotent?: boolean; parseError?: (body: any, status: number) => { message: string; reauth?: boolean; retry?: boolean; wait?: number } | null }

/**
 * One JSON request with timeout, rate-limit handling and exponential backoff.
 * Non-idempotent writes are never retried after an ambiguous failure (timeout or 5xx), so nothing is created twice.
 */
export async function call<T = any>(url: string, o: Call): Promise<T> {
  const write = (o.method ?? "GET") !== "GET" && !o.idempotent;
  const base = Number(process.env.RETRY_BASE_MS ?? 1000);
  for (let attempt = 0; ; attempt++) {
    let res: Response, text: string;
    try {
      res = await fetch(url, { method: o.method ?? "GET", redirect: "error", signal: AbortSignal.timeout(o.timeout ?? 60_000),
        headers: { Accept: "application/json", ...(o.form ? { "Content-Type": "application/x-www-form-urlencoded" } : o.body !== undefined ? { "Content-Type": "application/json" } : {}), ...o.headers },
        body: o.multipart ? o.multipart : o.form ? new URLSearchParams(o.form).toString() : o.body !== undefined ? JSON.stringify(o.body) : undefined });
      text = await res.text();
    } catch (e) {
      if (write || attempt >= 4) throw new PlatformError(`${o.platform} did not respond: ${(e as Error).message}`, o.platform, 0);
      await sleep(base * 2 ** attempt); continue;
    }
    let body: any = null; try { body = text ? JSON.parse(text) : null; } catch { /* non-JSON error page */ }
    const parsed = o.parseError?.(body, res.status) ?? null;
    if (res.ok && !parsed && body !== null) return body as T;
    const limited = res.status === 429 || parsed?.retry; // the platform rejected the call before doing work, safe to repeat
    if ((limited || (!write && res.status >= 500)) && attempt < 5) {
      const after = Number(res.headers.get("retry-after"));
      await sleep(Math.min(60_000, parsed?.wait ?? (after > 0 ? after * 1000 : base * 2 ** attempt + Math.random() * base * 0.3))); continue;
    }
    throw new PlatformError(parsed?.message ?? `${o.platform} returned HTTP ${res.status}`, o.platform, res.status, parsed?.reauth ?? res.status === 401, body);
  }
}
