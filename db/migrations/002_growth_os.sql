-- Growth OS: permissions, configurable plans, brand knowledge, planning, research, work management and operations.
-- Conventions: uuid keys, org_id + brand_id on every tenant row, a composite foreign key (org_id, brand_id) so a row can
-- never point at another organization's brand, created_at/updated_at, and deleted_at (soft delete) on user-authored records.

-- Roles and permissions ------------------------------------------------------------
create table role_permissions (role text not null references roles(name) on update cascade on delete cascade, permission text not null, primary key (role,permission));
insert into roles values
 ('marketing_director',8,'Runs marketing: connects accounts, approves, launches, sets limits and manages the team'),
 ('performance_marketer',6,'Builds campaigns and requests budget changes. Cannot approve them'),
 ('creative_strategist',5,'Plans creative: briefs, copy, personas, offers and content'),
 ('designer',4,'Produces creative and works on tasks'),
 ('finance_manager',3,'Costs, profit, exports and billing');
update roles set description='Imports data, runs checks, edits costs and exports. Cannot touch campaigns' where name='analyst';
update memberships set role='marketing_director' where role='admin';   update invitations set role='marketing_director' where role='admin';
-- Managers become performance marketers: the narrower of the two possible roles. An owner can promote them.
update memberships set role='performance_marketer' where role='manager'; update invitations set role='performance_marketer' where role='manager';
delete from roles where name in ('admin','manager'); update roles set rank=10 where name='owner';
insert into role_permissions(role,permission)
 select r, unnest(p) from (values
  ('viewer', array['read']),
  ('analyst', array['read','export','data','work']),
  ('finance_manager', array['read','export','data','work','billing']),
  ('designer', array['read','work','create']),
  ('creative_strategist', array['read','export','work','create']),
  ('performance_marketer', array['read','export','data','work','create','campaigns']),
  ('marketing_director', array['read','export','data','work','create','campaigns','approve','connect','manage']),
  ('owner', array['read','export','data','work','create','campaigns','approve','connect','manage','billing'])) v(r,p);
alter table users add column is_super_admin boolean not null default false; -- operates the installation; gives no access to tenant data

-- Plans are data, not code: a super admin edits them, and nothing here is a price promise. ------
create table plans (
  key text primary key, label text not null, sort int not null, brands int not null, integrations int not null, users int not null,
  ai_tokens bigint not null, storage_mb int not null, price_monthly numeric, price_currency text not null default 'INR',
  trial_days int not null default 14, updated_at timestamptz not null default now());
insert into plans(key,label,sort,brands,integrations,users,ai_tokens,storage_mb) values
 ('starter','Starter',1,1,5,3,1000000,500), ('growth','Growth',2,5,25,10,5000000,5000),
 ('agency','Agency',3,50,250,100,25000000,50000), ('enterprise','Enterprise',4,1000,5000,5000,200000000,500000);
update organizations set plan='agency' where plan='scale';
alter table organizations add constraint organizations_plan foreign key (plan) references plans(key) on update cascade, add column trial_ends_at timestamptz;

alter table brands add constraint brands_tenant unique (org_id,id);

-- Brand memory ---------------------------------------------------------------------
create table brand_profiles (
  brand_id uuid primary key references brands on delete cascade, org_id uuid not null,
  story text not null default '', positioning text not null default '', audience text not null default '', voice text not null default '',
  usps jsonb not null default '[]', angles jsonb not null default '[]', palette jsonb not null default '[]', typography text not null default '',
  pricing_notes text not null default '', margin_notes text not null default '', goals text not null default '',
  prohibited_claims jsonb not null default '[]', compliance_notes text not null default '', creative_rules text not null default '',
  approved_copy text not null default '', business_type text not null default 'ecommerce' check (business_type in ('ecommerce','lead_generation','local_service')),
  updated_at timestamptz not null default now());
