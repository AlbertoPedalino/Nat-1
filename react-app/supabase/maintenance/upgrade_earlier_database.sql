-- ============================================================================
-- One-time upgrade: a database built from earlier versions of the scripts.
--
-- NOT part of the setup sequence; a new project never needs it. Run it once,
-- in the SQL Editor, BEFORE the numbered scripts, on a database first set up
-- with an older copy of them (numbered 01_schema … 25_player_token_images).
-- Then run the numbered scripts and the routines as for a new project.
-- Safe to re-run: every step does nothing once the database has its shape.
--
-- The numbered scripts describe each table as it is now, so on a table that
-- already exists they add nothing. Here, in one place, is everything a table
-- created by an older script may still lack or still carry: columns added
-- since, columns renamed or retired, retired functions and policies, and the
-- data that moved with them.
-- ============================================================================

-- Columns added since a table was first created ===============================
-- `if exists`: a table an older database never had is created whole by the
-- numbered scripts.

alter table if exists public.boards add column if not exists link_group_id text;
alter table if exists public.boards add column if not exists version bigint not null default 0;
alter table if exists public.encounters add column if not exists link_group_id text;
alter table if exists public.encounters add column if not exists version bigint not null default 0;
alter table if exists public.dm_screens add column if not exists link_group_id text;
alter table if exists public.dm_screens add column if not exists version bigint not null default 0;

alter table if exists public.characters
  add column if not exists campaign_id uuid references public.campaigns(id) on delete set null;
alter table if exists public.characters add column if not exists row_revision bigint not null default 0;
alter table if exists public.characters add column if not exists vitals_revision bigint not null default 0;
alter table if exists public.characters add column if not exists sheet_revision bigint not null default 0;

alter table if exists public.campaigns
  add column if not exists hexcrawl_board_id text references public.boards(id) on delete set null;
alter table if exists public.campaigns
  add column if not exists dungeon_encounter_id text references public.encounters(id) on delete set null;

-- A campaign's tool group used to be reached through its hexcrawl board. When
-- the column arrives, the links that existed that way are carried over once;
-- a campaign unlinked after that is never linked again by a re-run.
do $$
begin
  if to_regclass('public.campaigns') is not null and not exists (
    select 1 from information_schema.columns
     where table_schema = 'public' and table_name = 'campaigns' and column_name = 'link_group_id'
  ) then
    alter table public.campaigns add column link_group_id text;
    update public.boards b set link_group_id = 'link_' || md5(b.id)
     where b.link_group_id is null and exists (
       select 1 from public.campaigns c where c.hexcrawl_board_id = b.id and c.gm = b.owner
     );
    update public.campaigns c set link_group_id = b.link_group_id
      from public.boards b
     where c.hexcrawl_board_id = b.id and c.gm = b.owner and c.link_group_id is null;
  end if;
end $$;

alter table if exists public.encounter_fights add column if not exists vitals_revision bigint not null default 0;

alter table if exists public.map_scenes add column if not exists fog jsonb;
alter table if exists public.map_scenes add column if not exists is_live boolean not null default false;
alter table if exists public.map_scenes add column if not exists play_area jsonb;
alter table if exists public.map_scenes add column if not exists background_path text;
alter table if exists public.map_scenes add column if not exists backgrounds jsonb not null default '[]'::jsonb;
alter table if exists public.map_scenes
  add column if not exists shown_image text not null default 'map' check (shown_image in ('map', 'background'));
alter table if exists public.map_scenes add column if not exists image_filters jsonb not null default '{}'::jsonb;
alter table if exists public.map_scenes add column if not exists image_atmospheres jsonb not null default '{}'::jsonb;

alter table if exists public.map_tokens add column if not exists hidden_from_players boolean not null default false;
alter table if exists public.map_tokens add column if not exists image_url text;
alter table if exists public.map_tokens add column if not exists icon_key text;
alter table if exists public.map_tokens add column if not exists icon_stroke_width double precision not null default 1.8;
alter table if exists public.map_tokens add column if not exists rotation double precision not null default 0;
alter table if exists public.map_tokens add column if not exists hp_current integer;
alter table if exists public.map_tokens add column if not exists hp_max integer;
alter table if exists public.map_tokens add column if not exists show_hp boolean not null default false;
alter table if exists public.map_tokens add column if not exists source_ref text;
alter table if exists public.map_tokens add column if not exists created_by uuid default auth.uid();
alter table if exists public.map_tokens add column if not exists conditions text[] not null default '{}';
alter table if exists public.map_tokens add column if not exists effects jsonb not null default '[]';
alter table if exists public.map_tokens add column if not exists turn_order integer;
alter table if exists public.map_tokens add column if not exists turn_active boolean not null default false;

