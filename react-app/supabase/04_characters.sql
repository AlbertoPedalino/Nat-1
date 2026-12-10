-- ============================================================================
-- GM Board — character sheets.
--
-- Run AFTER 03_campaigns.sql (a sheet may belong to a campaign). Safe to
-- re-run.
--
-- A sheet is one row with the whole sheet in `data`. It is read and written
-- through REST and RPC only, never streamed (08_realtime.sql): following it
-- would push the whole blob on every autosave. The table follows two light
-- projections of it instead, kept by the database (routines/02_characters.sql):
--   - character_digests: what the table needs of a sheet — name, portrait,
--     class colour, vitals, effects — and the max-HP input hash, for the battle
--     map, the encounter builder and every open sheet's vitals;
--   - character_sheet_revisions: only "the sheet changed", for a view that
--     holds the whole sheet to know when to read it again.
--
-- Character health is written only through commit_character_vitals, guarded
-- by vitals_revision (routines/02_characters.sql, see character_vitals.md).
-- ============================================================================

create table if not exists public.characters (
  id              text primary key,             -- the local sheet's own id
  owner           uuid not null references auth.users(id) on delete cascade,
  owner_username  text,
  name            text,
  data            jsonb not null,               -- the entire sheet, as-is
  campaign_id     uuid references public.campaigns(id) on delete set null,
  -- Revisions kept by the database: every change of the row, health commands,
  -- and changes of the sheet's content outside its vitals.
  row_revision    bigint not null default 0,
  vitals_revision bigint not null default 0,
  sheet_revision  bigint not null default 0,
  updated_at      timestamptz not null default now()
);

create index if not exists characters_owner_idx on public.characters(owner);
create index if not exists characters_campaign_idx on public.characters(campaign_id);

-- The digest of each sheet: one row per character, rewritten only when the
-- digest itself changes. Clients read and follow it; none can write it.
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

-- The signal an open sheet follows: one row per character, rewritten only
-- when the revision (or the facts its read policy needs) change. Never moves
-- with hit points.
create table if not exists public.character_sheet_revisions (
  character_id   text primary key references public.characters(id) on delete cascade,
  campaign_id    uuid,
  owner          uuid,
  sheet_revision bigint not null default 0,
  updated_at     timestamptz not null default now()
);
create index if not exists character_sheet_revisions_campaign on public.character_sheet_revisions(campaign_id);

-- Helpers ---------------------------------------------------------------------

-- Who may read a sheet: its owner, a global GM, or anyone at its campaign.
-- The sheet's policy and both projections' read through this one.
create or replace function public.can_read_character(p_owner uuid, p_campaign uuid)
returns boolean
language sql security definer stable set search_path = public
as $$
  select p_owner = auth.uid()
      or public.is_gm()
      or (p_campaign is not null and p_campaign in (select public.user_campaign_ids()));
$$;

-- Who may edit it: its owner, a global GM, or the GM of its campaign.
create or replace function public.can_edit_character(p_owner uuid, p_campaign uuid)
returns boolean
language sql security definer stable set search_path = public
as $$
  select p_owner = auth.uid()
      or public.is_gm()
      or (p_campaign is not null and public.is_campaign_gm(p_campaign));
$$;

-- Is this sheet the current user's? SECURITY DEFINER so a policy elsewhere
-- (map_tokens) can ask past the sheet's own RLS.
create or replace function public.owns_character(p_character text)
returns boolean
language sql security definer stable set search_path = public
as $$
  select exists (
    select 1 from public.characters where id = p_character and owner = auth.uid()
  );
$$;

-- Row level security ----------------------------------------------------------

alter table public.characters enable row level security;
alter table public.character_digests enable row level security;
alter table public.character_sheet_revisions enable row level security;

-- Read: the owner, a global GM, or anyone at the sheet's campaign.
drop policy if exists characters_select on public.characters;
create policy characters_select on public.characters
  for select using (public.can_read_character(owner, campaign_id));

drop policy if exists characters_insert_own on public.characters;
create policy characters_insert_own on public.characters
  for insert with check (owner = auth.uid());

-- Edit: the owner, a global GM, or the GM of the sheet's campaign. Clients
-- editing someone else's sheet update data/name only (never owner or
-- campaign_id), so the WITH CHECK keeps passing on the unchanged row.
drop policy if exists characters_update_own on public.characters;
create policy characters_update_own on public.characters
  for update using (public.can_edit_character(owner, campaign_id))
  with check (public.can_edit_character(owner, campaign_id));

drop policy if exists characters_delete on public.characters;
create policy characters_delete on public.characters
  for delete using (owner = auth.uid() or public.is_gm());

-- The projections: read by exactly who may read the sheet. No write policies:
-- only their triggers write them.
drop policy if exists character_digests_select on public.character_digests;
create policy character_digests_select on public.character_digests
  for select using (public.can_read_character(owner, campaign_id));

drop policy if exists character_sheet_revisions_select on public.character_sheet_revisions;
create policy character_sheet_revisions_select on public.character_sheet_revisions
  for select using (public.can_read_character(owner, campaign_id));

-- Portraits -------------------------------------------------------------------
-- A portrait is a small square picture of a character. The bytes live in a
-- private bucket (a portrait is no secret, but the rest of a character's data
-- is behind RLS and this field is no exception); the path lives in the sheet,
-- so every screen that shows the character reads the same one.
--
-- Paths are `<owner id>/<character id>-<stamp>.webp`: the owner first, which
-- is what the policies key on, and a stamp so a new portrait is a new address
-- (the bytes at a path never change, so they are safe to cache for a month).
-- A portrait always lives in its owner's folder, whoever uploads it.

insert into storage.buckets (id, name, public)
values ('character-art', 'character-art', false)
on conflict (id) do nothing;

-- Whether the current user may write a portrait at this path though it is not
-- their folder: a GM who may edit the character (can_edit_character). The
-- character is read from the path and must belong to the folder's owner, so a
-- GM cannot write into a player's folder under a character that is not
-- theirs. SECURITY DEFINER so the lookup does not depend on the caller's RLS.
create or replace function public.can_edit_character_art(p_name text)
returns boolean
language sql security definer set search_path = public stable
as $$
  select exists (
    select 1 from public.characters c
    where c.owner = public.folder_id(p_name, 1)
      and c.id = regexp_replace(storage.filename(p_name), '-[0-9]+\.webp$', '')
      and public.can_edit_character(c.owner, c.campaign_id)
  );
$$;

-- Read: anyone at the same table. The party sees each other's faces on the
-- map and in an encounter, and the GM sees the party's; a stranger does not.
drop policy if exists character_art_select on storage.objects;
create policy character_art_select on storage.objects
  for select using (
    bucket_id = 'character-art'
    and public.shares_campaign_with(public.folder_id(name, 1))
  );

-- Upload and delete: the folder's owner, or a GM who may edit the character.
drop policy if exists character_art_insert on storage.objects;
create policy character_art_insert on storage.objects
  for insert with check (
    bucket_id = 'character-art'
    and (
      public.folder_id(name, 1) = auth.uid()
      or public.can_edit_character_art(name)
    )
  );

drop policy if exists character_art_update on storage.objects;
create policy character_art_update on storage.objects
  for update using (
    bucket_id = 'character-art'
    and public.folder_id(name, 1) = auth.uid()
  );

drop policy if exists character_art_delete on storage.objects;
create policy character_art_delete on storage.objects
  for delete using (
    bucket_id = 'character-art'
    and (
      public.folder_id(name, 1) = auth.uid()
      or public.can_edit_character_art(name)
    )
  );
