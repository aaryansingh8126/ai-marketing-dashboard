# API reference

Generated from the route table by `npm run docs:api`. Do not edit by hand.

Base path: `/api/v1`. Responses are JSON unless a file is noted. Sign in with `POST /auth/login`; the session is an HttpOnly cookie. Every write must send an `Origin` header equal to `APP_URL`. The organization always comes from the session, never from the request, and a record of another organization returns 404.

Errors look like `{ "error": "plain sentence", "detail": {} }`: 401 not signed in, 403 permission missing or wrong origin, 404 not found, 409 blocked by a safety rule or the current state, 422 invalid input, 429 too many requests, 502 the ad platform refused.

Access is checked by permission, not by role name. Roles are named sets of permissions, listed in SYSTEM_ARCHITECTURE.md.

## POST /auth/signup

Create a user and organization, and sign in.

Needs: nothing (public). Limit: 5 requests per 3600 seconds

| Field | Type | Required |
| --- | --- | --- |
| name | string | yes |
| organization | string | yes |
| email | email | yes |
| password | string | yes |

## POST /auth/login

Sign in.

Needs: nothing (public). Limit: 10 requests per 900 seconds

| Field | Type | Required |
| --- | --- | --- |
| email | email | yes |
| password | string | yes |

## POST /auth/two-factor

Second step of signing in: a code from the authenticator app, or a recovery code.

Needs: nothing (public). Limit: 20 requests per 900 seconds

| Field | Type | Required |
| --- | --- | --- |
| challenge | string | yes |
| code | string | yes |

## POST /auth/forgot

Email a link to choose a new password. The answer is the same whether or not the address has an account.

Needs: nothing (public). Limit: 5 requests per 3600 seconds

| Field | Type | Required |
| --- | --- | --- |
| email | email | yes |

## POST /auth/reset

Choose a new password with the emailed link. Every device is signed out.

Needs: nothing (public). Limit: 10 requests per 900 seconds

| Field | Type | Required |
| --- | --- | --- |
| token | string | yes |
| password | string | yes |

## POST /auth/logout

Sign out.

Needs: the `read` permission (Viewer, Analyst, Finance Manager, Designer, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner)

## POST /auth/accept-invite

Join an organization with an invitation token.

Needs: nothing (public). Limit: 10 requests per 900 seconds

| Field | Type | Required |
| --- | --- | --- |
| token | string | yes |
| name | string | no |
| password | string | yes |

## GET /me

Current user, organizations and plan usage.

Needs: the `read` permission (Viewer, Analyst, Finance Manager, Designer, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner)

## POST /me/switch-organization

Switch to another organization you belong to.

Needs: the `read` permission (Viewer, Analyst, Finance Manager, Designer, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner)

| Field | Type | Required |
| --- | --- | --- |
| orgId | uuid | yes |

## POST /me/password

Change your password. Your other devices are signed out.

Needs: the `read` permission (Viewer, Analyst, Finance Manager, Designer, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner). Limit: 20 requests per 900 seconds

| Field | Type | Required |
| --- | --- | --- |
| current | string | yes |
| password | string | yes |

## POST /me/two-factor/start

Begin two-factor setup. Returns the key and a QR code; nothing changes until it is confirmed.

Needs: the `read` permission (Viewer, Analyst, Finance Manager, Designer, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner). Limit: 20 requests per 900 seconds

| Field | Type | Required |
| --- | --- | --- |
| password | string | yes |

## POST /me/two-factor/confirm

Turn two-factor on with a first code. Returns ten recovery codes, shown only once.

Needs: the `read` permission (Viewer, Analyst, Finance Manager, Designer, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner). Limit: 20 requests per 900 seconds

| Field | Type | Required |
| --- | --- | --- |
| code | string | yes |

## POST /me/two-factor/off

Turn two-factor off. Needs the password and a code.

Needs: the `read` permission (Viewer, Analyst, Finance Manager, Designer, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner). Limit: 10 requests per 900 seconds

| Field | Type | Required |
| --- | --- | --- |
| password | string | yes |
| code | string | yes |

## POST /invitations

Invite a teammate. Returns a link; also emailed when SMTP is configured.

Needs: the `manage` permission (Marketing Director, Organization Owner)

| Field | Type | Required |
| --- | --- | --- |
| email | email | yes |
| role | "viewer" or "analyst" or "finance_manager" or "designer" or "creative_strategist" or "performance_marketer" or "marketing_director" | yes |

## PATCH /members/:id

Change a teammate's role.

Needs: the `manage` permission (Marketing Director, Organization Owner)

| Field | Type | Required |
| --- | --- | --- |
| role | "viewer" or "analyst" or "finance_manager" or "designer" or "creative_strategist" or "performance_marketer" or "marketing_director" | yes |

## DELETE /members/:id

Remove a teammate and end their sessions.

Needs: the `manage` permission (Marketing Director, Organization Owner)

## GET /brands

List brands.

Needs: the `read` permission (Viewer, Analyst, Finance Manager, Designer, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner)

## POST /brands

Add a brand.

Needs: the `manage` permission (Marketing Director, Organization Owner)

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
| template | "drink-mateya" or "rave" or "swing-saga" or "boca-raton-maids" or "auto-computer-performance" or null | no |

## PATCH /brands/:id

Update brand details, targets and guidelines.

Needs: the `manage` permission (Marketing Director, Organization Owner)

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

Needs: the `manage` permission (Marketing Director, Organization Owner)

| Field | Type | Required |
| --- | --- | --- |
| mode | "read_only" or "assisted" or "automation" | yes |
| max_budget_change_pct | number | yes |
| require_second_approver | boolean | yes |
| automation_enabled | boolean | yes |

## POST /brands/:id/stop-automation

Emergency stop: turns automation off immediately.

Needs: the `work` permission (Analyst, Finance Manager, Designer, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner)

## GET /brands/:id/integrations

Connection status, freshness and last error.

