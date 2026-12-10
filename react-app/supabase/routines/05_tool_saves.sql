-- ============================================================================
-- GM Board — saves of the GM Board, the Encounter Builder and the DM Screen.
--
-- Run AFTER every numbered script (02_tool_saves.sql holds the tables read
-- here). Safe to re-run at any time.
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

-- On every tool's table (tool_save_tables, 02_tool_saves.sql): `<table>_version`.
do $$
declare
  t text;
begin
  foreach t in array public.tool_save_tables() loop
    execute format('drop trigger if exists %I on public.%I', t || '_version', t);
    execute format(
      'create trigger %I before insert or update on public.%I for each row execute function public.section_instance_version()',
      t || '_version', t);
  end loop;
end $$;
