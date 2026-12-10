import test from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { SUPABASE_STUBS } from '../supabaseStubs.js';
import { readSupabaseScript } from '../supabaseScripts.js';

// The tools' saves (02_tool_saves.sql) as the database holds them: one shape
// for the three tables of tool_save_tables, owner-only, no GM access. Built
// twice, as re-running must change nothing.
const TOOLS = ['boards', 'encounters', 'dm_screens'];

async function database() {
  const db = new PGlite();
  await db.exec(SUPABASE_STUBS);
  for (let pass = 0; pass < 2; pass += 1) {
    await db.exec(await readSupabaseScript('01_accounts.sql'));
    await db.exec(await readSupabaseScript('02_tool_saves.sql'));
  }
  return db;
}

const rows = async (db, sql, params) => (await db.query(sql, params)).rows;

test('the tool tables are one list, created with their columns, indexes and RLS', async () => {
  const db = await database();
  try {
    assert.deepEqual((await rows(db, 'select public.tool_save_tables() as t'))[0].t, TOOLS);
    for (const table of TOOLS) {
      const columns = (await rows(db, `select column_name from information_schema.columns
        where table_schema = 'public' and table_name = $1 order by ordinal_position`, [table])).map((r) => r.column_name);
      assert.deepEqual(columns, ['id', 'owner', 'owner_username', 'name', 'data', 'link_group_id', 'version', 'updated_at']);
      const indexes = (await rows(db, 'select indexdef from pg_indexes where tablename = $1 order by 1', [table])).map((r) => r.indexdef);
      assert.ok(indexes.some((d) => d.includes(`${table}_owner_idx`) && d.endsWith('(owner)')));
      assert.ok(indexes.some((d) => d.includes(`${table}_owner_link_group_idx`) && d.endsWith('(owner, link_group_id)')));
      assert.equal((await rows(db, 'select relrowsecurity from pg_class where oid = $1::regclass', [`public.${table}`]))[0].relrowsecurity, true);
    }
  } finally { await db.close(); }
});

test('the tool tables are owner-only, all four verbs, without GM access', async () => {
  const db = await database();
  try {
    for (const table of TOOLS) {
      const policies = await rows(db, `select policyname, cmd, qual, with_check from pg_policies
        where schemaname = 'public' and tablename = $1 order by policyname`, [table]);
      assert.deepEqual(policies.map((p) => [p.policyname, p.cmd]), [
        [`${table}_delete_own`, 'DELETE'], [`${table}_insert_own`, 'INSERT'],
        [`${table}_select`, 'SELECT'], [`${table}_update_own`, 'UPDATE'],
      ]);
      for (const p of policies) {
        for (const expr of [p.qual, p.with_check].filter(Boolean)) assert.equal(expr, '(owner = auth.uid())');
      }
    }
    const callable = await rows(db, `select has_function_privilege('authenticated', 'public.apply_owner_only_access(text)', 'execute') as ok`);
    assert.equal(callable[0].ok, false, 'no client may rewrite the policies');
  } finally { await db.close(); }
});
