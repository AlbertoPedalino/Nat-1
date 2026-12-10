-- ============================================================================
-- GM Board — saves of the GM Board, the Encounter Builder and the DM Screen.
--
-- Run AFTER every numbered migration (02 and 18). Safe to re-run at any time.
-- ============================================================================


-- The version every save is written against ===============================

create or replace function public.section_instance_version()
returns trigger
language plpgsql
as $$
begin
  if tg_op = 'INSERT' then
    new.version := 0;
    new.updated_at := now();
  elsif new.data is distinct from old.data then
    new.version := old.version + 1;
    new.updated_at := now();
  else
    new.version := old.version;
    new.updated_at := old.updated_at;
  end if;
  return new;
end;
$$;

drop trigger if exists boards_version on public.boards;

create trigger boards_version
  before insert or update on public.boards
  for each row execute function public.section_instance_version();

drop trigger if exists encounters_version on public.encounters;

create trigger encounters_version
  before insert or update on public.encounters
  for each row execute function public.section_instance_version();

drop trigger if exists dm_screens_version on public.dm_screens;

create trigger dm_screens_version
  before insert or update on public.dm_screens
  for each row execute function public.section_instance_version();