create table personas (
  id uuid primary key default gen_random_uuid(), org_id uuid not null, brand_id uuid not null, name text not null, segment text, problem text, desire text,
  objections text, motivation text, buying_trigger text, trust_factor text, preferred_format text, message text,
  funnel_stage text check (funnel_stage in ('TOFU','MOFU','BOFU')), evidence text, created_by uuid references users on delete set null);
create table offers (
  id uuid primary key default gen_random_uuid(), org_id uuid not null, brand_id uuid not null, name text not null,
  type text not null check (type in ('percent_off','flat_off','bogo','buy_x_get_y','bundle','free_gift','free_shipping','threshold','subscription','first_order','seasonal')),
  status text not null default 'idea' check (status in ('idea','approved','live','ended','rejected')),
  price numeric, unit_cost numeric, variable_cost numeric, discount_pct numeric, discount_amount numeric, units_bought int, units_free int, gift_cost numeric,
  threshold numeric, expected_cpa numeric, starts_on date, ends_on date, terms text, created_by uuid references users on delete set null);

-- Creative production ----------------------------------------------------------------
create table creative_briefs (
  id uuid primary key default gen_random_uuid(), org_id uuid not null, brand_id uuid not null, title text not null, batch text,
  stage text not null default 'idea' check (stage in ('idea','brief','script','design','review','approved','exported','assigned','analysis')),
  format text, hook text, angle text, persona text, funnel_stage text check (funnel_stage in ('TOFU','MOFU','BOFU')), hypothesis text,
  concept text, script text, design_prompt text, primary_text text, headline text, cta text, utm_content text, asset_url text,
  campaign_id uuid references campaigns on delete set null, ad_id uuid references ads on delete set null,
  owner_id uuid references users on delete set null, due_on date, created_by uuid references users on delete set null);
create index creative_briefs_stage on creative_briefs(brand_id,stage);
create table copy_library (
  id uuid primary key default gen_random_uuid(), org_id uuid not null, brand_id uuid not null,
  platform text not null check (platform in ('meta','google','retail','email','whatsapp','website')), kind text not null, body text not null,
  status text not null default 'draft' check (status in ('draft','approved','rejected','retired')), angle text, persona text, source text not null default 'user',
  problems jsonb not null default '[]', created_by uuid references users on delete set null);
create index copy_library_kind on copy_library(brand_id,platform,kind);

-- Website, SEO and competitors ---------------------------------------------------------
create table page_audits (
  id uuid primary key default gen_random_uuid(), org_id uuid not null, brand_id uuid not null, url text not null, final_url text, score int,
  checks jsonb not null default '[]', facts jsonb not null default '{}', error text, created_by uuid references users on delete set null);
create index page_audits_url on page_audits(brand_id,url,id);
create table experiments (
  id uuid primary key default gen_random_uuid(), org_id uuid not null, brand_id uuid not null, name text not null, url text, hypothesis text not null, change text,
  metric text, status text not null default 'planned' check (status in ('planned','approved','running','won','lost','inconclusive')),
  starts_on date, ends_on date, result text, created_by uuid references users on delete set null);
create table seo_keywords (
  id uuid primary key default gen_random_uuid(), org_id uuid not null, brand_id uuid not null, keyword text not null,
  intent text check (intent in ('informational','commercial','transactional','navigational','local')), cluster text, target_url text,
  volume int, volume_source text, priority text not null default 'medium' check (priority in ('high','medium','low')),
  status text not null default 'research' check (status in ('research','mapped','content','live','tracking')), created_by uuid references users on delete set null);
create table search_performance (
  org_id uuid not null, brand_id uuid not null, date date not null, query text not null, page text not null default '', clicks int not null, impressions int not null, position numeric,
  primary key (brand_id,date,query,page));
