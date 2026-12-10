-- ============================================================================
-- GM Board — the battle map's own rules (the rules of fights are in
-- 01_fights.sql).
--
-- Run AFTER every numbered script (06_battle_map.sql and 07_hexcrawl.sql
-- hold the tables read here). Safe to re-run at any time: every function and
-- trigger here is the current one.
--
--   1. updated_at, set by the database on the map's tables;
--   2. marks (conditions, reminders) put on a piece by anyone at the table,
--      forwarded to its combatant when it has one (forward_token_marks).
-- ============================================================================


-- 1) updated_at, set by the database ======================================

-- Every write stamps the row: the database's clock, never a client's.
create or replace function public.touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- On every table of the map and the hexcrawl that keeps an updated_at:
-- `<table>_touch`.
do $$
declare
  t text;
begin
  foreach t in array array[
    'map_scenes', 'map_tokens', 'map_drawings', 'map_token_secrets', 'map_dungeons',
    'campaign_hexcrawl', 'map_hex_cells'
  ] loop
    execute format('drop trigger if exists %I on public.%I', t || '_touch', t);
    execute format(
      'create trigger %I before update on public.%I for each row execute function public.touch_updated_at()',
      t || '_touch', t);
  end loop;
end $$;


-- 2) Marks on a piece, from anyone at the table ===========================

-- Anyone at the table can flag a creature as prone or grappled, or at
-- disadvantage, including an enemy. These are RPCs and not a policy because RLS
-- grants a whole row: a policy permissive enough to let a player mark a monster
-- would also let them drag it across the room. A mark writes one column and
-- nothing else.
--
-- `p_marks` holds `activeConditions` and/or `activeEffects`, the builder's own
-- names. The GM marks anything in their campaign; a player only a piece they
-- are sent (player_sees_piece, 06_battle_map.sql). On a piece linked to a fight
-- the mark belongs to its combatant (forward_token_marks, routines/01_fights.sql)
-- and the piece shows it by projection. Called only by the two RPCs below.
create or replace function public.mark_token(p_token uuid, p_marks jsonb)
returns public.map_tokens
language plpgsql security definer set search_path = public
as $$
declare
  token public.map_tokens;
begin
  select * into token from public.map_tokens where id = p_token;
  if token.id is null then
    raise exception 'Token not found';
  end if;
  if not (
    public.runs_scene(token.scene_id)
    or public.player_sees_piece(token.scene_id, token.layer, token.hidden_from_players, token.x, token.y)
  ) then
    raise exception 'Not allowed to mark this token';
  end if;

  if token.source_ref is not null and public.forward_token_marks(token, p_marks) then
    select * into token from public.map_tokens where id = p_token;
    return token;
  end if;

  -- One column per statement: setting the other to itself would still count
  -- as writing it.
  if p_marks ? 'activeConditions' then
    update public.map_tokens
       set conditions = array(select jsonb_array_elements_text(p_marks->'activeConditions'))
     where id = p_token
    returning * into token;
  end if;
  if p_marks ? 'activeEffects' then
    update public.map_tokens
       set effects = p_marks->'activeEffects'
     where id = p_token
    returning * into token;
  end if;
  return token;
end;
$$;
revoke all on function public.mark_token(uuid, jsonb) from public, anon, authenticated;

create or replace function public.set_token_conditions(p_token uuid, p_conditions text[])
returns public.map_tokens
language sql security definer set search_path = public
as $$
  select public.mark_token(p_token, jsonb_build_object('activeConditions', to_jsonb(coalesce(p_conditions, '{}'))));
$$;

create or replace function public.set_token_effects(p_token uuid, p_effects jsonb)
returns public.map_tokens
language sql security definer set search_path = public
as $$
  select public.mark_token(p_token, jsonb_build_object('activeEffects', coalesce(p_effects, '[]'::jsonb)));
$$;
