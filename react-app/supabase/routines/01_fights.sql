-- ============================================================================
-- GM Board — the rules of fights, in one place.
--
-- Run AFTER every numbered migration (it needs their tables and columns:
-- 06_vtt.sql, 08_encounter_fights.sql, 14_token_vitals.sql,
-- 20_scene_turns.sql, 21_token_hp_modifiers.sql). Safe to re-run at any time,
-- and the way to bring a database up to date with these rules: every
-- function and trigger here is the current one, so running this file never
-- puts back an older version of anything.
--
-- The numbered migrations hold what a database keeps (tables, columns,
-- policies, realtime); this file holds what it does with them:
--   1. readers and helpers every rule below shares;
--   2. a monster's vitals (token health) — its combatant in the fight is the
--      only source, the piece shows a projection;
--   3. the turn — commit_fight_turn, and the shown fight projected onto its
--      scene's pieces;
--   4. the roster — creatures joining from the battle map;
--   5. pieces whose combatant or fight is gone;
--   6. existing rows brought in line (safe to repeat).
-- The app's side of the same rules: src/shared/encounter/ and
-- src/shared/vtt/tokens/ (makeSourceRef / parseSourceRef for the piece link).
-- ============================================================================


-- 1) Readers and helpers ======================================================

-- A JSON value as a list: itself when it is an array, else an empty one.
create or replace function public.fight_json_list(p_value jsonb)
returns jsonb language sql immutable as $$
  select case when jsonb_typeof(p_value) = 'array' then p_value else '[]'::jsonb end
$$;

-- A fight's combatants, in turn order.
create or replace function public.fight_combatant_list(p_fight jsonb)
returns jsonb language sql immutable as $$
  select public.fight_json_list(p_fight->'combatants')
$$;

