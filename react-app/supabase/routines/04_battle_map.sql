-- ============================================================================
-- GM Board — the battle map's own rules (the rules of fights are in
-- 01_fights.sql).
--
-- Run AFTER every numbered migration (06, 09 and 10). Safe to re-run at any
-- time: every function and trigger here is the current one.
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

drop trigger if exists map_scenes_touch on public.map_scenes;

create trigger map_scenes_touch before update on public.map_scenes
  for each row execute function public.touch_updated_at();

drop trigger if exists map_tokens_touch on public.map_tokens;

create trigger map_tokens_touch before update on public.map_tokens
  for each row execute function public.touch_updated_at();

drop trigger if exists map_drawings_touch on public.map_drawings;

create trigger map_drawings_touch before update on public.map_drawings
  for each row execute function public.touch_updated_at();

drop trigger if exists map_token_secrets_touch on public.map_token_secrets;

create trigger map_token_secrets_touch before update on public.map_token_secrets
  for each row execute function public.touch_updated_at();

drop trigger if exists map_dungeons_touch on public.map_dungeons;

create trigger map_dungeons_touch before update on public.map_dungeons
  for each row execute function public.touch_updated_at();

drop trigger if exists campaign_hexcrawl_touch on public.campaign_hexcrawl;

create trigger campaign_hexcrawl_touch before update on public.campaign_hexcrawl
  for each row execute function public.touch_updated_at();

drop trigger if exists map_hex_cells_touch on public.map_hex_cells;

create trigger map_hex_cells_touch before update on public.map_hex_cells
  for each row execute function public.touch_updated_at();


-- 2) Marks on a piece, from anyone at the table ===========================

-- Marking conditions.
-- Anyone at the table can flag a creature as prone or grappled, including on an
-- enemy. It is an RPC and not a policy because RLS grants a whole row: a policy
-- permissive enough to let a player set a condition on a monster would also let
-- them drag it across the room. This function writes one column and nothing
-- else.

create or replace function public.set_token_conditions(p_token uuid, p_conditions text[])
returns public.map_tokens
language plpgsql security definer set search_path = public
as $$
declare
  token public.map_tokens;
  scene public.map_scenes;
  forwarded boolean;
begin
  select * into token from public.map_tokens where id = p_token;
  if token.id is null then
    raise exception 'Token not found';
  end if;
  select * into scene from public.map_scenes where id = token.scene_id;

  -- The GM anywhere in their campaign; a player only on the live scene, and
  -- never on a piece they were never sent in the first place.
  if not (
    public.is_campaign_gm(scene.campaign_id)
    or (
      token.layer <> 'gm'
      and not token.hidden_from_players
      and scene.is_live
      and scene.campaign_id in (select public.user_campaign_ids())
      and public.map_token_in_play(token.scene_id, token.x, token.y)
    )
  ) then
    raise exception 'Not allowed to mark this token';
  end if;

  -- On a piece linked to a cloud fight the mark belongs to its combatant
  -- (routines/01_fights.sql); the piece shows it by projection. Looked up
  -- at call time, so the order the scripts were run in does not matter.
  if token.source_ref is not null
     and to_regprocedure('public.forward_token_marks(public.map_tokens,jsonb)') is not null then
    execute 'select public.forward_token_marks($1, $2)' into forwarded
      using token, jsonb_build_object('activeConditions', to_jsonb(coalesce(p_conditions, '{}')));
    if forwarded then
      select * into token from public.map_tokens where id = p_token;
      return token;
    end if;
  end if;

  update public.map_tokens
    set conditions = coalesce(p_conditions, '{}')
    where id = p_token
    returning * into token;
  return token;
end;
$$;

-- Advantage, disadvantage and the rest are marks too, and they follow the same
-- reasoning: a player calls out that the ogre is at disadvantage as readily as
-- that it is prone, and neither should hand them the ogre to drag around. One
-- column, the same guard.
create or replace function public.set_token_effects(p_token uuid, p_effects jsonb)
returns public.map_tokens
language plpgsql security definer set search_path = public
as $$
declare
  token public.map_tokens;
  scene public.map_scenes;
  forwarded boolean;
begin
  select * into token from public.map_tokens where id = p_token;
  if token.id is null then
    raise exception 'Token not found';
  end if;
  select * into scene from public.map_scenes where id = token.scene_id;

  if not (
    public.is_campaign_gm(scene.campaign_id)
    or (
      token.layer <> 'gm'
      and not token.hidden_from_players
      and scene.is_live
      and scene.campaign_id in (select public.user_campaign_ids())
      and public.map_token_in_play(token.scene_id, token.x, token.y)
    )
  ) then
    raise exception 'Not allowed to mark this token';
  end if;

  if token.source_ref is not null
     and to_regprocedure('public.forward_token_marks(public.map_tokens,jsonb)') is not null then
    execute 'select public.forward_token_marks($1, $2)' into forwarded
      using token, jsonb_build_object('activeEffects', coalesce(p_effects, '[]'::jsonb));
    if forwarded then
      select * into token from public.map_tokens where id = p_token;
      return token;
    end if;
  end if;

  update public.map_tokens
    set effects = coalesce(p_effects, '[]'::jsonb)
    where id = p_token
    returning * into token;
  return token;
end;
$$;
