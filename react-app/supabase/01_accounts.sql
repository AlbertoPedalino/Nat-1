-- ============================================================================
-- GM Board — accounts.
--
-- The first script: one profile per account, and the two helpers every later
-- policy may call. Safe to re-run. A profile is made for every new account by
-- routines/03_accounts_and_campaigns.sql.
--
-- After you register, make yourself the GM by username:
--   update public.profiles set role = 'gm' where username = 'YOUR_NAME';
-- ============================================================================

create table if not exists public.profiles (
  id         uuid primary key references auth.users(id) on delete cascade,
  username   text unique,
  role       text not null default 'player' check (role in ('player', 'gm')),
  created_at timestamptz not null default now()
);

-- Helpers ---------------------------------------------------------------------

-- Is the current user a GM? SECURITY DEFINER so a policy can ask without
-- recursing through the policies of profiles.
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

-- A folder or channel name is text; a policy needs it as a uuid, and one that
-- is not a uuid must fail the policy rather than the query (a bare `::uuid`
-- cast would error the whole request). Every id read out of a storage path
-- (folder_id) or a realtime topic goes through this one.
create or replace function public.uuid_or_null(p_value text)
returns uuid
language plpgsql immutable
as $$
begin
  return p_value::uuid;
exception when others then
  return null;
end;
$$;

-- The id in one folder of a storage path (`<id>/<id>/<file>`, level 1 first),
-- or NULL: what the storage policies key on.
create or replace function public.folder_id(p_name text, p_level integer)
returns uuid
language sql stable
as $$
  select public.uuid_or_null((storage.foldername(p_name))[p_level]);
$$;

-- One person's documents (the tools' saves, fights): row level security and
-- the owner, all four verbs — `<table>_select`, `_insert_own`, `_update_own`,
-- `_delete_own`. Global GM access is deliberately excluded. Run by the scripts
-- that create such a table; no client may call it.
create or replace function public.apply_owner_only_access(p_table text)
returns void
language plpgsql
as $$
begin
  execute format($sql$
    alter table public.%1$I enable row level security;
    drop policy if exists %2$I on public.%1$I;
    create policy %2$I on public.%1$I
      for select using (owner = auth.uid());
    drop policy if exists %3$I on public.%1$I;
    create policy %3$I on public.%1$I
      for insert with check (owner = auth.uid());
    drop policy if exists %4$I on public.%1$I;
    create policy %4$I on public.%1$I
      for update using (owner = auth.uid())
      with check (owner = auth.uid());
    drop policy if exists %5$I on public.%1$I;
    create policy %5$I on public.%1$I
      for delete using (owner = auth.uid());
  $sql$,
    p_table, p_table || '_select', p_table || '_insert_own', p_table || '_update_own', p_table || '_delete_own');
end;
$$;
revoke all on function public.apply_owner_only_access(text) from public, anon, authenticated;

-- Row level security ----------------------------------------------------------

alter table public.profiles enable row level security;

-- A user sees their own row; a GM sees all (to show player names).
drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles
  for select using (id = auth.uid() or public.is_gm());

drop policy if exists profiles_update_own on public.profiles;
create policy profiles_update_own on public.profiles
  for update using (id = auth.uid());