-- A whole number from a JSON value, or the fallback for anything else.
create or replace function public.fight_int(p_value jsonb, p_fallback integer)
returns integer language sql immutable as $$
  select case when jsonb_typeof(p_value) = 'number' then floor((p_value #>> '{}')::numeric)::integer else p_fallback end
$$;

-- A number from a JSON value, or the fallback for anything else.
create or replace function public.fight_num(p_value jsonb, p_fallback numeric)
returns numeric language sql immutable as $$
  select case when jsonb_typeof(p_value) = 'number' then (p_value #>> '{}')::numeric else p_fallback end
$$;

-- The index of combatant `p_id` in `p_list`, or NULL: the one finder of a
-- combatant by id.
create or replace function public.fight_combatant_index(p_list jsonb, p_id jsonb)
returns integer language sql immutable as $$
  select (e.ord - 1)::integer
    from jsonb_array_elements(coalesce(p_list, '[]'::jsonb)) with ordinality as e(value, ord)
   where p_id is not null and e.value->'id' = p_id
   limit 1
$$;

-- A combatant that is a creature of the fight, not a character (a character's
-- vitals belong to its sheet).
create or replace function public.fight_combatant_is_monster(c jsonb)
returns boolean language sql immutable as $$
  select (c->>'type') is distinct from 'player' and coalesce(c->>'sourceId', '') = ''
$$;

-- The fields of a monster's vitals, written only through
-- commit_fight_combatant_vitals.
create or replace function public.fight_monster_vital_keys()
returns text[] language sql immutable as $$
  select array['hpCurrent','hpMax','tempHP','maxHPBonus','activeConditions','activeEffects','isDead']
$$;

-- A combatant's conditions as a piece carries them, and its reminders.
create or replace function public.fight_combatant_conditions(c jsonb)
returns text[] language sql immutable as $$
  select coalesce(array(select jsonb_array_elements_text(public.fight_json_list(c->'activeConditions'))), '{}')
$$;

create or replace function public.fight_combatant_effects(c jsonb)
returns jsonb language sql immutable as $$
  select public.fight_json_list(c->'activeEffects')
$$;

-- Whose turn "next turn" passes over: a dead monster. A character keeps their
-- turn dead or alive (user decision 2026-11-10). Must match skipsTurn in
-- src/shared/encounter/initiative.js.
create or replace function public.fight_turn_skips(p_combatant jsonb)
returns boolean language sql immutable as $$
  select coalesce(p_combatant->'isDead' = 'true'::jsonb, false)
     and (p_combatant->>'type') is distinct from 'player'
$$;

-- The link from a piece to its combatant, `map_tokens.source_ref`:
-- `<instance>:<fight>:<combatant>`. Written and read only here, as the app
-- writes and reads it only through makeSourceRef / parseSourceRef
-- (src/shared/vtt/tokens/encounterSync.js).
create or replace function public.fight_piece_ref(p_instance text, p_fight text, p_combatant text)
returns text language sql immutable as $$
  select p_instance || ':' || p_fight || ':' || p_combatant
$$;

-- One part of a piece's link: 'instance', 'fight' or 'combatant'.
create or replace function public.fight_piece_ref_part(p_ref text, p_part text)
returns text language sql immutable as $$
  select split_part(p_ref, ':', case p_part when 'instance' then 1 when 'fight' then 2 when 'combatant' then 3 end)
$$;

-- Whether a scene belongs to a campaign the fight's owner runs. A fight
-- counts on a scene only then — for its pieces, as the scene's shown fight,
-- for pieces it takes off the map — so nobody else creating a row with a
-- matching id gains a say over the GM's map.
create or replace function public.fight_owner_runs_scene(p_owner uuid, p_scene uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1
      from public.map_scenes s
      join public.campaigns g on g.id = s.campaign_id
     where s.id = p_scene and g.gm = p_owner
  )
$$;
revoke all on function public.fight_owner_runs_scene(uuid, uuid) from public, anon, authenticated;


-- 2) A monster's vitals (token health) ========================================
--
-- Real hit points live only in GM-only tables:
--   * a monster linked to a cloud fight: the combatant inside
--     `encounter_fights.fight`;
--   * any other piece: `map_token_secrets.hp_current / hp_max`.
-- `map_tokens.hp_current / hp_max` are only a public projection, computed by
-- the database on every write: the real values when `show_hp` is on, NULL
-- when it is off. Nothing a client writes to those two columns is kept, and
-- nothing flows back from them into a private source.

-- Ordinary fight saves (the builder's full upsert: turn, round, roster) keep
-- the stored monster vitals. Only commit_fight_combatant_vitals advances
-- vitals_revision, and only that path may change them. New combatants take
-- the values they arrive with.
create or replace function public.protect_fight_vitals()
returns trigger language plpgsql set search_path = public as $$
declare
  keys text[] := public.fight_monster_vital_keys();
begin
  if new.vitals_revision is distinct from old.vitals_revision + 1 then
    if jsonb_typeof(new.fight->'combatants') = 'array' then
      new.fight := jsonb_set(new.fight, '{combatants}', coalesce((
        select jsonb_agg(
          case
            when public.fight_combatant_is_monster(n.value) and o.value is not null
              then (n.value - keys) || (
                select coalesce(jsonb_object_agg(k, v), '{}'::jsonb)
                  from jsonb_each(o.value) as e(k, v) where k = any(keys)
              )
            else n.value
          end order by n.ord)
        from jsonb_array_elements(new.fight->'combatants') with ordinality as n(value, ord)
        left join lateral (
          select x.value from jsonb_array_elements(public.fight_combatant_list(old.fight)) as x(value)
          where x.value->>'id' = n.value->>'id'
          limit 1
        ) as o on true
      ), '[]'::jsonb));
    end if;
    new.vitals_revision := old.vitals_revision;
  end if;
  return new;
end;
$$;

-- The linked combatant of a piece, read past RLS (players cannot see fights).
drop function if exists public.linked_fight_combatant(text);
create or replace function public.linked_fight_combatant(p_source_ref text, p_scene uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select c.value
    from public.encounter_fights f,
         jsonb_array_elements(public.fight_combatant_list(f.fight)) as c(value)
   where p_source_ref is not null
     and f.id = public.fight_piece_ref_part(p_source_ref, 'fight')
     and f.instance_id = public.fight_piece_ref_part(p_source_ref, 'instance')
     and c.value->>'id' = public.fight_piece_ref_part(p_source_ref, 'combatant')
     and public.fight_combatant_is_monster(c.value)
     and public.fight_owner_runs_scene(f.owner, p_scene)
   limit 1
$$;
revoke all on function public.linked_fight_combatant(text, uuid) from public, anon, authenticated;

-- A piece's real HP, from whichever private source owns it.
create or replace function public.token_real_hp(p_token public.map_tokens)
returns table (hp_current integer, hp_max integer)
language plpgsql stable security definer set search_path = public as $$
declare
  c jsonb := public.linked_fight_combatant(p_token.source_ref, p_token.scene_id);
begin
  if c is not null then
    return query select round((c->>'hpCurrent')::numeric)::integer, round((c->>'hpMax')::numeric)::integer;
  else
    return query select s.hp_current, s.hp_max from public.map_token_secrets s where s.token_id = p_token.id;
  end if;
end;
$$;
revoke all on function public.token_real_hp(public.map_tokens) from public, anon, authenticated;

-- Every insert or update of a piece recomputes its public vitals from the
-- private sources: HP only while `show_hp` is on, and a linked monster's
-- conditions/effects from its combatant. Values written by clients (players,
-- old frontends, stale caches) are discarded.
create or replace function public.guard_token_public_vitals()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  c jsonb := public.linked_fight_combatant(new.source_ref, new.scene_id);
  hp record;
begin
  if c is not null then
    new.conditions := public.fight_combatant_conditions(c);
    new.effects := public.fight_combatant_effects(c);
  end if;
  select * into hp from public.token_real_hp(new);
  if coalesce(new.show_hp, false) then
    new.hp_current := hp.hp_current;
    new.hp_max := hp.hp_max;
  else
    new.hp_current := null;
    new.hp_max := null;
  end if;
  return new;
end;
$$;

-- The public values a piece should carry right now (used to skip no-op writes).
create or replace function public.token_public_hp_differs(p_token public.map_tokens)
returns boolean language plpgsql stable security definer set search_path = public as $$
declare
  hp record;
  want_current integer;
  want_max integer;
begin
  select * into hp from public.token_real_hp(p_token);
  if coalesce(p_token.show_hp, false) then
    want_current := hp.hp_current;
    want_max := hp.hp_max;
  end if;
  return (p_token.hp_current, p_token.hp_max) is distinct from (want_current, want_max);
end;
$$;
revoke all on function public.token_public_hp_differs(public.map_tokens) from public, anon, authenticated;

-- A private HP change re-projects its piece (the guard does the work).
create or replace function public.project_secret_token_hp()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update public.map_tokens t set hp_current = t.hp_current
   where t.id = coalesce(new.token_id, old.token_id) and public.token_public_hp_differs(t);
  return null;
end;
$$;

-- A fight change re-projects its linked pieces: only pieces whose campaign
-- GM owns this fight, and only pieces whose public values actually change (no
-- no-op UPDATE, no realtime event).
create or replace function public.project_fight_vitals()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and new.fight is not distinct from old.fight then return null; end if;
  update public.map_tokens t
     set conditions = v.conditions, effects = v.effects
    from (
      select public.fight_piece_ref(new.instance_id, new.id, c.value->>'id') as ref,
             public.fight_combatant_conditions(c.value) as conditions,
             public.fight_combatant_effects(c.value) as effects
        from jsonb_array_elements(public.fight_combatant_list(new.fight)) as c(value)
       where public.fight_combatant_is_monster(c.value) and c.value ? 'id'
    ) as v
   where t.source_ref = v.ref
     and public.linked_fight_combatant(t.source_ref, t.scene_id) is not null
     and ((t.conditions, t.effects) is distinct from (v.conditions, v.effects)
          or public.token_public_hp_differs(t));
  return null;
end;
$$;

-- The one write path for enemy vitals. Atomic per combatant under a row
-- lock. `p_base` holds the values the caller computed from; if the stored
-- combatant no longer matches, nothing is applied and the current row comes
-- back so the caller realigns. An identical patch writes nothing.
create or replace function public.apply_fight_combatant_patch(
  p_fight_id text, p_combatant_id text, p_base jsonb, p_patch jsonb
) returns jsonb language plpgsql set search_path = public as $$
declare
  f public.encounter_fights;
  cur jsonb;
  idx integer;
  clean jsonb;
  k text;
begin
  select * into f from public.encounter_fights where id = p_fight_id for update;
  if not found then
    raise exception 'Fight unavailable or no permission.' using errcode = 'P0002';
  end if;
  select e.value, (e.ord - 1)::integer into cur, idx
    from jsonb_array_elements(public.fight_combatant_list(f.fight)) with ordinality as e(value, ord)
   where e.value->>'id' = p_combatant_id and public.fight_combatant_is_monster(e.value);
  if cur is null then
    raise exception 'Combatant unavailable.' using errcode = 'P0002';
  end if;
  for k in select jsonb_object_keys(coalesce(p_base, '{}'::jsonb)) loop
    if coalesce(cur->k, 'null'::jsonb) is distinct from coalesce(p_base->k, 'null'::jsonb) then
      return jsonb_build_object('applied', false, 'row', to_jsonb(f));
    end if;
  end loop;
  select coalesce(jsonb_object_agg(key, value), '{}'::jsonb) into clean
    from jsonb_each(coalesce(p_patch, '{}'::jsonb))
   where key = any(public.fight_monster_vital_keys());
  if (cur || clean) = cur then
    return jsonb_build_object('applied', true, 'row', to_jsonb(f));
  end if;
  update public.encounter_fights
     set fight = jsonb_set(fight, array['combatants', idx::text], cur || clean),
         vitals_revision = vitals_revision + 1,
         updated_at = now()
   where id = p_fight_id
  returning * into f;
  if not found then
    raise exception 'No permission to change this fight.' using errcode = '42501';
  end if;
  return jsonb_build_object('applied', true, 'row', to_jsonb(f));
end;
$$;
-- Runs as the caller (RLS applies), except when forward_token_marks calls it.
revoke all on function public.apply_fight_combatant_patch(text, text, jsonb, jsonb) from public, anon;
grant execute on function public.apply_fight_combatant_patch(text, text, jsonb, jsonb) to authenticated;

-- The GM's call, from the builder or the battle map. Runs as the caller:
-- encounter_fights RLS keeps it to the fight owner.
create or replace function public.commit_fight_combatant_vitals(
  p_fight_id text, p_combatant_id text, p_base jsonb, p_patch jsonb
) returns jsonb language sql security invoker set search_path = public as $$
  select public.apply_fight_combatant_patch(p_fight_id, p_combatant_id, p_base, p_patch)
$$;
revoke all on function public.commit_fight_combatant_vitals(text, text, jsonb, jsonb) from public;
grant execute on function public.commit_fight_combatant_vitals(text, text, jsonb, jsonb) to authenticated;

-- Marks on a linked piece become a mark on its combatant, with the monster
-- mortality rule the builder uses: Dead means 0 HP, removing Dead restores 1.
-- The player mark RPCs of 06_vtt.sql find it at call time.
create or replace function public.forward_token_marks(p_token public.map_tokens, p_patch jsonb)
returns boolean language plpgsql security definer set search_path = public as $$
declare
  c jsonb := public.linked_fight_combatant(p_token.source_ref, p_token.scene_id);
  patch jsonb := p_patch;
  was_dead boolean;
  now_dead boolean;
begin
  if c is null then return false; end if;
  if patch ? 'activeConditions' then
    was_dead := coalesce(c->'activeConditions', '[]'::jsonb) ? 'dead';
    now_dead := patch->'activeConditions' ? 'dead';
    if now_dead and not was_dead then
      patch := patch || jsonb_build_object('hpCurrent', 0, 'isDead', true);
    elsif was_dead and not now_dead then
      patch := patch || jsonb_build_object('hpCurrent', 1, 'isDead', false);
    end if;
  end if;
  perform public.apply_fight_combatant_patch(
    public.fight_piece_ref_part(p_token.source_ref, 'fight'),
    public.fight_piece_ref_part(p_token.source_ref, 'combatant'),
    null, patch);
  return true;
end;
$$;
revoke all on function public.forward_token_marks(public.map_tokens, jsonb) from public, anon, authenticated;


-- 3) The turn =================================================================
--
-- The turn lives where the rest of a fight lives: `currentTurn` and `round`
-- inside `encounter_fights.fight`, with `turnRevision` advanced only by
-- commit_fight_turn (the GM's "next turn" on the map). An ordinary builder
-- save that still carries an older revision cannot put an earlier turn back;
-- the builder takes the new turn from the row instead. `map_scene_turns` says
-- which fight a scene shows; `map_tokens.turn_order / turn_active` project it
-- onto the pieces, kept by the database, so a player's turn order holds only
-- the creatures they can see.

-- One step forward (1) or back (-1), as the builder's nextTurn/prevTurn do it:
-- the round turns over at the top of the order, and a dead monster is passed
-- over while anyone still acts (fight_turn_skips).
create or replace function public.fight_turn_step(p_fight jsonb, p_step integer)
returns jsonb language plpgsql immutable as $$
declare
  list jsonb := public.fight_combatant_list(p_fight);
  n integer := jsonb_array_length(list);
  turn integer := public.fight_int(p_fight->'currentTurn', 0);
  rnd integer := public.fight_int(p_fight->'round', 1);
  someone_acts boolean;
  safety integer := 0;
begin
  if n = 0 then
    return jsonb_build_object('currentTurn', turn, 'round', rnd);
  end if;
  someone_acts := exists (
    select 1 from jsonb_array_elements(list) as c(value) where not public.fight_turn_skips(c.value)
  );
  loop
    if p_step > 0 then
      turn := (turn + 1) % n;
      if turn = 0 then rnd := rnd + 1; end if;
    else
      turn := ((turn - 1) % n + n) % n;
      if turn = n - 1 then rnd := greatest(1, rnd - 1); end if;
    end if;
    safety := safety + 1;
    exit when not (public.fight_turn_skips(list->turn) and someone_acts and safety < n);
  end loop;
  return jsonb_build_object('currentTurn', turn, 'round', rnd);
end;
$$;

-- An ordinary save (the builder's full upsert) carries the turn revision it
-- last saw. The same one: its own turn change, kept. One more: commit_fight_turn.
-- Anything else is a save from before the latest "next turn": the stored turn
-- stands — as the same combatant, wherever the save put them in the order —
-- with its round and revision.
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

-- The GM's "next turn" / "previous turn". Atomic under a row lock; `p_base`
-- holds the turn the caller saw (currentTurn, round, turnRevision). If the
-- stored fight has moved on, nothing is applied and the current row comes back
-- so the caller realigns. Runs as the caller: encounter_fights RLS keeps it to
-- the fight's owner.
create or replace function public.commit_fight_turn(p_fight_id text, p_base jsonb, p_step integer)
returns jsonb language plpgsql security invoker set search_path = public as $$
declare
  f public.encounter_fights;
  k text;
  fallback integer;
begin
  if p_step is null or p_step not in (1, -1) then
    raise exception 'Step must be 1 or -1.' using errcode = '22023';
  end if;
  select * into f from public.encounter_fights where id = p_fight_id for update;
  if not found then
    raise exception 'Fight unavailable or no permission.' using errcode = 'P0002';
  end if;
  for k in select jsonb_object_keys(coalesce(p_base, '{}'::jsonb)) loop
    if k not in ('currentTurn', 'round', 'turnRevision') then continue; end if;
    fallback := case k when 'round' then 1 else 0 end;
    if public.fight_int(f.fight->k, fallback) is distinct from public.fight_int(p_base->k, fallback) then
      return jsonb_build_object('applied', false, 'row', to_jsonb(f));
    end if;
  end loop;
  update public.encounter_fights
     set fight = fight || public.fight_turn_step(fight, p_step)
           || jsonb_build_object('turnRevision', public.fight_int(fight->'turnRevision', 0) + 1),
         updated_at = now()
   where id = p_fight_id
  returning * into f;
  if not found then
    raise exception 'No permission to change this fight.' using errcode = '42501';
  end if;
  return jsonb_build_object('applied', true, 'row', to_jsonb(f));
end;
$$;
revoke all on function public.commit_fight_turn(text, jsonb, integer) from public, anon;
grant execute on function public.commit_fight_turn(text, jsonb, integer) to authenticated;

-- The fight a scene shows, read past RLS: only one its campaign's GM owns.
create or replace function public.scene_turn_fight(p_scene uuid)
returns table (instance_id text, fight_id text, fight jsonb)
language sql stable security definer set search_path = public as $$
  select f.instance_id, f.id, f.fight
    from public.map_scene_turns t
    join public.encounter_fights f on f.id = t.fight_id and f.instance_id = t.instance_id
   where t.scene_id = p_scene
     and public.fight_owner_runs_scene(f.owner, t.scene_id)
$$;
revoke all on function public.scene_turn_fight(uuid) from public, anon, authenticated;

-- A chosen fight that is not the GM's is no choice at all; the round is the
-- fight's, never the writer's.
create or replace function public.guard_scene_turns()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  shown jsonb;
begin
  select f.fight into shown
    from public.encounter_fights f
   where f.id = new.fight_id and f.instance_id = new.instance_id
     and public.fight_owner_runs_scene(f.owner, new.scene_id);
  if shown is null then
    new.instance_id := null;
    new.fight_id := null;
    new.round := null;
  else
    new.round := public.fight_int(shown->'round', 1);
  end if;
  new.updated_at := now();
  return new;
end;
$$;

-- Where a piece stands in its scene's shown fight: a monster by its link, a
-- character by its sheet. 1-based; NULL when it is not in it.
create or replace function public.token_turn_slot(p_token public.map_tokens)
returns table (turn_order integer, turn_active boolean)
language plpgsql stable security definer set search_path = public as $$
declare
  shown record;
begin
  select * into shown from public.scene_turn_fight(p_token.scene_id);
  if found then
    return query
      select e.ord::integer, (e.ord - 1) = public.fight_int(shown.fight->'currentTurn', 0)
        from jsonb_array_elements(public.fight_combatant_list(shown.fight)) with ordinality as e(value, ord)
       where (
           p_token.source_ref is not null
           and p_token.source_ref = public.fight_piece_ref(shown.instance_id, shown.fight_id, e.value->>'id')
           and public.fight_combatant_is_monster(e.value)
         ) or (
           p_token.character_id is not null
           and e.value->>'type' = 'player'
           and e.value->>'sourceId' = p_token.character_id
         )
       order by e.ord
       limit 1;
    if found then return; end if;
  end if;
  return query select null::integer, false;
end;
$$;
revoke all on function public.token_turn_slot(public.map_tokens) from public, anon, authenticated;

create or replace function public.token_turn_differs(p_token public.map_tokens)
returns boolean language plpgsql stable security definer set search_path = public as $$
declare
  slot record;
begin
  select * into slot from public.token_turn_slot(p_token);
  return (p_token.turn_order, p_token.turn_active) is distinct from (slot.turn_order, coalesce(slot.turn_active, false));
end;
$$;
revoke all on function public.token_turn_differs(public.map_tokens) from public, anon, authenticated;

-- Every insert or update of a piece takes its slot from the shown fight. The
-- GM placing a piece imported from a fight also makes that fight the one the
-- scene shows: putting an encounter on the board is starting it.
create or replace function public.guard_token_turn()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  slot record;
begin
  if tg_op = 'INSERT'
     and new.source_ref is not null
     and public.is_campaign_gm(public.map_scene_campaign(new.scene_id))
     and public.linked_fight_combatant(new.source_ref, new.scene_id) is not null then
    insert into public.map_scene_turns (scene_id, instance_id, fight_id)
    values (
      new.scene_id,
      public.fight_piece_ref_part(new.source_ref, 'instance'),
      public.fight_piece_ref_part(new.source_ref, 'fight')
    )
    on conflict (scene_id) do update
      set instance_id = excluded.instance_id, fight_id = excluded.fight_id
      where (public.map_scene_turns.instance_id, public.map_scene_turns.fight_id)
        is distinct from (excluded.instance_id, excluded.fight_id);
  end if;
  select * into slot from public.token_turn_slot(new);
  new.turn_order := slot.turn_order;
  new.turn_active := coalesce(slot.turn_active, false);
  return new;
end;
$$;

-- Re-project the pieces of one scene; only those whose slot actually changes
-- are written (no no-op UPDATE, no realtime event).
create or replace function public.reproject_scene_turns(p_scene uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  -- The scene may be going away in this transaction (cascade).
  if p_scene is null or not exists (select 1 from public.map_scenes where id = p_scene) then return; end if;
  update public.map_tokens t set turn_active = t.turn_active
   where t.scene_id = p_scene and public.token_turn_differs(t);
end;
$$;
revoke all on function public.reproject_scene_turns(uuid) from public, anon, authenticated;

create or replace function public.project_scene_turn_choice()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform public.reproject_scene_turns(coalesce(new.scene_id, old.scene_id));
  return null;
end;
$$;

-- A fight change re-projects the scenes showing it: the round on their row,
-- the slots on their pieces. A deleted fight is shown nowhere any more.
create or replace function public.project_fight_turns()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  shown record;
begin
  if tg_op = 'DELETE' then
    update public.map_scene_turns set instance_id = null, fight_id = null
     where fight_id = old.id and instance_id = old.instance_id;
    return null;
  end if;
  if tg_op = 'UPDATE' and new.fight is not distinct from old.fight then return null; end if;
  for shown in
    select t.scene_id, t.round from public.map_scene_turns t
     where t.fight_id = new.id and t.instance_id = new.instance_id
  loop
    if shown.round is distinct from public.fight_int(new.fight->'round', 1) then
      update public.map_scene_turns set round = round where scene_id = shown.scene_id;
    end if;
    perform public.reproject_scene_turns(shown.scene_id);
  end loop;
  return null;
end;
$$;


-- 4) The roster: creatures joining from the battle map ========================
--
-- `rosterRevision` inside the fight is advanced only by
-- join_fight_combatants; every creature it adds carries the revision it
-- joined at (`joinedRevision`). An ordinary save that still carries an older
-- revision is a save from before those creatures joined: the ones it does not
-- know are put back, by initiative, and the stored revision stands, as does
-- the stored copy of the encounter's card (`encounter`), which the join
-- updates with them. The builder takes both from the row (absorbFightRoster
-- in src/shared/encounter/combat.js).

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

-- `p_base_ids`: the combatant ids the caller saw. `p_combatants`: the whole
-- list in its new order (sorted by the shared JS), the joining creatures
-- included. `p_encounter`: the encounter's card with them in it (NULL for a
-- fight with no card), stored as the fight's copy of it. Atomic under a row
-- lock. If the roster has changed since the caller read it, nothing is
-- applied and the current row comes back so the caller can try again on it.
-- Of the list sent, only the joining creatures are taken: everyone already in
-- the fight stays exactly as stored, in the order sent. Runs as the caller:
-- encounter_fights RLS keeps it to the owner.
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


-- 5) Pieces whose combatant or fight is gone ==================================
--
-- A combatant taken out of its fight, or the fight deleted (an encounter
-- deleted from the library, a fight deleted, a library cleared, an encounter
-- launched again over its old fight), takes its pieces off the map — from any
-- screen, whether the map is open or not; every open map sees them go as it
-- sees any piece deleted. It runs after every guard on the row (the roster's
-- puts back creatures a stale save would drop), so a creature the database
-- keeps keeps its pieces. Deleting a piece never touches its combatant (user
-- decision 2026-12-10: clearing the map must not empty the encounter).
create or replace function public.drop_dismissed_combatant_pieces()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  -- The combatants the fight still has: none once it is deleted.
  kept jsonb := case when tg_op = 'DELETE' then '[]'::jsonb else public.fight_combatant_list(new.fight) end;
begin
  if tg_op = 'UPDATE' and old.fight is not distinct from new.fight then
    return null;
  end if;
  delete from public.map_tokens t
   where public.fight_piece_ref_part(t.source_ref, 'instance') = old.instance_id
     and public.fight_piece_ref_part(t.source_ref, 'fight') = old.id
     and public.fight_owner_runs_scene(old.owner, t.scene_id)
     and (
       tg_op = 'DELETE'
       or public.fight_piece_ref_part(t.source_ref, 'combatant') in (
         select o.value->>'id'
           from jsonb_array_elements(public.fight_combatant_list(old.fight)) as o(value)
          where public.fight_combatant_index(kept, o.value->'id') is null
       )
     );
  return null;
end;
$$;
revoke all on function public.drop_dismissed_combatant_pieces() from public, anon, authenticated;


-- Triggers ====================================================================
--
-- Triggers of one event fire in name order. On an update of a fight, before
-- it is stored: protect_fight_roster (creatures put back), protect_fight_turn
-- (the turn found by combatant in the whole list), protect_fight_vitals (a
-- creature put back keeps the vitals the row holds). After: drop the pieces
-- of combatants gone, then the projections.

drop trigger if exists protect_fight_roster on public.encounter_fights;
create trigger protect_fight_roster before update on public.encounter_fights
for each row execute function public.protect_fight_roster();

drop trigger if exists protect_fight_turn on public.encounter_fights;
create trigger protect_fight_turn before update on public.encounter_fights
for each row execute function public.protect_fight_turn();

drop trigger if exists protect_fight_vitals on public.encounter_fights;
create trigger protect_fight_vitals before update on public.encounter_fights
for each row execute function public.protect_fight_vitals();

drop trigger if exists drop_dismissed_combatant_pieces on public.encounter_fights;
create trigger drop_dismissed_combatant_pieces after update of fight or delete on public.encounter_fights
for each row execute function public.drop_dismissed_combatant_pieces();

drop trigger if exists project_fight_vitals on public.encounter_fights;
create trigger project_fight_vitals after insert or update on public.encounter_fights
for each row execute function public.project_fight_vitals();

drop trigger if exists project_fight_turns on public.encounter_fights;
create trigger project_fight_turns after insert or update or delete on public.encounter_fights
for each row execute function public.project_fight_turns();

-- A legacy guard, replaced by guard_token_public_vitals.
drop trigger if exists guard_linked_token_vitals on public.map_tokens;
drop function if exists public.guard_linked_token_vitals();

drop trigger if exists guard_token_public_vitals on public.map_tokens;
create trigger guard_token_public_vitals before insert or update on public.map_tokens
for each row execute function public.guard_token_public_vitals();

drop trigger if exists guard_token_turn on public.map_tokens;
create trigger guard_token_turn before insert or update on public.map_tokens
for each row execute function public.guard_token_turn();

drop trigger if exists project_secret_token_hp on public.map_token_secrets;
create trigger project_secret_token_hp after insert or update of hp_current, hp_max or delete
on public.map_token_secrets
for each row execute function public.project_secret_token_hp();

drop trigger if exists guard_scene_turns on public.map_scene_turns;
create trigger guard_scene_turns before insert or update on public.map_scene_turns
for each row execute function public.guard_scene_turns();

drop trigger if exists project_scene_turn_choice on public.map_scene_turns;
create trigger project_scene_turn_choice after insert or delete or update of instance_id, fight_id
on public.map_scene_turns
for each row execute function public.project_scene_turn_choice();


-- 6) Existing rows brought in line (safe to repeat) ===========================

-- The HP a legacy piece carried on its public row become its private value.
-- Pieces linked to a cloud fight are skipped (the fight is their source); an
-- existing private value is never overwritten.
insert into public.map_token_secrets (token_id, hp_current, hp_max)
select t.id, t.hp_current, t.hp_max
  from public.map_tokens t
 where (t.hp_current is not null or t.hp_max is not null)
   and public.linked_fight_combatant(t.source_ref, t.scene_id) is null
on conflict (token_id) do update
   set hp_current = excluded.hp_current, hp_max = excluded.hp_max
 where public.map_token_secrets.hp_current is null and public.map_token_secrets.hp_max is null;

-- Every piece takes its projection now: linked monsters from their fight
-- (stale public HP ignored), others from their private value, hidden HP
-- cleared. Pieces already correct are not touched.
update public.map_tokens t
   set hp_current = t.hp_current
 where public.token_public_hp_differs(t)
    or (t.source_ref is not null and public.linked_fight_combatant(t.source_ref, t.scene_id) is not null);
