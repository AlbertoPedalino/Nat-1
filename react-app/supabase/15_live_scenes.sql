-- Which scene each campaign is showing, as a row of its own.
--
-- Run AFTER 06_vtt.sql. Safe to re-run.
--
-- A player's map follows two things: which scene is live, and what that scene
-- looks like. `map_scenes` answers the second. Watching it for the first as
-- well meant every fog stroke and grid tweak reached each player twice — once
-- for the scene they are looking at and once more for "has the live scene
-- changed?". This table answers only that question: one small row per
-- campaign, written by the database whenever `map_scenes.is_live` moves, and
-- by nothing else.
--
-- `map_scenes.is_live` stays the source of truth (RLS for players reads it);
-- this is a projection of it and is never written by a client. The trigger
-- that keeps it is in routines/03_accounts_and_campaigns.sql.

create table if not exists public.campaign_live_scenes (
  campaign_id uuid primary key references public.campaigns(id) on delete cascade,
  -- NULL: the campaign has no live scene right now.
  scene_id    uuid references public.map_scenes(id) on delete set null,
  updated_at  timestamptz not null default now()
);

alter table public.campaign_live_scenes enable row level security;

-- The same people who may follow the campaign's live scene: its members and
-- its GM. No insert/update/delete policy: only the trigger below writes here.
drop policy if exists campaign_live_scenes_select on public.campaign_live_scenes;
create policy campaign_live_scenes_select on public.campaign_live_scenes
  for select using (
    public.is_campaign_gm(campaign_id)
    or campaign_id in (select public.user_campaign_ids())
  );

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'campaign_live_scenes'
  ) then
    alter publication supabase_realtime add table public.campaign_live_scenes;
  end if;
end $$;
