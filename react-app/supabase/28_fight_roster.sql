-- ============================================================================
-- GM Board — creatures joining a fight from the battle map.
--
-- Run AFTER 14_token_vitals.sql and 20_scene_turns.sql. Safe to re-run.
-- Changes no table: everything lives inside `encounter_fights.fight` and the
-- fight's copy of its card (`encounter`).
-- Replaces protect_fight_turn (20_scene_turns.sql) with the same guard on
-- the combatant finder defined here.
--
-- A creature placed on the map joins the scene's fight, so its piece is a
-- combatant like an imported one (stat block, hit points, initiative). The
-- roster then has two writers, the builder's full save and the map, and works
-- like the turn (20_scene_turns.sql):
--
--   1. `rosterRevision` inside the fight, advanced only by
--      join_fight_combatants. Every creature it adds carries the revision it
--      joined at (`joinedRevision`).
--   2. An ordinary save that still carries an older revision is a save from
--      before those creatures joined: the ones it does not know are put back,
--      by initiative, and the stored revision stands, as does the stored copy
--      of the encounter's card (`encounter`), which the join updates with
--      them. The builder takes both from the row (absorbFightRoster in
--      src/shared/encounter/combat.js).
-- ============================================================================

-- A number from a JSON value, or the fallback for anything else.
create or replace function public.fight_num(p_value jsonb, p_fallback numeric)
returns numeric language sql immutable as $$
  select case when jsonb_typeof(p_value) = 'number' then (p_value #>> '{}')::numeric else p_fallback end
$$;

-- `p_combatant` placed in `p_list` after everyone with the same initiative or
-- higher: where sortCombatants (src/shared/encounter/initiative.js, a stable
-- sort by initiative, highest first) puts a creature appended to the list.
create or replace function public.fight_insert_by_initiative(p_list jsonb, p_combatant jsonb)
returns jsonb language sql immutable as $$
  with listed as (
    select e.value, e.ord
      from jsonb_array_elements(coalesce(p_list, '[]'::jsonb)) with ordinality as e(value, ord)
  ),
  slot as (
    select coalesce(max(ord), 0) as after
      from listed
     where public.fight_num(value->'initiative', 0) >= public.fight_num(p_combatant->'initiative', 0)
  )
  select coalesce(jsonb_agg(value order by pos), '[]'::jsonb)
    from (
      select value, ord * 2 as pos from listed
      union all
      select p_combatant, (select after from slot) * 2 + 1
    ) as placed
$$;

-- The index of combatant `p_id` in `p_list`, or NULL: the one finder of a
-- combatant by id, for the turn guard and the roster alike.
create or replace function public.fight_combatant_index(p_list jsonb, p_id jsonb)
returns integer language sql immutable as $$
  select (e.ord - 1)::integer
    from jsonb_array_elements(coalesce(p_list, '[]'::jsonb)) with ordinality as e(value, ord)
   where p_id is not null and e.value->'id' = p_id
   limit 1
$$;

-- The turn guard of 20_scene_turns.sql, on the same finder: a save from
-- before the latest "next turn" keeps the stored turn, as the same combatant
-- wherever the save put them. Replaces protect_fight_turn; same behaviour.
create or replace function public.protect_fight_turn()
returns trigger language plpgsql set search_path = public as $$
declare
  old_rev integer := public.fight_int(old.fight->'turnRevision', 0);
  new_rev integer := public.fight_int(new.fight->'turnRevision', 0);
  current_id jsonb;
begin
  if new.fight is not distinct from old.fight or new_rev = old_rev or new_rev = old_rev + 1 then
    return new;
  end if;
  current_id := public.fight_combatant_list(old.fight)->public.fight_int(old.fight->'currentTurn', 0)->'id';
  new.fight := new.fight || jsonb_build_object(
    'currentTurn', coalesce(
      public.fight_combatant_index(public.fight_combatant_list(new.fight), current_id),
      public.fight_int(new.fight->'currentTurn', 0)
    ),
    'round', public.fight_int(old.fight->'round', 1),
    'turnRevision', old_rev
  );
  return new;
end;
$$;

-- 1) Saves from before a creature joined -------------------------------------

create or replace function public.protect_fight_roster()
returns trigger language plpgsql set search_path = public as $$
declare
  old_rev integer := public.fight_int(old.fight->'rosterRevision', 0);
  new_rev integer := public.fight_int(new.fight->'rosterRevision', 0);
  list jsonb;
  current_id jsonb;
  missing record;
