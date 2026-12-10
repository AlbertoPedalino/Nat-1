-- Initiative on the battle map: whose turn it is, shown to the table.
--
-- Run AFTER 06_vtt.sql, 08_encounter_fights.sql and 14_token_vitals.sql. Safe
-- to re-run.
--
-- The turn lives where the rest of a fight lives: `currentTurn`, `round` and
-- `turnRevision` inside `encounter_fights.fight`. Around it:
--   * `map_scene_turns`: which fight a scene shows, one row per scene. The GM
--     picks it; placing a piece imported from a fight picks that fight.
--   * `map_tokens.turn_order / turn_active`: a public projection of the shown
--     fight onto its pieces, kept by the database. Players read it through
--     the token RLS they already have, so a creature they cannot see — GM
--     layer, hidden, staged outside the play area, not placed at all — is not
--     in their turn order, and its turn passes without them knowing whose it
--     was. Nothing a client writes to these columns is kept.
-- The rules — commit_fight_turn, the turn guard, the projection — are in
-- routines/01_fights.sql (section 3), run after the numbered migrations.

create table if not exists public.map_scene_turns (
  scene_id    uuid primary key references public.map_scenes(id) on delete cascade,
  -- NULL: the scene shows no initiative.
  instance_id text,
  fight_id    text,
  -- Projection of the shown fight's round, for players (they cannot read the
  -- fight). Kept by the triggers below; a client value is replaced.
  round       integer,
  updated_at  timestamptz not null default now()
);

create index if not exists map_scene_turns_fight_idx on public.map_scene_turns(fight_id);

alter table public.map_scene_turns enable row level security;

-- Read like the scene itself: the GM always, players while it is live.
drop policy if exists map_scene_turns_select on public.map_scene_turns;
create policy map_scene_turns_select on public.map_scene_turns
  for select using (
    public.is_campaign_gm(public.map_scene_campaign(scene_id))
    or (
      public.map_scene_is_live(scene_id)
      and public.map_scene_campaign(scene_id) in (select public.user_campaign_ids())
    )
  );

drop policy if exists map_scene_turns_insert on public.map_scene_turns;
create policy map_scene_turns_insert on public.map_scene_turns
  for insert with check (public.is_campaign_gm(public.map_scene_campaign(scene_id)));

drop policy if exists map_scene_turns_update on public.map_scene_turns;
create policy map_scene_turns_update on public.map_scene_turns
  for update using (public.is_campaign_gm(public.map_scene_campaign(scene_id)))
  with check (public.is_campaign_gm(public.map_scene_campaign(scene_id)));

drop policy if exists map_scene_turns_delete on public.map_scene_turns;
create policy map_scene_turns_delete on public.map_scene_turns
  for delete using (public.is_campaign_gm(public.map_scene_campaign(scene_id)));

-- The projection onto pieces (kept by routines/01_fights.sql).
alter table public.map_tokens add column if not exists turn_order integer;
alter table public.map_tokens add column if not exists turn_active boolean not null default false;

-- Players follow the row of their live scene. REPLICA IDENTITY FULL: a delete
-- must carry the scene for RLS to decide who may hear of it.
alter table public.map_scene_turns replica identity full;

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'map_scene_turns'
  ) then
    alter publication supabase_realtime add table public.map_scene_turns;
  end if;
end $$;
