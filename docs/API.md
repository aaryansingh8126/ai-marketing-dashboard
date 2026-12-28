# API reference

Generated from the route table by `npm run docs:api`. Do not edit by hand.

Base path: `/api/v1`. Responses are JSON unless a file is noted. Sign in with `POST /auth/login`; the session is an HttpOnly cookie. Every write must send an `Origin` header equal to `APP_URL`. The organization always comes from the session, never from the request, and a record of another organization returns 404.

Errors look like `{ "error": "plain sentence", "detail": {} }`: 401 not signed in, 403 role too low or wrong origin, 404 not found, 409 blocked by a safety rule or the current state, 422 invalid input, 429 too many requests, 502 the ad platform refused.

Roles, lowest first: viewer, analyst, manager, admin, owner.

## POST /auth/signup

Create a user and organization, and sign in.

Role: none (public). Limit: 5 requests per 3600 seconds

| Field | Type | Required |
| --- | --- | --- |
| name | string | yes |
| organization | string | yes |
| email | email | yes |
| password | string | yes |

## POST /auth/login

Sign in.

Role: none (public). Limit: 10 requests per 900 seconds

| Field | Type | Required |
| --- | --- | --- |
| email | email | yes |
| password | string | yes |

## POST /auth/logout

Sign out.

Role: viewer or higher

## POST /auth/accept-invite

Join an organization with an invitation token.

Role: none (public). Limit: 10 requests per 900 seconds

| Field | Type | Required |
| --- | --- | --- |
| token | string | yes |
| name | string | no |
| password | string | yes |

## GET /me

Current user, organizations and plan usage.

Role: viewer or higher

## POST /me/switch-organization

Switch to another organization you belong to.

Role: viewer or higher

| Field | Type | Required |
| --- | --- | --- |
| orgId | uuid | yes |

## POST /invitations

Invite a teammate. Returns a link; also emailed when SMTP is configured.

Role: admin or higher

| Field | Type | Required |
| --- | --- | --- |
| email | email | yes |
| role | "viewer" or "analyst" or "manager" or "admin" | yes |

## PATCH /members/:id

Change a teammate's role.

Role: admin or higher

| Field | Type | Required |
| --- | --- | --- |
| role | "viewer" or "analyst" or "manager" or "admin" | yes |

## DELETE /members/:id

Remove a teammate and end their sessions.

Role: admin or higher

## GET /brands

List brands.

Role: viewer or higher

## POST /brands

Add a brand.

Role: admin or higher

| Field | Type | Required |
| --- | --- | --- |
| name | string | yes |
| website | string,null | no |
| currency | string | no |
| timezone | string | no |
| target_roas | number or null | no |
| target_cpa | number or null | no |
| daily_budget_cap | number or null | no |
| guidelines | string | no |
| offers | string | no |
| reviews | string | no |
| personas | list of string | no |
| approved_domains | list of string | no |

## PATCH /brands/:id

Update brand details, targets and guidelines.

Role: admin or higher

| Field | Type | Required |
| --- | --- | --- |
| name | string | no |
| website | string,null | no |
| currency | string | no |
| timezone | string | no |
| target_roas | number or null | no |
| target_cpa | number or null | no |
| daily_budget_cap | number or null | no |
| guidelines | string | no |
| offers | string | no |
| reviews | string | no |
| personas | list of string | no |
| approved_domains | list of string | no |

## PUT /brands/:id/safety

Set operating mode, step limit and second approver.

Role: admin or higher

| Field | Type | Required |
| --- | --- | --- |
| mode | "read_only" or "assisted" or "automation" | yes |
| max_budget_change_pct | number | yes |
| require_second_approver | boolean | yes |
| automation_enabled | boolean | yes |

## POST /brands/:id/stop-automation

Emergency stop: turns automation off immediately.

Role: analyst or higher

## GET /brands/:id/integrations

Connection status, freshness and last error.

Role: viewer or higher

## POST /integrations/:id/select-account

Choose the ad account or property after OAuth.

Role: admin or higher

| Field | Type | Required |
| --- | --- | --- |
| accountId | string | yes |
| fxRate | number or null | no |

## POST /integrations/:id/sync

Refresh now. Pass backfillDays to import history again.

Role: analyst or higher

| Field | Type | Required |
| --- | --- | --- |
| backfillDays | integer | no |

## GET /integrations/:id/logs

Sync history with errors and warnings.

Role: viewer or higher

## DELETE /integrations/:id

Disconnect. Deletes saved access; add ?data=1 to delete imported data for this connection.

Role: admin or higher

## GET /integrations/:id/publish-options

Pages and pixels available for new Meta campaigns.

Role: analyst or higher

## GET /imports/:kind/template

Download a CSV template.

Role: viewer or higher

## POST /brands/:id/imports/:kind

Import a CSV (JSON body with the file text). All-or-nothing; re-importing replaces the same dates.

Role: analyst or higher

