# Security checklist

| Check | State |
| --- | --- |
| One organization cannot read or change another's data | Tested on every brand route |
| Every route checks a permission | Tested on every route |
| Tokens encrypted, never sent to the browser | Done |
| No secrets in the repository | Searched before each push |
| Writes need the right origin | Tested |
| Webhooks need a valid signature | Tested |
| Pages opened by the server must be public addresses | Tested |
| Excel files that unpack too far are refused | Tested |
| AI cannot change anything | Done: read-only tools |
| Two-factor sign-in, password reset | Tested. Reset by email not tried with a real mailbox |
| Shopify privacy requests | Tested with signed messages |
| Uploaded files are checked by content, not by name | Tested |
| Outside security test | **Not done** |
| Real platform tokens handled in production | **Not tried** |

## Details

**Separate organizations.** The organization comes from the session, never from the request. PostgreSQL row level security is forced on every table with `org_id`, so a query that forgets a filter still returns nothing from another organization.

**Platform tokens.** Encrypted with AES-256-GCM using `ENCRYPTION_KEY`, decrypted only on the server for a call, and never included in an API answer or page. Slack webhook addresses are treated the same way.

**Sign-in.** Passwords are hashed with scrypt. Sessions are random, stored hashed, HttpOnly and SameSite=Lax, and Secure on https. Signing out ends the session on the server. Sign-in is limited to 10 wrong attempts per email and 50 attempts per address in 15 minutes. Changing or resetting a password signs out the other devices.

**Two-factor.** Optional per person, under Settings, Your sign-in. The key is encrypted. A code works once, and 10 wrong codes in 15 minutes stop further attempts, also with a new sign-in. Ten recovery codes are stored hashed and work once each. Accepting an invitation or resetting the password does not skip the second step.

**Password reset.** The link is random, stored hashed, works once and ends after one hour. The answer is the same whether or not the address has an account.

**Customer privacy.** The app stores a customer number and no name, email, phone or address. When Shopify asks to erase a customer, the link between that person and their orders is removed and stays removed after later imports. Order totals stay.

**Team files.** Judged by content: only JPG, PNG, MP4 and MOV are kept. They are served only to signed-in members of the same organization, never through a public link.

**Scheduled files.** Only public https addresses, up to 20 MB. The address may contain a private key, so it is encrypted and never shown again.

**Requests.** Every write needs a matching `Origin`. `PROXY_ORIGINS` accepts another one only when the browser also marks the request as same-origin; leave it empty outside Codespaces. Every route needs a permission and a strict input schema. OAuth uses a one-time state tied to the user, and Shopify callbacks are checked with their signature.

**Links and files.** Before the server opens a landing page or image address, it refuses private, local and cloud-metadata addresses, also after redirects. CSV exports neutralise cells that a spreadsheet would run as a formula.

**AI.** The assistant has read-only tools limited to the current brand. It has no tool that can change anything. Store text, reviews and ad copy are passed as data, and its answers are shown as text, never as HTML. Customer names, emails, phone numbers and addresses are not stored by this app and so are not sent to the AI.

**Ad accounts.** New brands are in Analysis Only mode. See "Changing a live ad account" in [SYSTEM_ARCHITECTURE.md](SYSTEM_ARCHITECTURE.md). The demo cannot send anything.

**Activity log.** Approvals, changes, settings and connections are recorded. The database refuses edits and deletions of the log.

## Known items

- `npm audit` reports `unzipper` and `uuid` inside `exceljs`. The app opens Excel files with a different part of `exceljs` that does not use `unzipper`, and refuses files that unpack to more than 80 MB. Check again when `exceljs` is updated.
- Pages allow inline scripts, which Next.js needs without a per-request nonce.
- Have an outside security test done before you sell this to other companies.

## If a key leaks

- `ENCRYPTION_KEY`: revoke the app's access at each platform, set a new key, and reconnect every account.
- A platform app secret: replace it at the platform, then in `.env`, then restart.
- A person's account: remove them under Settings, Team. If only the password leaked, they change it under Settings, Your sign-in.
