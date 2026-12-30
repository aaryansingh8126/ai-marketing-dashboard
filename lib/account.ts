import QRCode from "qrcode";
import { audit, withOrg, withSystem, type Q, type Row } from "./db";
import { decrypt, encrypt, hashPassword, sha256, token, verifyPassword } from "./crypto";
import { AppError } from "./errors";
import { env } from "./env";
import { sendMail } from "./notify";
import { matchCode, newRecoveryCodes, newSecret, otpUri, recoveryHash } from "./totp";

const MAX_WRONG = 10; // wrong codes per user in 15 minutes, over all sign-in attempts
export const EMAIL_OK = () => !!(env().SMTP_URL && env().MAIL_FROM);

/** The password was right. With two-factor on, this hands out a short-lived challenge instead of a session. */
export async function startChallenge(userId: string, orgId: string) {
  const t = token(); await withSystem((q) => q("insert into login_challenges(token_hash,user_id,org_id,expires_at) values($1,$2,$3,now()+interval '10 minutes')", [sha256(t), userId, orgId]));
  return { twoFactor: true as const, challenge: t };
}
/** Accepts an app code or an unused recovery code, and makes sure neither works twice. The caller must hold the user's row lock. */
async function useCode(q: Q, u: Row, code: string): Promise<"app" | "recovery" | null> {
  const c = code.trim(), digits = c.replace(/\s/g, "");
  if (/^\d{6}$/.test(digits)) { const s = matchCode(decrypt<string>(u.totp_secret_enc), digits, u.totp_last_step); if (s == null) return null; await q("update users set totp_last_step=$2 where id=$1", [u.id, s]); return "app"; }
  const h = recoveryHash(c); if (!u.recovery_codes.includes(h)) return null; await q("update users set recovery_codes=array_remove(recovery_codes,$2) where id=$1", [u.id, h]); return "recovery";
}
export async function finishChallenge(challenge: string, code: string): Promise<{ userId: string; orgId: string }> {
  const r = await withSystem(async (q): Promise<{ ok: Row; used: string } | { error: AppError }> => {
    const c = await q.one("select * from login_challenges where token_hash=$1 and expires_at>now()", [sha256(challenge)]); if (!c) return { error: new AppError("This sign-in has expired. Start again.", 410) };
    const u = (await q.one("select * from users where id=$1 for update", [c.user_id]))!, wrong = (await q.one("select coalesce(sum(attempts),0) n from login_challenges where user_id=$1 and created_at>now()-interval '15 minutes'", [u.id]))!.n;
    if (wrong >= MAX_WRONG) return { error: new AppError("Too many wrong codes. Wait 15 minutes and try again.", 429) };
    if (!u.totp_enabled_at) return { error: new AppError("This sign-in has expired. Start again.", 410) };
    // Returned, not thrown: an exception would roll the count of wrong codes back.
    const used = await useCode(q, u, code); if (!used) { await q("update login_challenges set attempts=attempts+1 where token_hash=$1", [c.token_hash]); return { error: new AppError("Wrong code. Use the newest one in your app, or a recovery code.", 401) }; }
    if (!(await q.one("delete from login_challenges where token_hash=$1 returning 1", [c.token_hash]))) return { error: new AppError("This sign-in has expired. Start again.", 410) };
    return { ok: { ...c, email: u.email, left: u.recovery_codes.length - 1 }, used };
  });
  if ("error" in r) throw r.error;
  if (r.used === "recovery") await withOrg(r.ok.org_id, (q) => audit(q, { userId: r.ok.user_id, actor: r.ok.email, action: "account.recovery_code_used", detail: { left: r.ok.left } }));
  return { userId: r.ok.user_id, orgId: r.ok.org_id };
}

