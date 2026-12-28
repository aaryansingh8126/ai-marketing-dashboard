-- Tenancy & identity ---------------------------------------------------------
create table organizations (
  id uuid primary key default gen_random_uuid(), name text not null,
  plan text not null default 'starter', is_demo boolean not null default false,
  billing_customer_id text, billing_status text not null default 'none',
  created_at timestamptz not null default now());
create table users (
  id uuid primary key default gen_random_uuid(), email text not null unique check (email = lower(email)),
  name text not null, password_hash text not null, created_at timestamptz not null default now());
create table roles (name text primary key, rank int not null, description text not null);
insert into roles values
 ('viewer',1,'Read dashboards and reports'),
 ('analyst',2,'Viewer + import data, run analysis, draft campaigns and request changes'),
 ('manager',3,'Analyst + approve and execute campaigns and changes'),
 ('admin',4,'Manager + integrations, guardrails, automation, team'),
 ('owner',5,'Admin + organization ownership');
create table memberships (
  org_id uuid not null references organizations on delete cascade, user_id uuid not null references users on delete cascade,
  role text not null references roles(name), created_at timestamptz not null default now(), primary key (org_id,user_id));
create table invitations (
  id uuid primary key default gen_random_uuid(), org_id uuid not null references organizations on delete cascade,
  email text not null, role text not null references roles(name), token_hash text not null unique,
  expires_at timestamptz not null, accepted_at timestamptz, created_at timestamptz not null default now());
create table auth_sessions (
  token_hash text primary key, user_id uuid not null references users on delete cascade,
  org_id uuid not null references organizations on delete cascade, expires_at timestamptz not null,
  created_at timestamptz not null default now());

create table brands (
  id uuid primary key default gen_random_uuid(), org_id uuid not null references organizations on delete cascade,
  name text not null, website text, currency text not null default 'INR', timezone text not null default 'Asia/Kolkata',
  target_roas numeric, target_cpa numeric, daily_budget_cap numeric,
  mode text not null default 'read_only' check (mode in ('read_only','assisted','automation')),
  automation_enabled boolean not null default false,
  max_budget_change_pct numeric not null default 20 check (max_budget_change_pct between 1 and 100),
  require_second_approver boolean not null default false,
  guidelines text not null default '', offers text not null default '', reviews text not null default '',
  personas jsonb not null default '[]', approved_domains text[] not null default '{}',
  created_at timestamptz not null default now(), unique (org_id,name));

-- Integrations ----------------------------------------------------------------
create table integrations (
  id uuid primary key default gen_random_uuid(), org_id uuid not null references organizations on delete cascade,
  brand_id uuid not null references brands on delete cascade,
  platform text not null check (platform in ('meta','google','ga4','shopify','blinkit')),
  status text not null default 'pending' check (status in ('pending','select_account','connected','reauth_required','error','disconnected')),
  method text not null default 'oauth' check (method in ('oauth','csv')),
  external_account_id text, account_name text, credentials_enc text, token_expires_at timestamptz,
  config jsonb not null default '{}', last_attempt_at timestamptz, last_success_at timestamptz,
  data_through date, last_error text, created_at timestamptz not null default now());
create unique index integrations_account on integrations(brand_id,platform,external_account_id) where external_account_id is not null;
create table oauth_states (
  state_hash text primary key, org_id uuid not null references organizations on delete cascade,
  brand_id uuid not null references brands on delete cascade, user_id uuid not null references users on delete cascade,
  platform text not null, shop text, expires_at timestamptz not null);
create table stores (
  id uuid primary key default gen_random_uuid(), org_id uuid not null references organizations on delete cascade,
  brand_id uuid not null references brands on delete cascade, integration_id uuid references integrations on delete set null,
  domain text not null, currency text, unique (brand_id,domain));
create table ad_accounts (
  id uuid primary key default gen_random_uuid(), org_id uuid not null references organizations on delete cascade,
  brand_id uuid not null references brands on delete cascade, integration_id uuid references integrations on delete set null,
  platform text not null, external_id text not null, name text, currency text, timezone text,
  unique (brand_id,platform,external_id));
