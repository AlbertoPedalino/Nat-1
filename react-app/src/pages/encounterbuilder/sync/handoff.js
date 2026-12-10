// Sending an encounter to the builder from somewhere else in the app.
//
// The battle map rolls a dungeon and buys creatures for its rooms; those
// creatures are worth nothing until something is tracking their hit points. So
// the room is written into an Encounter Builder instance as a saved encounter
// and a fight — the same two records the builder writes when a GM launches one
// by hand — and the map then drops pieces that carry that fight's own reference.
// From the first round they are the same creatures on both screens.
//
// Everything here goes through the builder's own storage functions rather than
// touching its keys, so a change to how it stores things changes this too.

import { buildCombat, restoreFight } from '../../../shared/encounter/combat.js';
import { importableCombatants } from '../../../shared/vtt/tokens/encounterImport.js';
import {
  makeSavedEncounter, persistFights, persistLibrary, readPersistedFight, readPersistedInstance,
} from '../state/storage.js';
import { getInstance } from '../../../shared/instances/instanceStore.js';
import { changeEncounterMonsterCount, hydrateEncounterItems } from '../../../shared/bestiary/monsterUtils.js';
import { cardWithMonsters, fightCard } from '../state/libraryState.js';
import { freeId, makeFightEntry } from '../../../shared/encounter/fightRecord.js';
import { isFightSuperseded, listQuestNames } from '../../../shared/encounter/library.js';
import { DEFAULT_PARTY } from '../state/partyState.js';

// The builder's own lines for groups of creatures ({ monster, count }), added
// as the composer adds them.
export function encounterFromGroups(groups) {
  return (groups || [])
    .filter((group) => group?.monster?.name && group.count > 0)
    .reduce((items, group) => changeEncounterMonsterCount(items, group.monster, group.count), []);
}

// A party member linked to a sheet wears what the sheet says.
//
// The builder's party keeps a copy of the colour and the portrait, taken the day
// the character was imported. The sheet is where either is actually edited, so
// that copy goes stale — and a party typed in by hand never had them at all,
// which is how a character with a blue icon and a portrait arrived in the fight
// as the first colour of the palette with no face.
//
// The map has the campaign's roster in hand when it sends a room, so it is the
// one that can say. Only what the sheet actually carries is applied: a character
// who never picked a colour must not have the one the GM gave them overwritten
// with nothing.
export function withSheetIdentity(players, roster) {
  const bySheet = new Map((roster || [])
    .filter((entry) => entry?.characterId)
    .map((entry) => [String(entry.characterId), entry]));
  if (!bySheet.size) return players || [];

  return (players || []).map((player) => {
    const entry = player?.sourceId ? bySheet.get(String(player.sourceId)) : null;
    if (!entry) return player;
    return {
      ...player,
      ...(entry.color ? { iconColor: entry.color, color: entry.color } : {}),
      ...(entry.portraitPath ? { portraitPath: entry.portraitPath } : {}),
    };
  });
}

// Writes the encounter and the fight, and answers with what to point at them
// with. The players come from the instance's own party, so a fight rolled from
// the map has the same initiative order the builder would have given it.
export function sendEncounterToBuilder(instanceId, {
  name, quest = null, groups, monsters = [], roster = [],
} = {}) {
  if (!instanceId) throw new Error('There is no Encounter Builder linked to this map.');
  const encounter = encounterFromGroups(groups);
  if (!encounter.length) throw new Error('That room has no creatures to send.');

  const persisted = readPersistedInstance(instanceId, monsters);
  const party = persisted.partyData?.party || { ...DEFAULT_PARTY };
  const players = withSheetIdentity(persisted.partyData?.players || [], roster);

  const entry = makeSavedEncounter(name, encounter, party, quest);
  entry.id = freeId(entry.id, persisted.library);
  const library = [entry, ...(persisted.library || [])];

  const items = persisted.fightsData?.items || [];
  const combat = buildCombat(encounter, players, entry.id);
  combat.fightId = freeId(combat.fightId, items);
  combat.name = entry.name;
  // Stored exactly as a fight launched by hand, with its library card.
  const fightEntry = makeFightEntry(combat, { name: entry.name, encounterId: entry.id, encounter: entry });
  const fights = [fightEntry, ...items];

  persistLibrary(instanceId, library);
  // Not made active: the GM may be sending twenty rooms in a row, and each one
  // stealing the builder's current fight would be unusable.
  persistFights(instanceId, persisted.fightsData?.activeFightId || null, fights);

  return {
    instanceId,
    encounterId: entry.id,
    fightId: combat.fightId,
    name: entry.name,
    // The record the caller is expected to put in the database. Written here
    // too, because a browser with no account is still a browser running a game
    // — but the row is what a second device will read.
    entry: fightEntry,
    // The fight keeps the party — it is a combat, and initiative without the
    // characters is not one. What goes onto the map is the creatures only: the
    // players already have their own pieces there, and a second set of them
    // standing in the room they are about to walk into is nobody's intention.
    combatants: importableCombatants(combat),
  };
}

