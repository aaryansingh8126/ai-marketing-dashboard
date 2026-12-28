import nodemailer from "nodemailer";
import type { Row } from "./db";
import { withOrg } from "./db";
import { decrypt } from "./crypto";
import { env } from "./env";
const RANK: Row = { info: 1, medium: 2, high: 3, critical: 4 };
export async function sendMail(to: string, subject: string, text: string) {
  if (!env().SMTP_URL || !env().MAIL_FROM) throw new Error("Email is not configured (SMTP_URL, MAIL_FROM)");
  await nodemailer.createTransport(env().SMTP_URL).sendMail({ from: env().MAIL_FROM, to, subject: subject.replace(/[\r\n]/g, " "), text });
}
export async function deliver(ch: Row, subject: string, text: string) {
  const target = decrypt<string>(ch.target_enc);
  if (ch.type === "email") return sendMail(target, subject, text);
  const r = await fetch(target, { method: "POST", redirect: "error", signal: AbortSignal.timeout(10000), headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: `*${subject}*\n${text}`.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;") }) });
  if (!r.ok) throw new Error(`Slack returned HTTP ${r.status}`);
}
export async function notifyAlerts(orgId: string, brand: string, alerts: Row[]) {
  const chs = await withOrg(orgId, (q) => q("select * from notification_channels"));
  for (const ch of chs) {
    const a = alerts.filter((x) => RANK[x.level] >= RANK[ch.min_level]); if (!a.length) continue;
    try { await deliver(ch, `${brand}: ${a.length} new alert${a.length > 1 ? "s" : ""}`, a.map((x) => `[${x.level.toUpperCase()}] ${x.title}\n${x.evidence}\nAction: ${x.action}`).join("\n\n") + `\n\n${env().APP_URL}/alerts`); }
    catch (e) { console.error("notification failed", ch.id, (e as Error).message); continue; }
    await withOrg(orgId, (q) => q("update alerts set notified_at=now() where id=any($1)", [a.map((x) => x.id)]));
  }
}