| Field | Type | Required |
| --- | --- | --- |
| csv | string | yes |

## GET /brands/:id/overview

KPIs for the period and the previous one. Query: range=today|yesterday|7d|14d|30d|90d|custom, from, to.

Role: viewer or higher

## GET /brands/:id/campaigns

Campaigns with metrics. Query: range=today|yesterday|7d|14d|30d|90d|custom, from, to.

Role: viewer or higher

## GET /brands/:id/audit

Campaign, ad set and ad audit. Query: range=today|yesterday|7d|14d|30d|90d|custom, from, to.

Role: viewer or higher

## GET /brands/:id/leaks

Ranked leaks across ads, site, checkout and tracking. Query: range=today|yesterday|7d|14d|30d|90d|custom, from, to.

Role: viewer or higher

## GET /brands/:id/funnel

Funnel stages. Query: range=today|yesterday|7d|14d|30d|90d|custom, from, to.

Role: viewer or higher

## GET /brands/:id/budget-plan

Budget recommendations. Query: range=today|yesterday|7d|14d|30d|90d|custom, from, to.

Role: viewer or higher

## GET /brands/:id/creatives

Creative rankings and patterns. Query: range=today|yesterday|7d|14d|30d|90d|custom, from, to.

Role: viewer or higher

## GET /brands/:id/products

Product sales and profit. Query: range=today|yesterday|7d|14d|30d|90d|custom, from, to.

Role: viewer or higher

## GET /brands/:id/export/:what

CSV download of orders, campaigns or products for the period.

Role: viewer or higher

## PUT /brands/:id/costs

Add or change a cost. Null SKU = default for every product; null channel = every channel.

Role: analyst or higher

| Field | Type | Required |
| --- | --- | --- |
| sku | string or null | yes |
| channel | "shopify" or "blinkit" or null | yes |
| effective_from | date | no |
| cogs | number or null | yes |
| cogs_pct | number or null | yes |
| packaging | number | no |
| shipping | number | no |
| other | number | no |
| gateway_pct | number | no |
| marketplace_pct | number | no |
| returns_pct | number | no |

## DELETE /costs/:id

Delete a cost.

Role: analyst or higher

## GET /brands/:id/changes

Requested changes and what happened to them, newest first.

Role: viewer or higher

## POST /brands/:id/changes

Request a change on one or more campaigns. Nothing is sent until it is approved.

Role: analyst or higher

| Field | Type | Required |
| --- | --- | --- |
| campaignIds | list of uuid | yes |
| type | "pause" or "resume" or "set_budget" or "rename" | yes |
| daily_budget | number | no |
| changePct | number | no |
| name | string | no |
| reason | string | no |

## POST /changes/:id/decision

Approve (and send) or reject a change.

Role: manager or higher

| Field | Type | Required |
| --- | --- | --- |
| approve | boolean | yes |
| note | string | no |

## POST /brands/:id/drafts

Save a new campaign draft.

Role: analyst or higher

| Field | Type | Required |
| --- | --- | --- |
| platform | "meta" or "google" or "blinkit" | yes |
| name | string | yes |
| objective | "Awareness" or "Traffic" or "Engagement" or "Leads" or "Sales" or "App promotion" | yes |
| funnel | "TOFU" or "MOFU" or "BOFU" | yes |
| persona | string | no |
| productId | uuid or null | no |
| product | string | no |
| offer | string | no |
| url | string | yes |
| dailyBudget | number | yes |
| integrationId | uuid or null | no |
| pageId | string | no |
| pixelId | string | no |
| countries | list of string | no |
| geoTargetIds | list of string | no |
| ageMin | integer | no |
| ageMax | integer | no |
| gender | "all" or "female" or "male" | no |
| audienceIds | list of string | no |
| placements | list of "facebook" or "instagram" or "messenger" or "audience_network" | no |
| advantageAudience | boolean | no |
| specialAdCategories | list of "HOUSING" or "EMPLOYMENT" or "FINANCIAL_PRODUCTS_SERVICES" or "ISSUES_ELECTIONS_POLITICS" | no |
| keywords | list of object | no |
| ads | list of object | no |
| rationale | string | no |
| ref | string | no |

## PUT /drafts/:id

Edit a draft. Any edit removes an earlier validation.

Role: analyst or higher

| Field | Type | Required |
| --- | --- | --- |
| platform | "meta" or "google" or "blinkit" | yes |
| name | string | yes |
| objective | "Awareness" or "Traffic" or "Engagement" or "Leads" or "Sales" or "App promotion" | yes |
| funnel | "TOFU" or "MOFU" or "BOFU" | yes |
| persona | string | no |
| productId | uuid or null | no |
| product | string | no |
| offer | string | no |
| url | string | yes |
| dailyBudget | number | yes |
| integrationId | uuid or null | no |
| pageId | string | no |
| pixelId | string | no |
| countries | list of string | no |
| geoTargetIds | list of string | no |
| ageMin | integer | no |
| ageMax | integer | no |
| gender | "all" or "female" or "male" | no |
| audienceIds | list of string | no |
| placements | list of "facebook" or "instagram" or "messenger" or "audience_network" | no |
| advantageAudience | boolean | no |
| specialAdCategories | list of "HOUSING" or "EMPLOYMENT" or "FINANCIAL_PRODUCTS_SERVICES" or "ISSUES_ELECTIONS_POLITICS" | no |
| keywords | list of object | no |
| ads | list of object | no |
| rationale | string | no |
| ref | string | no |

