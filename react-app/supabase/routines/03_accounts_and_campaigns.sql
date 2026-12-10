-- ============================================================================
-- GM Board — accounts and campaigns: the commands and the rows the database
-- keeps for them.
--
-- Run AFTER every numbered script (01_accounts.sql, 03_campaigns.sql and
-- 06_battle_map.sql hold the tables read here). Safe to re-run at any time:
-- every function and trigger here is the current one.
--
--   1. a profile for every new account;
--   2. creating a campaign and joining one by its code;
--   3. the scene each campaign shows live, kept for players and projectors;
--   4. existing rows brought in line.
-- ============================================================================


-- 1) A profile for every account ==========================================

-- Auto-create a profile whenever a new auth user signs up. The username comes
-- from the signUp metadata (options.data.username) sent by the frontend.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = public
as $$
begin
  insert into public.profiles (id, username)
  values (new.id, new.raw_user_meta_data->>'username')
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();


-- 2) Creating and joining a campaign ======================================

-- A new campaign: its creator becomes its GM and gets a unique invite code.
create or replace function public.create_campaign(p_name text)
returns public.campaigns
language plpgsql security definer set search_path = public
as $$
declare c public.campaigns; code text;
begin
  if auth.uid() is null then raise exception 'Not authenticated'; end if;
  loop
    code := upper(substring(md5(random()::text) from 1 for 6));
    begin
      insert into public.campaigns (name, gm, join_code)
      values (coalesce(nullif(trim(p_name), ''), 'Campaign'), auth.uid(), code)
      returning * into c;
      exit;
    exception when unique_violation then
      -- code collision, retry
    end;
  end loop;
  insert into public.campaign_members (campaign_id, user_id)
  values (c.id, auth.uid()) on conflict do nothing;
  return c;
end;
$$;

-- Joining a campaign by its invite code.
create or replace function public.join_campaign(p_code text)
returns public.campaigns
language plpgsql security definer set search_path = public
as $$
declare c public.campaigns;
begin
  if auth.uid() is null then raise exception 'Not authenticated'; end if;
  select * into c from public.campaigns where join_code = upper(trim(p_code));
  if c.id is null then raise exception 'Invalid invite code'; end if;
  insert into public.campaign_members (campaign_id, user_id)
  values (c.id, auth.uid()) on conflict do nothing;
  return c;
end;
$$;


-- 3) The scene a campaign shows live ======================================

-- Going live.
-- Clearing the old live scene and setting the new one has to happen in one
-- statement pair inside a transaction: done as two client calls, the unique
-- index rejects the second one whenever the first has not landed yet.

create or replace function public.set_live_scene(p_scene uuid)
returns public.map_scenes
language plpgsql security definer set search_path = public
as $$
declare
  target public.map_scenes;
begin
  select * into target from public.map_scenes where id = p_scene;
  if target.id is null then
    raise exception 'Scene not found';
  end if;
  if not public.is_campaign_gm(target.campaign_id) then
    raise exception 'Only the campaign GM can choose the live scene';
  end if;

  update public.map_scenes
    set is_live = false
    where campaign_id = target.campaign_id and id <> p_scene and is_live;

  update public.map_scenes set is_live = true where id = p_scene returning * into target;
  return target;
end;
$$;

-- Ending the session: the players are left with nothing rather than with
-- whatever scene happened to be open.
create or replace function public.clear_live_scene(p_campaign uuid)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if not public.is_campaign_gm(p_campaign) then
    raise exception 'Only the campaign GM can end the live scene';
  end if;
  update public.map_scenes set is_live = false where campaign_id = p_campaign and is_live;
end;
$$;

-- Recompute one campaign's live scene from map_scenes. Idempotent, and a no-op
-- when nothing changed, so a statement touching many rows still produces at
-- most one change here.
create or replace function public.refresh_campaign_live_scene(p_campaign uuid)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  live uuid;
begin
  if p_campaign is null then return; end if;
  -- The campaign itself may be going away in this transaction (cascade).
  if not exists (select 1 from public.campaigns where id = p_campaign) then return; end if;
  select id into live from public.map_scenes
    where campaign_id = p_campaign and is_live
    order by updated_at desc limit 1;
  insert into public.campaign_live_scenes (campaign_id, scene_id, updated_at)
    values (p_campaign, live, now())
  on conflict (campaign_id) do update
    set scene_id = excluded.scene_id, updated_at = excluded.updated_at
    where public.campaign_live_scenes.scene_id is distinct from excluded.scene_id;
end;
$$;

create or replace function public.sync_campaign_live_scene()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    perform public.refresh_campaign_live_scene(new.campaign_id);
  elsif tg_op = 'DELETE' then
    perform public.refresh_campaign_live_scene(old.campaign_id);
  else
    perform public.refresh_campaign_live_scene(old.campaign_id);
    if new.campaign_id is distinct from old.campaign_id then
      perform public.refresh_campaign_live_scene(new.campaign_id);
    end if;
  end if;
  return null;
end;
$$;

-- Deferred to commit: set_live_scene clears the old scene and marks the new
-- one in two statements. Evaluated at commit, both firings see the final
-- state, so followers get one change (old → new) and never a blank frame in
-- between.
drop trigger if exists sync_campaign_live_scene on public.map_scenes;

create constraint trigger sync_campaign_live_scene
  after insert or delete or update of is_live, campaign_id on public.map_scenes
  deferrable initially deferred
  for each row execute function public.sync_campaign_live_scene();


-- 4) Existing rows brought in line (safe to repeat) =======================

-- Databases that already have live scenes.
insert into public.campaign_live_scenes (campaign_id, scene_id)
  select s.campaign_id, s.id from public.map_scenes s
   where s.is_live and exists (select 1 from public.campaigns c where c.id = s.campaign_id)
on conflict (campaign_id) do update set scene_id = excluded.scene_id, updated_at = now()
  where public.campaign_live_scenes.scene_id is distinct from excluded.scene_id;
