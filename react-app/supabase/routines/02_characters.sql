-- ============================================================================
-- GM Board — the rules of character sheets, in one place.
--
-- Run AFTER every numbered migration (01, 03, 13, 16 and 17 hold the tables
-- and columns read here). Safe to re-run at any time: every function and
-- trigger here is the current one.
--
--   1. what a sheet keeps (runtime fields never stored) and its vitals: the
--      one write path for health (commit_character_vitals), guarded by
--      vitals_revision — see character_vitals.md;
--   2. the digest the battle map and the encounter builder read of a sheet;
--   3. the sheet revision an open sheet follows to know it changed elsewhere;
--   4. existing rows brought in line.
-- ============================================================================


-- 1) What a sheet keeps, and its vitals ====================================

-- Keys an open sheet attaches to a character at runtime and that are never
-- stored: the optional-feature catalog (optionalfeatures.json, identical for
-- every character, rebuilt on every open). Mirrors RUNTIME_ONLY_CHARACTER_FIELDS
-- in src/shared/character/profile/runtimeFields.js (a test keeps them equal).
-- The client strips them before every write; the database strips them again
-- on INSERT and UPDATE so no older client can bring them back, and
-- The digest (section 2) leaves them out of hpBasis.
create or replace function public.character_runtime_only_keys()
returns text[] language sql immutable as $$
  select array['optionalFeatureEntries'];
$$;

-- The vitals: the character `data` keys only a health command changes and
-- the character digest carries (section 2). The one list in
-- the database; it mirrors SYNCED_DATA_KEYS in
-- src/shared/character/combat/vitals.js (a test keeps them equal).
create or replace function public.character_vital_keys()
returns text[] language sql immutable as $$
  select array['currentHP','tempHP','deathSaves','maxHPBonus','activeConditions','activeEffects'];
$$;

create or replace function public.strip_character_runtime_fields()
returns trigger language plpgsql set search_path = public as $$
begin
  new.data := new.data - public.character_runtime_only_keys();
  return new;
end;
$$;

drop trigger if exists strip_character_runtime_fields on public.characters;

create trigger strip_character_runtime_fields before insert on public.characters
for each row execute function public.strip_character_runtime_fields();

-- Every ordinary sheet/upsert save preserves the current combat state.
-- Only the health RPC advances vitals_revision.
--
-- row_revision is the one version of a sheet, whoever writes it: every UPDATE
-- goes through here (sheet saves, upserts, the health RPC, campaign moves,
-- ON DELETE SET NULL), and a client-supplied value is never kept. Open sheets
-- compare it before downloading the row again, so a write that leaves the row
-- as it was (an unchanged save, or one that only tried to change health) keeps
-- the revision: nobody re-reads a sheet that did not change.
--
-- sheet_revision is the version of the sheet's content — everything a whole
-- sheet shows except the vitals, which the character digest carries
-- (section 2). It advances by one when `name` or `data` outside
-- the vitals and the runtime-only keys changes: an item, a note, a resource, a
-- level. Health commands, no-ops, campaign moves and a save that only re-adds
-- a runtime-only key leave it alone. The sheet revision (section 3)
-- publishes it so an open sheet knows when to download itself again, and full
-- sheet saves send it back as their expected revision (optimistic
-- concurrency: `... where id = X and sheet_revision = expected`).
create or replace function public.protect_character_vitals()
returns trigger language plpgsql set search_path = public as $$
declare
  keys text[] := public.character_vital_keys();
  bookkeeping text[] := array['row_revision','vitals_revision','sheet_revision','updated_at'];
  vitals jsonb;
begin
  -- First, so a save that differs only by a runtime-only key is a no-op below.
  new.data := new.data - public.character_runtime_only_keys();
  if new.vitals_revision is distinct from old.vitals_revision + 1 then
    select coalesce(jsonb_object_agg(key, value), '{}'::jsonb) into vitals
      from jsonb_each(old.data) where key = any(keys);
    new.data := (new.data - keys) || vitals;
    new.vitals_revision := old.vitals_revision;
  end if;
  new.updated_at := clock_timestamp();
  if (to_jsonb(new) - bookkeeping) = (to_jsonb(old) - bookkeeping) then
    new.row_revision := old.row_revision;
    new.vitals_revision := old.vitals_revision;
  else
    new.row_revision := old.row_revision + 1;
  end if;
  -- Compared without vitals or runtime-only keys on both sides, so an older
  -- row that still carries a runtime-only key does not count as changed.
  if new.name is distinct from old.name
    or (new.data - keys - public.character_runtime_only_keys())
       is distinct from (old.data - keys - public.character_runtime_only_keys()) then
    new.sheet_revision := old.sheet_revision + 1;
  else
    new.sheet_revision := old.sheet_revision;
  end if;
  return new;
end;
$$;

drop trigger if exists protect_character_vitals on public.characters;