create table sync_logs (
  id bigserial primary key, org_id uuid not null references organizations on delete cascade,
  integration_id uuid not null references integrations on delete cascade, kind text not null, trigger text not null,
  since date, until date, status text not null default 'running', records int not null default 0,
  error text, detail jsonb not null default '{}', started_at timestamptz not null default now(), finished_at timestamptz);
create table raw_records (
  org_id uuid not null references organizations on delete cascade, integration_id uuid not null references integrations on delete cascade,
  kind text not null, external_id text not null, payload jsonb not null, fetched_at timestamptz not null default now(),
  primary key (integration_id,kind,external_id));

-- Advertising -----------------------------------------------------------------
create table campaigns (
  id uuid primary key default gen_random_uuid(), org_id uuid not null references organizations on delete cascade,
  brand_id uuid not null references brands on delete cascade, ad_account_id uuid not null references ad_accounts on delete cascade,
  platform text not null, external_id text not null, name text not null, status text not null, objective text,
  daily_budget numeric, lifetime_budget numeric, bid_strategy text, budget_ref text, funnel_stage text,
  created_time timestamptz, attrs jsonb not null default '{}', updated_at timestamptz not null default now(),
  unique (ad_account_id,external_id));
-- Holds Meta ad sets AND Google/Blinkit ad groups (kind tells which). The ad_groups view below exposes the latter.
create table ad_sets (
  id uuid primary key default gen_random_uuid(), org_id uuid not null references organizations on delete cascade,
  brand_id uuid not null references brands on delete cascade, campaign_id uuid not null references campaigns on delete cascade,
  platform text not null, kind text not null default 'ad_set' check (kind in ('ad_set','ad_group')),
  external_id text not null, name text not null, status text not null, daily_budget numeric, optimization_goal text,
  bid_strategy text, learning_status text, targeting jsonb, attrs jsonb not null default '{}',
  updated_at timestamptz not null default now(), unique (campaign_id,external_id));
create view ad_groups with (security_invoker=true) as select * from ad_sets where kind='ad_group';
create table creatives (
  id uuid primary key default gen_random_uuid(), org_id uuid not null references organizations on delete cascade,
  brand_id uuid not null references brands on delete cascade, platform text not null, external_id text not null,
  format text, primary_text text, headline text, description text, cta text, destination_url text,
  hook text, angle text, persona text, product text, offer text, funnel_stage text, tags_source text,
  quality_score numeric, quality jsonb, analysed_at timestamptz, attrs jsonb not null default '{}',
  updated_at timestamptz not null default now(), unique (brand_id,platform,external_id));
create table creative_assets (
  id uuid primary key default gen_random_uuid(), org_id uuid not null references organizations on delete cascade,
  creative_id uuid not null references creatives on delete cascade, type text not null, url text, external_id text,
  unique (creative_id,type));
create table ads (
  id uuid primary key default gen_random_uuid(), org_id uuid not null references organizations on delete cascade,
  brand_id uuid not null references brands on delete cascade, campaign_id uuid not null references campaigns on delete cascade,
  ad_set_id uuid not null references ad_sets on delete cascade, creative_id uuid references creatives on delete set null,
  platform text not null, external_id text not null, name text not null, status text not null,
  destination_ok boolean, destination_checked_at timestamptz, destination_error text,
  attrs jsonb not null default '{}', updated_at timestamptz not null default now(), unique (ad_set_id,external_id));
-- One row per entity per day. Totals ALWAYS read level='campaign'; levels are never summed together.
-- NULL metric = the platform did not provide it. 0 = the platform reported zero.
create table daily_ad_metrics (
  org_id uuid not null references organizations on delete cascade, brand_id uuid not null references brands on delete cascade,
  campaign_id uuid not null references campaigns on delete cascade, platform text not null,
  level text not null check (level in ('campaign','ad_set','ad')), entity_id uuid not null, date date not null,
  spend numeric not null default 0, impressions bigint, reach bigint, clicks bigint, link_clicks bigint, landing_page_views numeric,
  view_content numeric, add_to_cart numeric, initiate_checkout numeric, add_payment_info numeric,
  purchases numeric, purchase_value numeric, leads numeric, engagements numeric,
  video_3s numeric, thruplays numeric, video_p25 numeric, video_p50 numeric, video_p75 numeric, video_p100 numeric,
  impression_share numeric, lost_is_budget numeric, lost_is_rank numeric,
  updated_at timestamptz not null default now(), primary key (level,entity_id,date));