Needs: the `read` permission (Viewer, Analyst, Finance Manager, Designer, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner)

## POST /integrations/:id/select-account

Choose the ad account or property after OAuth.

Needs: the `connect` permission (Marketing Director, Organization Owner)

| Field | Type | Required |
| --- | --- | --- |
| accountId | string | yes |
| fxRate | number or null | no |

## POST /integrations/:id/sync

Refresh now. Pass backfillDays to import history again.

Needs: the `data` permission (Analyst, Finance Manager, Performance Marketer, Marketing Director, Organization Owner)

| Field | Type | Required |
| --- | --- | --- |
| backfillDays | integer | no |

## GET /integrations/:id/logs

Sync history with errors and warnings.

Needs: the `read` permission (Viewer, Analyst, Finance Manager, Designer, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner)

## DELETE /integrations/:id

Disconnect. Deletes saved access; add ?data=1 to delete imported data for this connection.

Needs: the `connect` permission (Marketing Director, Organization Owner)

## GET /integrations/:id/publish-options

Pages and pixels available for new Meta campaigns.

Needs: the `campaigns` permission (Performance Marketer, Marketing Director, Organization Owner)

## GET /imports/:kind/template

Download a CSV template.

Needs: the `read` permission (Viewer, Analyst, Finance Manager, Designer, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner)

## POST /brands/:id/imports/:kind

Import a CSV (csv) or Excel file (xlsx, base64). All-or-nothing; re-importing replaces the same dates. mapping matches our columns to the file's headers; force imports a file that was imported before.

Needs: the `data` permission (Analyst, Finance Manager, Performance Marketer, Marketing Director, Organization Owner)

| Field | Type | Required |
| --- | --- | --- |
| csv | string | no |
| xlsx | string | no |
| filename | string | no |
| mapping | object | no |
| force | boolean | no |

## GET /brands/:id/import-sources

Files read from a web address on a schedule. The address itself is never returned, only its website.

Needs: the `read` permission (Viewer, Analyst, Finance Manager, Designer, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner)

## POST /brands/:id/import-sources

Read a CSV or Excel file from a public https address every day (24) or week (168). It is read once now, and saved only if that works.

Needs: the `data` permission (Analyst, Finance Manager, Performance Marketer, Marketing Director, Organization Owner). Limit: 30 requests per 3600 seconds

| Field | Type | Required |
| --- | --- | --- |
| kind | string | yes |
| name | string | yes |
| url | string | yes |
| mapping | object | no |
| everyHours | number or number | no |

## POST /import-sources/:id/run

Read the file now.

Needs: the `data` permission (Analyst, Finance Manager, Performance Marketer, Marketing Director, Organization Owner). Limit: 30 requests per 3600 seconds

## DELETE /import-sources/:id

Stop reading a file. Data already imported stays.

Needs: the `data` permission (Analyst, Finance Manager, Performance Marketer, Marketing Director, Organization Owner)

## GET /privacy-requests

Requests from Shopify to see or erase a customer's data.

Needs: the `connect` permission (Marketing Director, Organization Owner)

## POST /privacy-requests/:id/done

Mark a data request as answered. The copy of the customer number kept for it is deleted.

Needs: the `connect` permission (Marketing Director, Organization Owner)

## POST /integrations/:id/media

Upload one image or video to the Meta ad account's library. Send the file itself as the body, with its name in ?name=. Refused in Analysis Only mode.

Needs: the `campaigns` permission (Performance Marketer, Marketing Director, Organization Owner). Limit: 60 requests per 3600 seconds

## POST /brands/:id/files

Keep an image or video for the team. Send the file itself as the body, with its name in ?name=. Nothing is sent to an ad platform.

Needs: the `create` permission (Designer, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner). Limit: 200 requests per 3600 seconds

## GET /brands/:id/files

Images and videos uploaded by the team.

Needs: the `read` permission (Viewer, Analyst, Finance Manager, Designer, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner)

## GET /files/:id/content

The file itself. Supports Range, so a video can start anywhere.

Needs: the `read` permission (Viewer, Analyst, Finance Manager, Designer, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner)

## PATCH /files/:id

Rename a file.

Needs: the `create` permission (Designer, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner)

| Field | Type | Required |
| --- | --- | --- |
| name | string | yes |

## DELETE /files/:id

Delete a file here. A copy already sent to an ad account stays there.

Needs: the `create` permission (Designer, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner)

## POST /files/:id/send

Copy a file to a Meta ad account's library, for use in an ad. Refused in Analysis Only mode.

Needs: the `campaigns` permission (Performance Marketer, Marketing Director, Organization Owner). Limit: 60 requests per 3600 seconds

| Field | Type | Required |
| --- | --- | --- |
| integrationId | uuid | yes |

## GET /integrations/:id/media

Files uploaded from here to this ad account.

Needs: the `read` permission (Viewer, Analyst, Finance Manager, Designer, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner)

## GET /integrations/:id/media/:video

Whether Meta has finished preparing a video, and its thumbnail.

Needs: the `campaigns` permission (Performance Marketer, Marketing Director, Organization Owner)

## GET /brands/:id/overview

KPIs for the period and the previous one. Query: range=today|yesterday|3d|7d|14d|30d|60d|90d|month|lastmonth|custom, from, to.

Needs: the `read` permission (Viewer, Analyst, Finance Manager, Designer, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner)

## GET /brands/:id/campaigns

Campaigns with metrics. Query: range=today|yesterday|3d|7d|14d|30d|60d|90d|month|lastmonth|custom, from, to.

Needs: the `read` permission (Viewer, Analyst, Finance Manager, Designer, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner)

## GET /brands/:id/audit

Campaign, ad set and ad audit. Query: range=today|yesterday|3d|7d|14d|30d|60d|90d|month|lastmonth|custom, from, to.

Needs: the `read` permission (Viewer, Analyst, Finance Manager, Designer, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner)