## DELETE /drafts/:id

Delete a draft that was not published.

Role: analyst or higher

## POST /drafts/:id/validate

Check URLs, copy, assets, targeting and budget, then submit for approval.

Role: analyst or higher

## POST /drafts/:id/decision

Final approval. Publishes through the platform API; confirm must equal the campaign name.

Role: manager or higher

| Field | Type | Required |
| --- | --- | --- |
| approve | boolean | yes |
| activate | boolean | no |
| confirm | string | no |
| note | string | no |

## POST /drafts/:id/reset

Clear an unclear publish result after checking the ad platform by hand.

Role: manager or higher

## GET /drafts/:id/export

Download a campaign plan as CSV (used for Blinkit).

Role: viewer or higher

## POST /brands/:id/rules

Create an automation rule. It starts turned off.

Role: admin or higher

| Field | Type | Required |
| --- | --- | --- |
| name | string | yes |
| spec | object | yes |

## PATCH /rules/:id

Approve and turn on, or turn off, a rule.

Role: admin or higher

| Field | Type | Required |
| --- | --- | --- |
| enabled | boolean | yes |

## DELETE /rules/:id

Delete a rule.

Role: admin or higher

## POST /brands/:id/chat

Ask the assistant. Answers use live account data through read-only tools.

Role: viewer or higher. Limit: 30 requests per 600 seconds

| Field | Type | Required |
| --- | --- | --- |
| messages | list of object | yes |

## POST /brands/:id/concepts

Generate creative concepts from winning patterns.

Role: analyst or higher. Limit: 30 requests per 600 seconds

| Field | Type | Required |
| --- | --- | --- |
| type | "hooks" or "static" or "ugc" or "founder" or "demo" or "comparison" or "testimonial" | yes |
| count | integer | no |
| productId | uuid | no |
| note | string | no |

## POST /brands/:id/creatives/:creativeId/score

Score one creative's quality with AI.

Role: analyst or higher. Limit: 200 requests per 3600 seconds

## PATCH /creatives/:id

Set creative tags by hand.

Role: analyst or higher

| Field | Type | Required |
| --- | --- | --- |
| hook | string or null | yes |
| angle | string or null | yes |
| persona | string or null | yes |
| product | string or null | yes |
| offer | string or null | yes |
| funnel_stage | "TOFU" or "MOFU" or "BOFU" or null | yes |

## PATCH /campaigns/:id

Label a campaign's funnel stage (kept in this app only).

Role: analyst or higher

| Field | Type | Required |
| --- | --- | --- |
| funnel_stage | "TOFU" or "MOFU" or "BOFU" or null | yes |

## POST /brands/:id/generate-ads

Write ads for a new campaign.

Role: analyst or higher. Limit: 30 requests per 600 seconds

| Field | Type | Required |
| --- | --- | --- |
| platform | "meta" or "google" or "blinkit" | yes |
| name | string | yes |
| objective | string | yes |
| funnel | "TOFU" or "MOFU" or "BOFU" | yes |
| persona | string | yes |
| productId | uuid or null | no |
| offer | string | yes |
| url | uri | yes |
| count | integer | yes |

## POST /alerts/:id/resolve

Mark an alert as handled. It opens again if the problem is still there.

Role: analyst or higher

## POST /brands/:id/analyse

Run alert detection now.

Role: analyst or higher. Limit: 10 requests per 600 seconds

## POST /brands/:id/check-links

Check every active ad's destination URL now.

Role: analyst or higher. Limit: 5 requests per 600 seconds

## POST /brands/:id/reports

Create or refresh a daily, weekly or monthly report.

Role: analyst or higher

| Field | Type | Required |
| --- | --- | --- |
| kind | "daily" or "weekly" or "monthly" | yes |

## GET /reports/:id/:format

Download a report: json, csv, xlsx or pdf.

Role: viewer or higher

## POST /notification-channels

Add an email or Slack destination and send a test message.

Role: admin or higher

| Field | Type | Required |
| --- | --- | --- |
| type | "email" or "slack" | yes |
| target | string | yes |
| min_level | "critical" or "high" or "medium" or "info" | no |

## DELETE /notification-channels/:id

Remove a destination.

Role: admin or higher

## Other endpoints

`GET /api/health` returns 200 when the database and Redis answer, otherwise 503. `GET /api/oauth/{shopify,meta,google,ga4}/start?brand=ID` and `/callback` run the account connection in the browser.