create index dam_brand on daily_ad_metrics(brand_id,level,date);
create index dam_campaign on daily_ad_metrics(campaign_id,level,date);
create table ad_metric_breakdowns (
  org_id uuid not null references organizations on delete cascade, brand_id uuid not null references brands on delete cascade,
  campaign_id uuid not null references campaigns on delete cascade, platform text not null,
  dimension text not null, value text not null, date date not null, spend numeric not null default 0,
  impressions bigint, clicks bigint, purchases numeric, purchase_value numeric, attrs jsonb not null default '{}',
  primary key (campaign_id,dimension,value,date));
create index amb_brand on ad_metric_breakdowns(brand_id,dimension,date);
-- Reach is not additive across days, so deduplicated window reach is stored separately.
create table reach_windows (
  org_id uuid not null references organizations on delete cascade, brand_id uuid not null references brands on delete cascade,
  level text not null, entity_id uuid not null, window_days int not null, as_of date not null,
  reach bigint, impressions bigint, frequency numeric, primary key (level,entity_id,window_days,as_of));
create table entity_snapshots (
  org_id uuid not null references organizations on delete cascade, brand_id uuid not null references brands on delete cascade,
  level text not null, entity_id uuid not null, date date not null, status text, daily_budget numeric,
  primary key (level,entity_id,date));

-- Commerce --------------------------------------------------------------------
create table product_catalog (
  id uuid primary key default gen_random_uuid(), org_id uuid not null references organizations on delete cascade,
  brand_id uuid not null references brands on delete cascade, external_id text not null, title text not null,
  handle text, url text, status text, product_type text, image_url text, description text,
  updated_at timestamptz not null default now(), unique (brand_id,external_id));
create table product_variants (
  id uuid primary key default gen_random_uuid(), org_id uuid not null references organizations on delete cascade,
  brand_id uuid not null references brands on delete cascade, product_id uuid not null references product_catalog on delete cascade,
  external_id text not null, sku text, title text, price numeric, unit_cost numeric, tracked boolean, unique (brand_id,external_id));
create index pv_sku on product_variants(brand_id,sku);
create table inventory (
  org_id uuid not null references organizations on delete cascade, variant_id uuid not null references product_variants on delete cascade,
  date date not null, quantity int not null, primary key (variant_id,date));
create table customers (
  id uuid primary key default gen_random_uuid(), org_id uuid not null references organizations on delete cascade,
  brand_id uuid not null references brands on delete cascade, external_id text not null, lifetime_orders int,
  created_time timestamptz, unique (brand_id,external_id));
create table orders (
  id uuid primary key default gen_random_uuid(), org_id uuid not null references organizations on delete cascade,
  brand_id uuid not null references brands on delete cascade, store_id uuid references stores on delete set null,
  customer_id uuid references customers on delete set null, external_id text not null, name text,
  processed_at timestamptz not null, date date not null, currency text,
  gross_sales numeric not null, discounts numeric not null default 0, refunds numeric not null default 0,
  net_sales numeric not null, taxes numeric not null default 0, shipping numeric not null default 0, total numeric not null,
  financial_status text, fulfillment_status text, gateway text, is_cod boolean, discount_codes text[] not null default '{}',
  cancelled_at timestamptz, is_test boolean not null default false, updated_at timestamptz not null default now(),
  unique (brand_id,external_id));
create index orders_date on orders(brand_id,date);
create index orders_customer on orders(customer_id,processed_at);
create table order_items (
  id uuid primary key default gen_random_uuid(), org_id uuid not null references organizations on delete cascade,
  order_id uuid not null references orders on delete cascade, external_id text not null,
  product_id uuid references product_catalog on delete set null, variant_id uuid references product_variants on delete set null,
  sku text, title text, quantity int not null, refunded_quantity int not null default 0, net_sales numeric not null,
  unique (order_id,external_id));