create table content_items (
  id uuid primary key default gen_random_uuid(), org_id uuid not null, brand_id uuid not null, title text not null,
  kind text not null default 'article' check (kind in ('article','product_page','collection_page','service_page','location_page','faq','comparison','guide')),
  stage text not null default 'keyword' check (stage in ('keyword','brief','outline','draft','review','approved','published','tracking')),
  keyword text, answer text, brief text, url text, owner_id uuid references users on delete set null, due_on date, created_by uuid references users on delete set null);
create table competitors (
  id uuid primary key default gen_random_uuid(), org_id uuid not null, brand_id uuid not null, name text not null, website text, country text not null default 'IN',
  positioning text, pricing_notes text, offer_notes text, strengths text, gaps text, created_by uuid references users on delete set null);
create table competitor_snapshots (
  id uuid primary key default gen_random_uuid(), org_id uuid not null, brand_id uuid not null, competitor_id uuid not null references competitors on delete cascade,
  url text not null, facts jsonb not null default '{}', changes jsonb not null default '[]', error text);
create index competitor_snapshots_c on competitor_snapshots(competitor_id);
create table competitor_ads (
  id uuid primary key default gen_random_uuid(), org_id uuid not null, brand_id uuid not null, competitor_id uuid not null references competitors on delete cascade,
  source_url text, format text, hook text, angle text, offer text, first_seen date, notes text, created_by uuid references users on delete set null);

-- Work management ------------------------------------------------------------------------
create table projects (
  id uuid primary key default gen_random_uuid(), org_id uuid not null, brand_id uuid not null, name text not null,
  type text not null default 'campaign' check (type in ('campaign','creative_production','product_launch','website_cro','seo','retail_media','email_whatsapp','brand','research','other')),
  status text not null default 'active' check (status in ('planning','active','on_hold','completed','cancelled')), priority text not null default 'medium' check (priority in ('high','medium','low')),
  owner_id uuid references users on delete set null, starts_on date, due_on date, budget numeric, description text, created_by uuid references users on delete set null);
create table milestones (
  id uuid primary key default gen_random_uuid(), org_id uuid not null, brand_id uuid not null, project_id uuid not null references projects on delete cascade,
  name text not null, due_on date, done boolean not null default false, created_by uuid references users on delete set null);
create table tasks (
  id uuid primary key default gen_random_uuid(), org_id uuid not null, brand_id uuid not null, project_id uuid references projects on delete cascade,
  milestone_id uuid references milestones on delete set null, title text not null, description text,
  status text not null default 'todo' check (status in ('todo','in_progress','in_review','approved','completed','blocked')), priority text not null default 'medium' check (priority in ('high','medium','low')),
  assignee_id uuid references users on delete set null, depends_on uuid references tasks on delete set null, starts_on date, due_on date,
  source text, evidence text, evidence_url text, created_by uuid references users on delete set null, check (depends_on is distinct from id));
create index tasks_board on tasks(brand_id,status);
create table project_links (
  id uuid primary key default gen_random_uuid(), org_id uuid not null, brand_id uuid not null, project_id uuid not null references projects on delete cascade,
  kind text not null default 'document' check (kind in ('document','asset','campaign')), title text not null, url text, campaign_id uuid references campaigns on delete set null, created_by uuid references users on delete set null);
create table comments (
  id uuid primary key default gen_random_uuid(), org_id uuid not null, brand_id uuid not null, project_id uuid not null references projects on delete cascade,
  task_id uuid references tasks on delete cascade, body text not null, created_by uuid references users on delete set null);

-- Automation, agents, audits -------------------------------------------------------------
create table workflows (
  id uuid primary key default gen_random_uuid(), org_id uuid not null, brand_id uuid not null, name text not null, enabled boolean not null default false,
  trigger_kind text not null, params jsonb not null default '{}', actions jsonb not null default '[]', schedule text not null default 'hourly' check (schedule in ('hourly','daily','manual')),
  last_run_at timestamptz, created_by uuid references users on delete set null);
