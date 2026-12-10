-- ============================================================================
-- GM Board — fights.
--
-- Run AFTER 01_accounts.sql. Safe to re-run.
--
-- A fight is the one thing the Encounter Builder and the battle map both
-- hold, so it lives in neither: one row per fight, owner-only. A blob of the
-- whole builder pushed on a timer would let the later push replace the
-- earlier one entire, and a fight the other side had just added would go
-- with it; a row per fight cannot be overwritten by somebody saving
-- something else. There is deliberately no player-readable half: a fight is
-- the GM's preparation, and the table sees the pieces on the board.
--
-- What the database does with fights — enemy vitals, the turn, creatures
-- joining from the map, pieces taken off with their combatant — is in
-- routines/01_fights.sql.
-- ============================================================================

create table if not exists public.encounter_fights (
  -- The builder's own fight id, so a piece's `source_ref` on the map keeps
  -- pointing at the same record with nothing to translate.
  id              text primary key,
  instance_id     text not null,
  owner           uuid not null references auth.users(id) on delete cascade,
  name            text,
  -- The library card it was launched from — the whole saved record, not just
  -- its id. A fight is only reachable through its card, and the library is a
  -- blob in one browser: without this a fight sent from one device would
  -- arrive on another as one nothing can open.
  encounter_id    text,
  encounter       jsonb,
  -- The snapshot the builder restores from: combatants, turn, round.
  fight           jsonb not null,
  -- Advanced only by commit_fight_combatant_vitals.
  vitals_revision bigint not null default 0,
  updated_at      timestamptz not null default now()
);

create index if not exists encounter_fights_instance_idx
  on public.encounter_fights(instance_id, updated_at desc);
create index if not exists encounter_fights_owner_idx
  on public.encounter_fights(owner);

-- Row level security: the owner, all four verbs (01_accounts.sql).
select public.apply_owner_only_access('encounter_fights');