create trigger protect_character_vitals before update on public.characters
for each row execute function public.protect_character_vitals();

-- Retired: the per-command operation ledger and its UUID-keyed RPC, and the
-- form that was committed against `characters.row_revision` and answered with
-- the whole row. A health command is committed once against a known digest; a
-- failed or conflicting command is never replayed by the database.
drop function if exists public.commit_character_vitals(text, bigint, uuid, jsonb);

drop function if exists public.commit_character_vitals(text, bigint, jsonb);

-- What a health command answers with: the vitals as stored, the revision of
-- the character digest (section 2) and its max-HP basis. Never
-- the sheet itself: a command costs a few hundred bytes, not the whole row.
create or replace function public.character_vitals_answer(
  p_applied boolean, p_id text, p_data jsonb, p_digest_revision bigint, p_hp_basis text
) returns jsonb language sql stable as $$
  select jsonb_build_object(
    'applied', p_applied,
    'characterId', p_id,
    'vitals', (
      select coalesce(jsonb_object_agg(key, value), '{}'::jsonb)
        from jsonb_each(coalesce(p_data, '{}'::jsonb))
       where key = any(public.character_vital_keys())
    ),
    'digestRevision', p_digest_revision,
    'hpBasis', p_hp_basis
  );
$$;

-- Optimistic transaction. The client computes an absolute vitals patch from
-- the digest it holds and a base max HP it derived for that digest's `hpBasis`
-- (the max-HP rules live in JavaScript; the database only checks the basis).
-- The patch is applied only if the digest is still that revision and basis:
-- the digest moves exactly when vitals, the max-HP inputs or the roster facts
-- do, so saving notes or inventory never conflicts with a health command.
-- A mismatch applies nothing and answers with the current state. SELECT FOR
-- UPDATE serializes commands on one character; the digest is written by the
-- characters trigger in the same transaction, so under that lock it is the
-- digest of the locked row. The digest table is only needed at call time.
create or replace function public.commit_character_vitals(
  p_id text, p_digest_revision bigint, p_hp_basis text, p_patch jsonb
) returns jsonb language plpgsql security invoker set search_path = public as $$
declare
  c public.characters;
  clean jsonb;
  digest_revision bigint;
  hp_basis text;
begin
  select * into c from public.characters where id = p_id for update;
  if not found then raise exception 'Character unavailable or no permission.'; end if;
  select d.row_revision, d.digest->>'hpBasis' into digest_revision, hp_basis
    from public.character_digests d where d.character_id = p_id;
  if digest_revision is distinct from p_digest_revision or hp_basis is distinct from p_hp_basis then
    return public.character_vitals_answer(false, c.id, c.data, digest_revision, hp_basis);
  end if;
  select coalesce(jsonb_object_agg(key,value), '{}'::jsonb) into clean
    from jsonb_each(p_patch) where key = any(public.character_vital_keys());
  update public.characters set data = data || clean, vitals_revision = vitals_revision + 1
    where id = p_id returning * into c;
  if not found then raise exception 'No permission to change character health.'; end if;
  -- The digest trigger has run with the update: read what it wrote.
  select d.row_revision, d.digest->>'hpBasis' into digest_revision, hp_basis
    from public.character_digests d where d.character_id = p_id;
  return public.character_vitals_answer(true, c.id, c.data, digest_revision, hp_basis);
end;
$$;

revoke all on function public.commit_character_vitals(text,bigint,text,jsonb) from public;

grant execute on function public.commit_character_vitals(text,bigint,text,jsonb) to authenticated;


-- 2) The digest: what the map and the builder read of a sheet ============

-- The part of a character sheet the table needs, as a row of its own.
--
-- A sheet is one big `data` blob. The battle map and the encounter builder
-- need a sliver of it — name, portrait, class colour, hit points, death
-- saves, conditions, advantage/disadvantage effects — plus to know when max
-- HP may have moved. Subscribing to `characters` sent them the whole blob on
-- every autosave: a note typed, a spell slot ticked, a coin spent.
--
-- `character_digests` is a projection kept by the database: one row per
-- character, rewritten only when the digest itself changes. Clients read and
-- subscribe to it; none can write it. The full row stays the record and is
-- still what the sheet itself (and a read-only viewer of it) follows.
--
-- Max HP is derived by class/species/feat/item rules that live in JavaScript,
-- so it is not recomputed here. Instead `hpBasis` hashes every part of the
-- sheet that could feed it; a consumer re-reads the full sheet only when that
-- hash moves. The hash is conservative: it covers everything except keys known
-- not to affect max HP (the vitals carried alongside, presentation, and the
-- high-traffic trackers listed below). An unknown key counts as relevant.

