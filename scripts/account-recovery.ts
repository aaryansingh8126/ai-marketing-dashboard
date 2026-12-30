/** For the person who runs the server, when email is not set up or someone lost their phone.
 *  Prints a one-hour password link. `--two-factor-off` also turns two-factor sign-in off: check who is asking first. */
import { pool, withSystem } from "../lib/db";
import { resetLink } from "../lib/account";
const email = process.argv[2]?.trim().toLowerCase();
if (!email || email.startsWith("--")) { console.error("Usage: npm run recover -- person@example.com [--two-factor-off]"); process.exit(1); }
const link = await resetLink(email);
if (link && process.argv.includes("--two-factor-off")) { await withSystem((q) => q("update users set totp_enabled_at=null,totp_secret_enc=null,recovery_codes='{}',totp_last_step=0 where email=$1", [email])); console.log("Two-factor sign-in is now off for this account."); }
console.log(link ? `Give this link to ${email}. It works once, for one hour:\n${link}` : "No user has that email."); await pool().end(); process.exit(link ? 0 : 1);
