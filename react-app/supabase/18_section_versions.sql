-- ============================================================================
-- GM Board — tool instance versions (run after 02_sections.sql)
-- Safe to re-run.
--
-- `version` is the optimistic-concurrency revision of a GM Board, Encounter
-- Builder or DM Screen row. Only the database sets it:
--   INSERT                → version 0
--   UPDATE changing data  → old version + 1 (and updated_at = now())
--   UPDATE of name/link   → version and updated_at unchanged
-- Whatever a client sends for either column is ignored. A client updates data
-- with `... where id = $1 and version = $2`: one statement, so the check and the
-- increment are atomic, and 0 rows means another copy got there first.
--
-- `updated_at` is only a timestamp for sorting and display. The trigger that
-- sets both: routines/05_tool_saves.sql.
-- ============================================================================

alter table public.boards add column if not exists version bigint not null default 0;
alter table public.encounters add column if not exists version bigint not null default 0;
alter table public.dm_screens add column if not exists version bigint not null default 0;