## GET /brands/:id/leaks

Ranked leaks across ads, site, checkout and tracking. Query: range=today|yesterday|3d|7d|14d|30d|60d|90d|month|lastmonth|custom, from, to.

Needs: the `read` permission (Viewer, Analyst, Finance Manager, Designer, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner)

## GET /brands/:id/funnel

Funnel stages. Query: range=today|yesterday|3d|7d|14d|30d|60d|90d|month|lastmonth|custom, from, to.

Needs: the `read` permission (Viewer, Analyst, Finance Manager, Designer, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner)

## GET /brands/:id/budget-plan

Budget recommendations. Query: range=today|yesterday|3d|7d|14d|30d|60d|90d|month|lastmonth|custom, from, to.

Needs: the `read` permission (Viewer, Analyst, Finance Manager, Designer, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner)

## GET /brands/:id/creatives

Creative rankings and patterns. Query: range=today|yesterday|3d|7d|14d|30d|60d|90d|month|lastmonth|custom, from, to.

Needs: the `read` permission (Viewer, Analyst, Finance Manager, Designer, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner)

## GET /brands/:id/product-interest

Product views, carts and purchases that Google Analytics recorded. Query: range=today|yesterday|3d|7d|14d|30d|60d|90d|month|lastmonth|custom, from, to.

Needs: the `read` permission (Viewer, Analyst, Finance Manager, Designer, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner)

## GET /brands/:id/products

Product sales and profit. Query: range=today|yesterday|3d|7d|14d|30d|60d|90d|month|lastmonth|custom, from, to.

Needs: the `read` permission (Viewer, Analyst, Finance Manager, Designer, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner)

## GET /brands/:id/export/:what

CSV download of orders, campaigns or products for the period.

Needs: the `export` permission (Analyst, Finance Manager, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner)

## PUT /brands/:id/costs

Add or change a cost. Null SKU = default for every product; null channel = every channel.

Needs: the `data` permission (Analyst, Finance Manager, Performance Marketer, Marketing Director, Organization Owner)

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

Needs: the `data` permission (Analyst, Finance Manager, Performance Marketer, Marketing Director, Organization Owner)

## GET /brands/:id/changes

Requested changes and what happened to them, newest first.

Needs: the `read` permission (Viewer, Analyst, Finance Manager, Designer, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner)

## POST /brands/:id/changes

Request a change on one or more campaigns. Nothing is sent until it is approved.

Needs: the `campaigns` permission (Performance Marketer, Marketing Director, Organization Owner)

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

Needs: the `approve` permission (Marketing Director, Organization Owner)

| Field | Type | Required |
| --- | --- | --- |
| approve | boolean | yes |
| note | string | no |

## POST /brands/:id/drafts

Save a new campaign draft.

Needs: the `campaigns` permission (Performance Marketer, Marketing Director, Organization Owner)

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

Needs: the `campaigns` permission (Performance Marketer, Marketing Director, Organization Owner)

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

Needs: the `campaigns` permission (Performance Marketer, Marketing Director, Organization Owner)

## POST /drafts/:id/validate

Check URLs, copy, assets, targeting and budget, then submit for approval.

Needs: the `campaigns` permission (Performance Marketer, Marketing Director, Organization Owner)

## POST /drafts/:id/decision

Final approval. Publishes through the platform API; confirm must equal the campaign name.

Needs: the `approve` permission (Marketing Director, Organization Owner)

| Field | Type | Required |
| --- | --- | --- |
| approve | boolean | yes |
| activate | boolean | no |
| confirm | string | no |
| note | string | no |

## POST /drafts/:id/reset

Clear an unclear publish result after checking the ad platform by hand.

Needs: the `approve` permission (Marketing Director, Organization Owner)

## GET /drafts/:id/export

Download a campaign plan as CSV (used for Blinkit).

Needs: the `export` permission (Analyst, Finance Manager, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner)

## POST /brands/:id/rules

Create an automation rule. It starts turned off.

Needs: the `manage` permission (Marketing Director, Organization Owner)

| Field | Type | Required |
| --- | --- | --- |
| name | string | yes |
| spec | object | yes |

## PATCH /rules/:id

Approve and turn on, or turn off, a rule.

Needs: the `manage` permission (Marketing Director, Organization Owner)

| Field | Type | Required |
| --- | --- | --- |
| enabled | boolean | yes |

## DELETE /rules/:id

Delete a rule.

Needs: the `manage` permission (Marketing Director, Organization Owner)

## POST /brands/:id/chat

Ask the assistant. Answers use live account data through read-only tools.

Needs: the `read` permission (Viewer, Analyst, Finance Manager, Designer, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner). Limit: 30 requests per 600 seconds

| Field | Type | Required |
| --- | --- | --- |
| messages | list of object | yes |

## POST /brands/:id/concepts

Generate creative concepts from winning patterns.

Needs: the `create` permission (Designer, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner). Limit: 30 requests per 600 seconds

| Field | Type | Required |
| --- | --- | --- |
| type | "hooks" or "static" or "ugc" or "founder" or "demo" or "comparison" or "testimonial" | yes |
| count | integer | no |
| productId | uuid | no |
| note | string | no |

## POST /brands/:id/creatives/:creativeId/score

Score one creative's quality with AI.

Needs: the `create` permission (Designer, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner). Limit: 200 requests per 3600 seconds

## PATCH /creatives/:id

Set creative tags by hand.

Needs: the `create` permission (Designer, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner)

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

Needs: the `campaigns` permission (Performance Marketer, Marketing Director, Organization Owner)

| Field | Type | Required |
| --- | --- | --- |
| funnel_stage | "TOFU" or "MOFU" or "BOFU" or null | yes |

## POST /brands/:id/generate-ads

Write ads for a new campaign.

Needs: the `campaigns` permission (Performance Marketer, Marketing Director, Organization Owner). Limit: 30 requests per 600 seconds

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

