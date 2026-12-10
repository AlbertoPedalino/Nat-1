import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { extname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

// Every postgres_changes subscription in the app names its table literally, and
// that table is in the publication 08_realtime.sql keeps. `characters` is
// REST/RPC only (08_realtime.sql): following it would push the whole
// sheet blob on every autosave. Reads and writes of `characters` over REST are
// not subscriptions and are not checked here.

const ROOT = fileURLToPath(new URL('../../../../', import.meta.url));
const SRC = join(ROOT, 'src');
const SUPABASE = join(ROOT, 'supabase');
const FORBIDDEN = new Set(['characters']);

async function walk(folder) {
  const entries = await readdir(folder, { withFileTypes: true });
  const nested = await Promise.all(entries.map((entry) => {
    const path = join(folder, entry.name);
    return entry.isDirectory() ? walk(path) : [path];
  }));
  return nested.flat();
}

// Subscriptions are declared as `changes: [{ table, ... }]` for
// openRealtimeChannel (shared/cloud/realtimeChannel.js, the only file that
// calls postgres_changes itself): every `table:` in a file that opens a
// channel is one.
const HELPER = join(SRC, 'shared', 'cloud', 'realtimeChannel.js');

async function subscriptions() {
  const files = (await walk(SRC)).filter((path) => ['.js', '.jsx'].includes(extname(path)) && path !== HELPER);
  const found = [];
  for (const path of files) {
    const source = await readFile(path, 'utf8');
    if (/\.on\(\s*['"]postgres_changes['"]/.test(source)) found.push({ file: relative(ROOT, path), table: null });
    if (!/\bopenRealtimeChannel\(/.test(source)) continue;
    for (const match of source.matchAll(/\btable\s*:\s*([^,}\n]+)/g)) {
      const table = match[1].trim().match(/^(['"])([a-z0-9_]+)\1$/);
      found.push({ file: relative(ROOT, path), table: table ? table[2] : null });
    }
  }
  return found;
}

// The one list of streamed tables, in 08_realtime.sql.
async function publishedTables() {
  const sql = (await readFile(join(SUPABASE, '08_realtime.sql'), 'utf8')).replace(/--[^\n]*/g, '');
  const list = sql.match(/streamed text\[\] := array\[([^\]]*)\]/);
  assert.ok(list, '08_realtime.sql keeps the list of streamed tables');
  return new Set([...list[1].matchAll(/'([a-z0-9_]+)'/g)].map((match) => match[1]));
}

test('postgres_changes subscriptions name a published table literally, never characters', async () => {
  const found = await subscriptions();
  assert.ok(found.length >= 10, `expected the app's subscriptions, found ${found.length}`);

  const dynamic = found.filter((entry) => !entry.table).map((entry) => entry.file);
  assert.deepEqual(dynamic, [], 'a postgres_changes table must be a string literal');

  const forbidden = found.filter((entry) => FORBIDDEN.has(entry.table));
  assert.deepEqual(forbidden, [], 'follow character_digests / character_sheet_revisions, not characters');

  const published = await publishedTables();
  const unpublished = found.filter((entry) => !published.has(entry.table));
  assert.deepEqual(unpublished, [], 'every subscribed table must be added to supabase_realtime by a script');
});

test('no Supabase script adds characters to the Realtime publication', async () => {
  assert.equal((await publishedTables()).has('characters'), false);
});
