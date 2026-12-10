import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { SUPABASE_STUBS } from './supabaseStubs.js';
import { SUPABASE_DIR, UPGRADE_SCRIPT, numberedScripts, readSupabaseScript, supabaseScripts } from './supabaseScripts.js';

// The setup order is the file names: a two-digit prefix, run in name order
// (CLOUD_SETUP.md, section 2).

// Tables the frontend subscribes to with postgres_changes: exactly the
// publication 08_realtime.sql keeps.
const REALTIME_TABLES = [
  'campaign_hexcrawl', 'campaign_live_scenes', 'character_digests', 'character_sheet_revisions', 'encounter_fights',
  'map_drawings', 'map_hex_cells', 'map_scene_turns', 'map_scenes', 'map_token_secrets', 'map_tokens',
];

// What an earlier database may still hold, for the upgrade script to retire.
const EARLIER_DATABASE = `
  alter publication supabase_realtime add table public.characters;
  alter table public.map_scenes add column weather text;
  alter table public.map_scenes add column atmosphere jsonb not null default '{}'::jsonb;
  alter table public.map_dungeons add column plan jsonb;
  create table public.character_vital_operations (character_id text, operation_id uuid);
  create function public.patch_character_data(p_id text, p_patch jsonb) returns void language sql as $$ select $$;
  create function public.commit_character_vitals(p_id text, p_revision bigint, p_patch jsonb)
    returns jsonb language sql as $$ select '{}'::jsonb $$;
  create function public.linked_fight_combatant(p_source_ref text) returns jsonb language sql as $$ select null::jsonb $$;
  create function public.join_fight_combatants(p_fight_id text, p_base_ids jsonb, p_combatants jsonb)
    returns jsonb language sql as $$ select null::jsonb $$;
  create function public.guard_linked_token_vitals() returns trigger language plpgsql as $$ begin return new; end $$;
  create trigger guard_linked_token_vitals before update on public.map_tokens
    for each row execute function public.guard_linked_token_vitals();
  create policy map_drawings_write on public.map_drawings for insert with check (true);
`;

test('every Supabase script is listed and the documented order builds the schema twice', async () => {
  const NUMBERED = await numberedScripts();
  const ORDER = await supabaseScripts();
  const routines = ORDER.filter((name) => !NUMBERED.includes(name)).map((name) => name.replace(/^routines\//, ''));
  assert.ok(routines.length > 0, 'the routines run after the numbered scripts');
  for (const [kind, names] of [['numbered script', NUMBERED], ['routine', routines]]) {
    assert.deepEqual(names.filter((name) => !/^\d{2}_[a-z0-9_]+\.sql$/.test(name)), [],
      `every ${kind} needs a two-digit order prefix and a snake_case name`);
    const numbers = names.map((name) => Number(name.slice(0, 2)));
    assert.deepEqual(numbers, numbers.map((_, index) => index + 1), `${kind} prefixes must be 01, 02, … without gaps or repeats`);
  }
  const documented = await readFile(new URL('../CLOUD_SETUP.md', SUPABASE_DIR), 'utf8');
  for (const name of ORDER) assert.ok(documented.includes(name), `${name} is missing from CLOUD_SETUP.md`);

  const db = new PGlite();
  try {
    await db.exec(SUPABASE_STUBS);
    for (const pass of [1, 2]) {
      for (const file of ORDER) {
        await assert.doesNotReject(
          db.exec(await readSupabaseScript(file)),
          `${file} fails on pass ${pass}`,
        );
      }
      // Then as a project set up with earlier scripts: the upgrade script,
      // and the whole sequence again.
      if (pass === 1) {
        await db.exec(EARLIER_DATABASE);
        await assert.doesNotReject(db.exec(await readSupabaseScript(UPGRADE_SCRIPT)), 'the upgrade script fails');
      }
    }
    const rows = async (sql) => (await db.query(sql)).rows;

    const published = (await rows(`select tablename from pg_publication_tables
      where pubname = 'supabase_realtime' order by 1`)).map((row) => row.tablename);
    // `characters` above all stays out: REST/RPC only, never its whole blob.
    assert.deepEqual(published, [...REALTIME_TABLES].sort(), 'the publication holds exactly the followed tables');

    const unprotected = await rows(`select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'r'
        and (not c.relrowsecurity
          or not exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = c.relname))`);
    assert.deepEqual(unprotected, [], 'every public table needs RLS and at least one policy');

    const retired = await rows(`select proname, pg_get_function_identity_arguments(p.oid) as args
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public'
        and proname in ('patch_character_data', 'guard_linked_token_vitals', 'commit_character_vitals',
          'linked_fight_combatant', 'join_fight_combatants')
      order by 1`);
    assert.deepEqual(retired.map((row) => row.proname), ['commit_character_vitals', 'join_fight_combatants', 'linked_fight_combatant'],
      'only the current form of each command is left');
    assert.equal((await rows("select to_regclass('public.character_vital_operations') as t"))[0].t, null);
    assert.deepEqual(await rows(`select column_name from information_schema.columns where table_schema = 'public'
      and ((table_name = 'map_scenes' and column_name in ('weather', 'atmosphere'))
        or (table_name = 'map_dungeons' and column_name = 'plan'))`), []);
    assert.deepEqual(await rows("select tgname from pg_trigger where tgname = 'guard_linked_token_vitals'"), []);
    assert.deepEqual(await rows("select policyname from pg_policies where policyname = 'map_drawings_write'"), []);

    const markRpcs = await rows(`select proname, count(*)::int as n from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and proname in ('set_token_conditions', 'set_token_effects') group by 1 order by 1`);
    assert.deepEqual(markRpcs, [{ proname: 'set_token_conditions', n: 1 }, { proname: 'set_token_effects', n: 1 }]);
  } finally { await db.close(); }
});
