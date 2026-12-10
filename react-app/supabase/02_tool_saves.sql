-- ============================================================================
-- GM Board — saves of the GM Board, the Encounter Builder and the DM Screen.
--
-- Run AFTER 01_accounts.sql. Safe to re-run.
--
-- Each tool keeps its instances as one owner-only row with the whole save in
-- `data`. Global GM access is deliberately excluded: these are one person's
-- documents.
--
-- `link_group_id` groups instances across tools (a board, a builder and a
-- screen used together). It is only an opaque key; RLS still limits every row
-- to its owner.
--
-- `version` is the row's optimistic-concurrency revision, set only by the
-- database (routines/05_tool_saves.sql): 0 on insert, +1 when `data` changes,
-- unchanged on a rename or a relink. A client writes data with
-- `... where id = $1 and version = $2`; 0 rows means another copy got there
-- first. `updated_at` is only a timestamp for sorting and display.
-- ============================================================================

-- The three tools, by the name of their table. The one list: the tables,
-- their policies and the version trigger (routines/05_tool_saves.sql) are made
-- for each, and sync_digest (routines/06_sync.sql) answers for each.
create or replace function public.tool_save_tables()
returns text[]
language sql immutable
as $$
  select array['boards', 'encounters', 'dm_screens'];
$$;

-- One shape for all three, and owner-only access (apply_owner_only_access,
-- 01_accounts.sql).
do $$
declare
  t text;
begin
  foreach t in array public.tool_save_tables() loop
    execute format($sql$
      create table if not exists public.%1$I (
        id             text primary key,
        owner          uuid not null references auth.users(id) on delete cascade,
        owner_username text,
        name           text,
        data           jsonb not null,
        link_group_id  text,
        version        bigint not null default 0,
        updated_at     timestamptz not null default now()
      );
      create index if not exists %2$I on public.%1$I(owner);
      create index if not exists %3$I on public.%1$I(owner, link_group_id);
    $sql$, t, t || '_owner_idx', t || '_owner_link_group_idx');
    perform public.apply_owner_only_access(t);
  end loop;
end $$;
