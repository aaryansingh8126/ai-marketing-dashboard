# Database schema

PostgreSQL 16, 80 tables plus the migration list. Migrations are in `db/migrations` and only go forward. This file is written by `npm run docs:schema`; do not edit it by hand.

## Rules

- Every table with `org_id` has forced row level security. The app connects as a normal role and sets `app.org_id` for each transaction. Without it, queries return nothing.
- Records also carry `brand_id`. Newer tables use a combined key (`brand_id`, `org_id`), so a record cannot be attached to another organization's brand.
- Imports use natural keys (platform id, date), so importing twice changes nothing.
- A metric that a platform does not report is `null`, never 0.
- Work records use `deleted_at`: removed from the app, kept in the database. `audit_logs` refuses edits and deletions.
- Money is `numeric` in the brand's currency. Times are UTC; `date` columns are days in the brand's time zone.

## Relations

### Accounts, brands and connections

```mermaid
erDiagram
  organizations ||--o{ memberships : "has"
  users ||--o{ memberships : "joins"
  roles ||--o{ role_permissions : "allows"
  plans ||--o{ organizations : "limits"
  organizations ||--o{ brands : "owns"
  brands ||--o{ integrations : "connects"
  integrations ||--o{ ad_accounts : "gives"
  integrations ||--o{ stores : "gives"
  integrations ||--o{ sync_logs : "records"
  brands ||--o{ import_files : "receives"
```

### Advertising

```mermaid
erDiagram
  brands ||--o{ campaigns : "runs"
  campaigns ||--o{ ad_sets : "contains"
  ad_sets ||--o{ ads : "contains"
  creatives ||--o{ ads : "shown in"
  campaigns ||--o{ daily_ad_metrics : "measured by"
  campaigns ||--o{ ad_metric_breakdowns : "split by"
  campaigns ||--o{ optimization_actions : "changed by"
  optimization_actions ||--o{ approvals : "decided by"
  campaign_proposals ||--o{ approvals : "decided by"
```

### Store

```mermaid
erDiagram
  brands ||--o{ orders : "sells"
  customers ||--o{ orders : "places"
  orders ||--o{ order_items : "contains"
  orders ||--o{ payment_transactions : "paid by"
  orders ||--o{ attribution_records : "came from"
  product_catalog ||--o{ product_variants : "has"
  product_variants ||--o{ inventory : "stocked as"
  product_variants ||--o{ order_items : "sold as"
```

### Work and creative

```mermaid
erDiagram
  projects ||--o{ milestones : "has"
  projects ||--o{ tasks : "has"
  tasks ||--o{ tasks : "waits for"
  projects ||--o{ project_links : "links"
  tasks ||--o{ comments : "discussed in"
  brands ||--o{ creative_briefs : "plans"
  ads ||--o{ creative_briefs : "result of"
  competitors ||--o{ competitor_ads : "runs"
  competitors ||--o{ competitor_snapshots : "seen in"
  workflows ||--o{ workflow_runs : "logs"
```

## Tables

`*` marks a column that must be given.

### Accounts and access

| Table | Columns | Unique by | Points to |
| --- | --- | --- | --- |
| `organizations` | id, name*, plan, is_demo, billing_customer_id, billing_status, created_at, trial_ends_at | id | plans |
| `users` | id, email*, name*, password_hash*, created_at, is_super_admin, totp_secret_enc, totp_enabled_at, totp_last_step, recovery_codes | email; id | nothing |
| `roles` | name*, rank*, description* | name | nothing |
| `role_permissions` | role*, permission* | role, permission | roles |
| `memberships` | org_id*, user_id*, role*, created_at | org_id, user_id | organizations, roles, users |
| `invitations` | id, org_id*, email*, role*, token_hash*, expires_at*, accepted_at, created_at | id; token_hash | organizations, roles |
| `auth_sessions` | token_hash*, user_id*, org_id*, expires_at*, created_at | token_hash | organizations, users |
| `password_resets` | token_hash*, user_id*, expires_at*, created_at | token_hash | users |
| `login_challenges` | token_hash*, user_id*, org_id*, attempts, expires_at*, created_at | token_hash | organizations, users |
| `plans` | key*, label*, sort*, brands*, integrations*, users*, ai_tokens*, storage_mb*, price_monthly, price_currency, trial_days, updated_at | key | nothing |
| `brands` | id, org_id*, name*, website, currency, timezone, target_roas, target_cpa, daily_budget_cap, mode, automation_enabled, max_budget_change_pct, require_second_approver, guidelines, offers, reviews, personas, approved_domains, created_at | id; org_id, id; org_id, name | organizations |

### Brand memory and customers

