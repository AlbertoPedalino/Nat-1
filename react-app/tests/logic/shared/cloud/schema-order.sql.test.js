import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { SUPABASE_STUBS } from './supabaseStubs.js';
import { SUPABASE_DIR, numberedMigrations, readSupabaseScript, supabaseScripts } from './supabaseScripts.js';

// The setup order is the file names: a two-digit prefix, run in name order
// (CLOUD_SETUP.md, section 2).


// Tables the frontend subscribes to with postgres_changes.
const REALTIME_TABLES = [
  'campaign_hexcrawl', 'campaign_live_scenes', 'character_digests', 'character_sheet_revisions', 'encounter_fights',
  'map_drawings', 'map_hex_cells', 'map_scene_turns', 'map_scenes', 'map_token_secrets', 'map_tokens',
];
// REST/RPC only: never published, so no client can follow the whole sheet blob.
const NOT_REALTIME_TABLES = ['characters'];

test('every Supabase script is listed and the documented order builds the schema twice', async () => {
  const NUMBERED = await numberedMigrations();
  const ORDER = await supabaseScripts();
  const routines = ORDER.filter((name) => !NUMBERED.includes(name)).map((name) => name.replace(/^routines\//, ''));
  assert.ok(routines.length > 0, 'the routines run after the migrations');
  for (const [kind, names] of [['migration', NUMBERED], ['routine', routines]]) {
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
      // An existing project still has `characters` published by the former
      // 04_characters_realtime.sql: re-running the sequence must take it out.
      if (pass === 1) await db.exec('alter publication supabase_realtime add table public.characters');
    }
    const rows = async (sql) => (await db.query(sql)).rows;

    const published = (await rows(`select tablename from pg_publication_tables
      where pubname = 'supabase_realtime' order by 1`)).map((row) => row.tablename);
    for (const table of REALTIME_TABLES) assert.ok(published.includes(table), `${table} is not in Realtime`);
    for (const table of NOT_REALTIME_TABLES) assert.ok(!published.includes(table), `${table} must not be in Realtime`);

    const unprotected = await rows(`select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'r'
        and (not c.relrowsecurity
          or not exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = c.relname))`);
    assert.deepEqual(unprotected, [], 'every public table needs RLS and at least one policy');

    const retired = await rows(`select proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and proname in ('patch_character_data')`);
    assert.deepEqual(retired, []);
    assert.equal((await rows("select to_regclass('public.character_vital_operations') as t"))[0].t, null);

    const markRpcs = await rows(`select proname, count(*)::int as n from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and proname in ('set_token_conditions', 'set_token_effects') group by 1 order by 1`);
    assert.deepEqual(markRpcs, [{ proname: 'set_token_conditions', n: 1 }, { proname: 'set_token_effects', n: 1 }]);
  } finally { await db.close(); }
});
