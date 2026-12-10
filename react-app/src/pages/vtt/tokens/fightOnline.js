import { getInstanceFight, saveInstanceFight } from '../../../shared/cloud/api/encounterFights.js';
import { readPersistedFight } from '../../encounterbuilder/state/storage.js';
import { failureMessage } from '../../../shared/ui/busyAction.js';

// The row of a fight the map has just written into the Encounter Builder in
// this browser (a dungeon room sent, an encounter launched, a scene's first
// creature): what a second screen, and the pieces' stat blocks and initiative,
// read it from. Its own attempt and never a fatal one — the fight runs from
// here whatever the database says — so a failure comes back as the sentence to
// tell the GM (`failure`, and why), and success as ''.
export async function saveFightOnline(instanceId, entry, failure) {
  try {
    await saveInstanceFight(instanceId, entry);
    return '';
  } catch (cause) {
    return failureMessage(failure, cause);
  }
}

// A fight launched before, put online only when its row is missing: an
// existing row is never overwritten from the map. Answers like the above.
export async function ensureFightOnline(instanceId, fightId, failure) {
  let online;
  try {
    online = await getInstanceFight(fightId);
  } catch (cause) {
    return failureMessage(failure, cause);
  }
  if (online) return '';
  const entry = readPersistedFight(instanceId, fightId);
  return entry ? saveFightOnline(instanceId, entry, failure) : '';
}
