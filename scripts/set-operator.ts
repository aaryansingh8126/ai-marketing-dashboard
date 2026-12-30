/** Makes one existing user the operator of this installation: may edit plans, gets no access to other organizations' data. `--remove` undoes it. */
import { pool, withSystem } from "../lib/db";
const email = process.argv[2]?.trim().toLowerCase(), on = !process.argv.includes("--remove");
if (!email) { console.error("Usage: npm run operator -- person@example.com [--remove]"); process.exit(1); }
const r = await withSystem((q) => q.one("update users set is_super_admin=$2 where lower(email)=$1 returning id", [email, on]));
console.log(r ? `Done. ${email} is ${on ? "now" : "no longer"} the operator.` : "No user has that email."); await pool().end(); process.exit(r ? 0 : 1);
