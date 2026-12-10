-- ============================================================================
-- GM Board — the battle map.
--
-- Run AFTER 04_characters.sql (a piece may stand for a sheet). Safe to re-run.
--
-- Unlike the tools' saves, the map is cloud-only: no local copy and no JSON
-- payload. A scene belongs to a campaign, and every piece and every stroke is
-- its own row, so two people moving pieces cannot overwrite each other.
--
-- What is secret is enforced here, by RLS, not by the client: a piece on the
-- GM layer, hidden or staged outside the play area is a row a player is never
-- sent. Fog of war is NOT a security boundary: the map image is delivered
-- whole and the fog is drawn by the client. Secret pieces are what is
-- genuinely hidden.
--
-- The map's rules are in the routines: fights, hit points and turns in
-- 01_fights.sql, the live scene in 03_accounts_and_campaigns.sql, updated_at
-- and marks from the table in 04_battle_map.sql.
-- ============================================================================

-- Tables ======================================================================

create table if not exists public.map_scenes (
  id          uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  name        text not null default 'Scene',
  -- The battlemap (the picture with the grid) and the backgrounds — the
  -- establishing shots, the tavern by day and by night — kept so the GM
  -- switches between them without uploading again. `background_path` is the
  -- background on show and always one of `backgrounds` (a scene made before
  -- the list may have only the path: the client reads it as a list of one).
  -- `backgrounds` is in the GM's order; an entry is the path, or
  -- `{ "path": …, "title": … }` once the GM has named it.
  image_path      text,
  background_path text,
  backgrounds     jsonb not null default '[]'::jsonb,
  -- Which of the two the table is looking at.
  shown_image     text not null default 'map' check (shown_image in ('map', 'background')),
  -- { size, offsetX, offsetY, visible, snapObjects }: grid calibration is the
  -- client's. A missing `snapObjects` reads as true.
  grid        jsonb not null default '{"size":70,"offsetX":0,"offsetY":0,"visible":true,"snapObjects":true}'::jsonb,
  -- Per picture, keyed by its storage path (the battlemap's or a
  -- background's): its atmosphere — a seeded description every client renders
  -- locally, `{ "type": "rain", "intensity": 0.7, … }` — and its light filter,
  -- `{ "type": "night", "intensity": 0.8 }`. A picture without one has no
  -- entry. Only the GM writes them; animation frames never touch Realtime.
  image_atmospheres jsonb not null default '{}'::jsonb,
  image_filters     jsonb not null default '{}'::jsonb,
  -- Fog of war: { cols, rows, cells }, cells a base64 bitset, one bit per grid
  -- cell, set = revealed; NULL means no fog. A blob is safe here where it was
  -- not for pieces: only the GM writes fog.
  fog         jsonb,
  -- The one scene the players are looking at. Everything else in the campaign
  -- is the GM's workshop and never reaches them.
  is_live     boolean not null default false,
  -- { x, y, w, h } in cells. Pieces outside it are the GM's staging area and
  -- are never sent to a player. NULL means the whole scene is in play.
  play_area   jsonb,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table if not exists public.map_tokens (
  id           uuid primary key default gen_random_uuid(),
  scene_id     uuid not null references public.map_scenes(id) on delete cascade,
  -- Layers organise editing. Legacy `gm` rows remain private; hiding uses
  -- hidden_from_players, which keeps the piece's own layer.
  layer        text not null default 'tokens' check (layer in ('map', 'tokens', 'gm')),
  hidden_from_players boolean not null default false,
  x            double precision not null default 0,
  y            double precision not null default 0,
  w            double precision not null default 1,
  h            double precision not null default 1,
  z            integer not null default 0,
  -- Set when the piece stands for a campaign character: it is what lets that
  -- player move this piece and nobody else's.
  character_id text references public.characters(id) on delete set null,
  label        text,
  color        text,
  -- Two kinds of picture, kept apart: image_path is a file in the private
  -- bucket and needs signing, image_url is external art (a bestiary token).
  image_path   text,
  image_url    text,
  -- A map object's icon: a catalog key only, never markup or image bytes.
  icon_key     text,
  icon_stroke_width double precision not null default 1.8,
  rotation     double precision not null default 0,
  -- The public projection of the piece's hit points, computed by the database
  -- (routines/01_fights.sql): the real ones while `show_hp` is on, NULL
  -- otherwise. Off by default: which creatures wear a bar is the GM's call.
  hp_current   integer,
  hp_max       integer,
  show_hp      boolean not null default false,
  -- The combatant it stands for: "<instance>:<fight>:<combatant>".
  source_ref   text,
  -- Who put the piece down: a player may move and remove what they placed.
  created_by   uuid default auth.uid(),
  -- Public at the table: the party can see who is prone. On a combatant's
  -- piece both come from its combatant (routines/01_fights.sql).
  conditions   text[] not null default '{}',
  effects      jsonb not null default '[]',
  -- Where it stands in the fight its scene shows, kept by the database: a
  -- player's turn order holds only the pieces they can see.
  turn_order   integer,
  turn_active  boolean not null default false,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

-- What only the GM may read of a visible piece. A table of its own because
-- RLS filters rows, not columns: a secret kept on map_tokens would reach the
-- player and merely be hidden by the client.
create table if not exists public.map_token_secrets (
  token_id     uuid primary key references public.map_tokens(id) on delete cascade,
  -- A note shown to the GM in place of the public label.
  label        text,
  -- The real hit points of a piece that is no combatant, its temporary ones,
  -- and how far its maximum was stepped from the one last typed.
  hp_current   integer,
  hp_max       integer,
  hp_temp      integer,
  hp_max_bonus integer,
  updated_at   timestamptz not null default now()
);

-- Marks on the map: strokes, notes and areas, ONE ROW EACH — undo deletes the
-- last row, realtime carries only the new one, nothing rewrites a payload that
-- grows all session.
create table if not exists public.map_drawings (
  id         uuid primary key default gen_random_uuid(),
  scene_id   uuid not null references public.map_scenes(id) on delete cascade,
  layer      text not null default 'tokens' check (layer in ('map', 'tokens', 'gm')),
  hidden_from_players boolean not null default false,
  -- [{x, y}, …] in cells, like pieces: recalibrating the grid must not slide
  -- the marks off the walls they were traced on.
  points     jsonb not null,
  color      text,
  width      double precision not null default 3,
  -- A note is a stroke with words: the same rules, feed, undo and eraser.
  text       text,
  -- An area of effect is a stroke with a shape: {shape, filled, effect,
  -- breadth}; its points are the origin and the tip, its text the label.
  -- Validated by the client (shared/vtt/map/areas.js).
  area       jsonb,
  -- Who drew it: a player rubs out and moves only their own.
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  -- Set by the database on every change, never by a client: it orders late
  -- realtime echoes and tells an edited mark from one already held.
  updated_at timestamptz not null default now()
);

-- Which fight a scene shows as its initiative, one row per scene. The GM
-- picks it; placing a piece imported from a fight picks that fight.
create table if not exists public.map_scene_turns (
  scene_id    uuid primary key references public.map_scenes(id) on delete cascade,
  -- NULL: the scene shows no initiative.
  instance_id text,
  fight_id    text,
  -- The shown fight's round, for players (they cannot read the fight). Kept
  -- by the database; a client value is replaced.
  round       integer,
  updated_at  timestamptz not null default now()
);

-- Which scene each campaign is showing, one small row per campaign, written
-- by the database whenever `map_scenes.is_live` moves and by nothing else. A
-- player's map follows it instead of every change of every scene.
-- `map_scenes.is_live` stays the source of truth.
create table if not exists public.campaign_live_scenes (
  campaign_id uuid primary key references public.campaigns(id) on delete cascade,
  -- NULL: the campaign has no live scene right now.
  scene_id    uuid references public.map_scenes(id) on delete set null,
  updated_at  timestamptz not null default now()
);

-- The dungeon a scene is played as: what is in each room, rolled on the GM
-- Board's tables from a room count the GM chooses (no floor plan is read).
-- A table of its own because a player may read the live scene's row: the key
-- is every trap, encounter and hoard on the map, and it is the GM's alone.
create table if not exists public.map_dungeons (
  scene_id    uuid primary key references public.map_scenes(id) on delete cascade,
  -- { id, createdAt, config, rooms: [{ id, index, popLabel, slots, loot, … }] }
  key         jsonb,
  -- Which room was sent to the Encounter Builder, and as which fight:
  -- { "room_3": { instanceId, fightId } }.
  fights      jsonb not null default '{}'::jsonb,
  updated_at  timestamptz not null default now()
);

-- One live scene per campaign, enforced here: two browsers flipping the
-- switch at once would otherwise both win.
create unique index if not exists map_scenes_one_live_idx
  on public.map_scenes(campaign_id) where is_live;
create index if not exists map_scenes_campaign_idx on public.map_scenes(campaign_id);
create index if not exists map_tokens_scene_idx on public.map_tokens(scene_id);
create index if not exists map_tokens_scene_layer_idx on public.map_tokens(scene_id, layer);
create index if not exists map_tokens_scene_visibility_idx
  on public.map_tokens(scene_id, hidden_from_players, layer);
create index if not exists map_tokens_character_idx on public.map_tokens(character_id);
-- A combatant's pieces are found by their link; most pieces have none.
create index if not exists map_tokens_source_ref_idx on public.map_tokens(source_ref)
  where source_ref is not null;
create index if not exists map_drawings_scene_idx on public.map_drawings(scene_id);
create index if not exists map_drawings_scene_created_idx on public.map_drawings(scene_id, created_at);
create index if not exists map_scene_turns_fight_idx on public.map_scene_turns(fight_id);

-- Helpers =====================================================================
-- After the tables: a `language sql` body is parsed when it is created.
-- SECURITY DEFINER so policies can look past RLS without recursing.

create or replace function public.map_scene_campaign(p_scene uuid)
returns uuid
language sql security definer stable set search_path = public
as $$
  select campaign_id from public.map_scenes where id = p_scene;
$$;

create or replace function public.map_scene_is_live(p_scene uuid)
returns boolean
language sql security definer stable set search_path = public
as $$
  select coalesce((select is_live from public.map_scenes where id = p_scene), false);
$$;

-- Whether a piece stands inside the part of the scene that is in play: its
-- ORIGIN square, not its whole footprint — a creature straddling the edge is
-- either in or out, by the square a GM can predict without counting.
create or replace function public.map_token_in_play(p_scene uuid, p_x double precision, p_y double precision)
returns boolean
language sql security definer stable set search_path = public
as $$
  select case
    when area is null then true
    else p_x >= (area->>'x')::double precision
     and p_y >= (area->>'y')::double precision
     and p_x <  (area->>'x')::double precision + (area->>'w')::double precision
     and p_y <  (area->>'y')::double precision + (area->>'h')::double precision
  end
  from (select play_area as area from public.map_scenes where id = p_scene) scene;
$$;

create or replace function public.map_token_campaign(p_token uuid)
returns uuid
language sql security definer stable set search_path = public
as $$
  select s.campaign_id
  from public.map_tokens t
  join public.map_scenes s on s.id = t.scene_id
  where t.id = p_token;
$$;

-- The two sides of the table every policy below is written in. The GM of the
-- scene's campaign:
create or replace function public.runs_scene(p_scene uuid)
returns boolean
language sql security definer stable set search_path = public
as $$
  select public.is_campaign_gm(public.map_scene_campaign(p_scene));
$$;

-- …and a player at it: the scene is live, in a campaign they belong to.
create or replace function public.plays_live_scene(p_scene uuid)
returns boolean
language sql security definer stable set search_path = public
as $$
  select public.map_scene_is_live(p_scene)
     and public.map_scene_campaign(p_scene) in (select public.user_campaign_ids());
$$;

-- A piece a player is sent: on their live scene, not on the GM layer, not
-- hidden, not staged outside the play area. What they may read of the pieces,
-- and the most they may touch.
create or replace function public.player_sees_piece(
  p_scene uuid, p_layer text, p_hidden boolean, p_x double precision, p_y double precision
)
returns boolean
language sql security definer stable set search_path = public
as $$
  select p_layer <> 'gm'
     and not p_hidden
     and public.plays_live_scene(p_scene)
     and public.map_token_in_play(p_scene, p_x, p_y);
$$;

-- Row level security ==========================================================

alter table public.map_scenes enable row level security;
alter table public.map_tokens enable row level security;
alter table public.map_token_secrets enable row level security;
alter table public.map_drawings enable row level security;
alter table public.map_scene_turns enable row level security;
alter table public.campaign_live_scenes enable row level security;
alter table public.map_dungeons enable row level security;

-- Scenes: the GM sees the whole campaign, a player only the live one. Scenes
-- not live are the GM's preparation and never leave the server.
drop policy if exists map_scenes_select on public.map_scenes;
create policy map_scenes_select on public.map_scenes
  for select using (
    public.is_campaign_gm(campaign_id)
    or (is_live and campaign_id in (select public.user_campaign_ids()))
  );

drop policy if exists map_scenes_insert on public.map_scenes;
create policy map_scenes_insert on public.map_scenes
  for insert with check (public.is_campaign_gm(campaign_id));

drop policy if exists map_scenes_update on public.map_scenes;
create policy map_scenes_update on public.map_scenes
  for update using (public.is_campaign_gm(campaign_id))
  with check (public.is_campaign_gm(campaign_id));

drop policy if exists map_scenes_delete on public.map_scenes;
create policy map_scenes_delete on public.map_scenes
  for delete using (public.is_campaign_gm(campaign_id));

-- Pieces: the GM reads everything in their campaigns. A player reads the
-- pieces of the live scene only, never the GM layer, never a hidden one, and
-- never what is staged outside the play area.
drop policy if exists map_tokens_select on public.map_tokens;
create policy map_tokens_select on public.map_tokens
  for select using (
    public.runs_scene(scene_id)
    or (
      public.player_sees_piece(scene_id, layer, hidden_from_players, x, y)
    )
  );

-- The GM places anything. A player may put down their own character's piece
-- and plain markers on the live scene — never on the GM layer, never hidden,
-- never standing for somebody else's sheet, and always stamped as theirs.
drop policy if exists map_tokens_insert on public.map_tokens;
create policy map_tokens_insert on public.map_tokens
  for insert with check (
    public.runs_scene(scene_id)
    or (
      layer <> 'gm'
      and not hidden_from_players
      and created_by = auth.uid()
      and public.plays_live_scene(scene_id)
      and (character_id is null or public.owns_character(character_id))
    )
  );

-- Removing follows placing: a player picks up what they put down, nothing else.
drop policy if exists map_tokens_delete on public.map_tokens;
create policy map_tokens_delete on public.map_tokens
  for delete using (
    public.runs_scene(scene_id)
    or (
      created_by = auth.uid()
      and public.player_sees_piece(scene_id, layer, hidden_from_players, x, y)
    )
  );

-- A player may move a piece that stands for one of their own characters, or
-- one they placed. The identical WITH CHECK stops them from promoting it to
-- the GM layer, reassigning it to somebody else's sheet or stamping it as
-- another player's. Enemies are deliberately not covered: a mark on someone
-- else's piece goes through set_token_conditions (routines/04_battle_map.sql),
-- because a policy wide enough to mark an enemy would also move it.
drop policy if exists map_tokens_update on public.map_tokens;
create policy map_tokens_update on public.map_tokens
  for update using (
    public.runs_scene(scene_id)
    or (
      public.player_sees_piece(scene_id, layer, hidden_from_players, x, y)
      and (
        (character_id is not null and public.owns_character(character_id))
        or created_by = auth.uid()
      )
    )
  )
  with check (
    public.runs_scene(scene_id)
    or (
      public.player_sees_piece(scene_id, layer, hidden_from_players, x, y)
      and (
        (character_id is not null and public.owns_character(character_id))
        or created_by = auth.uid()
      )
    )
  );

-- Secrets: the campaign GM, nobody else, in every direction.
drop policy if exists map_token_secrets_all on public.map_token_secrets;
create policy map_token_secrets_all on public.map_token_secrets
  for all using (public.is_campaign_gm(public.map_token_campaign(token_id)))
  with check (public.is_campaign_gm(public.map_token_campaign(token_id)));

-- Marks follow the pieces' rules: the GM's layer and anything the GM hid never
-- reach a player, and only the live scene is readable at all.
drop policy if exists map_drawings_select on public.map_drawings;
create policy map_drawings_select on public.map_drawings
  for select using (
    public.runs_scene(scene_id)
    or (
      layer <> 'gm'
      and not hidden_from_players
      and public.plays_live_scene(scene_id)
    )
  );

-- Everyone at the table draws: a player adds to the live scene only, never on
-- the GM layer, never hidden, always stamped as theirs.
drop policy if exists map_drawings_insert on public.map_drawings;
create policy map_drawings_insert on public.map_drawings
  for insert with check (
    public.runs_scene(scene_id)
    or (
      layer <> 'gm'
      and not hidden_from_players
      and created_by = auth.uid()
      and public.plays_live_scene(scene_id)
    )
  );

-- A mark is picked up and moved as an update, so everyone sees the same one
-- move. The GM anything, a player only their own; hiding is the GM's call.
drop policy if exists map_drawings_update on public.map_drawings;
create policy map_drawings_update on public.map_drawings
  for update using (
    public.runs_scene(scene_id)
    or (
      layer <> 'gm'
      and created_by = auth.uid()
      and public.plays_live_scene(scene_id)
    )
  )
  with check (
    public.runs_scene(scene_id)
    or (
      layer <> 'gm'
      and not hidden_from_players
      and created_by = auth.uid()
      and public.plays_live_scene(scene_id)
    )
  );

-- The GM clears anything; a player rubs out only their own marks.
drop policy if exists map_drawings_delete on public.map_drawings;
create policy map_drawings_delete on public.map_drawings
  for delete using (
    public.runs_scene(scene_id)
    or (
      layer <> 'gm'
      and created_by = auth.uid()
      and public.plays_live_scene(scene_id)
    )
  );

-- The shown fight: read like the scene itself (the GM always, players while
-- it is live); chosen by the GM.
drop policy if exists map_scene_turns_select on public.map_scene_turns;
create policy map_scene_turns_select on public.map_scene_turns
  for select using (
    public.runs_scene(scene_id)
    or (
      public.plays_live_scene(scene_id)
    )
  );

drop policy if exists map_scene_turns_insert on public.map_scene_turns;
create policy map_scene_turns_insert on public.map_scene_turns
  for insert with check (public.runs_scene(scene_id));

drop policy if exists map_scene_turns_update on public.map_scene_turns;
create policy map_scene_turns_update on public.map_scene_turns
  for update using (public.runs_scene(scene_id))
  with check (public.runs_scene(scene_id));

drop policy if exists map_scene_turns_delete on public.map_scene_turns;
create policy map_scene_turns_delete on public.map_scene_turns
  for delete using (public.runs_scene(scene_id));

-- The live scene: read by the campaign's members and GM. No write policies:
-- only its trigger writes here.
drop policy if exists campaign_live_scenes_select on public.campaign_live_scenes;
create policy campaign_live_scenes_select on public.campaign_live_scenes
  for select using (campaign_id in (select public.user_campaign_ids()));

-- The dungeon: GM only, all four verbs. A room's contents are a secret until
-- the party stands in it; the pieces on the board are what they see.
drop policy if exists map_dungeons_all on public.map_dungeons;
create policy map_dungeons_all on public.map_dungeons
  for all using (public.runs_scene(scene_id))
  with check (public.runs_scene(scene_id));

-- Pictures ====================================================================
-- A private bucket, read through signed URLs. Paths are
-- `<campaign_id>/<scene_id>/<file>`, which is what the policies key on (read
-- through folder_id: a malformed path fails the policy instead of raising).

insert into storage.buckets (id, name, public)
values ('map-images', 'map-images', false)
on conflict (id) do nothing;

-- Read: anyone at the campaign.
drop policy if exists map_images_select on storage.objects;
create policy map_images_select on storage.objects
  for select using (
    bucket_id = 'map-images'
    and public.folder_id(name, 1) in (select public.user_campaign_ids())
  );

-- Upload: the GM anywhere in the campaign's folder. A player only the picture
-- of a piece of their own: into a campaign they belong to, under a scene of
-- it that is live (where they may place pieces), directly in the scene folder
-- and nowhere deeper.
drop policy if exists map_images_insert on storage.objects;
create policy map_images_insert on storage.objects
  for insert with check (
    bucket_id = 'map-images'
    and (
      public.is_campaign_gm(public.folder_id(name, 1))
      or (
        array_length(storage.foldername(name), 1) = 2
        and public.plays_live_scene(public.folder_id(name, 2))
        and public.map_scene_campaign(public.folder_id(name, 2))
          = public.folder_id(name, 1)
      )
    )
  );

drop policy if exists map_images_update on storage.objects;
create policy map_images_update on storage.objects
  for update using (
    bucket_id = 'map-images'
    and public.is_campaign_gm(public.folder_id(name, 1))
  );

-- Delete: the GM, or a player a file they uploaded themselves (removing their
-- piece); the GM's maps and backgrounds stay out of their reach.
drop policy if exists map_images_delete on storage.objects;
create policy map_images_delete on storage.objects
  for delete using (
    bucket_id = 'map-images'
    and (
      public.is_campaign_gm(public.folder_id(name, 1))
      or (
        owner = auth.uid()
        and public.folder_id(name, 1) in (select public.user_campaign_ids())
      )
    )
  );
