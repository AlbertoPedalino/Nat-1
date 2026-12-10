import { absorbFightRoster, absorbFightTurn, buildCombat, autoFightName } from '../../../shared/encounter/combat.js';
import { freeId, makeFightEntry } from '../../../shared/encounter/fightRecord.js';
import { applySheetVitals } from '../../../shared/encounter/combatantVitals.js';
import { combatantToSheetPatch, resolveCombatVitals } from '../../../shared/encounter/sheetSync.js';
import { absorbMonsterVitals } from '../../../shared/encounter/fightVitals.js';

// The encounter builder's running fight: launching and closing it, writing it
// back into the fight list, and absorbing vitals and turns that changed
// elsewhere (character sheets, the battle map).

// A character's vitals from their sheet: into the party and the running fight.
// Saved fights take them when they are resumed (fight/restore).
export function syncCombatantVitals(state, sourceId, vitals) {
  const cacheChanged = JSON.stringify(state.characterVitals?.[sourceId]) !== JSON.stringify(vitals);
  let changed = cacheChanged;
  const players = state.players.map((player) => {
    if (String(player.sourceId || '') !== String(sourceId)) return player;
    const resolved = resolveCombatVitals(player, vitals);
    const patch = { ...combatantToSheetPatch(resolved), hpMax: resolved.hpMax };
    if (Object.keys(patch).every((key) => JSON.stringify(player[key]) === JSON.stringify(patch[key]))) return player;
    changed = true;
    return { ...player, ...patch };
  });
  const combat = state.combat ? applySheetVitals(state.combat, sourceId, vitals) : null;
  if (combat !== state.combat) changed = true;
  return changed ? {
    ...state, players, combat,
    characterVitals: cacheChanged ? { ...state.characterVitals, [sourceId]: vitals } : state.characterVitals,
  } : state;
}

// What the fight's database row says about the fight on screen, through
// `absorb(combat)`; any other fight is not ours to apply. The same combat back
// answers with the same state, so absorbing the echo of our own write neither
// re-renders nor saves.
function absorbIntoActiveFight(state, fightId, absorb) {
  if (!state.combat || fightId == null || String(state.combat.fightId) !== String(fightId)) return state;
  const combat = absorb(state.combat);
  return combat === state.combat ? state : withCombat(state, combat);
}

// Enemy vitals, the row being the only authority for them.
export function absorbFightVitals(state, fightId, fight) {
  return absorbIntoActiveFight(state, fightId, (combat) => absorbMonsterVitals(combat, fight));
}

// The turn, when the battle map moved it.
export function absorbActiveFightTurn(state, fightId, fight) {
  return absorbIntoActiveFight(state, fightId, (combat) => absorbFightTurn(combat, fight));
}

// The creatures that joined the fight on the battle map.
export function absorbActiveFightRoster(state, fightId, fight, monsters) {
  return absorbIntoActiveFight(state, fightId, (combat) => absorbFightRoster(combat, fight, monsters));
}

// Every launch is of a library card (`entry`: the composer's just saved, or one
// launched from the Library), so the fight can always be resumed from there.
// The composer is left as it is. `initiative`: the optional per-creature
// advantage/disadvantage chosen in the launch panel (initiativeRoster keys); a
// plain Launch passes none.
export function launchCombat(state, encounter, entry, initiative = {}) {
  const combat = buildCombat(encounter, state.players, entry.id, Math.random, { initiative: initiative || {} });
  combat.fightId = freeId(combat.fightId, state.fights);
  combat.name = entry.name || autoFightName(combat.combatants);
  return withCombat(state, combat, { view: 'combat' });
}

export function withCombat(state, combat, patch = {}) {
  const existing = (state.fights || []).find((fight) => fight.id === combat.fightId);
  const fightEntry = makeFightEntry(combat, {
    name: existing?.name || combat.name || autoFightName(combat.combatants),
    encounterId: combat.encounterId || null,
    // The library card a fight sent from the battle map carries is kept across
    // a launch: dropping it here would clear the column on the next save, and
    // the fight would go dark on every other screen.
    encounter: existing?.encounter || null,
  });
  // Keep one fight per encounter: a fresh launch supersedes the previous fight.
  const fights = [fightEntry, ...state.fights.filter((fight) => (
    fight.id !== fightEntry.id
    && !(fightEntry.encounterId != null && fight.encounterId === fightEntry.encounterId)
  ))];
  return {
    ...state,
    ...patch,
    combat,
    fights,
    activeFightId: fightEntry.id,
  };
}

// Closing only drops the fight as the active one: its snapshot stays in
// `fights`, so a fight whose encounter is in the library can still be resumed
// from there. Nothing is deleted here.
export function closeCombat(state) {
  if (!state.combat) return state;
  return {
    ...state,
    combat: null,
    activeFightId: null,
    view: 'builder',
    selectedStatblock: null,
  };
}