Needs: the `work` permission (Analyst, Finance Manager, Designer, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner)

## POST /brands/:id/analyse

Run alert detection now.

Needs: the `data` permission (Analyst, Finance Manager, Performance Marketer, Marketing Director, Organization Owner). Limit: 10 requests per 600 seconds

## POST /brands/:id/check-links

Check every active ad's destination URL now.

Needs: the `data` permission (Analyst, Finance Manager, Performance Marketer, Marketing Director, Organization Owner). Limit: 5 requests per 600 seconds

## POST /brands/:id/reports

Create or refresh a daily, weekly or monthly report.

Needs: the `data` permission (Analyst, Finance Manager, Performance Marketer, Marketing Director, Organization Owner)

| Field | Type | Required |
| --- | --- | --- |
| kind | "daily" or "weekly" or "monthly" | yes |

## GET /reports/:id/:format

Download a report: json, csv, xlsx or pdf.

Needs: the `export` permission (Analyst, Finance Manager, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner)

## POST /notification-channels

Add an email or Slack destination and send a test message.

Needs: the `manage` permission (Marketing Director, Organization Owner)

| Field | Type | Required |
| --- | --- | --- |
| type | "email" or "slack" | yes |
| target | string | yes |
| min_level | "critical" or "high" or "medium" or "info" | no |

## DELETE /notification-channels/:id

Remove a destination.

Needs: the `manage` permission (Marketing Director, Organization Owner)

## GET /brands/:id/personas

List: personas.

Needs: the `read` permission (Viewer, Analyst, Finance Manager, Designer, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner)

## POST /brands/:id/personas

Add a persona.

Needs: the `create` permission (Designer, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner)

| Field | Type | Required |
| --- | --- | --- |
| name | string | yes |
| segment | string or null | no |
| funnel_stage | "TOFU" or "MOFU" or "BOFU" or null | no |
| problem | string or null | no |
| desire | string or null | no |
| objections | string or null | no |
| motivation | string or null | no |
| buying_trigger | string or null | no |
| trust_factor | string or null | no |
| preferred_format | string or null | no |
| message | string or null | no |
| evidence | string or null | no |

## PATCH /personas/:id

Change a persona.

Needs: the `create` permission (Designer, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner)

| Field | Type | Required |
| --- | --- | --- |
| name | string | no |
| segment | string or null | no |
| funnel_stage | "TOFU" or "MOFU" or "BOFU" or null | no |
| problem | string or null | no |
| desire | string or null | no |
| objections | string or null | no |
| motivation | string or null | no |
| buying_trigger | string or null | no |
| trust_factor | string or null | no |
| preferred_format | string or null | no |
| message | string or null | no |
| evidence | string or null | no |

## DELETE /personas/:id

Remove a persona (kept in the database, hidden from the app).

Needs: the `create` permission (Designer, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner)

## GET /brands/:id/offers

List: offers.

Needs: the `read` permission (Viewer, Analyst, Finance Manager, Designer, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner)

## POST /brands/:id/offers

Add a offer.

Needs: the `create` permission (Designer, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner)

| Field | Type | Required |
| --- | --- | --- |
| name | string | yes |
| type | "percent_off" or "flat_off" or "bogo" or "buy_x_get_y" or "bundle" or "free_gift" or "free_shipping" or "threshold" or "subscription" or "first_order" or "seasonal" | yes |
| status | "idea" or "approved" or "live" or "ended" or "rejected" or null | no |
| price | number or null | no |
| unit_cost | number or null | no |
| variable_cost | number or null | no |
| discount_pct | number or null | no |
| discount_amount | number or null | no |
| units_bought | number or null | no |
| units_free | number or null | no |
| gift_cost | number or null | no |
| threshold | number or null | no |
| expected_cpa | number or null | no |
| starts_on | date or null | no |
| ends_on | date or null | no |
| terms | string or null | no |

## PATCH /offers/:id

Change a offer.

Needs: the `create` permission (Designer, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner)

| Field | Type | Required |
| --- | --- | --- |
| name | string | no |
| type | "percent_off" or "flat_off" or "bogo" or "buy_x_get_y" or "bundle" or "free_gift" or "free_shipping" or "threshold" or "subscription" or "first_order" or "seasonal" | no |
| status | "idea" or "approved" or "live" or "ended" or "rejected" or null | no |
| price | number or null | no |
| unit_cost | number or null | no |
| variable_cost | number or null | no |
| discount_pct | number or null | no |
| discount_amount | number or null | no |
| units_bought | number or null | no |
| units_free | number or null | no |
| gift_cost | number or null | no |
| threshold | number or null | no |
| expected_cpa | number or null | no |
| starts_on | date or null | no |
| ends_on | date or null | no |
| terms | string or null | no |

## DELETE /offers/:id

Remove a offer (kept in the database, hidden from the app).

Needs: the `create` permission (Designer, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner)

## GET /brands/:id/briefs

List: creative briefs.

Needs: the `read` permission (Viewer, Analyst, Finance Manager, Designer, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner)

## POST /brands/:id/briefs

Add a creative brief.

Needs: the `create` permission (Designer, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner)

| Field | Type | Required |
| --- | --- | --- |
| title | string | yes |
| stage | "idea" or "brief" or "script" or "design" or "review" or "approved" or "exported" or "assigned" or "analysis" or null | no |
| format | "UGC video" or "Founder video" or "Product demo" or "Testimonial" or "Problem and solution" or "Before and after" or "Comparison" or "Unboxing" or "Static image" or "Carousel" or "Reel" or "Story" or "Offer card" or "Listicle" or "Explainer" or null | no |
| funnel_stage | "TOFU" or "MOFU" or "BOFU" or null | no |
| hook | string or null | no |
| angle | string or null | no |
| persona | string or null | no |
| batch | string or null | no |
| hypothesis | string or null | no |
| concept | string or null | no |
| script | string or null | no |
| design_prompt | string or null | no |
| primary_text | string or null | no |
| headline | string or null | no |
| cta | string or null | no |
| utm_content | string or null | no |
| asset_url | string or null | no |
| campaign_id | uuid or null | no |
| ad_id | uuid or null | no |
| owner_id | uuid or null | no |
| due_on | date or null | no |

