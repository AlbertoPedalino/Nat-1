-- The part of a character sheet the table needs, as a row of its own.
--
-- Run AFTER 13_character_vitals.sql. Safe to re-run.
--
-- `character_digests` is a projection kept by the database (one row per
-- character, rewritten only when the digest itself changes): clients read and
-- subscribe to it, none can write it. What goes into a digest and the trigger
-- that keeps it are in routines/02_characters.sql (section 2).

create table if not exists public.character_digests (
  character_id text primary key references public.characters(id) on delete cascade,
  campaign_id  uuid,
  owner        uuid,
  -- The sheet revision this digest was taken from. It moves only when the
  -- digest does, so a consumer holding it can tell a missed event apart from
  -- an autosave that changed nothing it cares about.
  row_revision bigint not null default 0,
  digest       jsonb not null,
  updated_at   timestamptz not null default now()
);
create index if not exists character_digests_campaign on public.character_digests(campaign_id);

alter table public.character_digests enable row level security;

-- Exactly who may read the sheet: its owner, a global GM, or a member (or the
-- GM) of its campaign. No write policies: only the trigger writes here.
drop policy if exists character_digests_select on public.character_digests;
create policy character_digests_select on public.character_digests
  for select using (
    owner = auth.uid()
    or public.is_gm()
    or (campaign_id is not null and campaign_id in (select public.user_campaign_ids()))
  );

-- A deleted sheet must reach its followers too; under RLS that needs the old
-- row (same reason as map_tokens in 06_vtt.sql).
alter table public.character_digests replica identity full;

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'character_digests'
  ) then
    alter publication supabase_realtime add table public.character_digests;
  end if;
end $$;