| Table | Columns | Unique by | Points to |
| --- | --- | --- | --- |
| `brand_profiles` | brand_id*, org_id*, story, positioning, audience, voice, usps, angles, palette, typography, pricing_notes, margin_notes, goals, prohibited_claims, compliance_notes, creative_rules, approved_copy, business_type, updated_at | brand_id | brands |
| `personas` | id, org_id*, brand_id*, name*, segment, problem, desire, objections, motivation, buying_trigger, trust_factor, preferred_format, message, funnel_stage, evidence, created_by, created_at, updated_at, deleted_at | id | users, brands |
| `offers` | id, org_id*, brand_id*, name*, type*, status, price, unit_cost, variable_cost, discount_pct, discount_amount, units_bought, units_free, gift_cost, threshold, expected_cpa, starts_on, ends_on, terms, created_by, created_at, updated_at, deleted_at | id | users, brands |

### Connections and imports

| Table | Columns | Unique by | Points to |
| --- | --- | --- | --- |
| `integrations` | id, org_id*, brand_id*, platform*, status, method, external_account_id, account_name, credentials_enc, token_expires_at, config, last_attempt_at, last_success_at, data_through, last_error, created_at | id | brands, organizations |
| `oauth_states` | state_hash*, org_id*, brand_id*, user_id*, platform*, shop, expires_at* | state_hash | brands, organizations, users |
| `stores` | id, org_id*, brand_id*, integration_id, domain*, currency | brand_id, domain; id | brands, integrations, organizations |
| `ad_accounts` | id, org_id*, brand_id*, integration_id, platform*, external_id*, name, currency, timezone | brand_id, platform, external_id; id | brands, integrations, organizations |
| `sync_logs` | id, org_id*, integration_id*, kind*, trigger*, since, until, status, records, error, detail, started_at, finished_at | id | integrations, organizations |
| `webhook_deliveries` | external_id*, org_id*, integration_id*, topic*, status, error, created_at | external_id | integrations, organizations |
| `import_files` | id, org_id*, brand_id*, kind*, filename*, sha256*, bytes*, status*, rows, since, until, mapping, error, created_by, created_at | id | users, brands |
| `import_sources` | id, org_id*, brand_id*, kind*, name*, url_enc*, host*, mapping, every_hours, last_run_at, last_success_at, last_status, last_error, created_by, created_at | id | brands, users, organizations |
| `media_uploads` | id, org_id*, brand_id*, integration_id*, kind*, external_id*, url, name*, bytes*, created_by, created_at, file_id | id; integration_id, kind, external_id | brands, users, creative_files, integrations, organizations |
| `creative_files` | id, org_id*, brand_id*, kind*, name*, mime*, bytes*, sha256*, created_by, created_at | brand_id, sha256; id | brands, users, organizations |
| `creative_file_chunks` | org_id*, file_id*, n*, data* | file_id, n | creative_files, organizations |
| `privacy_requests` | id, org_id*, brand_id*, external_id*, topic*, customer_hash*, held, status, due_on, done_at, created_at | brand_id, external_id; id | brands, organizations |
| `raw_records` | org_id*, integration_id*, kind*, external_id*, payload*, fetched_at | integration_id, kind, external_id | integrations, organizations |

### Advertising

| Table | Columns | Unique by | Points to |
| --- | --- | --- | --- |
| `campaigns` | id, org_id*, brand_id*, ad_account_id*, platform*, external_id*, name*, status*, objective, daily_budget, lifetime_budget, bid_strategy, budget_ref, funnel_stage, created_time, attrs, updated_at | ad_account_id, external_id; id | ad_accounts, brands, organizations |
| `ad_sets` | id, org_id*, brand_id*, campaign_id*, platform*, kind, external_id*, name*, status*, daily_budget, optimization_goal, bid_strategy, learning_status, targeting, attrs, updated_at | campaign_id, external_id; id | brands, campaigns, organizations |
| `ads` | id, org_id*, brand_id*, campaign_id*, ad_set_id*, creative_id, platform*, external_id*, name*, status*, destination_ok, destination_checked_at, destination_error, attrs, updated_at | ad_set_id, external_id; id | ad_sets, brands, campaigns, creatives, organizations |
| `creatives` | id, org_id*, brand_id*, platform*, external_id*, format, primary_text, headline, description, cta, destination_url, hook, angle, persona, product, offer, funnel_stage, tags_source, quality_score, quality, analysed_at, attrs, updated_at | brand_id, platform, external_id; id | brands, organizations |
| `creative_assets` | id, org_id*, creative_id*, type*, url, external_id | creative_id, type; id | creatives, organizations |
| `daily_ad_metrics` | org_id*, brand_id*, campaign_id*, platform*, level*, entity_id*, date*, spend, impressions, reach, clicks, link_clicks, landing_page_views, view_content, add_to_cart, initiate_checkout, add_payment_info, purchases, purchase_value, leads, engagements, video_3s, thruplays, video_p25, video_p50, video_p75, video_p100, impression_share, lost_is_budget, lost_is_rank, updated_at | level, entity_id, date | brands, campaigns, organizations |
| `ad_metric_breakdowns` | org_id*, brand_id*, campaign_id*, platform*, dimension*, value*, date*, spend, impressions, clicks, purchases, purchase_value, attrs | campaign_id, dimension, value, date | brands, campaigns, organizations |
| `reach_windows` | org_id*, brand_id*, level*, entity_id*, window_days*, as_of*, reach, impressions, frequency | level, entity_id, window_days, as_of | brands, organizations |
| `entity_snapshots` | org_id*, brand_id*, level*, entity_id*, date*, status, daily_budget | level, entity_id, date | brands, organizations |

