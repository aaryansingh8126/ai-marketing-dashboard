# Integration matrix

Checked against the platforms' own documentation in December 2026. Rules change, so open the linked page before you apply. **No platform has been connected with a real account yet.** All four connections pass tests against local stand-ins.

## What each connection gives

| Platform | Reads | Can change | Not available |
| --- | --- | --- | --- |
| Shopify | Orders, products, stock, refunds, payments, checkouts | Nothing in the store. The app only registers its own webhooks | Payments that failed before an order existed |
| Meta Ads | Campaigns, ad sets, ads, creatives, daily results, breakdowns | Pause, resume, budget, rename, new campaigns | Buyer-level data |
| Google Ads | Campaigns, ad groups, ads, search terms, impression share | Pause, resume, budget, rename, new Search campaigns | Other campaign types from the builder |
| Google Analytics 4 | Sessions, events, devices, landing pages | Nothing | Item reports are not built |
| Search Console | By file import only | Nothing | Direct connection is not built |
| Blinkit Ads | By file import only | Nothing | No public ads API was found. Ask your Blinkit contact about partner access |
| Google Tag Manager | Not built | Not built | |

## Credentials, limits and cost

| Platform | You need | Permissions | Rate limits | API cost | Without it |
| --- | --- | --- | --- | --- | --- |
| Shopify, version 2026-10 | An app in the Shopify developer dashboard | `read_orders`, `read_products`, `read_customers`, `read_inventory`; `read_all_orders` for orders older than 60 days. Protected customer data, level 1: switched on under Access requests for your own app; a public app is reviewed | Points per second by store plan: 100 Standard, 200 Advanced, 1,000 Plus. One query at most 1,000 points | No separate API fee found | Store orders as CSV or Excel |
| Meta, version v27.0 | A Meta app; app review and business verification for accounts that are not yours | `ads_read`, `ads_management`, `business_management`, `pages_show_list`, `pages_read_engagement` | Reports per account and hour: 600 + 400 × active ads on the limited tier, 190,000 + 400 × active ads with full access | No separate API fee found | Meta Ads export |
| Google Ads, version v26 | A Google Cloud project with the Google Ads API and an OAuth client | `adwords` scope. The project needs Explorer access or higher for real accounts | Per day: Test 15,000 (test accounts only), Explorer 2,880, Basic 15,000, Standard without a daily cap | No separate API fee found | Google Ads export |
| Google Analytics 4 | The same OAuth client | `analytics.readonly`; Google verification for public use | Per property: 200,000 tokens a day, 40,000 an hour | No separate API fee found | GA4 daily totals |
| Search Console | Not built | Would need `webmasters.readonly` | 1,200 queries a minute per site | No separate API fee found | Queries export |
| Claude API | An Anthropic key | None | Depends on your account | Paid per token; the plan's monthly token limit caps it | Everything except written AI answers still works |

**Google Ads developer tokens ended on 9 September 2026.** Access now belongs to the Google Cloud project, and the old header is ignored. Leave `GOOGLE_ADS_DEVELOPER_TOKEN` empty. Google says a future major version will reject it.

When a limit is reached the app waits as long as the platform asks and tries again, up to five times. The queue then repeats the import later.

## Where the requests go

| Platform | Main endpoints |
| --- | --- |
| Shopify | `/admin/api/2026-10/graphql.json`: `orders`, `products`, `abandonedCheckouts`, `shop`, `webhookSubscriptions` |
| Meta | `act_{id}/campaigns`, `adsets`, `ads`, `insights`; `/{campaign}` to change |
| Google Ads | `customers/{id}/googleAds:searchStream`, `googleAds:mutate` |
| GA4 | `properties/{id}:runReport` |

## Setup

Replace `APP_URL` with your https address. Put the keys in `.env` and restart. The Connect buttons then appear on Data sources.

| Platform | Address to register |
| --- | --- |
| Shopify | `APP_URL/api/oauth/shopify/callback` |
| Meta | `APP_URL/api/oauth/meta/callback` |
| Google Ads | `APP_URL/api/oauth/google/callback` |
| GA4 | `APP_URL/api/oauth/ga4/callback` |

For Shopify, `bash .devcontainer/connect-shopify.sh` shows what to enter, asks for the two keys and restarts the app.

Shopify webhooks need no setup. The app registers `APP_URL/api/webhooks/shopify` during an import when the address is public https. In a private Codespace they do not arrive, and the 3-hour schedule does the work.

## Known limits

- **Shopify.** A public app listing also needs Shopify's three privacy webhooks, which are not built.
- **Meta.** Purchases can arrive days later, so recent days are read again each time. Reach is never added across days. Images must be public addresses or already in the ad account.
- **Google Ads.** "Purchases" are the conversions marked primary in the account. If leads are included, the results mix them.
- **Imported files.** Columns missing from a file stay "Not available". The app cannot fetch files on a schedule.

## Sources

- [Meta: Marketing API rate limiting](https://developers.facebook.com/documentation/ads-commerce/marketing-api/overview/rate-limiting)
- [Google Ads: access levels](https://developers.google.com/google-ads/api/docs/api-policy/access-levels)
- [Google Ads: developer token](https://developers.google.com/google-ads/api/docs/api-policy/developer-token)
- [Google Ads: new onboarding](https://developers.google.com/ads/blog/posts/2026/09/new-onboarding-experience-for-google-ads-api)
- [Shopify: GraphQL rate limits](https://shopify.dev/docs/apps/build/apis/graphql-admin/rate-limits)
- [Shopify: webhook subscriptions](https://shopify.dev/docs/api/admin-graphql/latest/mutations/webhookSubscriptionCreate)
- [Shopify: create an app in the Dev Dashboard](https://shopify.dev/docs/apps/build/dev-dashboard/create-apps-using-dev-dashboard)
- [Shopify: protected customer data](https://shopify.dev/docs/apps/launch/protected-customer-data)
- [Shopify: orders older than 60 days](https://shopify.dev/changelog/apps-now-need-shopify-approval-to-read-orders-older-than-60-days)
- [GA4: quotas](https://developers.google.com/analytics/devguides/reporting/data/v1/quotas)
- [Search Console: limits](https://developers.google.com/webmaster-tools/limits)
- [Blinkit advertising for brands](https://base.com/en-IN/blog/blinkit-advertising-for-brands/) (third party)
