-- The team's own images and videos. They stay here until someone uses one in a campaign.
create table creative_files (
  id uuid primary key default gen_random_uuid(), org_id uuid not null references organizations on delete cascade, brand_id uuid not null references brands on delete cascade,
  kind text not null check (kind in ('image','video')), name text not null, mime text not null, bytes int not null, sha256 text not null,
  created_by uuid references users on delete set null, created_at timestamptz not null default now(), unique (brand_id,sha256));
create index creative_files_brand on creative_files(brand_id, created_at desc);
-- Kept in pieces, so a video can be played from the middle without reading all of it.
create table creative_file_chunks (
  org_id uuid not null references organizations on delete cascade, file_id uuid not null references creative_files on delete cascade, n int not null, data bytea not null, primary key (file_id,n));
alter table creative_file_chunks alter column data set storage external;
-- Remembers which upload came from which file, so a video is not sent to the same ad account twice.
alter table media_uploads add column file_id uuid references creative_files on delete set null;

do $$ declare t text; begin
  alter table creative_files add foreign key (org_id,brand_id) references brands(org_id,id) on delete cascade;
  foreach t in array array['creative_files','creative_file_chunks'] loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format($p$create policy tenant on %I using (org_id = nullif(current_setting('app.org_id',true),'')::uuid or current_setting('app.system',true)='on')
      with check (org_id = nullif(current_setting('app.org_id',true),'')::uuid or current_setting('app.system',true)='on')$p$, t);
  end loop; end $$;