### Store

| Table | Columns | Unique by | Points to |
| --- | --- | --- | --- |
| `product_catalog` | id, org_id*, brand_id*, external_id*, title*, handle, url, status, product_type, image_url, description, updated_at | brand_id, external_id; id | brands, organizations |
| `product_variants` | id, org_id*, brand_id*, product_id*, external_id*, sku, title, price, unit_cost, tracked | brand_id, external_id; id | brands, organizations, product_catalog |
| `inventory` | org_id*, variant_id*, date*, quantity* | variant_id, date | organizations, product_variants |
| `customers` | id, org_id*, brand_id*, external_id*, lifetime_orders, created_time | brand_id, external_id; id | brands, organizations |
| `orders` | id, org_id*, brand_id*, store_id, customer_id, external_id*, name, processed_at*, date*, currency, gross_sales*, discounts, refunds, net_sales*, taxes, shipping, total*, financial_status, fulfillment_status, gateway, is_cod, discount_codes, cancelled_at, is_test, updated_at | brand_id, external_id; id | brands, customers, organizations, stores |
| `order_items` | id, org_id*, order_id*, external_id*, product_id, variant_id, sku, title, quantity*, refunded_quantity, net_sales* | id; order_id, external_id | orders, organizations, product_catalog, product_variants |
| `payment_transactions` | id, org_id*, brand_id*, order_id, external_id*, date*, kind, status, gateway, error_code, amount | brand_id, external_id; id | brands, orders, organizations |
| `abandoned_checkouts` | id, org_id*, brand_id*, external_id*, date*, total, completed_at, discount_codes | brand_id, external_id; id | brands, organizations |
| `attribution_records` | org_id*, order_id*, channel*, source, medium, campaign, content, landing_page, method* | order_id | orders, organizations |
| `marketplace_sales` | org_id*, brand_id*, channel*, date*, sku*, product_name, units, net_sales*, stock_status, stock_qty | brand_id, channel, date, sku | brands, organizations |

### Site and search

| Table | Columns | Unique by | Points to |
| --- | --- | --- | --- |
| `sessions` | org_id*, brand_id*, date*, dimension*, value*, sessions, engaged_sessions, users, returning_users, product_views, add_to_carts, checkouts, payment_info, purchases, revenue | brand_id, date, dimension, value | brands, organizations |
| `funnel_events` | org_id*, brand_id*, date*, source*, event*, count* | brand_id, date, source, event | brands, organizations |
| `page_audits` | id, org_id*, brand_id*, url*, final_url, score, checks, facts, error, created_by, created_at | id | users, brands |
| `experiments` | id, org_id*, brand_id*, name*, url, hypothesis*, change, metric, status, starts_on, ends_on, result, created_by, created_at, updated_at, deleted_at | id | users, brands |
| `seo_keywords` | id, org_id*, brand_id*, keyword*, intent, cluster, target_url, volume, volume_source, priority, status, created_by, created_at, updated_at, deleted_at | id | users, brands |
| `search_performance` | org_id*, brand_id*, date*, query*, page, clicks*, impressions*, position | brand_id, date, query, page | brands |
| `item_performance` | org_id*, brand_id*, date*, item_id*, item_name*, viewed, added, purchased, revenue | brand_id, date, item_id, item_name | brands, organizations |
| `content_items` | id, org_id*, brand_id*, title*, kind, stage, keyword, answer, brief, url, owner_id, due_on, created_by, created_at, updated_at, deleted_at | id | users, brands |

### Money

| Table | Columns | Unique by | Points to |
| --- | --- | --- | --- |
| `product_costs` | id, org_id*, brand_id*, sku, channel, effective_from, cogs, packaging, shipping, other, gateway_pct, marketplace_pct, returns_pct, cogs_pct | brand_id, sku, channel, effective_from; id | brands, organizations |
| `marketing_costs` | id, org_id*, brand_id*, date*, category*, amount*, note | brand_id, date, category, note; id | brands, organizations |

### Creative production