create index oi_product on order_items(product_id);
create table payment_transactions (
  id uuid primary key default gen_random_uuid(), org_id uuid not null references organizations on delete cascade,
  brand_id uuid not null references brands on delete cascade, order_id uuid references orders on delete cascade,
  external_id text not null, date date not null, kind text, status text, gateway text, error_code text, amount numeric,
  unique (brand_id,external_id));
create table abandoned_checkouts (
  id uuid primary key default gen_random_uuid(), org_id uuid not null references organizations on delete cascade,
  brand_id uuid not null references brands on delete cascade, external_id text not null, date date not null,
  total numeric, completed_at timestamptz, discount_codes text[] not null default '{}', unique (brand_id,external_id));
create table attribution_records (
  org_id uuid not null references organizations on delete cascade, order_id uuid primary key references orders on delete cascade,
  channel text not null, source text, medium text, campaign text, content text, landing_page text, method text not null);
-- GA4 aggregates: one independent breakdown per dimension; 'total' is the only one used for totals.
create table sessions (
  org_id uuid not null references organizations on delete cascade, brand_id uuid not null references brands on delete cascade,
  date date not null, dimension text not null, value text not null, sessions bigint, engaged_sessions bigint, users bigint,
  returning_users bigint, product_views numeric, add_to_carts numeric, checkouts numeric, payment_info numeric,
  purchases numeric, revenue numeric, primary key (brand_id,date,dimension,value));
create table funnel_events (
  org_id uuid not null references organizations on delete cascade, brand_id uuid not null references brands on delete cascade,
  date date not null, source text not null, event text not null, count numeric not null,
  primary key (brand_id,date,source,event));
create table marketplace_sales (
  org_id uuid not null references organizations on delete cascade, brand_id uuid not null references brands on delete cascade,
  channel text not null, date date not null, sku text not null, product_name text, units numeric, net_sales numeric not null,
  stock_status text, stock_qty numeric, primary key (brand_id,channel,date,sku));

-- Costs -----------------------------------------------------------------------
create table product_costs (
  id uuid primary key default gen_random_uuid(), org_id uuid not null references organizations on delete cascade,
  brand_id uuid not null references brands on delete cascade, sku text, channel text, -- NULL sku = brand default, NULL channel = every channel
  effective_from date not null default '2000-01-01', cogs numeric, packaging numeric not null default 0, shipping numeric not null default 0,
  other numeric not null default 0, gateway_pct numeric not null default 0, marketplace_pct numeric not null default 0, returns_pct numeric not null default 0,
  cogs_pct numeric, unique nulls not distinct (brand_id,sku,channel,effective_from), check (cogs is not null or cogs_pct is not null));
create table marketing_costs (
  id uuid primary key default gen_random_uuid(), org_id uuid not null references organizations on delete cascade,
  brand_id uuid not null references brands on delete cascade, date date not null, category text not null, amount numeric not null, note text not null default '',
  unique (brand_id,date,category,note));

-- Intelligence, approvals, execution -------------------------------------------
create table campaign_recommendations (
  id uuid primary key default gen_random_uuid(), org_id uuid not null references organizations on delete cascade,
  brand_id uuid not null references brands on delete cascade, campaign_id uuid not null references campaigns on delete cascade,
  date date not null, classification text not null, current_budget numeric, recommended_budget numeric, detail jsonb not null,
  unique (campaign_id,date));