## PATCH /briefs/:id

Change a creative brief.

Needs: the `create` permission (Designer, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner)

| Field | Type | Required |
| --- | --- | --- |
| title | string | no |
| stage | "idea" or "brief" or "script" or "design" or "review" or "approved" or "exported" or "assigned" or "analysis" or null | no |
| format | "UGC video" or "Founder video" or "Product demo" or "Testimonial" or "Problem and solution" or "Before and after" or "Comparison" or "Unboxing" or "Static image" or "Carousel" or "Reel" or "Story" or "Offer card" or "Listicle" or "Explainer" or null | no |
| funnel_stage | "TOFU" or "MOFU" or "BOFU" or null | no |
| hook | string or null | no |
| angle | string or null | no |
| persona | string or null | no |
| batch | string or null | no |
| hypothesis | string or null | no |
| concept | string or null | no |
| script | string or null | no |
| design_prompt | string or null | no |
| primary_text | string or null | no |
| headline | string or null | no |
| cta | string or null | no |
| utm_content | string or null | no |
| asset_url | string or null | no |
| campaign_id | uuid or null | no |
| ad_id | uuid or null | no |
| owner_id | uuid or null | no |
| due_on | date or null | no |

## DELETE /briefs/:id

Remove a creative brief (kept in the database, hidden from the app).

Needs: the `create` permission (Designer, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner)

## GET /brands/:id/copy

List: copy library.

Needs: the `read` permission (Viewer, Analyst, Finance Manager, Designer, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner)

## POST /brands/:id/copy

Add a copy line.

Needs: the `create` permission (Designer, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner)

| Field | Type | Required |
| --- | --- | --- |
| platform | "meta" or "google" or "retail" or "email" or "whatsapp" or "website" | yes |
| kind | "primary_text" or "headline" or "description" or "cta" or "keyword" or "sitelink" or "callout" or "product_title" or "bullet" or "subject" or "message" or "section" | yes |
| body | string | yes |
| status | "draft" or "approved" or "rejected" or "retired" or null | no |
| angle | string or null | no |
| persona | string or null | no |

## PATCH /copy/:id

Change a copy line.

Needs: the `create` permission (Designer, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner)

| Field | Type | Required |
| --- | --- | --- |
| platform | "meta" or "google" or "retail" or "email" or "whatsapp" or "website" | no |
| kind | "primary_text" or "headline" or "description" or "cta" or "keyword" or "sitelink" or "callout" or "product_title" or "bullet" or "subject" or "message" or "section" | no |
| body | string | no |
| status | "draft" or "approved" or "rejected" or "retired" or null | no |
| angle | string or null | no |
| persona | string or null | no |

## DELETE /copy/:id

Remove a copy line (kept in the database, hidden from the app).

Needs: the `create` permission (Designer, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner)

## GET /brands/:id/experiments

List: experiments.

Needs: the `read` permission (Viewer, Analyst, Finance Manager, Designer, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner)

## POST /brands/:id/experiments

Add a experiment.

Needs: the `create` permission (Designer, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner)

| Field | Type | Required |
| --- | --- | --- |
| name | string | yes |
| hypothesis | string | yes |
| url | string or null | no |
| change | string or null | no |
| metric | string or null | no |
| status | "planned" or "approved" or "running" or "won" or "lost" or "inconclusive" or null | no |
| starts_on | date or null | no |
| ends_on | date or null | no |
| result | string or null | no |

## PATCH /experiments/:id

Change a experiment.

Needs: the `create` permission (Designer, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner)

| Field | Type | Required |
| --- | --- | --- |
| name | string | no |
| hypothesis | string | no |
| url | string or null | no |
| change | string or null | no |
| metric | string or null | no |
| status | "planned" or "approved" or "running" or "won" or "lost" or "inconclusive" or null | no |
| starts_on | date or null | no |
| ends_on | date or null | no |
| result | string or null | no |

## DELETE /experiments/:id

Remove a experiment (kept in the database, hidden from the app).

Needs: the `create` permission (Designer, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner)

## GET /brands/:id/keywords

List: keywords.

Needs: the `read` permission (Viewer, Analyst, Finance Manager, Designer, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner)

## POST /brands/:id/keywords

Add a keyword.

Needs: the `create` permission (Designer, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner)

| Field | Type | Required |
| --- | --- | --- |
| keyword | string | yes |
| intent | "informational" or "commercial" or "transactional" or "navigational" or "local" or null | no |
| cluster | string or null | no |
| target_url | string or null | no |
| priority | "high" or "medium" or "low" or null | no |
| status | "research" or "mapped" or "content" or "live" or "tracking" or null | no |
| volume | number or null | no |
| volume_source | string or null | no |

## PATCH /keywords/:id

Change a keyword.

Needs: the `create` permission (Designer, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner)

| Field | Type | Required |
| --- | --- | --- |
| keyword | string | no |
| intent | "informational" or "commercial" or "transactional" or "navigational" or "local" or null | no |
| cluster | string or null | no |
| target_url | string or null | no |
| priority | "high" or "medium" or "low" or null | no |
| status | "research" or "mapped" or "content" or "live" or "tracking" or null | no |
| volume | number or null | no |
| volume_source | string or null | no |

## DELETE /keywords/:id

Remove a keyword (kept in the database, hidden from the app).

Needs: the `create` permission (Designer, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner)

## GET /brands/:id/content

List: content.

Needs: the `read` permission (Viewer, Analyst, Finance Manager, Designer, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner)

## POST /brands/:id/content

Add a content item.

