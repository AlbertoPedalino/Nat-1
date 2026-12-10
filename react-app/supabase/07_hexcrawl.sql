-- ============================================================================
-- GM Board — the hexcrawl on the map.
--
-- Run AFTER 06_battle_map.sql. Safe to re-run.
--
-- The bridge between the GM Board (a local-first tool synced as one blob in
-- `boards`) and the map (rows per campaign, guarded by RLS). Split by how
-- often something is written, not by feature:
--   boards.data            the d20 tables and the board's settings: config,
--                          one writer, untouched here;
--   campaign_hexcrawl      the clock, the weather and the travel choices,
--                          written whenever the party enters a hex, by the
--                          board OR the map — two writers, so not in the blob;
--   campaign_hexcrawl_log  one row per entry, append-only;
--   map_hex_cells          what each hex is, one row per hex, like pieces.
-- The board's tables are the campaign's `hexcrawl_board_id` (03_campaigns.sql).
-- An unrevealed hex is withheld by RLS; the map image under it is delivered
-- whole, as for fog.
-- ============================================================================

-- The travelling clock: one row per campaign, one date and one sky.
create table if not exists public.campaign_hexcrawl (
  campaign_id         uuid primary key references public.campaigns(id) on delete cascade,
  -- Minutes since midnight, and the calendar the board counts in.
  min                 integer not null default 480,
  day                 integer not null default 1,
  month               integer not null default 1,
  year                integer not null default 1,
  season              text,
  weather             text,
  intensity           text,
  hours_since_weather double precision not null default 0,
  next_weather_in     double precision not null default 0,
  travel_configured   boolean not null default false,
  terrain             text,
  pop                 text,
  hex_tier            integer,
  mount_speed         double precision not null default 1,
  -- Where the party stands, in the axial coordinates a piece uses.
  party_q             integer,
  party_r             integer,
  -- The scene the hexes belong to. A deleted scene must not take the
  -- campaign's calendar with it.
  scene_id            uuid references public.map_scenes(id) on delete set null,
  updated_at          timestamptz not null default now()
);

-- The session log: append-only, the GM's alone — an entry names what the
-- party has not met yet.
create table if not exists public.campaign_hexcrawl_log (
  id          uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  entry       text not null,
  created_at  timestamptz not null default now()
);

-- What each hex is, keyed by the hex: entering it twice updates one row.
create table if not exists public.map_hex_cells (
  scene_id   uuid not null references public.map_scenes(id) on delete cascade,
  q          integer not null,
  r          integer not null,
  terrain    text,
  -- 0-5 in the board's tables; validated by the client, like the tiers.
  tier       integer,
  pop        text,
  -- What the GM marked it as ('unexplored', 'travelled', 'settled', …). Its
  -- colour is derived from this, never stored.
  status     text not null default 'unexplored',
  note       text,
  -- The hexes the party has seen. The rest never reach a player's browser.
  revealed   boolean not null default false,
  created_by uuid default auth.uid(),
  updated_at timestamptz not null default now(),
  primary key (scene_id, q, r)
);

create index if not exists campaign_hexcrawl_log_campaign_idx
  on public.campaign_hexcrawl_log(campaign_id, created_at desc);
create index if not exists map_hex_cells_scene_idx on public.map_hex_cells(scene_id);
create index if not exists map_hex_cells_scene_revealed_idx on public.map_hex_cells(scene_id, revealed);

-- Row level security ----------------------------------------------------------

alter table public.campaign_hexcrawl enable row level security;
alter table public.campaign_hexcrawl_log enable row level security;
alter table public.map_hex_cells enable row level security;

-- The clock is shared knowledge: the party knows the day and the weather.
-- Only the GM winds it.
drop policy if exists campaign_hexcrawl_select on public.campaign_hexcrawl;
create policy campaign_hexcrawl_select on public.campaign_hexcrawl
  for select using (campaign_id in (select public.user_campaign_ids()));

drop policy if exists campaign_hexcrawl_insert on public.campaign_hexcrawl;
create policy campaign_hexcrawl_insert on public.campaign_hexcrawl
  for insert with check (public.is_campaign_gm(campaign_id));

drop policy if exists campaign_hexcrawl_update on public.campaign_hexcrawl;
create policy campaign_hexcrawl_update on public.campaign_hexcrawl
  for update using (public.is_campaign_gm(campaign_id))
  with check (public.is_campaign_gm(campaign_id));

drop policy if exists campaign_hexcrawl_delete on public.campaign_hexcrawl;
create policy campaign_hexcrawl_delete on public.campaign_hexcrawl
  for delete using (public.is_campaign_gm(campaign_id));

-- The log: GM only, all four verbs.
drop policy if exists campaign_hexcrawl_log_all on public.campaign_hexcrawl_log;
create policy campaign_hexcrawl_log_all on public.campaign_hexcrawl_log
  for all using (public.is_campaign_gm(campaign_id))
  with check (public.is_campaign_gm(campaign_id));

-- Hexes: the GM sees the whole map; a player the revealed hexes of the
-- campaign's live scene, and nothing else.
drop policy if exists map_hex_cells_select on public.map_hex_cells;
create policy map_hex_cells_select on public.map_hex_cells
  for select using (
    public.runs_scene(scene_id)
    or (
      revealed
      and public.plays_live_scene(scene_id)
    )
  );

drop policy if exists map_hex_cells_write on public.map_hex_cells;
create policy map_hex_cells_write on public.map_hex_cells
  for all using (public.runs_scene(scene_id))
  with check (public.runs_scene(scene_id));
