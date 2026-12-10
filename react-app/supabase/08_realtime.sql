-- ============================================================================
-- GM Board — what streams in real time.
--
-- Run AFTER 07_hexcrawl.sql (it names the tables of every earlier script).
-- Safe to re-run.
--
-- The one list of the tables in the `supabase_realtime` publication, and of
-- those that replicate their whole old row. Running this makes the
-- publication hold exactly these tables: a table missing is added, a table
-- not listed is taken out — `characters` above all, which is read through
-- REST and RPC only (its whole blob would go out on every autosave; the table
-- follows character_digests and character_sheet_revisions instead).
--
-- RLS applies to realtime too: a player hears only the rows they may read.
-- Under RLS a DELETE carries only the primary key unless the table replicates
-- the whole old row, and Realtime, unable to decide who may hear of it, sends
-- it to nobody — a removed piece vanished for whoever removed it and stayed on
-- everyone else's screen. FULL costs a little more WAL per write and is the
-- documented price of delete events under RLS.
-- ============================================================================

alter table public.map_tokens replica identity full;
alter table public.map_drawings replica identity full;
alter table public.map_scene_turns replica identity full;
alter table public.map_hex_cells replica identity full;
alter table public.campaign_hexcrawl replica identity full;
alter table public.encounter_fights replica identity full;
alter table public.character_digests replica identity full;
alter table public.character_sheet_revisions replica identity full;

do $$
declare
  streamed text[] := array[
    -- The battle map.
    'map_scenes', 'map_tokens', 'map_token_secrets', 'map_drawings', 'map_scene_turns',
    'campaign_live_scenes',
    -- The hexcrawl.
    'campaign_hexcrawl', 'map_hex_cells',
    -- Fights, between the builder and the map.
    'encounter_fights',
    -- What the table follows of a sheet.
    'character_digests', 'character_sheet_revisions'
  ];
  name text;
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    return;
  end if;
  foreach name in array streamed loop
    if not exists (
      select 1 from pg_publication_tables
       where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = name
    ) then
      execute format('alter publication supabase_realtime add table public.%I', name);
    end if;
  end loop;
  for name in
    select tablename from pg_publication_tables
     where pubname = 'supabase_realtime' and schemaname = 'public'
       and not (tablename = any(streamed))
  loop
    execute format('alter publication supabase_realtime drop table public.%I', name);
  end loop;
end $$;
