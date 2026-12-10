-- ============================================================================
-- GM Board — campaigns.
--
-- Run AFTER 02_tool_saves.sql (a campaign links to a board and a builder).
-- Safe to re-run.
--
-- A campaign is a table of players around a GM, joined with an invite code
-- (create_campaign, join_campaign: routines/03_accounts_and_campaigns.sql).
-- Its members see each other's sheets; its GM runs its scenes.
-- ============================================================================

create table if not exists public.campaigns (
  id         uuid primary key default gen_random_uuid(),
  name       text not null,
  gm         uuid not null references auth.users(id) on delete cascade,
  join_code  text unique not null,
  -- The campaign's tool group: the GM Board, Encounter Builder and DM Screen
  -- linked to it (the same key as their link_group_id). Removing the hexcrawl
  -- board never removes the campaign's other links.
  link_group_id        text,
  -- The GM Board whose tables the hexcrawl rolls on. Campaign -> board, so
  -- "one hexcrawl board per campaign" is the column itself; a board with no
  -- campaign keeps working alone.
  hexcrawl_board_id    text references public.boards(id) on delete set null,
  -- Where new dungeon fights go when several builders are linked.
  dungeon_encounter_id text references public.encounters(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.campaign_members (
  campaign_id uuid references public.campaigns(id) on delete cascade,
  user_id     uuid references auth.users(id) on delete cascade,
  joined_at   timestamptz not null default now(),
  primary key (campaign_id, user_id)
);

create index if not exists campaigns_hexcrawl_board_idx on public.campaigns(hexcrawl_board_id);
create index if not exists campaigns_gm_link_group_idx on public.campaigns(gm, link_group_id);

-- Helpers ---------------------------------------------------------------------
-- SECURITY DEFINER so policies can ask past RLS without recursing.

-- The campaigns the current user belongs to, as a member or as their GM.
create or replace function public.user_campaign_ids()
returns setof uuid
language sql security definer set search_path = public stable
as $$
  select campaign_id from public.campaign_members where user_id = auth.uid()
  union
  select id from public.campaigns where gm = auth.uid();
$$;

-- Does the current user run this campaign?
create or replace function public.is_campaign_gm(p_campaign uuid)
returns boolean
language sql security definer stable set search_path = public
as $$
  select exists (
    select 1 from public.campaigns where id = p_campaign and gm = auth.uid()
  );
$$;

-- Does this person share a table with me?
create or replace function public.shares_campaign_with(p_user uuid)
returns boolean
language sql security definer set search_path = public stable
as $$
  select p_user is not null and (
    p_user = auth.uid()
    -- They play in one of my campaigns…
    or exists (
      select 1 from public.campaign_members m
      where m.user_id = p_user
        and m.campaign_id in (select public.user_campaign_ids())
    )
    -- …or they run one.
    or exists (
      select 1 from public.campaigns c
      where c.gm = p_user
        and c.id in (select public.user_campaign_ids())
    )
  );
$$;

-- Row level security ----------------------------------------------------------

alter table public.campaigns        enable row level security;
alter table public.campaign_members enable row level security;

-- Campaigns: visible to members and the GM; only the GM changes them.
drop policy if exists campaigns_select on public.campaigns;
create policy campaigns_select on public.campaigns
  for select using (id in (select public.user_campaign_ids()));

drop policy if exists campaigns_insert on public.campaigns;
create policy campaigns_insert on public.campaigns
  for insert with check (gm = auth.uid());

drop policy if exists campaigns_modify on public.campaigns;
create policy campaigns_modify on public.campaigns
  for update using (gm = auth.uid());

drop policy if exists campaigns_delete on public.campaigns;
create policy campaigns_delete on public.campaigns
  for delete using (gm = auth.uid());

-- Members: a member sees the roster of their campaigns; anyone may add
-- themselves (the invite code is checked by join_campaign); a member leaves,
-- or the GM removes them.
drop policy if exists members_select on public.campaign_members;
create policy members_select on public.campaign_members
  for select using (campaign_id in (select public.user_campaign_ids()));

drop policy if exists members_insert_self on public.campaign_members;
create policy members_insert_self on public.campaign_members
  for insert with check (user_id = auth.uid());

drop policy if exists members_delete on public.campaign_members;
create policy members_delete on public.campaign_members
  for delete using (
    user_id = auth.uid()
    or public.is_campaign_gm(campaign_id)
  );

-- The GM's private roll channel -----------------------------------------------
-- Rolls the GM keeps to themselves are broadcast on `gb-gm-rolls-<campaign>`
-- and stored nowhere; only the campaign's GM may send or hear them
-- (https://supabase.com/docs/guides/realtime/authorization, rolls.md).

-- Is the channel being joined the private roll channel of a campaign the
-- current user runs?
create or replace function public.runs_gm_rolls_channel()
returns boolean
language sql security definer stable set search_path = public
as $$
  select realtime.topic() like 'gb-gm-rolls-%'
     and public.is_campaign_gm(public.uuid_or_null(substr(realtime.topic(), 13)));
$$;

drop policy if exists "gm_rolls_receive" on realtime.messages;
create policy "gm_rolls_receive" on realtime.messages
  for select to authenticated
  using (extension = 'broadcast' and public.runs_gm_rolls_channel());

drop policy if exists "gm_rolls_send" on realtime.messages;
create policy "gm_rolls_send" on realtime.messages
  for insert to authenticated
  with check (extension = 'broadcast' and public.runs_gm_rolls_channel());