begin
  if new.fight is not distinct from old.fight or new_rev >= old_rev then
    return new;
  end if;
  list := public.fight_combatant_list(new.fight);
  current_id := list->public.fight_int(new.fight->'currentTurn', 0)->'id';
  for missing in
    select o.value
      from jsonb_array_elements(public.fight_combatant_list(old.fight)) with ordinality as o(value, ord)
     where public.fight_int(o.value->'joinedRevision', 0) > new_rev
       and public.fight_combatant_index(list, o.value->'id') is null
     order by o.ord
  loop
    list := public.fight_insert_by_initiative(list, missing.value);
  end loop;
  new.fight := new.fight || jsonb_build_object(
    'combatants', list,
    'currentTurn', coalesce(public.fight_combatant_index(list, current_id), public.fight_int(new.fight->'currentTurn', 0)),
    'rosterRevision', old_rev
  );
  new.encounter := old.encounter;
  return new;
end;
$$;
-- Named to run before protect_fight_turn and protect_fight_vitals (triggers
-- of one event fire in name order): the turn is then found by combatant in
-- the whole list, and a creature put back keeps the vitals the row holds.
drop trigger if exists protect_fight_roster on public.encounter_fights;
create trigger protect_fight_roster before update on public.encounter_fights
for each row execute function public.protect_fight_roster();

-- 2) Joining ------------------------------------------------------------------

-- `p_base_ids`: the combatant ids the caller saw. `p_combatants`: the whole
-- list in its new order (sorted by the shared JS), the joining creatures
-- included. `p_encounter`: the encounter's card with them in it (NULL for a
-- fight with no card), stored as the fight's copy of it. Atomic under a row lock. If the roster has changed since the
-- caller read it, nothing is applied and the current row comes back so the
-- caller can try again on it. Of the list sent, only the joining creatures
-- are taken: everyone already in the fight stays exactly as stored, in the
-- order sent. Runs as the caller: encounter_fights RLS keeps it to the owner.
drop function if exists public.join_fight_combatants(text, jsonb, jsonb);
create or replace function public.join_fight_combatants(p_fight_id text, p_base_ids jsonb, p_combatants jsonb, p_encounter jsonb default null)
returns jsonb language plpgsql security invoker set search_path = public as $$
declare
  f public.encounter_fights;
  stored jsonb;
  rev integer;
  list jsonb;
  current_id jsonb;
begin
  if jsonb_typeof(p_combatants) is distinct from 'array' or jsonb_typeof(p_base_ids) is distinct from 'array' then
    raise exception 'Combatants and base ids must be arrays.' using errcode = '22023';
  end if;
  select * into f from public.encounter_fights where id = p_fight_id for update;
  if not found then
    raise exception 'Fight unavailable or no permission.' using errcode = 'P0002';
  end if;
  stored := public.fight_combatant_list(f.fight);
  if (select coalesce(array_agg(value->>'id' order by value->>'id'), '{}') from jsonb_array_elements(stored))
     is distinct from
     (select coalesce(array_agg(value #>> '{}' order by value #>> '{}'), '{}') from jsonb_array_elements(p_base_ids)) then
    return jsonb_build_object('applied', false, 'row', to_jsonb(f));
  end if;
  -- Everyone stored must still be in the list sent, once.
  if exists (
    select 1 from jsonb_array_elements(stored) as s(value)
     where (select count(*) from jsonb_array_elements(p_combatants) as c(value) where c.value->'id' = s.value->'id') <> 1
  ) then
    raise exception 'The list sent must keep every combatant of the fight.' using errcode = '22023';
  end if;
  rev := public.fight_int(f.fight->'rosterRevision', 0) + 1;
  select coalesce(jsonb_agg(
           coalesce(
             (select s.value from jsonb_array_elements(stored) as s(value) where s.value->'id' = c.value->'id' limit 1),
             c.value || jsonb_build_object('joinedRevision', rev)
           ) order by c.ord), '[]'::jsonb)
    into list
    from jsonb_array_elements(p_combatants) with ordinality as c(value, ord);
  current_id := stored->public.fight_int(f.fight->'currentTurn', 0)->'id';
  update public.encounter_fights
     set fight = fight || jsonb_build_object(
           'combatants', list,
           'currentTurn', coalesce(public.fight_combatant_index(list, current_id), 0),
           'rosterRevision', rev
         ),
         encounter = coalesce(p_encounter, encounter),
         updated_at = now()
   where id = p_fight_id
  returning * into f;
  if not found then
    raise exception 'No permission to change this fight.' using errcode = '42501';
  end if;
  return jsonb_build_object('applied', true, 'row', to_jsonb(f));
end;
$$;
revoke all on function public.join_fight_combatants(text, jsonb, jsonb, jsonb) from public, anon;
grant execute on function public.join_fight_combatants(text, jsonb, jsonb, jsonb) to authenticated;