create table workflow_runs (
  id bigserial primary key, org_id uuid not null, brand_id uuid not null, workflow_id uuid not null references workflows on delete cascade,
  matched boolean not null, evidence text, result jsonb not null default '[]', error text, created_at timestamptz not null default now());
create index workflow_runs_w on workflow_runs(workflow_id,id desc);
create table agent_runs (
  id uuid primary key default gen_random_uuid(), org_id uuid not null, brand_id uuid not null, agent text not null, since date not null, until date not null,
  status text not null check (status in ('success','evidence_only','failed')), evidence jsonb not null, output jsonb, error text, ms int, created_by uuid references users on delete set null);
create index agent_runs_a on agent_runs(brand_id,agent);
create table audit_runs (
  id uuid primary key default gen_random_uuid(), org_id uuid not null, brand_id uuid not null, since date not null, until date not null,
  steps jsonb not null, headline jsonb not null, actions jsonb not null, ms int, created_by uuid references users on delete set null);

-- Data operations ------------------------------------------------------------------------
create table import_files (
  id uuid primary key default gen_random_uuid(), org_id uuid not null, brand_id uuid not null, kind text not null, filename text not null, sha256 text not null, bytes int not null,
  status text not null check (status in ('imported','rejected')), rows int, since date, until date, mapping jsonb, error text, created_by uuid references users on delete set null);
create index import_files_hash on import_files(brand_id,kind,sha256);
create table webhook_deliveries (
  external_id text primary key, org_id uuid not null references organizations on delete cascade, integration_id uuid not null references integrations on delete cascade,
  topic text not null, status text not null default 'queued', error text, created_at timestamptz not null default now());

-- Shared columns, tenant foreign keys, brand indexes, updated_at and row level security for every new table.
create function touch() returns trigger language plpgsql as $$ begin new.updated_at = now(); return new; end $$;
do $$ declare t text; begin
  foreach t in array array['personas','offers','creative_briefs','copy_library','page_audits','experiments','seo_keywords','content_items','competitors','competitor_snapshots','competitor_ads','projects','milestones','tasks','project_links','comments','workflows','agent_runs','audit_runs','import_files'] loop
    execute format('alter table %I add column created_at timestamptz not null default now()', t);
    execute format('create index on %I (brand_id, created_at desc)', t);
  end loop;
  foreach t in array array['personas','offers','creative_briefs','copy_library','experiments','seo_keywords','content_items','competitors','competitor_ads','projects','milestones','tasks','project_links','comments','workflows'] loop
    execute format('alter table %I add column updated_at timestamptz not null default now(), add column deleted_at timestamptz', t);
    execute format('create trigger touch before update on %I for each row execute function touch()', t);
  end loop;
  create trigger touch before update on brand_profiles for each row execute function touch();
  create trigger touch before update on plans for each row execute function touch();
  for t in select c.table_name from information_schema.columns c join information_schema.tables b using (table_schema,table_name)
    where c.table_schema='public' and c.column_name='org_id' and b.table_type='BASE TABLE' and not exists (select 1 from pg_policies p where p.tablename=c.table_name) loop
    if t <> 'webhook_deliveries' then execute format('alter table %I add foreign key (org_id,brand_id) references brands(org_id,id) on delete cascade', t); end if;
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format($p$create policy tenant on %I using (org_id = nullif(current_setting('app.org_id',true),'')::uuid or current_setting('app.system',true)='on')
      with check (org_id = nullif(current_setting('app.org_id',true),'')::uuid or current_setting('app.system',true)='on')$p$, t);
  end loop; end $$;
create unique index personas_name on personas(brand_id,name) where deleted_at is null;
create unique index competitors_name on competitors(brand_id,name) where deleted_at is null;
create unique index seo_keywords_kw on seo_keywords(brand_id,keyword) where deleted_at is null;
insert into brand_profiles(brand_id,org_id) select id,org_id from brands;