alter table if exists public.map_token_secrets add column if not exists hp_current integer;
alter table if exists public.map_token_secrets add column if not exists hp_max integer;
alter table if exists public.map_token_secrets add column if not exists hp_temp integer;
alter table if exists public.map_token_secrets add column if not exists hp_max_bonus integer;

alter table if exists public.map_drawings add column if not exists hidden_from_players boolean not null default false;
alter table if exists public.map_drawings add column if not exists text text;
alter table if exists public.map_drawings add column if not exists area jsonb;
alter table if exists public.map_drawings add column if not exists created_by uuid default auth.uid();
alter table if exists public.map_drawings add column if not exists updated_at timestamptz not null default now();

alter table if exists public.map_dungeons add column if not exists fights jsonb not null default '{}'::jsonb;

-- Columns renamed or retired ==================================================

-- The hexcrawl's weather was `meteo` before the data went all English; its
-- values are kept (maintenance/english_data_keys.sql renames the keys inside
-- the saves).
do $$
begin
  if exists (
    select 1 from information_schema.columns
     where table_schema = 'public' and table_name = 'campaign_hexcrawl' and column_name = 'meteo'
  ) then
    alter table public.campaign_hexcrawl rename column meteo to weather;
  end if;
end $$;

-- The scene-wide weather, then the scene-wide atmosphere: the atmosphere now
-- belongs to each picture (`image_atmospheres`). Nothing is carried over: a
-- scene that had weather shows none until the GM picks it for its picture.
alter table if exists public.map_scenes drop column if exists weather;
alter table if exists public.map_scenes drop column if exists atmosphere;

-- A dungeon once carried an imported floor plan; plans are no longer read.
alter table if exists public.map_dungeons drop column if exists plan;
alter table if exists public.map_dungeons drop column if exists origin;
alter table if exists public.map_dungeons drop column if exists placed;

-- Retired functions, tables and policies ======================================

-- Sheet writes other than the whole row, and the health commands' old forms:
-- health is committed only through commit_character_vitals(text, bigint, text,
-- jsonb) now, without an operations log.
drop function if exists public.patch_character_data(text, jsonb);
drop function if exists public.commit_character_vitals(text, bigint, uuid, jsonb);
drop function if exists public.commit_character_vitals(text, bigint, jsonb);
drop table if exists public.character_vital_operations;

-- The fight helpers' earlier signatures. Left in place they would stand beside
-- the current ones as overloads.
drop function if exists public.linked_fight_combatant(text);
drop function if exists public.join_fight_combatants(text, jsonb, jsonb);

-- The vitals guard that came before guard_token_public_vitals.
do $$
begin
  if to_regclass('public.map_tokens') is not null then
    drop trigger if exists guard_linked_token_vitals on public.map_tokens;
  end if;
end $$;
drop function if exists public.guard_linked_token_vitals();

-- Drawing used to be one policy for every write.
do $$
begin
  if to_regclass('public.map_drawings') is not null then
    drop policy if exists map_drawings_write on public.map_drawings;
  end if;
end $$;

-- Data that moved =============================================================

-- A piece's hit points were once kept on its public row. They become its
-- private value, except on a piece standing for a monster of a fight its
-- scene's GM runs (that fight is its source). A private value already there
-- is never overwritten. routines/01_fights.sql then gives every piece its
-- public projection.
do $$
begin
  if to_regclass('public.map_token_secrets') is null or to_regclass('public.encounter_fights') is null then
    return;
  end if;
  insert into public.map_token_secrets (token_id, hp_current, hp_max)
  select t.id, t.hp_current, t.hp_max
    from public.map_tokens t
   where (t.hp_current is not null or t.hp_max is not null)
     and not exists (
       select 1
         from public.encounter_fights f
         join public.map_scenes s on s.id = t.scene_id
         join public.campaigns g on g.id = s.campaign_id and g.gm = f.owner
         cross join lateral jsonb_array_elements(
           case when jsonb_typeof(f.fight->'combatants') = 'array' then f.fight->'combatants' else '[]'::jsonb end
         ) as c(value)
        where t.source_ref is not null
          and f.instance_id = split_part(t.source_ref, ':', 1)
          and f.id = split_part(t.source_ref, ':', 2)
          and c.value->>'id' = split_part(t.source_ref, ':', 3)
          and (c.value->>'type') is distinct from 'player'
          and coalesce(c.value->>'sourceId', '') = ''
     )
  on conflict (token_id) do update
     set hp_current = excluded.hp_current, hp_max = excluded.hp_max
   where public.map_token_secrets.hp_current is null and public.map_token_secrets.hp_max is null;
end $$;

notify pgrst, 'reload schema';
