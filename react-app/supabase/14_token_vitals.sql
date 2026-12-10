-- Token health: where real hit points are kept.
--
-- Run AFTER 06_vtt.sql and 08_encounter_fights.sql. Safe to re-run.
--
-- Real hit points live only in GM-only tables:
--   * a monster linked through `source_ref = <instance>:<fight>:<combatant>`
--     to a cloud fight: the combatant inside `encounter_fights.fight`;
--   * any other piece: `map_token_secrets.hp_current / hp_max`.
-- `map_tokens.hp_current / hp_max` are only a public projection, computed by
-- the database on every write. The rules that keep all of it — the vitals
-- guard, the projection, the one write path for enemy vitals, marks forwarded
-- from the map — are in routines/01_fights.sql (section 2), run after the
-- numbered migrations.

-- Advanced only by commit_fight_combatant_vitals (routines/01_fights.sql).
alter table public.encounter_fights
  add column if not exists vitals_revision bigint not null default 0;

-- The private source for pieces without a cloud fight. GM-only through the
-- existing map_token_secrets RLS (and therefore through Realtime as well).
alter table public.map_token_secrets add column if not exists hp_current integer;
alter table public.map_token_secrets add column if not exists hp_max integer;

-- Realtime for the private source reaches the GM only (RLS); the default
-- replica identity sends nothing but the key on delete.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'map_token_secrets'
  ) then
    alter publication supabase_realtime add table public.map_token_secrets;
  end if;
end $$;
