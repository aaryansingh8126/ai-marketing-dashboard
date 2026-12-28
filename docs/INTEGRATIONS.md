# Integration feasibility and setup

Checked in December 2026. Platform rules change, so confirm on the linked pages before you apply.

| Platform | Automatic data | Changes from here | Access you must get | Without it |
| --- | --- | --- | --- | --- |
| Shopify | Orders, products, stock, refunds, payments, checkouts | None (read only) | Shopify app; approval for customer data; `read_all_orders` for orders older than 60 days | Import store orders as CSV |
| Meta Ads | Campaigns, ad sets, ads, creatives, daily results, placements | Pause, resume, budget, rename, new campaigns | Meta app with `ads_read`, `ads_management`, `business_management`, `pages_show_list`, `pages_read_engagement`; app review and business verification to use other people's accounts | Import Meta Ads export |
| Google Ads | Campaigns, ad groups, ads, search terms, impression share | Pause, resume, budget, rename, new Search campaigns | Google Cloud OAuth client; Google Ads developer token approved for production | Import Google Ads export |
| Google Analytics 4 | Sessions, events, devices, landing pages | None | The same OAuth client with the Analytics read scope; Google verification for public use | Import GA4 daily totals |
| Blinkit Ads | None | None. Plans can be downloaded and entered by hand | No public ads API could be found. Ask your Blinkit contact about partner access | Import Blinkit Ads report and sales |
| Meta Pixel and Conversions API | Pixel results through Meta Ads, compared with Shopify orders | Not sent from here | None extra | Use Shopify's Facebook & Instagram app |
| Google Tag Manager | None | None | Not built | Set up tags in Tag Manager |

## Redirect addresses to register

Replace `APP_URL` with your address:

- Shopify: `APP_URL/api/oauth/shopify/callback`
- Meta: `APP_URL/api/oauth/meta/callback`
- Google Ads: `APP_URL/api/oauth/google/callback`
- Google Analytics 4: `APP_URL/api/oauth/ga4/callback`

Put the keys in `.env` and restart. The Integrations page then shows Connect buttons.

## Known limits

- **Shopify.** The app uses expiring offline tokens and renews them. Failed payments are visible only for orders that Shopify created; a payment that fails before an order exists is not reported by Shopify. To list the app publicly you must also add Shopify's three mandatory privacy webhooks, which are not built.
- **Meta.** Conversions can arrive days later, so recent days are fetched again on every update. Reach and frequency are read as deduplicated 7-day values and never added across days. Images must be public URLs or existing account images; there is no upload here.
- **Google Ads.** "Purchases" are the conversions marked primary in the account. If that includes leads, results mix them. The builder creates Search campaigns only.
- **Blinkit.** Every metric comes from your file. Columns missing from it stay "Not available".
- **App promotion** campaigns are not supported.

## Sources

- [Meta: Graph API v26 and Marketing API v26](https://developers.facebook.com/blog/post/2026/07/29/introducing-graph-api-v26-and-marketing-api-v26/)
- [Meta Ads API change log by Bïrch](https://bir.ch/ad-api-changes/platforms/meta-ads/)
- [Google Ads API sunset dates](https://developers.google.com/google-ads/api/docs/sunset-dates)
- [Google Ads API release schedule](https://developers.google.com/ads/blog/posts/2026/10/google-ads-api-release-and-sunset)
- [Shopify API 2026-10](https://shopify.dev/changelog/release-notes/2026-10)
- [Shopify: orders older than 60 days](https://shopify.dev/changelog/apps-now-need-shopify-approval-to-read-orders-older-than-60-days)
- [Shopify access scopes](https://shopify.dev/docs/api/usage/access-scopes)
- [Blinkit advertising for brands](https://base.com/en-IN/blog/blinkit-advertising-for-brands/)