create or replace function public.character_hp_basis_ignored_keys()
returns text[] language sql immutable as $$
  -- the vitals, carried in the digest itself (maxHPBonus is added on top of
  -- the base max)
  select public.character_vital_keys() || array[
    -- presentation carried in the digest
    'name', 'portraitPath', 'classIconColor',
    -- trackers that change all session and never feed max HP
    'notes', 'resources', 'freeCastUses', 'spellSlotsUsed', 'createdSpellSlots',
    'usedHD', 'usedHDPools', 'currency', 'inspiration',
    -- runtime-only catalog attached by an open sheet (section 1,
    -- character_runtime_only_keys): never stored, and never part of the basis
    -- while older rows still carry it
    'optionalFeatureEntries'
  ];
$$;

create or replace function public.character_digest(p_name text, p_owner_username text, p_data jsonb)
returns jsonb language sql immutable as $$
  select jsonb_build_object(
    'name', coalesce(nullif(p_data->>'name', ''), p_name),
    'ownerUsername', p_owner_username,
    'className', p_data->'className',
    'classIconColor', p_data->'classIconColor',
    'portraitPath', p_data->'portraitPath',
    -- jsonb text output is canonical (sorted keys), so equal sheets hash equal.
    'hpBasis', md5((coalesce(p_data, '{}'::jsonb) - public.character_hp_basis_ignored_keys())::text)
  )
  -- Every vital, null when the sheet has none (missing HP means full health).
  || (select jsonb_object_agg(key, p_data->key) from unnest(public.character_vital_keys()) as key);
$$;

create or replace function public.sync_character_digest()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  insert into public.character_digests (character_id, campaign_id, owner, row_revision, digest, updated_at)
  values (
    new.id, new.campaign_id, new.owner, coalesce(new.row_revision, 0),
    public.character_digest(new.name, new.owner_username, new.data), now()
  )
  on conflict (character_id) do update
    set campaign_id = excluded.campaign_id,
        owner = excluded.owner,
        row_revision = excluded.row_revision,
        digest = excluded.digest,
        updated_at = excluded.updated_at
    -- The whole point: an autosave that leaves the digest alone writes nothing
    -- here, so nobody following the table hears about it.
    where (public.character_digests.digest, public.character_digests.campaign_id, public.character_digests.owner)
      is distinct from (excluded.digest, excluded.campaign_id, excluded.owner);
  return null;
end;
$$;

drop trigger if exists sync_character_digest on public.characters;

create trigger sync_character_digest
  after insert or update of data, name, owner, owner_username, campaign_id on public.characters
  for each row execute function public.sync_character_digest();


-- 3) The sheet revision an open sheet follows =============================

create or replace function public.sync_character_sheet_revision()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  insert into public.character_sheet_revisions (character_id, campaign_id, owner, sheet_revision, updated_at)
  values (new.id, new.campaign_id, new.owner, coalesce(new.sheet_revision, 0), now())
  on conflict (character_id) do update
    set campaign_id = excluded.campaign_id,
        owner = excluded.owner,
        sheet_revision = excluded.sheet_revision,
        updated_at = excluded.updated_at
    -- A health command, a no-op or anything else that leaves these alone
    -- writes nothing here, so nobody following the table hears about it.
    where (public.character_sheet_revisions.sheet_revision, public.character_sheet_revisions.campaign_id,
           public.character_sheet_revisions.owner)
      is distinct from (excluded.sheet_revision, excluded.campaign_id, excluded.owner);
  return null;
end;
$$;

drop trigger if exists sync_character_sheet_revision on public.characters;

create trigger sync_character_sheet_revision
  after insert or update on public.characters
  for each row execute function public.sync_character_sheet_revision();


-- 4) Existing rows brought in line (safe to repeat) =======================

-- Existing sheets.
insert into public.character_digests (character_id, campaign_id, owner, row_revision, digest)
  select c.id, c.campaign_id, c.owner, coalesce(c.row_revision, 0),
         public.character_digest(c.name, c.owner_username, c.data)
    from public.characters c
on conflict (character_id) do update
  set campaign_id = excluded.campaign_id, owner = excluded.owner,
      row_revision = excluded.row_revision, digest = excluded.digest, updated_at = now()
  where (public.character_digests.digest, public.character_digests.campaign_id, public.character_digests.owner)
    is distinct from (excluded.digest, excluded.campaign_id, excluded.owner);

-- Existing sheets.
insert into public.character_sheet_revisions (character_id, campaign_id, owner, sheet_revision)
  select c.id, c.campaign_id, c.owner, coalesce(c.sheet_revision, 0)
    from public.characters c
on conflict (character_id) do update
  set campaign_id = excluded.campaign_id, owner = excluded.owner,
      sheet_revision = excluded.sheet_revision, updated_at = now()
  where (public.character_sheet_revisions.sheet_revision, public.character_sheet_revisions.campaign_id,
         public.character_sheet_revisions.owner)
    is distinct from (excluded.sheet_revision, excluded.campaign_id, excluded.owner);
