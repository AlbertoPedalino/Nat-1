import { readFileSync } from 'node:fs';
import { readFile, readdir } from 'node:fs/promises';

// The Supabase scripts in their setup order (CLOUD_SETUP.md, section 2): the
// numbered scripts in name order — what a database keeps — then the routines,
// what it does with it. Every SQL suite builds its schema through here, so it
// runs what a project runs.
export const SUPABASE_DIR = new URL('../../../../supabase/', import.meta.url);

const sqlFiles = async (dir) => (await readdir(dir)).filter((name) => name.endsWith('.sql')).sort();

export async function numberedScripts() {
  return sqlFiles(SUPABASE_DIR);
}

export async function routineScripts() {
  return (await sqlFiles(new URL('routines/', SUPABASE_DIR))).map((name) => `routines/${name}`);
}

export async function supabaseScripts() {
  return [...await numberedScripts(), ...await routineScripts()];
}

export async function readSupabaseScript(name) {
  return readFile(new URL(name, SUPABASE_DIR), 'utf8');
}

// The text of a subject as it is split: a numbered script and the routines
// that hold its rules, one after the other (for suites that read the SQL itself).
export function readSupabaseText(...names) {
  return names.map((name) => readFileSync(new URL(name, SUPABASE_DIR), 'utf8')).join('\n');
}

// `routines: false` stops after the numbered scripts: a suite that sets up
// rows as an older database held them, then brings them up to date as a
// project does (runUpgradeScript, runSupabaseRoutines).
export async function runSupabaseScripts(db, { routines = true } = {}) {
  for (const name of await numberedScripts()) await db.exec(await readSupabaseScript(name));
  if (routines) await runSupabaseRoutines(db);
}

export async function runSupabaseRoutines(db) {
  for (const name of await routineScripts()) await db.exec(await readSupabaseScript(name));
}

// The one-time upgrade of a database built from earlier scripts (CLOUD_SETUP.md).
export const UPGRADE_SCRIPT = 'maintenance/upgrade_earlier_database.sql';

export async function runUpgradeScript(db) {
  await db.exec(await readSupabaseScript(UPGRADE_SCRIPT));
}

// Queries as one signed-in user (the stubs read auth.uid() from test.uid).
export const actAs = (db, uid) => db.exec(`reset role; set test.uid = '${uid}'; set role authenticated;`);

export const one = async (db, sql, params) => (await db.query(sql, params)).rows[0];