const checkPassword = async (userId: string, password: string) => { const u = (await withSystem((q) => q.one("select * from users where id=$1", [userId])))!; if (!(await verifyPassword(password, u.password_hash))) throw new AppError("That is not your current password.", 403); return u; };
export async function beginTwoFactor(userId: string, password: string) {
  const u = await checkPassword(userId, password); if (u.totp_enabled_at) throw new AppError("Two-factor sign-in is already on.", 409);
  const secret = newSecret(); await withSystem((q) => q("update users set totp_secret_enc=$2 where id=$1 and totp_enabled_at is null", [userId, encrypt(secret)]));
  return { secret, qr: await QRCode.toString(otpUri(secret, u.email), { type: "svg", margin: 1 }) };
}
export async function confirmTwoFactor(userId: string, code: string) {
  const codes = newRecoveryCodes();
  await withSystem(async (q) => {
    const u = (await q.one("select * from users where id=$1 for update", [userId]))!; if (u.totp_enabled_at) throw new AppError("Two-factor sign-in is already on.", 409); if (!u.totp_secret_enc) throw new AppError("Start the setup again.", 409);
    const s = matchCode(decrypt<string>(u.totp_secret_enc), code.replace(/\s/g, ""), 0); if (s == null) throw new AppError("Wrong code. Check that your phone's clock is set automatically, and use the newest code.", 422);
    await q("update users set totp_enabled_at=now(),totp_last_step=$2,recovery_codes=$3 where id=$1", [userId, s, codes.map(recoveryHash)]);
  });
  return { recoveryCodes: codes };
}
export async function stopTwoFactor(userId: string, password: string, code: string) {
  await checkPassword(userId, password);
  await withSystem(async (q) => { const u = (await q.one("select * from users where id=$1 for update", [userId]))!; if (!u.totp_enabled_at) return; if (!(await useCode(q, u, code))) throw new AppError("Wrong code.", 403); await q("update users set totp_enabled_at=null,totp_secret_enc=null,recovery_codes='{}',totp_last_step=0 where id=$1", [userId]); });
}
export async function changePassword(userId: string, current: string, next: string) { await checkPassword(userId, current); const h = await hashPassword(next); await withSystem(async (q) => { await q("update users set password_hash=$2 where id=$1", [userId, h]); await q("delete from password_resets where user_id=$1", [userId]); await q("delete from login_challenges where user_id=$1", [userId]); }); }

/** One link per user at a time, valid for an hour and used once. Null when nobody has that address. */
export async function resetLink(email: string): Promise<string | null> {
  const t = token(), ok = await withSystem(async (q) => { const u = await q.one("select id from users where email=$1", [email]); if (!u) return false; await q("delete from password_resets where user_id=$1", [u.id]); await q("insert into password_resets(token_hash,user_id,expires_at) values($1,$2,now()+interval '1 hour')", [sha256(t), u.id]); return true; });
  return ok ? `${env().APP_URL}/reset?token=${t}` : null;
}
export async function sendReset(email: string) {
  const link = await resetLink(email); if (!link) return;
  await sendMail(email, "Choose a new password", `Someone asked to reset the password of your Growth OS account.\n\n${link}\n\nThe link works once, for one hour. If this was not you, ignore this email: your password has not changed.`);
}
/** Signs every device out. Two-factor stays on, so a stolen mailbox alone does not open the account. */
export async function resetPassword(tok: string, password: string) {
  const h = await hashPassword(password), u = await withSystem(async (q) => {
    const r = await q.one("delete from password_resets where token_hash=$1 and expires_at>now() returning user_id", [sha256(tok)]); if (!r) throw new AppError("This link has expired or was already used. Ask for a new one.", 410);
    await q("update users set password_hash=$2 where id=$1", [r.user_id, h]); for (const t of ["auth_sessions", "login_challenges", "password_resets"]) await q(`delete from ${t} where user_id=$1`, [r.user_id]);
    return (await q.one("select u.id,u.email,array(select org_id::text from memberships m where m.user_id=u.id) orgs from users u where id=$1", [r.user_id]))!;
  });
  for (const o of u.orgs) await withOrg(o, (q) => audit(q, { userId: u.id, actor: u.email, action: "account.password_reset" }));
}
