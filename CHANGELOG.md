# Changelog

## 0.4.0: Uploads (December 2026)

- New Uploads page under Creative: drop images and videos, watch, rename, download or delete them. It works before any ad account is connected
- The campaign builder can use a file from Uploads. It is copied to the Meta ad library only at that moment, and only once
- `scripts/setup-server.sh` installs the app on your own server with a permanent https address
- 2 GB per organization, set with `CREATIVE_STORAGE_GB`

## 0.3.0: Safer sign-in, more data (December 2026)

**New**

- Password reset by email, password change, and two-factor sign-in with recovery codes
- Direct Google Search Console connection
- Files read from a web address every day or week, for example a published Google Sheet
- Image and video upload to the Meta ad library from the campaign builder
- Product views, carts and purchases from Google Analytics 4, with a "Many views, few carts" list
- Answers to Shopify's three customer privacy webhooks
- One command that asks for each platform's keys: `bash .devcontainer/connect.sh`

**Changed**

- Changing or resetting a password signs out your other devices
- A brand can have one Google Analytics and one Search Console connection, so visits are not counted twice
- Uploading the same file as last time is still stopped, but an older version can be imported again

**Updating.** The new database tables are added on the next start. Reconnect nothing. If you use Google, add the redirect address `APP_URL/api/oauth/search_console/callback`.

## 0.2.0: Growth OS (December 2026)

**New**

- "What is happening in my business today?" home page, and Run Full Marketing Audit with 12 checks
- Customers and orders, checkout and payments, stock, offers
- Production studio with a test matrix, copy library with claim checks, brand memory, personas
- Website checks and experiments, search and content, competitors
- Projects with board, calendar and timeline; IF → THEN automations
- 16 specialist agents that keep their evidence
- Excel import, column matching, duplicate check, import history; Shopify webhooks
- System health, editable plans, nine roles based on permissions, brand templates
- Launch check that stops claims the brand may not make

**Changed**

- New design and navigation, with "Jump to" on Ctrl K or ⌘ K
- Modes are named Analysis Only, Approval Required and Guardrailed Automation
- The old roles admin and manager became Marketing Director and Performance Marketer. A Performance Marketer asks for changes but no longer approves them
- The plan "scale" is now "agency"
- Google Ads no longer needs a developer token

**Fixed**

- A failed card payment on an order later paid in cash now counts as a failed payment

## 0.1.0: AI Marketing Command Center (December 2026)

First version: connections, imports, dashboards, leaks, budget, creative analysis, assistant, reports, campaign builder, approvals and rules.