Needs: the `create` permission (Designer, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner)

| Field | Type | Required |
| --- | --- | --- |
| title | string | yes |
| kind | "article" or "product_page" or "collection_page" or "service_page" or "location_page" or "faq" or "comparison" or "guide" or null | no |
| stage | "keyword" or "brief" or "outline" or "draft" or "review" or "approved" or "published" or "tracking" or null | no |
| keyword | string or null | no |
| answer | string or null | no |
| brief | string or null | no |
| url | string or null | no |
| owner_id | uuid or null | no |
| due_on | date or null | no |

## PATCH /content/:id

Change a content item.

Needs: the `create` permission (Designer, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner)

| Field | Type | Required |
| --- | --- | --- |
| title | string | no |
| kind | "article" or "product_page" or "collection_page" or "service_page" or "location_page" or "faq" or "comparison" or "guide" or null | no |
| stage | "keyword" or "brief" or "outline" or "draft" or "review" or "approved" or "published" or "tracking" or null | no |
| keyword | string or null | no |
| answer | string or null | no |
| brief | string or null | no |
| url | string or null | no |
| owner_id | uuid or null | no |
| due_on | date or null | no |

## DELETE /content/:id

Remove a content item (kept in the database, hidden from the app).

Needs: the `create` permission (Designer, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner)

## GET /brands/:id/competitors

List: competitors.

Needs: the `read` permission (Viewer, Analyst, Finance Manager, Designer, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner)

## POST /brands/:id/competitors

Add a competitor.

Needs: the `create` permission (Designer, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner)

| Field | Type | Required |
| --- | --- | --- |
| name | string | yes |
| website | string or null | no |
| country | string or null | no |
| positioning | string or null | no |
| pricing_notes | string or null | no |
| offer_notes | string or null | no |
| strengths | string or null | no |
| gaps | string or null | no |

## PATCH /competitors/:id

Change a competitor.

Needs: the `create` permission (Designer, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner)

| Field | Type | Required |
| --- | --- | --- |
| name | string | no |
| website | string or null | no |
| country | string or null | no |
| positioning | string or null | no |
| pricing_notes | string or null | no |
| offer_notes | string or null | no |
| strengths | string or null | no |
| gaps | string or null | no |

## DELETE /competitors/:id

Remove a competitor (kept in the database, hidden from the app).

Needs: the `create` permission (Designer, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner)

## GET /brands/:id/competitor-ads

List: observed ads.

Needs: the `read` permission (Viewer, Analyst, Finance Manager, Designer, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner)

## POST /brands/:id/competitor-ads

Add a competitor ad.

Needs: the `create` permission (Designer, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner)

| Field | Type | Required |
| --- | --- | --- |
| competitor_id | uuid | yes |
| source_url | string or null | no |
| format | "UGC video" or "Founder video" or "Product demo" or "Testimonial" or "Problem and solution" or "Before and after" or "Comparison" or "Unboxing" or "Static image" or "Carousel" or "Reel" or "Story" or "Offer card" or "Listicle" or "Explainer" or null | no |
| hook | string or null | no |
| angle | string or null | no |
| offer | string or null | no |
| first_seen | date or null | no |
| notes | string or null | no |

## PATCH /competitor-ads/:id

Change a competitor ad.

Needs: the `create` permission (Designer, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner)

| Field | Type | Required |
| --- | --- | --- |
| competitor_id | uuid | no |
| source_url | string or null | no |
| format | "UGC video" or "Founder video" or "Product demo" or "Testimonial" or "Problem and solution" or "Before and after" or "Comparison" or "Unboxing" or "Static image" or "Carousel" or "Reel" or "Story" or "Offer card" or "Listicle" or "Explainer" or null | no |
| hook | string or null | no |
| angle | string or null | no |
| offer | string or null | no |
| first_seen | date or null | no |
| notes | string or null | no |

## DELETE /competitor-ads/:id

Remove a competitor ad (kept in the database, hidden from the app).

Needs: the `create` permission (Designer, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner)

## GET /brands/:id/projects

List: projects.

Needs: the `read` permission (Viewer, Analyst, Finance Manager, Designer, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner)

## POST /brands/:id/projects

Add a project.

Needs: the `work` permission (Analyst, Finance Manager, Designer, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner)

| Field | Type | Required |
| --- | --- | --- |
| name | string | yes |
| type | "campaign" or "creative_production" or "product_launch" or "website_cro" or "seo" or "retail_media" or "email_whatsapp" or "brand" or "research" or "other" or null | no |
| status | "planning" or "active" or "on_hold" or "completed" or "cancelled" or null | no |
| priority | "high" or "medium" or "low" or null | no |
| owner_id | uuid or null | no |
| starts_on | date or null | no |
| due_on | date or null | no |
| budget | number or null | no |
| description | string or null | no |

## PATCH /projects/:id

Change a project.

Needs: the `work` permission (Analyst, Finance Manager, Designer, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner)

| Field | Type | Required |
| --- | --- | --- |
| name | string | no |
| type | "campaign" or "creative_production" or "product_launch" or "website_cro" or "seo" or "retail_media" or "email_whatsapp" or "brand" or "research" or "other" or null | no |
| status | "planning" or "active" or "on_hold" or "completed" or "cancelled" or null | no |
| priority | "high" or "medium" or "low" or null | no |
| owner_id | uuid or null | no |
| starts_on | date or null | no |
| due_on | date or null | no |
| budget | number or null | no |
| description | string or null | no |

## DELETE /projects/:id

Remove a project (kept in the database, hidden from the app).

Needs: the `work` permission (Analyst, Finance Manager, Designer, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner)

## GET /brands/:id/milestones

List: milestones.

Needs: the `read` permission (Viewer, Analyst, Finance Manager, Designer, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner)

## POST /brands/:id/milestones

Add a milestone.

Needs: the `work` permission (Analyst, Finance Manager, Designer, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner)

