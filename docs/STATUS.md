# Status

"Tested" means run against local stand-ins for each platform. No real ad account, store, Google property or AI model has been connected yet, because that needs your keys.

| Phase | Completed and functional | Tested | Access still needed |
| --- | --- | --- | --- |
| 1. Accounts and data | Sign-up, organizations, brands, invitations, five roles, plans and limits, activity log, separation of organizations | Automated, plus browser walkthrough | None |
| 2. Connections and imports | OAuth and scheduled import for Shopify, Meta, Google Ads and GA4; token renewal, history, retries, freshness; 8 CSV imports including Blinkit | Automated for all four; CSV in the browser | Meta, Google and Shopify apps; Google Ads developer token |
| 3. Analytics | Overview with clickable numbers, audit, funnel, leaks, budget planner, profit and break-even, alerts | Automated for formulas and rules; browser for screens | None |
| 4. Creative, AI and reports | Library, rankings, patterns, assistant, quality score, ideas, ad writing; daily, weekly and monthly reports in PDF, Excel and CSV | AI against a stand-in model; reports opened and read | Anthropic API key |
| 5. Campaign control | Builder for 1 to 60 ads, checks, preview, final approval, publishing to Meta and Google Search; pause, resume, budget, rename, bulk changes; approved rules and emergency stop | Automated: exact requests, approvals, guardrails, retry without duplicates | Meta `ads_management` approval; Google Ads token |
| 6. Delivery | 33 screens on desktop and phone, Docker stack, migrations, backups, documentation | Full stack started, seeded, backed up and restored | A server and a domain |

## Not built

- Publishing to Blinkit (no public API found). A plan can be downloaded and entered by hand.
- App promotion campaigns, and Google campaign types other than Search.
- Uploading images or video. Use a public address or an image already in the ad account.
- Sending Conversions API events, and reading or editing Tag Manager.
- Online payment for plans. Plans and limits work; a payment provider is not connected.
- Password reset by email and two-factor sign-in.
- Shopify's mandatory privacy webhooks, needed only to list the app publicly.
- Uptime monitoring of the website. Ad links are checked once a day and on request.

## Blockers

1. Platform approvals can take days to weeks. Apply early; use CSV imports meanwhile.
2. Compare one month with Shopify Analytics before trusting revenue for decisions (see [TESTING.md](TESTING.md)).
3. Follow "Before the first real launch" in [TESTING.md](TESTING.md) before publishing with real money.

## Next steps, in order

1. Connect one real store and one ad account, reconcile a month.
2. Publish one paused campaign to a test account.
3. Password reset and two-factor sign-in.
4. Payment provider and Shopify privacy webhooks, if you sell to other companies.
5. Image and video upload.
