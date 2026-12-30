import { can, getSession } from "@/lib/auth";
import { env } from "@/lib/env";
import { finishOAuth } from "@/lib/oauth";
export async function GET(req: Request, { params }: { params: Promise<{ platform: string }> }) {
  const s = await getSession(); if (!s) return Response.redirect(`${env().APP_URL}/login`, 303);
  const go = (q: string) => Response.redirect(`${env().APP_URL}/integrations?${q}`, 303);
  if (!can(s, "connect")) return go("error=" + encodeURIComponent("Your role cannot connect accounts. Ask a Marketing Director or the owner."));
  const platform = (await params).platform;
  try { await finishOAuth(s, platform, new URL(req.url).searchParams); return go("connected=" + encodeURIComponent(platform)); } catch (e) { console.error("oauth", platform, (e as Error).message); return go("error=" + encodeURIComponent((e as Error).message)); }
}