| Field | Type | Required |
| --- | --- | --- |
| project_id | uuid | yes |
| name | string | yes |
| due_on | date or null | no |
| done | boolean,null | no |

## PATCH /milestones/:id

Change a milestone.

Needs: the `work` permission (Analyst, Finance Manager, Designer, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner)

| Field | Type | Required |
| --- | --- | --- |
| project_id | uuid | no |
| name | string | no |
| due_on | date or null | no |
| done | boolean,null | no |

## DELETE /milestones/:id

Remove a milestone (kept in the database, hidden from the app).

Needs: the `work` permission (Analyst, Finance Manager, Designer, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner)

## GET /brands/:id/tasks

List: tasks.

Needs: the `read` permission (Viewer, Analyst, Finance Manager, Designer, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner)

## POST /brands/:id/tasks

Add a task.

Needs: the `work` permission (Analyst, Finance Manager, Designer, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner)

| Field | Type | Required |
| --- | --- | --- |
| title | string | yes |
| project_id | uuid or null | no |
| status | "todo" or "in_progress" or "in_review" or "approved" or "completed" or "blocked" or null | no |
| priority | "high" or "medium" or "low" or null | no |
| assignee_id | uuid or null | no |
| starts_on | date or null | no |
| due_on | date or null | no |
| milestone_id | uuid or null | no |
| depends_on | uuid or null | no |
| description | string or null | no |
| source | string or null | no |
| evidence | string or null | no |
| evidence_url | string or null | no |

## PATCH /tasks/:id

Change a task.

Needs: the `work` permission (Analyst, Finance Manager, Designer, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner)

| Field | Type | Required |
| --- | --- | --- |
| title | string | no |
| project_id | uuid or null | no |
| status | "todo" or "in_progress" or "in_review" or "approved" or "completed" or "blocked" or null | no |
| priority | "high" or "medium" or "low" or null | no |
| assignee_id | uuid or null | no |
| starts_on | date or null | no |
| due_on | date or null | no |
| milestone_id | uuid or null | no |
| depends_on | uuid or null | no |
| description | string or null | no |
| source | string or null | no |
| evidence | string or null | no |
| evidence_url | string or null | no |

## DELETE /tasks/:id

Remove a task (kept in the database, hidden from the app).

Needs: the `work` permission (Analyst, Finance Manager, Designer, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner)

## GET /brands/:id/project-links

List: files and campaigns.

Needs: the `read` permission (Viewer, Analyst, Finance Manager, Designer, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner)

## POST /brands/:id/project-links

Add a link.

Needs: the `work` permission (Analyst, Finance Manager, Designer, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner)

| Field | Type | Required |
| --- | --- | --- |
| project_id | uuid | yes |
| title | string | yes |
| kind | "document" or "asset" or "campaign" or null | no |
| url | string or null | no |
| campaign_id | uuid or null | no |

## PATCH /project-links/:id

Change a link.

Needs: the `work` permission (Analyst, Finance Manager, Designer, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner)

| Field | Type | Required |
| --- | --- | --- |
| project_id | uuid | no |
| title | string | no |
| kind | "document" or "asset" or "campaign" or null | no |
| url | string or null | no |
| campaign_id | uuid or null | no |

## DELETE /project-links/:id

Remove a link (kept in the database, hidden from the app).

Needs: the `work` permission (Analyst, Finance Manager, Designer, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner)

## GET /brands/:id/comments

List: comments.

Needs: the `read` permission (Viewer, Analyst, Finance Manager, Designer, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner)

## POST /brands/:id/comments

Add a comment.

Needs: the `work` permission (Analyst, Finance Manager, Designer, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner)

| Field | Type | Required |
| --- | --- | --- |
| project_id | uuid | yes |
| task_id | uuid or null | no |
| body | string | yes |

## PATCH /comments/:id

Change a comment.

Needs: the `work` permission (Analyst, Finance Manager, Designer, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner)

| Field | Type | Required |
| --- | --- | --- |
| project_id | uuid | no |
| task_id | uuid or null | no |
| body | string | no |

## DELETE /comments/:id

Remove a comment (kept in the database, hidden from the app).

Needs: the `work` permission (Analyst, Finance Manager, Designer, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner)

## GET /brands/:id/memory

Brand memory used by every AI request.

Needs: the `read` permission (Viewer, Analyst, Finance Manager, Designer, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner)

## PUT /brands/:id/memory

Save brand memory.

Needs: the `create` permission (Designer, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner)

| Field | Type | Required |
| --- | --- | --- |
| story | string | no |
| positioning | string | no |
| audience | string | no |
| voice | string | no |
| usps | list of string | no |
| angles | list of string | no |
| palette | list of string | no |
| typography | string | no |
| pricing_notes | string | no |
| margin_notes | string | no |
| goals | string | no |
| prohibited_claims | list of string | no |
| compliance_notes | string | no |
| creative_rules | string | no |
| approved_copy | string | no |
| business_type | "ecommerce" or "lead_generation" or "local_service" | no |

## GET /brands/:id/today

What is happening today: figures, biggest leak, biggest opportunity and ranked actions.

Needs: the `read` permission (Viewer, Analyst, Finance Manager, Designer, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner)

## GET /brands/:id/customers

Lifetime value, repeat rate, cohorts and next purchases (all time). Query: range=today|yesterday|3d|7d|14d|30d|60d|90d|month|lastmonth|custom, from, to.

Needs: the `read` permission (Viewer, Analyst, Finance Manager, Designer, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner)

## GET /brands/:id/orders-summary

Cancellations, refunds, discounts, cash on delivery and products bought together. Query: range=today|yesterday|3d|7d|14d|30d|60d|90d|month|lastmonth|custom, from, to.

Needs: the `read` permission (Viewer, Analyst, Finance Manager, Designer, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner)

## GET /brands/:id/product-performance