| Table | Columns | Unique by | Points to |
| --- | --- | --- | --- |
| `creative_briefs` | id, org_id*, brand_id*, title*, batch, stage, format, hook, angle, persona, funnel_stage, hypothesis, concept, script, design_prompt, primary_text, headline, cta, utm_content, asset_url, campaign_id, ad_id, owner_id, due_on, created_by, created_at, updated_at, deleted_at | id | ads, campaigns, users, brands |
| `copy_library` | id, org_id*, brand_id*, platform*, kind*, body*, status, angle, persona, source, problems, created_by, created_at, updated_at, deleted_at | id | users, brands |

### Competitors

| Table | Columns | Unique by | Points to |
| --- | --- | --- | --- |
| `competitors` | id, org_id*, brand_id*, name*, website, country, positioning, pricing_notes, offer_notes, strengths, gaps, created_by, created_at, updated_at, deleted_at | id | users, brands |
| `competitor_snapshots` | id, org_id*, brand_id*, competitor_id*, url*, facts, changes, error, created_at | id | competitors, brands |
| `competitor_ads` | id, org_id*, brand_id*, competitor_id*, source_url, format, hook, angle, offer, first_seen, notes, created_by, created_at, updated_at, deleted_at | id | competitors, users, brands |

### Decisions and execution

| Table | Columns | Unique by | Points to |
| --- | --- | --- | --- |
| `campaign_recommendations` | id, org_id*, brand_id*, campaign_id*, date*, classification*, current_budget, recommended_budget, detail* | campaign_id, date; id | brands, campaigns, organizations |
| `campaign_proposals` | id, org_id*, brand_id*, platform*, name*, status, spec*, validation, publish_state, error, created_by, created_at, updated_at | id | brands, users, organizations |
| `optimization_actions` | id, org_id*, brand_id*, campaign_id*, type*, before*, after*, reason, status, source, rule_id, error, requested_by, created_at, executed_at | id | brands, campaigns, organizations, users, automation_rules |
| `approvals` | id, org_id*, action_id, proposal_id, decision*, decided_by, spec_hash, note, created_at | id | optimization_actions, users, organizations, campaign_proposals |
| `automation_rules` | id, org_id*, brand_id*, name*, enabled, spec*, approved_by, approved_at, last_run_at, created_at | id | users, brands, organizations |
| `workflows` | id, org_id*, brand_id*, name*, enabled, trigger_kind*, params, actions, schedule, last_run_at, created_by, created_at, updated_at, deleted_at | id | users, brands |
| `workflow_runs` | id, org_id*, brand_id*, workflow_id*, matched*, evidence, result, error, created_at | id | brands, workflows |

### Work

| Table | Columns | Unique by | Points to |
| --- | --- | --- | --- |
| `projects` | id, org_id*, brand_id*, name*, type, status, priority, owner_id, starts_on, due_on, budget, description, created_by, created_at, updated_at, deleted_at | id | users, brands |
| `milestones` | id, org_id*, brand_id*, project_id*, name*, due_on, done, created_by, created_at, updated_at, deleted_at | id | users, brands, projects |
| `tasks` | id, org_id*, brand_id*, project_id, milestone_id, title*, description, status, priority, assignee_id, depends_on, starts_on, due_on, source, evidence, evidence_url, created_by, created_at, updated_at, deleted_at | id | users, tasks, milestones, brands, projects |
| `project_links` | id, org_id*, brand_id*, project_id*, kind, title*, url, campaign_id, created_by, created_at, updated_at, deleted_at | id | campaigns, users, brands, projects |
| `comments` | id, org_id*, brand_id*, project_id*, task_id, body*, created_by, created_at, updated_at, deleted_at | id | users, brands, projects, tasks |

### Insight and records

| Table | Columns | Unique by | Points to |
| --- | --- | --- | --- |
| `alerts` | id, org_id*, brand_id*, key*, level*, title*, evidence*, action*, status, notified_at, created_at, last_seen_at, resolved_at | id | brands, organizations |
| `notification_channels` | id, org_id*, type*, target_enc*, label*, min_level, created_at | id | organizations |
| `reports` | id, org_id*, brand_id*, kind*, since*, until*, data*, created_at | brand_id, kind, since, until; id | brands, organizations |
| `audit_runs` | id, org_id*, brand_id*, since*, until*, steps*, headline*, actions*, ms, created_by, created_at | id | users, brands |
| `agent_runs` | id, org_id*, brand_id*, agent*, since*, until*, status*, evidence*, output, error, ms, created_by, created_at | id | users, brands |
| `ai_analysis_history` | id, org_id*, brand_id, user_id, kind*, prompt_version*, model*, input, output, input_tokens, output_tokens, cache_read_tokens, error, created_at | id | brands, organizations, users |
| `audit_logs` | id, org_id*, user_id, actor*, action*, entity_type, entity_id, detail, created_at | id | organizations, users |
