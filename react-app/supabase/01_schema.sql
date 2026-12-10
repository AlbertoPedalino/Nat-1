-- ============================================================================
-- GM Board — Supabase schema for cloud character sheets
-- Paste this whole file into: Supabase Dashboard > SQL Editor > New query > Run
-- ============================================================================

-- 1) PROFILES: one row per user, holds username + role (player | gm) ----------
-- Made for every new account by routines/03_accounts_and_campaigns.sql.
create table if not exists public.profiles (
  id         uuid primary key references auth.users(id) on delete cascade,
  username   text unique,
  role       text not null default 'player' check (role in ('player', 'gm')),
  created_at timestamptz not null default now()
);

-- Helper: is the current user a GM?  SECURITY DEFINER avoids RLS recursion.
create or replace function public.is_gm()
returns boolean
language sql
security definer set search_path = public
stable
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.role = 'gm'
  );
$$;

-- 2) CHARACTERS: the whole sheet JSON, one row per character ------------------
create table if not exists public.characters (
  id             text primary key,            -- reuse the local gb char id
  owner          uuid not null references auth.users(id) on delete cascade,
  owner_username text,
  name           text,
  data           jsonb not null,              -- entire sheet, as-is
  updated_at     timestamptz not null default now()
);

create index if not exists characters_owner_idx on public.characters(owner);

-- 3) ROW LEVEL SECURITY -------------------------------------------------------
alter table public.profiles   enable row level security;
alter table public.characters enable row level security;

-- profiles: a user sees own row; a GM sees all (to show player names)
drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles
  for select using (id = auth.uid() or public.is_gm());

drop policy if exists profiles_update_own on public.profiles;
create policy profiles_update_own on public.profiles
  for update using (id = auth.uid());

-- Reading and updating a sheet also reach its campaign: characters_select and
-- characters_update_own are in 03_campaigns.sql, which has the campaigns.
drop policy if exists characters_insert_own on public.characters;
create policy characters_insert_own on public.characters
  for insert with check (owner = auth.uid());

drop policy if exists characters_delete on public.characters;
create policy characters_delete on public.characters
  for delete using (owner = auth.uid() or public.is_gm());

-- ============================================================================
-- 4) AFTER a user registers, promote yourself (the GM) by username:
--      update public.profiles set role = 'gm' where username = 'IL_TUO_NOME';
-- ============================================================================
