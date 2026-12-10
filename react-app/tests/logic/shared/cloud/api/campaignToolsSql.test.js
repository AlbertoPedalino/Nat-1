import test from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { SUPABASE_STUBS } from '../supabaseStubs.js';
import { readSupabaseScript, runSupabaseScripts, runUpgradeScript } from '../supabaseScripts.js';

const GM = '00000000-0000-4000-8000-000000000001';
const OTHER = '00000000-0000-4000-8000-000000000002';

// A campaign's tool group is its own column (03_campaigns.sql). An earlier
// database reached it through the hexcrawl board; the upgrade script carries
// those links over once and never again.
test('campaign links survive board removal and upgrade reruns preserve explicit unlinks', async () => {
  const db = new PGlite();
  try {
    await db.exec(SUPABASE_STUBS);
    await runSupabaseScripts(db, { routines: false });
    await db.exec(`
      -- As an earlier database kept campaigns: no group of their own yet.
      alter table public.campaigns drop column link_group_id;
      insert into auth.users (id) values ('${GM}'), ('${OTHER}');
      insert into public.boards (id, owner, data, link_group_id) values
        ('board', '${GM}', '{}', 'link_party'), ('solo', '${GM}', '{}', null), ('foreign', '${OTHER}', '{}', 'link_private');
      insert into public.campaigns (id, name, gm, join_code, hexcrawl_board_id) values
        ('10000000-0000-4000-8000-000000000001', 'Party', '${GM}', 'A', 'board'),
        ('10000000-0000-4000-8000-000000000002', 'Solo', '${GM}', 'B', 'solo'),
        ('10000000-0000-4000-8000-000000000003', 'Foreign', '${GM}', 'C', 'foreign');
    `);
    const upgrade = async () => {
      await runUpgradeScript(db);
      await db.exec(await readSupabaseScript('03_campaigns.sql'));
    };
    const read = async (name) => (await db.query('select * from public.campaigns where name = $1', [name])).rows[0];
    await upgrade();
    assert.equal((await read('Party')).link_group_id, 'link_party');
    await db.exec(`insert into public.encounters (id, owner, data) values ('enc-one', '${GM}', '{}'), ('enc-two', '${GM}', '{}');
      update public.campaigns set dungeon_encounter_id = 'enc-two' where name = 'Party'`);
    await upgrade();
    assert.equal((await read('Party')).dungeon_encounter_id, 'enc-two', 'rerunning preserves the chosen destination');
    assert.match((await read('Solo')).link_group_id, /^link_/);
    assert.equal((await read('Foreign')).link_group_id, null, 'the upgrade cannot borrow another owner’s group');
    await db.exec("delete from public.boards where id = 'board'");
    assert.equal((await read('Party')).hexcrawl_board_id, null);
    assert.equal((await read('Party')).link_group_id, 'link_party', 'removing a board leaves the campaign group intact');
    assert.equal((await read('Party')).dungeon_encounter_id, 'enc-two', 'removing a board preserves the dungeon destination');
    await db.exec("delete from public.encounters where id = 'enc-two'");
    assert.equal((await read('Party')).dungeon_encounter_id, null);
    assert.equal((await read('Party')).link_group_id, 'link_party', 'deleting a builder keeps other campaign links intact');
    await db.exec("update public.campaigns set link_group_id = null where name = 'Solo'");
    await upgrade();
    assert.equal((await read('Solo')).link_group_id, null, 'rerunning must not recreate a removed link');
    assert.equal((await read('Party')).link_group_id, 'link_party');
  } finally { await db.close(); }
});
