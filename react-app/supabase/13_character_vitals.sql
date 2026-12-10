-- Character health: the revisions its rules keep on every sheet.
--
-- Run AFTER 04_characters_realtime.sql, BEFORE deploying the matching frontend.
-- Existing characters retain their HP. Missing HP still means full health.
--
-- The rules — runtime fields never stored, vitals written only through
-- commit_character_vitals and guarded by vitals_revision — are in
-- routines/02_characters.sql (see character_vitals.md).
alter table public.characters add column if not exists row_revision bigint not null default 0;
alter table public.characters add column if not exists vitals_revision bigint not null default 0;
alter table public.characters add column if not exists sheet_revision bigint not null default 0;
-- The retired operations log.
drop table if exists public.character_vital_operations;
