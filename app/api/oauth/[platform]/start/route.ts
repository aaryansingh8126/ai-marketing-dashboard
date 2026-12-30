import { can, getSession } from "@/lib/auth";
import { env } from "@/lib/env";
import { startOAuth } from "@/lib/oauth";
export async function GET(req: Request, { params }: { params: Promise<{ platform: string }> }) {
  const back = (m: string) => Response.redirect(`${env().APP_URL}/integrations?error=${encodeURIComponent(m)}`, 303);
  const s = await getSession(); if (!s) return Response.redirect(`${env().APP_URL}/login`, 303);
  if (!can(s, "connect")) return back("Your role cannot connect accounts. Ask a Marketing Director or the owner.");
  const u = new URL(req.url);
  try { return Response.redirect(await startOAuth(s, (await params).platform, u.searchParams.get("brand") ?? "", u.searchParams.get("shop")), 303); } catch (e) { return back((e as Error).message); }
}
