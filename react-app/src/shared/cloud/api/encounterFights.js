import { requireClient } from '../supabaseClient.js';
import { openRealtimeChannel } from '../realtimeChannel.js';
import {
  FIGHT_COLUMNS,
  toFightEntry,
  toFightRow,
} from '../../encounter/fightRecord.js';
import { CLOUD_COMMAND_TIMEOUT_MS, currentUser, withTimeout } from '../cloudCall.js';
import { createKeyedQueue } from '../sync/keyed.js';
import { isMissingRpc, isNoDataFound } from '../pgErrors.js';

// Fights, as rows.
//
// The encounter builder keeps its party and its library as one blob per
// instance, pushed on a timer. That is fine for what only it edits. A fight is
// not that: the battle map writes one when a dungeon room is handed over, and
// reads it for every piece it drops. Two writers on one blob means the later
// push replaces the earlier one whole — which is exactly how a room sent from
// the map was quietly deleted by a builder tab that had been open the while.
//
// So a fight is a row. Saving one touches that fight and nothing else, and the
// realtime feed says so to every screen with this instance open.

export async function listInstanceFights(instanceId) {
  if (!instanceId) return [];
  const client = requireClient();
  const { data, error } = await client
    .from('encounter_fights')
    .select(FIGHT_COLUMNS)
    .eq('instance_id', instanceId)
    .order('updated_at', { ascending: false });
  if (error) throw error;
  return (data || []).map(toFightEntry).filter(Boolean);
}

// Id and version of every fight of the instance, for the builder's recovery
// poll: a few bytes per fight instead of every fight's JSON. The version is
// `updated_at` as milliseconds, the same number toFightEntry calls savedAt.
export async function listInstanceFightRevisions(instanceId) {
  if (!instanceId) return [];
  const { data, error } = await requireClient()
    .from('encounter_fights')
    .select('id, updated_at')
    .eq('instance_id', instanceId);
  if (error) throw error;
  return (data || []).map((row) => ({ id: String(row.id), updatedAt: Date.parse(row.updated_at) || 0 }));
}

// Just the fights whose version moved.
export async function listInstanceFightsByIds(instanceId, ids) {
  const wanted = [...new Set((ids || []).filter(Boolean).map(String))];
  if (!instanceId || !wanted.length) return [];
  const { data, error } = await requireClient()
    .from('encounter_fights')
    .select(FIGHT_COLUMNS)
    .eq('instance_id', instanceId)
    .in('id', wanted);
  if (error) throw error;
  return (data || []).map(toFightEntry).filter(Boolean);
}

// Upsert rather than insert-or-update by hand: the map creates a fight the
// builder has never seen, and the builder saves one the map created. Both are
// the same statement.
export async function saveInstanceFight(instanceId, entry) {
  const client = requireClient();
  const user = await currentUser(client);

  const row = toFightRow(instanceId, user.id, entry);
  if (!row) return null;
  const { error } = await client.from('encounter_fights').upsert(row, { onConflict: 'id' });
  if (error) throw error;
  return row;
}

export async function getInstanceFight(fightId) {
  if (!fightId) return null;
  const { data, error } = await requireClient()
    .from('encounter_fights')
    .select(FIGHT_COLUMNS)
    .eq('id', String(fightId))
    .maybeSingle();
  if (error) throw error;
  return data || null;
}

// The fights behind the linked pieces of a scene, for the GM's view of their
// real hit points (RLS: only the owner reads them).
export async function listFightVitals(fightIds) {
  const ids = [...new Set((fightIds || []).filter(Boolean).map(String))];
  if (!ids.length) return [];
  const { data, error } = await requireClient()
    .from('encounter_fights')
    .select('id, instance_id, name, fight, updated_at, vitals_revision')
    .in('id', ids);
  if (error) throw error;
  return data || [];
}

// Versions only, so the battle map's recovery poll fetches a fight's JSON just
// when it changed.
export async function listFightRevisions(fightIds) {
  const ids = [...new Set((fightIds || []).filter(Boolean).map(String))];
  if (!ids.length) return [];
  const { data, error } = await requireClient()
    .from('encounter_fights')
    .select('id, updated_at')
    .in('id', ids);
  if (error) throw error;
  return data || [];
}

export const FIGHT_VITALS_TIMEOUT_MS = CLOUD_COMMAND_TIMEOUT_MS;
export const FIGHT_UNAVAILABLE = 'FIGHT_UNAVAILABLE';
export const FIGHT_TIMEOUT = 'FIGHT_TIMEOUT';