// A saved encounter launched from outside the builder.
//
// A creature is only worth placing once something is tracking its hit points,
// and that something is a fight: a saved encounter on its own is a shopping
// list. The battle map's import dialog is where a GM is when they find out the
// encounter they want was never launched, and sending them to the builder and
// back to launch it by hand is a trip that ends exactly here — so this does
// what the builder's own launch does, from wherever it is asked.
//
// The fight is not made active. The GM is placing pieces on a map, not opening
// the builder's combat view on some other screen.
export function launchLibraryEncounter(instanceId, encounterId, { monsters = [], roster = [] } = {}) {
  if (!instanceId) throw new Error('There is no Encounter Builder behind this encounter.');
  const persisted = readPersistedInstance(instanceId, monsters);
  const card = (persisted.library || [])
    .find((entry) => String(entry.id) === String(encounterId));
  if (!card) throw new Error('That encounter is no longer in the Encounter Builder.');

  // An encounter it already has a fight for is not launched again: that fight
  // is what the pieces on every other screen already point at, and a second one
  // would leave half the table tracking hit points nobody else can see. Unless
  // the card was saved again since: that fight holds the old creatures, and the
  // version the GM saved last is the one they mean to place.
  const items = persisted.fightsData?.items || [];
  const existing = items.find((fight) => (
    fight?.encounterId != null && String(fight.encounterId) === String(card.id)
    && !isFightSuperseded(card, fight)
  ));
  if (existing) {
    return {
      instanceId,
      encounterId: card.id,
      fightId: existing.id,
      name: existing.name || card.name,
      // Nothing new to write anywhere: the fight is already a record.
      entry: null,
      combatants: importableCombatants(restoreFight(existing, monsters)),
    };
  }

  const encounter = hydrateEncounterItems(card.encounter, monsters);
  const players = withSheetIdentity(persisted.partyData?.players || [], roster);
  const combat = buildCombat(encounter, players, card.id);
  if (!combat.combatants.length) throw new Error('That encounter has no creatures to place.');
  combat.fightId = freeId(combat.fightId, items);
  combat.name = card.name;
  const fightEntry = makeFightEntry(combat, { name: card.name, encounterId: card.id, encounter: card });
  // The fights of the old version go, as a launch in the builder drops them:
  // named on the way out, because their rows are the caller's to delete. Not
  // the one the builder is running, saved over mid-combat: it is left to finish.
  const activeFightId = persisted.fightsData?.activeFightId ?? null;
  const superseded = items.filter((fight) => (
    fight?.encounterId != null && String(fight.encounterId) === String(card.id)
    && isFightSuperseded(card, fight)
    && (activeFightId == null || String(fight.id) !== String(activeFightId))
  ));
  persistFights(
    instanceId,
    activeFightId,
    [fightEntry, ...items.filter((fight) => fight.id !== fightEntry.id && !superseded.includes(fight))],
  );

  return {
    instanceId,
    encounterId: card.id,
    fightId: combat.fightId,
    name: card.name,
    entry: fightEntry,
    supersededFightIds: superseded.map((fight) => fight.id),
    combatants: importableCombatants(combat),
  };
}

// Whether a record that points at a fight still points at anything.
//
// A dungeon room remembers the fight it was sent as, and that record lives in
// the scene — where a GM deleting the encounter in the builder cannot reach it.
// So the room went on claiming to have been sent, and sending it again did
// nothing: the answer is this, asked before the room is taken at its word.
//
//   'present'  — the fight is in this browser's copy of the instance.
//   'missing'  — the instance is here and the fight is not: it was deleted.
//   'unknown'  — this browser has never held that instance, so it cannot say.
export function localFightPresence(instanceId, fightId) {
  if (!instanceId || !fightId) return 'missing';
  if (!getInstance('encounters', instanceId)) return 'unknown';
  return readPersistedFight(instanceId, fightId) ? 'present' : 'missing';
}

// The card of a fight row the map adds `count` of `monster` to, with them in it
// (cardWithMonsters): the row's copy of the card, else — a fight from before
// every fight carried one — the card with its id in this browser's copy of
// the builder. Null when neither is to be had: the fight still takes them.
export function fightRowCardWithMonsters(row, monster, count, monsters = []) {
  if (!row) return null;
  const library = row.encounter ? [] : (readPersistedInstance(row.instance_id).library || []);
  const card = fightCard({ encounter: row.encounter, encounterId: row.encounter_id }, library);
  return cardWithMonsters(card, monster, count, monsters);
}

// The quests this browser's copy of a builder files its encounters under.
export function builderQuestNames(instanceId) {
  if (!instanceId) return [];
  return listQuestNames(readPersistedInstance(instanceId).library || []);
}
