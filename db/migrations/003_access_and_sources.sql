-- Sign-in security --------------------------------------------------------------
alter table users add column totp_secret_enc text, add column totp_enabled_at timestamptz, add column totp_last_step bigint not null default 0, add column recovery_codes text[] not null default '{}';
create table password_resets (
  token_hash text primary key, user_id uuid not null references users on delete cascade,
  expires_at timestamptz not null, created_at timestamptz not null default now());
create table login_challenges (
  token_hash text primary key, user_id uuid not null references users on delete cascade, org_id uuid not null references organizations on delete cascade,
  attempts int not null default 0, expires_at timestamptz not null, created_at timestamptz not null default now());
create index login_challenges_user on login_challenges(user_id, created_at desc);

-- Search Console ----------------------------------------------------------------
alter table integrations drop constraint integrations_platform_check;
alter table integrations add constraint integrations_platform_check check (platform in ('meta','google','ga4','shopify','blinkit','search_console'));

-- GA4 product interest -----------------------------------------------------------
create table item_performance (
  org_id uuid not null references organizations on delete cascade, brand_id uuid not null references brands on delete cascade,
  date date not null, item_id text not null, item_name text not null, viewed numeric not null default 0, added numeric not null default 0,
  purchased numeric not null default 0, revenue numeric not null default 0, primary key (brand_id,date,item_id,item_name));

-- Files read from a web address on a schedule. The address is encrypted, because such links often carry a key. ----
create table import_sources (
  id uuid primary key default gen_random_uuid(), org_id uuid not null references organizations on delete cascade, brand_id uuid not null references brands on delete cascade,
  kind text not null, name text not null, url_enc text not null, host text not null, mapping jsonb, every_hours int not null default 24 check (every_hours in (24,168)),
  last_run_at timestamptz, last_success_at timestamptz, last_status text not null default 'new' check (last_status in ('new','imported','unchanged','failed')), last_error text,
  created_by uuid references users on delete set null, created_at timestamptz not null default now());
create index import_sources_brand on import_sources(brand_id, created_at desc);

-- Images and videos sent to an ad account's library ------------------------------
create table media_uploads (
  id uuid primary key default gen_random_uuid(), org_id uuid not null references organizations on delete cascade, brand_id uuid not null references brands on delete cascade,
  integration_id uuid not null references integrations on delete cascade, kind text not null check (kind in ('image','video')), external_id text not null, url text, name text not null, bytes int not null,
  created_by uuid references users on delete set null, created_at timestamptz not null default now(), unique (integration_id,kind,external_id));

-- Shopify's privacy requests. Customer numbers are kept only as a hash. ------------
create table privacy_requests (
  id uuid primary key default gen_random_uuid(), org_id uuid not null references organizations on delete cascade, brand_id uuid not null references brands on delete cascade,
  external_id text not null, topic text not null check (topic in ('customers/data_request','customers/redact')), customer_hash text not null, held jsonb not null default '{}',
  status text not null default 'open' check (status in ('open','done')), due_on date, done_at timestamptz, created_at timestamptz not null default now(), unique (brand_id,external_id));
create index privacy_requests_hash on privacy_requests(brand_id, customer_hash) where topic='customers/redact';

do $$ declare t text; begin
  foreach t in array array['login_challenges','item_performance','import_sources','media_uploads','privacy_requests'] loop
    if t <> 'login_challenges' then execute format('alter table %I add foreign key (org_id,brand_id) references brands(org_id,id) on delete cascade', t); end if;
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format($p$create policy tenant on %I using (org_id = nullif(current_setting('app.org_id',true),'')::uuid or current_setting('app.system',true)='on')
      with check (org_id = nullif(current_setting('app.org_id',true),'')::uuid or current_setting('app.system',true)='on')$p$, t);
  end loop; end $$;
