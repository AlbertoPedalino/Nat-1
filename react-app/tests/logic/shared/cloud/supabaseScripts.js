import { readFileSync } from 'node:fs';
import { readFile, readdir } from 'node:fs/promises';

// The Supabase scripts in their setup order (CLOUD_SETUP.md, section 2): the
// numbered migrations in name order — what a database keeps — then the
// routines, the rules over them (routines/01_fights.sql). Every SQL suite builds
// its schema through here, so it runs what a project runs.
export const SUPABASE_DIR = new URL('../../../../supabase/', import.meta.url);

const sqlFiles = async (dir) => (await readdir(dir)).filter((name) => name.endsWith('.sql')).sort();

export async function numberedMigrations() {
  return sqlFiles(SUPABASE_DIR);
}

export async function routineScripts() {
  return (await sqlFiles(new URL('routines/', SUPABASE_DIR))).map((name) => `routines/${name}`);
}

export async function supabaseScripts() {
  return [...await numberedMigrations(), ...await routineScripts()];
}

export async function readSupabaseScript(name) {
  return readFile(new URL(name, SUPABASE_DIR), 'utf8');
}

// The text of a subject as it is now split: a migration and the routines that
// hold its rules, one after the other (for suites that read the SQL itself).
export function readSupabaseText(...names) {
  return names.map((name) => readFileSync(new URL(name, SUPABASE_DIR), 'utf8')).join('\n');
}

// `routines: false` stops after the numbered migrations: a suite that sets up
// rows as an older database held them, then runs the routines over them as a
// project brings itself up to date (runSupabaseRoutines).
export async function runSupabaseScripts(db, { routines = true } = {}) {
  for (const name of await numberedMigrations()) await db.exec(await readSupabaseScript(name));
  if (routines) await runSupabaseRoutines(db);
}

export async function runSupabaseRoutines(db) {
  for (const name of await routineScripts()) await db.exec(await readSupabaseScript(name));
}