// The one write for an enemy's vitals: this combatant, inside its fight row.
// `base` holds the values the patch was computed from; the database applies
// nothing if they no longer match and returns the current row instead.
// Resolves to { applied, row }. FIGHT_UNAVAILABLE means there is no cloud row
// for this combatant (or the migration is missing): the caller keeps its local
// behaviour. Nothing here retries. Edits of one fight go out one at a time, in
// call order, whichever screen sent them (the builder, the battle map).
const fightVitalsQueue = createKeyedQueue();

export function commitFightCombatantVitals(fightId, combatantId, { base = null, patch }, {
  timeoutMs = FIGHT_VITALS_TIMEOUT_MS,
} = {}) {
  return fightVitalsQueue.run(String(fightId), () => sendFightCombatantVitals(fightId, combatantId, { base, patch }, timeoutMs));
}

// How many enemy edits of this fight have not been answered yet.
export function pendingFightVitals(fightId) {
  return fightVitalsQueue.pending(String(fightId));
}

// A fight commit's failure: a fight that is gone (or a database without the
// function) is FIGHT_UNAVAILABLE, anything else as it came.
function fightError(error) {
  if (isNoDataFound(error) || isMissingRpc(error)) {
    return Object.assign(new Error(error.message || 'Fight unavailable.'), { code: FIGHT_UNAVAILABLE });
  }
  return error;
}

// One guarded command on a fight row (vitals, turn, roster): every one
// answers { applied, row } — row being the current one when nothing was
// applied — and fails as FIGHT_UNAVAILABLE or FIGHT_TIMEOUT alike.
function fightCommand(rpc, params, label, timeoutMs) {
  const request = Promise.resolve(requireClient().rpc(rpc, params)).then(({ data, error }) => {
    if (error) throw fightError(error);
    return { applied: Boolean(data?.applied), row: data?.row || null };
  });
  return withTimeout(request, timeoutMs, label, FIGHT_TIMEOUT);
}

function sendFightCombatantVitals(fightId, combatantId, { base, patch }, timeoutMs) {
  return fightCommand('commit_fight_combatant_vitals', {
    p_fight_id: String(fightId),
    p_combatant_id: String(combatantId),
    p_base: base,
    p_patch: patch,
  }, 'Enemy health update', timeoutMs);
}

// The GM's next (1) or previous (-1) turn, from the battle map. `base` is the
// turn the caller saw ({ currentTurn, round, turnRevision }); the database
// moves nothing if the fight has moved on and returns the current row instead.
// Resolves to { applied, row }. Nothing here retries.
export async function commitFightTurn(fightId, base, step, { timeoutMs = FIGHT_VITALS_TIMEOUT_MS } = {}) {
  return fightCommand('commit_fight_turn', {
    p_fight_id: String(fightId),
    p_base: base || null,
    p_step: step < 0 ? -1 : 1,
  }, 'Turn change', timeoutMs);
}

// Creatures joining a fight from the battle map (routines/01_fights.sql).
// `baseIds`: the combatant ids the list was computed from; `combatants`: the
// fight's whole list in its new order (joinMonstersToFight); `encounter`: the
// card with them in it (cardWithMonsters), or null. The database
// takes only the newcomers, and applies nothing if the roster has changed
// since, returning the current row instead. Resolves to { applied, row }.
// Joins of one fight go out one at a time, like its vitals.
const fightRosterQueue = createKeyedQueue();

export function joinFightCombatants(fightId, { baseIds, combatants, encounter = null }, { timeoutMs = FIGHT_VITALS_TIMEOUT_MS } = {}) {
  return fightRosterQueue.run(String(fightId), () => fightCommand('join_fight_combatants', {
    p_fight_id: String(fightId),
    p_base_ids: (baseIds || []).map(String),
    p_combatants: combatants || [],
    p_encounter: encounter,
  }, 'Adding to the fight', timeoutMs));
}

export async function deleteInstanceFight(fightId) {
  if (!fightId) return;
  const client = requireClient();
  const { error } = await client.from('encounter_fights').delete().eq('id', String(fightId));
  if (error) throw error;
}

// Every change to this instance's fights, from anywhere. The listener gets the
// realtime payload so a complete row can be applied as it is; it decides when
// a re-read is still needed. `onStatus` hears SUBSCRIBED, which after a
// reconnect is the moment to recover what was missed.
export function subscribeInstanceFights(instanceId, onChange, { onStatus } = {}) {
  if (!instanceId) return () => {};
  const channel = openRealtimeChannel(`gb-encounter-fights-${instanceId}`, {
    changes: [{ table: 'encounter_fights', filter: `instance_id=eq.${instanceId}`, onChange }],
    onStatus,
  });
  return () => channel?.close();
}