Products with margin, refund rate and repeat rate. Query: range=today|yesterday|3d|7d|14d|30d|60d|90d|month|lastmonth|custom, from, to.

Needs: the `read` permission (Viewer, Analyst, Finance Manager, Designer, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner)

## GET /brands/:id/inventory

Stock, days of cover and ad spend per product. Query: range=today|yesterday|3d|7d|14d|30d|60d|90d|month|lastmonth|custom, from, to.

Needs: the `read` permission (Viewer, Analyst, Finance Manager, Designer, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner)

## GET /brands/:id/checkout

Checkout completion, payment success by gateway and failure reasons. Query: range=today|yesterday|3d|7d|14d|30d|60d|90d|month|lastmonth|custom, from, to.

Needs: the `read` permission (Viewer, Analyst, Finance Manager, Designer, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner)

## POST /brands/:id/full-audit

Run the 12-step marketing audit and save the report.

Needs: the `data` permission (Analyst, Finance Manager, Performance Marketer, Marketing Director, Organization Owner). Limit: 20 requests per 3600 seconds

| Field | Type | Required |
| --- | --- | --- |
| range | "7d" or "14d" or "30d" or "60d" or "90d" | no |

## GET /audits/:id

One saved audit report.

Needs: the `read` permission (Viewer, Analyst, Finance Manager, Designer, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner)

## GET /agents

The specialist agents and what each may do.

Needs: the `read` permission (Viewer, Analyst, Finance Manager, Designer, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner)

## POST /brands/:id/agents/:agent/run

Run one agent. Its evidence is always saved; without an AI key the run is marked evidence_only.

Needs: the `data` permission (Analyst, Finance Manager, Performance Marketer, Marketing Director, Organization Owner). Limit: 30 requests per 600 seconds

## POST /brands/:id/write-copy

Write Meta, Google or retail copy and save it to the library as drafts.

Needs: the `create` permission (Designer, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner). Limit: 30 requests per 600 seconds

| Field | Type | Required |
| --- | --- | --- |
| platform | "meta" or "google" or "retail" | yes |
| productId | uuid or null | no |
| persona | string | no |
| angle | string | no |
| offer | string | no |
| funnel | "TOFU" or "MOFU" or "BOFU" | no |
| note | string | no |

## POST /brands/:id/write-hooks

Suggest opening hooks for a test.

Needs: the `create` permission (Designer, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner). Limit: 30 requests per 600 seconds

| Field | Type | Required |
| --- | --- | --- |
| count | integer | no |
| note | string | no |

## POST /brands/:id/test-matrix

Create one brief per hook and angle (up to 10 × 6), each with a hypothesis and UTM code.

Needs: the `create` permission (Designer, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner)

| Field | Type | Required |
| --- | --- | --- |
| name | string | yes |
| hooks | list of string | yes |
| angles | list of string | yes |
| format | string | no |
| persona | string | no |
| funnel | "TOFU" or "MOFU" or "BOFU" | no |
| metric | string | no |

## POST /brands/:id/page-audits

Read one public page and check conversion, trust, search and speed basics.

Needs: the `create` permission (Designer, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner). Limit: 40 requests per 3600 seconds

| Field | Type | Required |
| --- | --- | --- |
| url | string | yes |

## POST /competitors/:id/snapshot

Read the competitor's public home page and record what changed.

Needs: the `create` permission (Designer, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner). Limit: 40 requests per 3600 seconds

## GET /brands/:id/workflows

Workflows and their last result.

Needs: the `read` permission (Viewer, Analyst, Finance Manager, Designer, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner)

## POST /brands/:id/workflows

Create an IF → THEN workflow. It starts turned off.

Needs: the `manage` permission (Marketing Director, Organization Owner)

| Field | Type | Required |
| --- | --- | --- |
| name | string | yes |
| trigger_kind | "roas_below" or "spend_no_sale" or "creative_fatigue" or "checkout_drop" or "tracking_failure" or "inventory_risk" or "always" | yes |
| value | number or null | no |
| actions | list of "alert" or "task" or "notify" or "request_pause" or "audit" | yes |
| schedule | "hourly" or "daily" or "manual" | no |

## PATCH /workflows/:id

Turn a workflow on or off.

Needs: the `manage` permission (Marketing Director, Organization Owner)

| Field | Type | Required |
| --- | --- | --- |
| enabled | boolean | yes |

## DELETE /workflows/:id

Remove a workflow.

Needs: the `manage` permission (Marketing Director, Organization Owner)

## POST /workflows/:id/run

Run a workflow now.

Needs: the `manage` permission (Marketing Director, Organization Owner). Limit: 30 requests per 600 seconds

## GET /brands/:id/health

Services, data checks and failed jobs of this organization.

Needs: the `read` permission (Viewer, Analyst, Finance Manager, Designer, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner)

## POST /jobs/:job/retry

Run a failed job of your organization again.

Needs: the `data` permission (Analyst, Finance Manager, Performance Marketer, Marketing Director, Organization Owner)

## GET /plans

Plans and their limits.

Needs: the `read` permission (Viewer, Analyst, Finance Manager, Designer, Creative Strategist, Performance Marketer, Marketing Director, Organization Owner)

## PUT /plans/:plan

Change a plan's limits or price (super admin only).

Needs: the `billing` permission (Finance Manager, Organization Owner)

| Field | Type | Required |
| --- | --- | --- |
| label | string | yes |
| brands | integer | yes |
| integrations | integer | yes |
| users | integer | yes |
| ai_tokens | integer | yes |
| storage_mb | integer | yes |
| price_monthly | number or null | yes |
| price_currency | string | yes |
| trial_days | integer | yes |

## Other endpoints

`GET /api/health` returns 200 when the database and Redis answer, otherwise 503. `GET /api/oauth/{shopify,meta,google,ga4}/start?brand=ID` and `/callback` run the account connection in the browser. `POST /api/webhooks/shopify` accepts events signed by Shopify.