create table campaign_proposals (
  id uuid primary key default gen_random_uuid(), org_id uuid not null references organizations on delete cascade,
  brand_id uuid not null references brands on delete cascade, platform text not null, name text not null,
  status text not null default 'draft' check (status in ('draft','pending_approval','approved','publishing','published','failed','rejected')),
  spec jsonb not null, validation jsonb, publish_state jsonb not null default '{}', error text,
  created_by uuid references users on delete set null, created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create table automation_rules (
  id uuid primary key default gen_random_uuid(), org_id uuid not null references organizations on delete cascade,
  brand_id uuid not null references brands on delete cascade, name text not null, enabled boolean not null default false,
  spec jsonb not null, approved_by uuid references users on delete set null, approved_at timestamptz, last_run_at timestamptz,
  created_at timestamptz not null default now());
create table optimization_actions (
  id uuid primary key default gen_random_uuid(), org_id uuid not null references organizations on delete cascade,
  brand_id uuid not null references brands on delete cascade, campaign_id uuid not null references campaigns on delete cascade,
  type text not null check (type in ('pause','resume','set_budget','rename')), before jsonb not null, after jsonb not null, reason text not null default '',
  status text not null default 'pending' check (status in ('pending','approved','executing','executed','failed','rejected')),
  source text not null default 'user', rule_id uuid references automation_rules on delete set null, error text,
  requested_by uuid references users on delete set null, created_at timestamptz not null default now(), executed_at timestamptz);
create table approvals (
  id uuid primary key default gen_random_uuid(), org_id uuid not null references organizations on delete cascade,
  action_id uuid references optimization_actions on delete cascade, proposal_id uuid references campaign_proposals on delete cascade,
  decision text not null check (decision in ('approved','rejected')), decided_by uuid references users on delete set null,
  spec_hash text, note text, created_at timestamptz not null default now(), check (num_nonnulls(action_id,proposal_id)=1));
create table alerts (
  id uuid primary key default gen_random_uuid(), org_id uuid not null references organizations on delete cascade,
  brand_id uuid not null references brands on delete cascade, key text not null, level text not null check (level in ('critical','high','medium','info')),
  title text not null, evidence text not null, action text not null, status text not null default 'open',
  notified_at timestamptz, created_at timestamptz not null default now(), last_seen_at timestamptz not null default now(), resolved_at timestamptz);
create unique index alerts_open on alerts(brand_id,key) where status='open';
create table notification_channels (
  id uuid primary key default gen_random_uuid(), org_id uuid not null references organizations on delete cascade,
  type text not null check (type in ('email','slack')), target_enc text not null, label text not null, min_level text not null default 'high',
  created_at timestamptz not null default now());
create table reports (
  id uuid primary key default gen_random_uuid(), org_id uuid not null references organizations on delete cascade,
  brand_id uuid not null references brands on delete cascade, kind text not null, since date not null, until date not null,
  data jsonb not null, created_at timestamptz not null default now(), unique (brand_id,kind,since,until));
create table ai_analysis_history (
  id uuid primary key default gen_random_uuid(), org_id uuid not null references organizations on delete cascade,
  brand_id uuid references brands on delete cascade, user_id uuid references users on delete set null,
  kind text not null, prompt_version text not null, model text not null, input jsonb, output jsonb,
  input_tokens int not null default 0, output_tokens int not null default 0, cache_read_tokens int not null default 0,
  error text, created_at timestamptz not null default now());
create index ai_usage on ai_analysis_history(org_id,created_at);
create table audit_logs (
  id bigserial primary key, org_id uuid not null references organizations on delete cascade, user_id uuid references users on delete set null,
  actor text not null, action text not null, entity_type text, entity_id text, detail jsonb not null default '{}',
  created_at timestamptz not null default now());

-- Row level security: every org_id table is only visible inside app.org_id. ----
-- app.system is set only by login/worker code paths (lib/db.ts withSystem).
do $$ declare t text; begin
  for t in select c.table_name from information_schema.columns c join information_schema.tables b using (table_schema,table_name)
    where c.table_schema='public' and c.column_name='org_id' and b.table_type='BASE TABLE' loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format($p$create policy tenant on %I using (org_id = nullif(current_setting('app.org_id',true),'')::uuid or current_setting('app.system',true)='on')
      with check (org_id = nullif(current_setting('app.org_id',true),'')::uuid or current_setting('app.system',true)='on')$p$, t);
  end loop; end $$;
-- The audit log is append-only.
create function no_change() returns trigger language plpgsql as $$ begin raise exception 'audit_logs is append-only'; end $$;
create trigger audit_no_update before update on audit_logs for each row when (old.user_id is not distinct from new.user_id) execute function no_change();
