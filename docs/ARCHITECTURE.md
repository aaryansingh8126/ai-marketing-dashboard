# Architecture

```
Browser --> Next.js web app (pages + /api/v1) --> PostgreSQL (row level security per organization)
                    |                                  ^
                    +--> Redis queue --> Worker -------+--> Shopify, Meta, Google Ads, GA4, Claude, email, Slack
```

One codebase, two processes. The web app answers requests and never waits for a platform import. The worker imports data, checks alerts, writes reports, checks ad links and runs approved automation rules. Both are stateless, so you can run several of each.

## Modules

| Module | Code | What it does |
| --- | --- | --- |
| Metrics | `lib/metrics` | Every formula (`formulas.ts`), date ranges and the queries behind each number |
| Engines | `lib/engines` | Audit, leaks, creative verdicts and patterns, budget, horizontal scaling, alerts |
| Connectors | `lib/connectors` | One file per platform, with a shared HTTP client for retries, rate limits and timeouts |
| Import | `lib/import.ts`, `lib/sync.ts` | CSV imports and API imports, both safe to repeat |
| Campaigns | `lib/campaigns` | Campaign spec, validation, approvals, guardrails, publishing |
| Automation | `lib/automation.ts` | Pre-approved rules, inside the same guardrails |
| AI | `lib/ai` | Chat with read-only tools, creative scoring, concepts and ad writing |
| Reports | `lib/reports.ts` | Daily, weekly, monthly; PDF, Excel, CSV |
| API | `lib/api` | One route table with role, input schema and rate limit per route |
| Screens | `app`, `components` | Pages in sidebar order. Components follow shadcn/ui conventions but are written here, so there is no generator step |

## Rules that numbers follow

- `null` means unavailable and is shown as "Not available". Zero means a measured zero.
- Revenue is Shopify net sales (before tax, after discounts and refunds) plus imported marketplace sales. Sales that ad platforms claim are never added together or into revenue.
- Blended ROAS = revenue / ad spend. MER = revenue / all marketing cost, including costs you import such as agency fees.
- CPA = Meta and Google spend / Shopify orders. CAC = the same spend / new customers. Blinkit is left out because its buyers are not visible.
- Profit is hidden when under 90% of sales have a product cost.
- An ad, ad set or campaign is judged only when there is enough data. Purchases are compared with what the target CPA would predict (Poisson), and ROAS is shown with an 80% likely range.
- Each platform is compared with its own average, and each Google channel with its own channel.

## Changing a live ad account

Only two paths exist, both in `lib/campaigns/actions.ts`:

1. A person requests a change or submits a campaign. A manager or higher approves it. The guardrails run on request and again right before sending: mode, step limit, one budget change per 20 hours, daily cap.
2. An approved rule runs, only in Controlled automation mode, with the same guardrails and a daily maximum.

New Meta campaigns are created paused, part by part. The result of each part is saved, so a retry continues instead of duplicating. The campaign is switched on last. If a platform does not answer clearly, publishing stops and asks a person to look, because repeating could create a second campaign. Google campaigns are sent in one request after a platform-side dry run.

## Database

46 tables in `db/migrations/001_init.sql`.

| Group | Tables |
| --- | --- |
| Accounts | organizations, users, roles, memberships, invitations, auth_sessions, brands |
| Connections | integrations, oauth_states, stores, ad_accounts, sync_logs, raw_records |
| Ads | campaigns, ad_sets, ads, creatives, creative_assets, daily_ad_metrics, ad_metric_breakdowns, reach_windows, entity_snapshots |
| Store | product_catalog, product_variants, inventory, customers, orders, order_items, payment_transactions, abandoned_checkouts, attribution_records, marketplace_sales |
| Site | sessions, funnel_events |
| Money | product_costs, marketing_costs |
| Decisions | campaign_recommendations, campaign_proposals, automation_rules, optimization_actions, approvals, alerts, notification_channels, reports, ai_analysis_history, audit_logs |

`raw_records` keeps platform responses apart from the cleaned tables. `entity_snapshots` keeps the daily state of campaigns, so budget and status history survives. Every table with `org_id` has forced row level security.

## Plan it was built to

1. Data model, isolation, sign-in and roles
2. Connectors, imports and sync
3. Metrics, audit, funnel, leaks, budget, alerts
4. Creative studio, AI assistant, reports
5. Campaign builder, approvals, automation
6. Screens, tests, deployment

What is left is in [STATUS.md](STATUS.md).
