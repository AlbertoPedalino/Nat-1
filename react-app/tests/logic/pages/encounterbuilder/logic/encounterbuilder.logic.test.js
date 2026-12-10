import test from 'node:test';
import { libraryCardUpdates } from '../../../../../src/shared/encounter/fightRecord.js';
import { isFightSuperseded } from '../../../../../src/shared/encounter/library.js';
import { customCreature } from '../../../../../src/shared/bestiary/customCreature.js';
import assert from 'node:assert/strict';

test('cloud card versions merge once and hydration repairs existing duplicates', () => {
  const old = { id: 500, name: 'Wolves', updatedAt: 10 };
  const latest = { ...old, updatedAt: 20, name: 'Wolves (5)' };
  const cards = libraryCardUpdates([{ encounter: old }, { encounter: latest }], []);
  const merged = encounterReducer(createInitialState(), { type: 'absorbExternal', library: cards });
  assert.deepEqual(merged.library, [latest]);
  const hydrated = encounterReducer(createInitialState(), {
    type: 'hydrateStorage', payload: { library: [latest, old] }, monsters: [],
  });
  assert.deepEqual(hydrated.library, [latest]);
  const repaired = encounterReducer({ ...merged, library: [latest, old] }, {
    type: 'absorbExternal', library: [old],
  });
  assert.deepEqual(repaired.library, [latest]);
});
import { calculateDifficulty } from '../../../../../src/pages/encounterbuilder/builder/difficulty.js';
import {
  buildCombat, initiativeRoster, joinMonstersToFight, restoreFight, snapshotFight,
} from '../../../../../src/shared/encounter/combat.js';
import { nextTurn, prevTurn, rerollInitiative } from '../../../../../src/shared/encounter/initiative.js';
import {
  addCombatantEffect, applySheetVitals, clearCombatantConditions, clearCombatantEffects, applyHpCommand, removeCombatantEffect, setDeathSave, toggleCombatantCondition,
} from '../../../../../src/shared/encounter/combatantVitals.js';
import { effectId } from '../../../../../src/shared/character/combat/combatEffects.js';
import { rollDice, rollDiceFormula } from '../../../../../src/shared/character/dice/rollNotation.js';
import {
  buildFumbleFormula,
  createDefaultFumbleTables,
  fumbleResultValues,
  getFumbleRange,
  normalizeFumbleTables,
} from '../../../../../src/pages/encounterbuilder/rolls/fumbles.js';
import {
  createDefaultNegotiation,
  negotiationStatus,
  normalizeNegotiation,
  resolveNegotiation,
} from '../../../../../src/pages/encounterbuilder/negotiation/negotiation.js';
import {
  groupLibraryByQuest, isFightResumable, listQuestNames, mergeLibrary,
} from '../../../../../src/shared/encounter/library.js';
import { cleanToText, parseCleanTokens } from '../../../../../src/shared/bestiary/markup.js';
import { isEncounterMonster, resolveLegendaryGroups } from '../../../../../src/shared/bestiary/bestiary.js';
import { crPB } from '../../../../../src/shared/bestiary/challengeRating.js';
import { SYNCED_DATA_KEYS } from '../../../../../src/shared/character/combat/vitals.js';
import {
  combatantToSheetPatch, resolveCombatVitals, sheetPatchKey, sheetVitalsToCombat, sheetVitalsToSheetPatch,
} from '../../../../../src/shared/encounter/sheetSync.js';
import {
  createInitialState, encounterReducer,
} from '../../../../../src/pages/encounterbuilder/state/reducer.js';
import { makeSavedEncounter } from '../../../../../src/pages/encounterbuilder/state/storage.js';
import { SYNCED_VITALS } from '../../../../../src/shared/character/combat/vitals.js';
import { toEncounterPlayer } from '../../../../../src/pages/encounterbuilder/campaign/campaignPlayer.js';

test('editing a loaded encounter updates its identity and keeps its resumable fight', () => {
  const goblin = { name: 'Goblin', source: 'MM', cr: '1/4' };
  const ogre = { name: 'Ogre', source: 'MM', cr: '2' };
  const entry = {
    id: 7, name: 'Ambush', createdAt: '2025-01-01T00:00:00.000Z', quest: 'Old Road',
    encounter: [{ id: 'goblin', name: 'Goblin', source: 'MM', qty: 1 }],
  };
  const other = { id: 8, name: 'Other encounter' };
  const fight = { id: 9, encounterId: 7, fight: { round: 3, combatants: [] } };
  let state = encounterReducer({ ...createInitialState(), library: [entry, other], fights: [fight] }, {
    type: 'loadLibraryEncounter', entry, monsters: [goblin, ogre],
  });
  for (const action of [
    { type: 'changeMonsterQty', id: 'goblin', delta: 1 },
    { type: 'addMonster', monster: goblin },
    { type: 'addMonster', monster: ogre },
    { type: 'removeEncounterItem', id: 'goblin' },
    { type: 'setEncounterName', value: 'Ogre ambush' },
    { type: 'setEncounterQuest', quest: 'New Road' },
    { type: 'setPartyLevel', value: 8 },
  ]) {
    state = encounterReducer(state, action);
    assert.equal(state.currentEncounterId, entry.id);
  }
  const updated = makeSavedEncounter(state.encounterName, state.encounter, state.party, state.encounterQuest, entry);
  state = encounterReducer(state, { type: 'saveEncounterToLibrary', entry: updated });
  assert.equal(state.library.length, 2);
  assert.equal(updated.id, entry.id);
  assert.equal(updated.createdAt, entry.createdAt);
  assert.equal(updated.name, 'Ogre ambush');
  assert.equal(updated.quest, 'New Road');
  assert.equal(updated.partyLevel, 8);
  assert.equal(updated.totalXp, 450);
  assert.deepEqual(updated.encounter.map((item) => item.name), ['Ogre']);
  // Updated in the library, the composer is emptied for the next encounter.
  assert.equal(state.library[0].name, 'Ogre ambush');
  assert.equal(state.encounterName, '');
  assert.equal(state.encounterQuest, null);
  assert.deepEqual(state.encounter, []);
  assert.equal(state.currentEncounterId, null);
  assert.equal(state.library[1], other);
  // The fight of the old version is superseded by the save, not kept beside it.
  assert.deepEqual(state.fights, []);
  state = encounterReducer(state, { type: 'saveEncounterToLibrary', entry: updated });
  assert.equal(state.library.length, 2);
});

test('saving over an encounter leaves the fight being run, and fights of other encounters', () => {
  const entry = { id: 7, name: 'Wolves', encounter: [] };
  const running = { id: 9, encounterId: 7, fight: { combatants: [] } };
  const old = { id: 8, encounterId: 7, fight: { combatants: [] } };
  const elsewhere = { id: 10, encounterId: 11, fight: { combatants: [] } };
  const state = encounterReducer(
    { ...createInitialState(), library: [entry], fights: [running, old, elsewhere], activeFightId: 9 },
    { type: 'saveEncounterToLibrary', entry: { ...entry, name: 'Wolves again' } },
  );
  assert.deepEqual(state.fights.map((fight) => fight.id), [9, 10]);
});

test('quantity removal and an empty draft keep the loaded encounter identity', () => {
  let state = {
    ...createInitialState(), currentEncounterId: 7,
    encounter: [{ id: 'goblin', qty: 1 }],
  };
  state = encounterReducer(state, { type: 'changeMonsterQty', id: 'goblin', delta: -1 });
  assert.equal(state.encounter.length, 0);
  assert.equal(state.currentEncounterId, 7);
  state = encounterReducer(state, { type: 'addMonster', monster: { name: 'Ogre', source: 'MM', cr: '2' } });
  assert.equal(state.currentEncounterId, 7);
});

test('deleting the current library encounter or clearing the library detaches the draft', () => {
  const state = { ...createInitialState(), currentEncounterId: 7, library: [{ id: 7 }, { id: 8 }] };
  assert.equal(encounterReducer(state, { type: 'deleteLibraryEncounter', id: 8 }).currentEncounterId, 7);
  assert.equal(encounterReducer(state, { type: 'deleteLibraryEncounter', id: 7 }).currentEncounterId, null);
  assert.equal(encounterReducer(state, { type: 'clearLibrary' }).currentEncounterId, null);
});

test('an encounter keeps its selected quest when saved and loaded', () => {
  const quest = 'The Missing Caravan';
  const entry = { id: 7, name: 'Road ambush', encounter: [], quest };
  let state = encounterReducer(createInitialState(), {
    type: 'setEncounterQuest',
    quest: '  The   Missing Caravan  ',
  });

  state = encounterReducer(state, { type: 'saveEncounterToLibrary', entry });
  assert.equal(state.library[0].quest, quest);
  assert.equal(state.encounterQuest, null);

  state = encounterReducer(state, { type: 'loadLibraryEncounter', entry, monsters: [] });
  assert.equal(state.encounterQuest, quest);
});

test('an unassigned library encounter can be assigned to a normalized quest', () => {
  const unassigned = { id: 7, name: 'Road ambush', encounter: [], quest: null };
  const other = { id: 8, name: 'Bridge guard', encounter: [], quest: 'Old Road' };
  const initial = {
    ...createInitialState(),
    library: [unassigned, other],
    currentEncounterId: unassigned.id,
  };

  const state = encounterReducer(initial, {
    type: 'assignEncounterQuest',
    id: unassigned.id,
    quest: '  The   Missing Caravan  ',
  });

  assert.equal(state.library[0].quest, 'The Missing Caravan');
  assert.equal(state.library[1], other);
  assert.equal(state.encounterQuest, 'The Missing Caravan');
});

test('library encounters are grouped by quest with unassigned entries last', () => {
  const questA = { enc: { id: 1, quest: 'Ashes of Winter' } };
  const questB = { enc: { id: 2, quest: 'Broken Crown' } };
  const anotherQuestA = { enc: { id: 3, quest: 'Ashes of Winter' } };
  const unassigned = { enc: { id: 4 } };

  assert.deepEqual(groupLibraryByQuest([
    questB,
    unassigned,
    questA,
    anotherQuestA,
  ]), [
    { quest: 'Ashes of Winter', items: [questA, anotherQuestA] },
    { quest: 'Broken Crown', items: [questB] },
    { quest: '', items: [unassigned] },
  ]);
});

test('quest choices are unique, trimmed, and alphabetical', () => {
  assert.deepEqual(listQuestNames([
    { quest: 'Broken Crown' },
    { quest: '  Ashes of Winter ' },
    { quest: null },
    { quest: 'Broken Crown' },
  ]), ['Ashes of Winter', 'Broken Crown']);
});

test('difficulty uses raw monster XP without encounter multiplier', () => {
  const result = calculateDifficulty([{ xp: 200, qty: 2 }], { count: 4, level: 1 });
  assert.equal(result.totalXp, 400);
  assert.equal(result.label, 'High');
  assert.deepEqual(result.thresholds, [200, 300, 400, 600]);
});

test('combat initiative builds monsters and players then skips dead on next turn', () => {
  const rolls = [0, 0.95, 0.2];
  const rng = () => rolls.shift() ?? 0;
  const monster = { name: 'Skeleton', source: 'XMM', dex: 14, ac: [13], hp: { average: 13 } };
  const combat = buildCombat([{ qty: 2, monsterData: monster }], [{ name: 'Aria', initMod: 1, ac: 15, hpMax: 22 }], 123, rng);
  assert.equal(combat.combatants.length, 3);
  assert.equal(combat.round, 1);
  // A party member typed into the encounter carries hpMax and nothing else:
  // launching the fight must start them undamaged, not at 0 HP.
  const aria = combat.combatants.find((c) => c.name === 'Aria');
  assert.equal(aria.hpCurrent, 22);
  assert.equal(aria.hpMax, 22);
  assert.equal(aria.isDead, false);
  const current = combat.combatants[combat.currentTurn];
  const deadCombat = { ...combat, combatants: combat.combatants.map((c) => (c.id === current.id ? { ...c, isDead: true } : c)) };
  const advanced = nextTurn(deadCombat);
  assert.notEqual(advanced.combatants[advanced.currentTurn].id, current.id);
});

test('vitals resolve to full HP when no current HP is known anywhere', () => {
  // Number(null) === 0, so an absent current HP used to survive the clamp as a
  // finite 0 and beat the hpMax fallback.
  assert.equal(resolveCombatVitals({ hpMax: 30 }, { hpMax: 30 }).hpCurrent, 30);
  assert.equal(resolveCombatVitals({}, {}).hpCurrent, 10); // no hpMax anywhere -> default 10
  // A known current HP still wins, including a legitimate 0.
  assert.equal(resolveCombatVitals({ hpMax: 30 }, { hpMax: 30, currentHP: 4 }).hpCurrent, 4);
  assert.equal(resolveCombatVitals({ hpMax: 30 }, { hpMax: 30, currentHP: 0 }).hpCurrent, 0);
  // Combatant-side value is the fallback when inbound vitals omit it.
  assert.equal(resolveCombatVitals({ hpMax: 30, hpCurrent: 12 }, {}).hpCurrent, 12);
});

test('sheet sync mappers clamp and keep the sheet patch shallow', () => {
  assert.deepEqual(sheetVitalsToCombat({
    currentHP: 99,
    maxHP: 12,
    tempHP: '7',
    deathSaves: { success: 5, fail: -2 },
  }), {
    hpMax: 12,
    hpCurrent: 12,
    tempHP: 7,
    maxHPBonus: 0,
    // null, not []: this payload carries no opinion about conditions, and the
    // difference is what stops it from wiping the combat's own.
    activeConditions: null,
    activeEffects: null,
    deathSaves: { success: 3, fail: 0 },
  });

  const patch = combatantToSheetPatch({
    hpCurrent: -4,
    hpMax: 22,
    tempHP: 3,
    deathSaves: { success: 2, fail: 9 },
  });
  assert.deepEqual(patch, {
    currentHP: 0,
    tempHP: 3,
    maxHPBonus: 0,
    activeConditions: [],
    activeEffects: [],
    deathSaves: { success: 2, fail: 3 },
  });
  assert.equal(Object.hasOwn(patch, 'maxHP'), false);
  assert.deepEqual(sheetVitalsToSheetPatch({
    currentHP: 40,
    maxHP: 18,
    tempHP: '2',
    deathSaves: { success: 1, fail: 9 },
  }), {
    currentHP: 18,
    tempHP: 2,
    maxHPBonus: 0,
    activeConditions: [],
    activeEffects: [],
    deathSaves: { success: 1, fail: 3 },
  });
  assert.equal(sheetPatchKey(patch), sheetPatchKey({
    deathSaves: { fail: 3, success: 2 },
    tempHP: 3,
    maxHPBonus: 0,
    currentHP: 0,
  }));
});

test('combat launch seeds linked players from sheet current HP and death saves', () => {
  const combat = buildCombat([], [{
    name: 'Aria',
    sourceId: 'char-1',
    campaignId: 'camp-1',
    initMod: 1,
    ac: 15,
    hpMax: 22,
    currentHP: 7,
    tempHP: 4,
    deathSaves: { success: 2, fail: 1 },
  }], 123, () => 0);

  assert.equal(combat.combatants.length, 1);
  assert.equal(combat.combatants[0].hpCurrent, 7);
  assert.equal(combat.combatants[0].tempHP, 4);
  assert.deepEqual(combat.combatants[0].deathSaves, { success: 2, fail: 1 });
});

test('fumble tables start as editable 1d6 categories with the supplied entries', () => {
  const tables = createDefaultFumbleTables();
  assert.deepEqual(Object.keys(tables), ['melee', 'spell', 'social', 'skillExploration']);
  assert.deepEqual(tables.melee.dice, { 6: 1 });
  assert.deepEqual(fumbleResultValues(tables.spell.dice), [1, 2, 3, 4, 5, 6]);
  assert.equal(tables.spell.entries[3], 'Wrong target.');
  assert.equal(tables.spell.entries[4], 'Half effect.');
  assert.equal(tables.skillExploration.entries[6], "You're stuck for 1 round.");
});

test('fumble dice combinations derive the correct minimum, maximum, and formula', () => {
  const dice = { 6: 2, 8: 1 };
  assert.equal(buildFumbleFormula(dice), '2d6+1d8');
  assert.deepEqual(getFumbleRange(dice), { min: 3, max: 20, count: 18 });
  assert.deepEqual(fumbleResultValues({ 4: 3 }), [3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
});

test('normalizing saved fumbles preserves hidden and deliberately blank entries', () => {
  const tables = normalizeFumbleTables({
    melee: {
      dice: { 6: 2 },
      entries: { 1: 'Hidden but preserved', 2: '', 12: 'Maximum' },
    },
  });
  assert.deepEqual(tables.melee.dice, { 6: 2 });
  assert.equal(tables.melee.entries[1], 'Hidden but preserved');
  assert.equal(tables.melee.entries[2], '');
  assert.equal(tables.melee.entries[12], 'Maximum');
  assert.equal(tables.spell.entries[1], 'The spell hits a random creature in range.');
});

test('fumble reducer edits dice and entries and can reset one category', () => {
  let state = createInitialState();
  state = encounterReducer(state, {
    type: 'setFumbleDice',
    categoryId: 'social',
    dice: { 6: 2, 8: 1 },
  });
  state = encounterReducer(state, {
    type: 'setFumbleEntry',
    categoryId: 'social',
    result: 20,
    value: 'A custom consequence.',
  });
  assert.equal(buildFumbleFormula(state.fumbleTables.social.dice), '2d6+1d8');
  assert.equal(state.fumbleTables.social.entries[20], 'A custom consequence.');

  state = encounterReducer(state, { type: 'resetFumbleCategory', categoryId: 'social' });
  assert.deepEqual(state.fumbleTables.social.dice, { 6: 1 });
  assert.equal(state.fumbleTables.social.entries[6], 'The worst possible person overhears.');
  assert.equal(state.fumbleTables.social.entries[20], undefined);
});

test('negotiation attitudes use the configured initial patience and interest', () => {
  assert.deepEqual(createDefaultNegotiation('hostile'), {
    attitude: 'hostile',
    threshold: null,
    patience: 2,
    interest: 1,
  });
  assert.deepEqual(createDefaultNegotiation('neutral'), {
    attitude: 'neutral',
    threshold: null,
    patience: 3,
    interest: 2,
  });
  assert.deepEqual(createDefaultNegotiation('friendly'), {
    attitude: 'friendly',
    threshold: null,
    patience: 4,
    interest: 3,
  });
});

test('negotiation checks apply standard and critical deltas with bounded meters', () => {
  const neutral = createDefaultNegotiation('neutral', 15);
  assert.deepEqual(resolveNegotiation(neutral, 'passed'), {
    ...neutral,
    interest: 3,
  });
  assert.deepEqual(resolveNegotiation(neutral, 'failed'), {
    ...neutral,
    patience: 2,
    interest: 1,
  });
  assert.deepEqual(resolveNegotiation(neutral, 'criticalSuccess'), {
    ...neutral,
    interest: 5,
  });
  assert.deepEqual(resolveNegotiation(neutral, 'criticalFailure'), {
    ...neutral,
    patience: 1,
    interest: 1,
  });
});

test('negotiation concludes at zero patience or five interest and then stops changing', () => {
  const noPatience = resolveNegotiation(createDefaultNegotiation('hostile'), 'criticalFailure');
  assert.deepEqual(negotiationStatus(noPatience), {
    ended: true,
    reason: 'Patience exhausted.',
    result: 'No, with negative consequences.',
  });
  assert.deepEqual(resolveNegotiation(noPatience, 'criticalSuccess'), noPatience);

  const maxInterest = resolveNegotiation(createDefaultNegotiation('friendly'), 'criticalSuccess');
  assert.equal(maxInterest.interest, 5);
  assert.deepEqual(negotiationStatus(maxInterest), {
    ended: true,
    reason: 'Maximum interest reached.',
    result: 'Yes, with positive consequences.',
  });
});

test('negotiation reducer preserves threshold across attitude changes and reset', () => {
  let state = createInitialState();
  state = encounterReducer(state, { type: 'setNegotiationThreshold', value: 17 });
  state = encounterReducer(state, { type: 'setNegotiationAttitude', attitude: 'hostile' });
  assert.deepEqual(state.negotiation, {
    attitude: 'hostile',
    threshold: 17,
    patience: 2,
    interest: 1,
  });
  state = encounterReducer(state, { type: 'resolveNegotiation', outcome: 'passed' });
  assert.equal(state.negotiation.interest, 2);
  state = encounterReducer(state, { type: 'resetNegotiation' });
  assert.deepEqual(state.negotiation, {
    attitude: 'hostile',
    threshold: 17,
    patience: 2,
    interest: 1,
  });
  assert.equal(normalizeNegotiation({ attitude: 'friendly', threshold: 500 }).threshold, 99);
});

test('campaign-imported players can be removed from the encounter party', () => {
  let state = createInitialState();
  state = encounterReducer(state, {
    type: 'importCampaignPlayers',
    players: [
      { sourceId: 'char-1', campaignId: 'camp-1', name: 'Aria', level: 5, initMod: 2, ac: 15, hpMax: 30 },
      { sourceId: 'char-2', campaignId: 'camp-1', name: 'Borin', level: 5, initMod: 0, ac: 18, hpMax: 42 },
    ],
  });

  state = encounterReducer(state, { type: 'removePlayer', index: 0 });

  assert.deepEqual(state.players.map((player) => player.sourceId), ['char-2']);
  assert.equal(state.party.count, 1);
  assert.match(state.campaignNotice, /Aria removed from encounter/);
});

test('temp HP mutator clamps and fight snapshots preserve temp HP', () => {
  const combat = {
    fightId: 42,
    combatants: [{
      id: 1,
      name: 'Aria',
      type: 'player',
      sourceId: 'char-1',
      initiative: 10,
      initMod: 1,
      hpCurrent: 8,
      hpMax: 12,
      tempHP: 5,
      ac: 15,
      deathSaves: { success: 0, fail: 0 },
      isDead: false,
    }],
    currentTurn: 0,
    round: 1,
  };
  const clamped = applyHpCommand(combat, 1, { type: 'setTempHp', value: -12 });
  assert.equal(clamped.combatants[0].tempHP, 0);

  const restored = restoreFight({ id: 42, fight: snapshotFight(applyHpCommand(combat, 1, { type: 'setTempHp', value: 9 })) }, []);
  assert.equal(restored.combatants[0].tempHP, 9);
});

test('applySheetVitals syncs linked PCs with max HP reclamp and idempotence', () => {
  const combat = {
    combatants: [
      {
        id: 1,
        type: 'player',
        sourceId: 'char-1',
        hpCurrent: 18,
        hpMax: 20,
        tempHP: 3,
        deathSaves: { success: 0, fail: 0 },
        isDead: false,
      },
      {
        id: 2,
        type: 'player',
        sourceId: null,
        hpCurrent: 6,
        hpMax: 6,
        tempHP: 0,
        deathSaves: { success: 0, fail: 0 },
        isDead: false,
      },
    ],
    currentTurn: 0,
    round: 1,
  };

  const synced = applySheetVitals(combat, 'char-1', {
    currentHP: 99,
    maxHP: 12,
    tempHP: -4,
    deathSaves: { success: 2, fail: 4 },
  });
  assert.equal(synced.combatants[0].hpMax, 12);
  assert.equal(synced.combatants[0].hpCurrent, 12);
  assert.equal(synced.combatants[0].tempHP, 0);
  assert.deepEqual(synced.combatants[0].deathSaves, { success: 2, fail: 3 });
  assert.equal(synced.combatants[0].isDead, false);
  assert.equal(synced.combatants[1], combat.combatants[1]);

  const failed = applySheetVitals(synced, 'char-1', {
    currentHP: 0,
    maxHP: 12,
    tempHP: 5,
    deathSaves: { fail: 3 },
  });
  assert.equal(failed.combatants[0].isDead, true);
  assert.equal(applySheetVitals(failed, 'char-1', {
    currentHP: 0,
    maxHP: 12,
    tempHP: 5,
    deathSaves: { fail: 3 },
  }), failed);
  assert.equal(applySheetVitals(failed, 'missing', { currentHP: 7, maxHP: 7 }), failed);
});

test('hp and death saves preserve player death-save flow', () => {
  const combat = {
    combatants: [{ id: 1, type: 'player', hpCurrent: 5, hpMax: 10, deathSaves: { success: 0, fail: 0 }, isDead: false }],
    currentTurn: 0,
    round: 1,
  };
  const down = applyHpCommand(combat, 1, { type: 'modifyHp', delta: -10 });
  assert.equal(down.combatants[0].hpCurrent, 0);
  assert.equal(down.combatants[0].isDead, false);
  const failed = setDeathSave(setDeathSave(setDeathSave(down, 1, 'fail', 1), 1, 'fail', 2), 1, 'fail', 3);
  assert.equal(failed.combatants[0].isDead, true);
  const healed = applyHpCommand(failed, 1, { type: 'modifyHp', delta: 4 });
  assert.deepEqual(healed.combatants[0].deathSaves, { success: 0, fail: 0 });
  assert.equal(healed.combatants[0].isDead, false);
});

test('Dead follows monster HP and player death saves in both directions', () => {
  const monsterCombat = {
    combatants: [{ id: 1, type: 'monster', hpCurrent: 7, hpMax: 7, activeConditions: [], isDead: false }],
  };
  const killedMonster = applyHpCommand(monsterCombat, 1, { type: 'modifyHp', delta: -7 });
  assert.equal(killedMonster.combatants[0].isDead, true);
  assert.deepEqual(killedMonster.combatants[0].activeConditions, ['dead']);
  const revivedMonster = toggleCombatantCondition(killedMonster, 1, 'dead');
  assert.equal(revivedMonster.combatants[0].hpCurrent, 1);
  assert.equal(revivedMonster.combatants[0].isDead, false);

  const playerCombat = {
    combatants: [{
      id: 2,
      type: 'player',
      hpCurrent: 0,
      hpMax: 20,
      deathSaves: { success: 0, fail: 2 },
      activeConditions: [],
      isDead: false,
    }],
  };
  const deadPlayer = setDeathSave(playerCombat, 2, 'fail', 3);
  assert.equal(deadPlayer.combatants[0].isDead, true);
  assert.deepEqual(deadPlayer.combatants[0].activeConditions, ['dead']);
  const revivedPlayer = toggleCombatantCondition(deadPlayer, 2, 'dead');
  assert.equal(revivedPlayer.combatants[0].hpCurrent, 1);
  assert.deepEqual(revivedPlayer.combatants[0].deathSaves, { success: 0, fail: 0 });
});

test('dice parses formulas and d20 modifiers', () => {
  const rng = () => 0;
  assert.deepEqual(rollDiceFormula('2d6+3', rng), {
    result: 5,
    maxResult: 15,
    naturalD20: null,
    rolls: [{ v: 1, faces: 6 }, { v: 1, faces: 6 }],
    mathStr: '2d6 [1, 1] + 3',
  });
  // A natural only where one d20 added to the total is the roll (naturalD20).
  assert.equal(rollDiceFormula('1d20+5', rng).naturalD20, 1);
  for (const formula of ['2d20', '1d20+1d6', '-1d20+5']) {
    assert.equal(rollDiceFormula(formula, rng).naturalD20, null, formula);
  }
  assert.deepEqual(rollDiceFormula('-1d20+5', rng).rolls, [{ v: 1, faces: 20, sign: -1 }]);
  const attack = rollDice('+5', 'Attack', rng);
  assert.equal(attack.result, 6);
  assert.equal(attack.naturalD20, 1);
  assert.equal(attack.cls, 'nat1');
});

test('a d20 test rolls two dice with advantage or disadvantage and keeps the right one', () => {
  const faces = [0.5, 0.2]; // 11, then 5
  const rngFor = () => { let i = 0; return () => faces[i++ % faces.length]; };
  const adv = rollDice('+3', 'Attack Roll', rngFor(), { advantage: true });
  assert.equal(adv.result, 14);
  assert.equal(adv.mode, 'advantage');
  assert.deepEqual(adv.rolls, [{ v: 11, faces: 20, kept: true }, { v: 5, faces: 20, kept: false }]);
  assert.equal(adv.bonus, 3);
  assert.equal(adv.naturalD20, 11);
  const dis = rollDice('+3', 'Attack Roll', rngFor(), { advantage: false });
  assert.equal(dis.result, 8);
  assert.deepEqual(dis.rolls.map((die) => die.kept), [false, true]);
  // A straight roll and a dice formula are unchanged.
  assert.equal(rollDice('+3', 'Attack Roll', rngFor()).rolls, undefined);
  assert.equal(rollDice('2d6', 'Damage', rngFor(), { advantage: true }).mode, undefined);
});

test('markup converts 5etools tags into safe tokens', () => {
  const tokens = parseCleanTokens('Hit: {@hit 7}, damage {@damage 2d6+3}, spell {@spell fireball|xphb|Fireball}.');
  assert.equal(tokens.some((token) => token.type === 'roll' && token.notation === '+7'), true);
  assert.equal(tokens.some((token) => token.type === 'roll' && token.notation === '2d6+3'), true);
  assert.equal(tokens.some((token) => token.type === 'link' && token.text === 'Fireball'), true);
  assert.equal(cleanToText('{@actSave dex} {@actSaveFail 1}'), 'Dexterity Saving Throw: First Failure:');
});

test('legendary group copy inheritance applies array mods', () => {
  const groups = resolveLegendaryGroups({
    legendaryGroup: [
      { name: 'Base', source: 'XMM', lairActions: ['a'], regionalEffects: ['b'] },
      {
        name: 'Child',
        source: 'XMM',
        _copy: {
          name: 'Base',
          source: 'XMM',
          _mod: { lairActions: { mode: 'appendArr', items: ['c'] } },
        },
      },
    ],
  });
  assert.deepEqual(groups.get('XMM__Child').lairActions, ['a', 'c']);
  assert.deepEqual(groups.get('XMM__Child').regionalEffects, ['b']);
});

test('encounter bestiary accepts AU and AUD monsters but rejects summon templates without CR', () => {
  assert.equal(isEncounterMonster({ name: 'Spellguard', source: 'AU', cr: '5' }), true);
  assert.equal(isEncounterMonster({ name: 'Abveku', source: 'AUD', cr: '14' }), true);
  assert.equal(isEncounterMonster({ name: 'Battle Familiar', source: 'AU', summonedBySpell: 'Battle Familiar|AU' }), false);
  assert.equal(isEncounterMonster({ name: 'Legacy Creature', source: 'MM', cr: '1' }), false);
});

test('proficiency bonus follows challenge rating in steps of four', () => {
  assert.deepEqual(['0', '1/8', '1/2', '4'].map(crPB), [2, 2, 2, 2]);
  assert.deepEqual(['5', '8', '9', '16', '17', '20'].map(crPB), [3, 3, 4, 5, 6, 6]);
  assert.deepEqual(['21', '24', '25', '29', '30'].map(crPB), [7, 7, 8, 9, 9]);
  assert.equal(crPB({ cr: '13', lair: '14' }), 5);
  assert.equal(crPB(undefined), 2);
});

function combatWithOneCombatant(activeConditions = []) {
  const combat = buildCombat([], [{ name: 'Aria', initMod: 1, ac: 15, hpMax: 22 }], 1, () => 0.5);
  return {
    ...combat,
    combatants: combat.combatants.map((c) => ({ ...c, activeConditions })),
  };
}

test('combatants start a fight with no conditions', () => {
  const monster = { name: 'Goblin', cr: '1/4', hp: { average: 7 }, ac: 15, dex: 14 };
  const combat = buildCombat([{ qty: 1, monsterData: monster }], [{ name: 'Aria', hpMax: 22 }], 1, () => 0.5);
  for (const combatant of combat.combatants) {
    assert.deepEqual(combatant.activeConditions, [], `${combatant.name} started with conditions`);
  }
});

test('assigning a condition to a combatant applies its implied conditions', () => {
  const combat = combatWithOneCombatant();
  const id = combat.combatants[0].id;
  const next = toggleCombatantCondition(combat, id, 'unconscious');
  assert.deepEqual(next.combatants[0].activeConditions, ['incapacitated', 'prone', 'unconscious']);
});

test('toggling a condition twice removes it and leaves the rest of the fight alone', () => {
  const combat = combatWithOneCombatant();
  const id = combat.combatants[0].id;
  const on = toggleCombatantCondition(combat, id, 'poisoned');
  const off = toggleCombatantCondition(on, id, 'poisoned');
  assert.deepEqual(off.combatants[0].activeConditions, []);
  assert.equal(off.round, combat.round);
  assert.equal(off.currentTurn, combat.currentTurn);
});

// Exhaustion is graded and its level lives on the sheet, which the encounter
// does not sync. If a combat could drop the key, a round-trip would leave a
// player with an exhaustion level and nothing showing it.
test('a combat can neither set nor clear a synced exhaustion', () => {
  const combat = combatWithOneCombatant(['exhaustion', 'poisoned']);
  const id = combat.combatants[0].id;

  assert.equal(toggleCombatantCondition(combat, id, 'exhaustion'), combat);
  assert.deepEqual(clearCombatantConditions(combat, id).combatants[0].activeConditions, ['exhaustion']);
});

test('clearing conditions drops everything the encounter can set', () => {
  const combat = combatWithOneCombatant(['poisoned', 'prone', 'blinded']);
  const id = combat.combatants[0].id;
  assert.deepEqual(clearCombatantConditions(combat, id).combatants[0].activeConditions, []);
});

test('conditions ride the sheet sync so a GM call lands on the player sheet', () => {
  const patch = combatantToSheetPatch({ hpCurrent: 5, hpMax: 22, activeConditions: ['prone', 'prone', 'bogus'] });
  assert.deepEqual(patch.activeConditions, ['prone']);
  assert.deepEqual(sheetVitalsToCombat({ maxHP: 22, activeConditions: ['blinded'] }).activeConditions, ['blinded']);
});

test('a condition change is not mistaken for an echo of our own save', () => {
  const base = { currentHP: 5, tempHP: 0, maxHPBonus: 0, deathSaves: { success: 0, fail: 0 }, activeConditions: ['prone'] };
  assert.equal(sheetPatchKey(base), sheetPatchKey({ ...base, activeConditions: ['prone'] }));
  assert.notEqual(sheetPatchKey(base), sheetPatchKey({ ...base, activeConditions: ['prone', 'blinded'] }));
});

// A live sheet payload that says nothing about conditions must not be read as
// "no conditions". This wiped a GM's call the moment their own write echoed
// back through realtime.
test('vitals that omit conditions leave the combatant\'s own in place', () => {
  const combatant = { hpMax: 22, hpCurrent: 22, activeConditions: ['prone'] };
  assert.deepEqual(resolveCombatVitals(combatant, { hpMax: 22 }).activeConditions, ['prone']);
  assert.deepEqual(resolveCombatVitals(combatant, { hpMax: 22, currentHP: 10 }).activeConditions, ['prone']);
});

// An empty array is a real value: clearing every condition on the sheet has to
// reach the combat.
test('vitals carrying an empty condition list do clear the combatant', () => {
  const combatant = { hpMax: 22, hpCurrent: 22, activeConditions: ['prone'] };
  assert.deepEqual(resolveCombatVitals(combatant, { hpMax: 22, activeConditions: [] }).activeConditions, []);
});

test('inbound sheet conditions reach a linked player combatant', () => {
  const combat = buildCombat([], [{ name: 'Aria', sourceId: 'char-1', hpMax: 22 }], 1, () => 0.5);
  const synced = applySheetVitals(combat, 'char-1', { hpMax: 22, currentHP: 22, activeConditions: ['blinded'] });
  assert.deepEqual(synced.combatants[0].activeConditions, ['blinded']);

  // ...and an unrelated later update does not undo them.
  const afterHp = applySheetVitals(synced, 'char-1', { hpMax: 22, currentHP: 9 });
  assert.deepEqual(afterHp.combatants[0].activeConditions, ['blinded']);
  assert.equal(afterHp.combatants[0].hpCurrent, 9);
});

// The fight is snapshotted and restored on every persist cycle, so a field the
// snapshot forgets is a field the combat silently loses moments after it is set.
test('conditions survive a fight snapshot and restore', () => {
  const combat = buildCombat([], [{ name: 'Aria', sourceId: 'char-1', hpMax: 22 }], 1, () => 0.5);
  const id = combat.combatants[0].id;
  const withCondition = toggleCombatantCondition(combat, id, 'restrained');

  const restored = restoreFight({ id: 1, fight: snapshotFight(withCondition) }, []);
  assert.deepEqual(restored.combatants[0].activeConditions, ['restrained']);
});

test('a fight saved before conditions existed restores with an empty list', () => {
  const legacy = { id: 1, fight: { combatants: [{ id: 0, name: 'Aria', type: 'player', hpCurrent: 5, hpMax: 22 }], currentTurn: 0, round: 1 } };
  assert.deepEqual(restoreFight(legacy, []).combatants[0].activeConditions, []);
  assert.deepEqual(restoreFight(legacy, []).combatants[0].activeEffects, []);
});

test('combatants start a fight with no reminders', () => {
  const monster = { name: 'Goblin', cr: '1/4', hp: { average: 7 }, ac: 15, dex: 14 };
  const combat = buildCombat([{ qty: 1, monsterData: monster }], [{ name: 'Aria', hpMax: 22 }], 1, () => 0.5);
  for (const combatant of combat.combatants) {
    assert.deepEqual(combatant.activeEffects, [], `${combatant.name} started with reminders`);
  }
});

test('a reminder lands on one combatant and leaves the rest of the fight alone', () => {
  const combat = buildCombat([], [{ name: 'Aria', hpMax: 22 }, { name: 'Bran', hpMax: 20 }], 1, () => 0.5);
  const id = combat.combatants[0].id;
  const next = addCombatantEffect(combat, id, { text: 'Guidance' });
  assert.deepEqual(next.combatants[0].activeEffects, [{ key: 'custom', text: 'Guidance' }]);
  assert.deepEqual(next.combatants[1].activeEffects, []);
  assert.equal(next.round, combat.round);
  assert.equal(next.currentTurn, combat.currentTurn);
});

test('a reminder is added, removed by id, and cleared wholesale', () => {
  const combat = buildCombat([], [{ name: 'Aria', hpMax: 22 }], 1, () => 0.5);
  const id = combat.combatants[0].id;
  const withBoth = addCombatantEffect(addCombatantEffect(combat, id, { text: 'Guidance' }), id, { text: 'bleeding 1d4' });
  assert.equal(withBoth.combatants[0].activeEffects.length, 2);

  const second = withBoth.combatants[0].activeEffects[1];
  const removed = removeCombatantEffect(withBoth, id, effectId(second));
  assert.deepEqual(removed.combatants[0].activeEffects, [{ key: 'custom', text: 'Guidance' }]);
  assert.deepEqual(clearCombatantEffects(removed, id).combatants[0].activeEffects, []);
});

// A monster's reminders are in no registry, so the snapshot names them by hand —
// exactly the omission that lost conditions from every saved fight.
test('reminders survive a fight snapshot and restore', () => {
  const combat = buildCombat([], [{ name: 'Aria', sourceId: 'char-1', hpMax: 22 }], 1, () => 0.5);
  const id = combat.combatants[0].id;
  const withReminder = addCombatantEffect(combat, id, { text: 'marked' });

  const restored = restoreFight({ id: 1, fight: snapshotFight(withReminder) }, []);
  assert.deepEqual(restored.combatants[0].activeEffects, [{ key: 'custom', text: 'marked' }]);
});

// A player's reminders live on the sheet like its conditions: the patch carries
// them and a sheet payload that has them replaces the combatant's.
test('reminders are a synced vital: they reach the sheet patch and come back from it', () => {
  const patch = combatantToSheetPatch({
    hpCurrent: 5,
    hpMax: 22,
    activeConditions: ['prone'],
    activeEffects: [{ key: 'custom', text: 'Guidance' }],
  });
  assert.deepEqual(patch.activeEffects, [{ key: 'custom', text: 'Guidance' }]);
  assert.equal(SYNCED_DATA_KEYS.includes('activeEffects'), true);

  const combat = buildCombat([], [{ name: 'Aria', sourceId: 'char-1', hpMax: 22 }], 1, () => 0.5);
  const id = combat.combatants[0].id;
  const synced = applySheetVitals(addCombatantEffect(combat, id, { text: 'Guidance' }), 'char-1', {
    hpMax: 22, activeEffects: [{ key: 'custom', text: 'Bless' }],
  });
  assert.deepEqual(synced.combatants[0].activeEffects, [{ key: 'custom', text: 'Bless' }]);
});

// A linked player enters the fight with the reminders on their sheet.
test('a launched player keeps the reminders their sheet carries', () => {
  const combat = buildCombat([], [{
    name: 'Aria', sourceId: 'char-1', hpMax: 22, activeEffects: [{ key: 'custom', text: 'Guidance' }],
  }], 1, () => 0.5);
  assert.deepEqual(combat.combatants[0].activeEffects, [{ key: 'custom', text: 'Guidance' }]);
});

// A live sheet payload knows nothing about reminders; resolving vitals from one
// must not be read as "this combatant has none".
test('a sheet sync leaves a combatant\'s reminders untouched', () => {
  const combat = buildCombat([], [{ name: 'Aria', sourceId: 'char-1', hpMax: 22 }], 1, () => 0.5);
  const id = combat.combatants[0].id;
  const withReminder = addCombatantEffect(combat, id, { text: 'Guidance' });
  const synced = applySheetVitals(withReminder, 'char-1', { hpMax: 22, currentHP: 9, activeConditions: ['blinded'] });
  assert.equal(synced.combatants[0].hpCurrent, 9);
  assert.deepEqual(synced.combatants[0].activeEffects, [{ key: 'custom', text: 'Guidance' }]);
});

test('a fight is only reachable through the library card of its encounter', () => {
  const library = [{ id: 'enc-1', name: 'Ambush', createdAt: 10 }];
  const linked = { id: 'f1', encounterId: 'enc-1', savedAt: 20 };
  const orphan = { id: 'f2', encounterId: null, savedAt: 30 };

  assert.equal(isFightResumable(library, linked), true);
  assert.equal(isFightResumable(library, orphan), false);
  assert.equal(isFightResumable(library, { id: 'f3', encounterId: 'gone' }), false);
  assert.equal(isFightResumable(library, null), false);

  const merged = mergeLibrary(library, [linked, orphan]);
  assert.equal(merged.length, 1, 'an orphan fight has no card of its own');
  assert.equal(merged[0].fight.id, 'f1');
});

// Closing is the only way out of an active encounter now that the panel has no
// "Builder" button, so it must leave the fight recoverable rather than drop it.
test('each builder launch saves a separate encounter and fight even within the same millisecond', (t) => {
  t.mock.method(Date, 'now', () => 12345);
  const goblin = { name: 'Goblin', source: 'MM', cr: '1/4' };
  let state = encounterReducer(createInitialState(), { type: 'addMonster', monster: goblin });
  state = encounterReducer(state, { type: 'setEncounterName', value: 'Road ambush' });
  state = encounterReducer(state, { type: 'setEncounterQuest', quest: 'Old Road' });
  const first = encounterReducer(state, { type: 'launchCurrentEncounter' });
  assert.equal(first.library.length, 1);
  assert.equal(first.library[0].quest, 'Old Road');
  assert.equal(first.combat.encounterId, first.library[0].id);
  // Launched, the composer is empty for the next encounter.
  assert.deepEqual(first.encounter, []);
  assert.equal(first.encounterName, '');
  state = encounterReducer(first, { type: 'closeCombat' });
  state = encounterReducer(state, { type: 'addMonster', monster: goblin });
  state = encounterReducer(state, { type: 'addMonster', monster: goblin });
  const second = encounterReducer(state, { type: 'launchCurrentEncounter' });
  assert.equal(second.library.length, 2);
  assert.equal(second.fights.length, 2);
  assert.notEqual(second.library[0].id, first.library[0].id);
  assert.notEqual(second.activeFightId, first.activeFightId);
  assert.equal(second.library[0].encounter[0].qty, 2);
  assert.deepEqual(second.library[1], first.library[0]);
  assert.equal(second.combat.encounterId, second.library[0].id);
});

test('launching a loaded encounter updates its card, never a copy', () => {
  const goblin = { name: 'Goblin', source: 'MM', cr: '1/4' };
  const entry = { id: 7, name: 'Ambush', encounter: [{ id: 'goblin', name: 'Goblin', source: 'MM', qty: 1 }] };
  let state = encounterReducer({ ...createInitialState(), library: [entry] }, {
    type: 'loadLibraryEncounter', entry, monsters: [goblin],
  });
  state = encounterReducer(state, { type: 'changeMonsterQty', id: 'goblin', delta: 2 });
  state = encounterReducer(state, { type: 'launchCurrentEncounter' });
  assert.equal(state.library.length, 1);
  assert.equal(state.library[0].id, 7);
  assert.equal(state.library[0].encounter[0].qty, 3);
  assert.equal(state.combat.encounterId, 7);
  assert.deepEqual(state.encounter, []);
  assert.equal(state.currentEncounterId, null);
});

test('saving empties the composer; a library launch leaves it alone', () => {
  const goblin = { name: 'Goblin', source: 'MM', cr: '1/4' };
  let state = encounterReducer(createInitialState(), { type: 'addMonster', monster: goblin });
  state = encounterReducer(state, { type: 'setEncounterName', value: 'Camp' });
  state = encounterReducer(state, { type: 'saveEncounterToLibrary' });
  assert.equal(state.library[0].name, 'Camp');
  assert.deepEqual(state.encounter, []);
  assert.equal(state.encounterName, '');
  state = encounterReducer(state, { type: 'addMonster', monster: goblin });
  state = encounterReducer(state, { type: 'launchLibraryEncounter', entry: state.library[0], monsters: [goblin] });
  assert.equal(state.view, 'combat');
  assert.equal(state.encounter.length, 1);
  assert.equal(state.library.length, 1);
});

// A reinforcement from the bestiary joins the fight and the encounter's card,
// as a creature placed on the battle map does; the fight carries the card it
// changed, so it is not taken for one launched before. One typed by hand
// joins the fight only.
test('a reinforcement joins the fight and its card, and leaves both; a hand-typed one the fight only', async () => {
  const goblin = { name: 'Goblin', source: 'MM', cr: '1/4', dex: 14, hp: { average: 7 }, ac: [15] };
  const hobgoblin = { name: 'Hobgoblin', source: 'MM', cr: '1/2', dex: 12, hp: { average: 11 }, ac: [18] };
  let state = encounterReducer(createInitialState(), { type: 'addMonster', monster: goblin });
  state = encounterReducer(state, { type: 'setEncounterName', value: 'Bridge' });
  state = encounterReducer(state, { type: 'saveEncounterToLibrary' });
  state = encounterReducer(state, { type: 'launchLibraryEncounter', entry: state.library[0], monsters: [goblin] });
  const launched = state.fights.find((f) => f.id === state.activeFightId);
  assert.equal(launched.encounter.id, state.library[0].id, 'a fight carries its card from the launch');

  await new Promise((resolve) => setTimeout(resolve, 5));
  state = encounterReducer(state, { type: 'addMonsterCombatant', monster: hobgoblin });
  const card = state.library[0];
  assert.deepEqual(card.encounter.map((item) => [item.name, item.qty]), [['Goblin', 1], ['Hobgoblin', 1]]);
  assert.equal(card.totalXp, 150);
  const fight = state.fights.find((f) => f.id === state.activeFightId);
  assert.equal(fight.encounter, card, 'the fight carries the card it changed');
  assert.equal(isFightSuperseded(card, fight), false);
  const monstersIn = (combat) => combat.combatants.filter((c) => c.type !== 'player').length;
  assert.equal(monstersIn(state.combat), 2);

  // A creature typed in by hand joins the same way, and its card line keeps
  // its numbers (no XP: it has no challenge rating).
  await new Promise((resolve) => setTimeout(resolve, 5));
  const guardCreature = customCreature({ name: 'Guard', hpMax: 9, ac: 12, initMod: 1, color: '#4f8fd6' });
  const manual = encounterReducer(state, { type: 'addMonsterCombatant', monster: guardCreature });
  assert.equal(monstersIn(manual.combat), 3);
  const guard = manual.combat.combatants.find((c) => c.name === 'Guard');
  assert.deepEqual([guard.hpMax, guard.ac, guard.initMod, guard.color], [9, 12, 1, '#4f8fd6']);
  assert.deepEqual(manual.library[0].encounter.map((item) => [item.name, item.qty]), [['Goblin', 1], ['Hobgoblin', 1], ['Guard', 1]]);
  assert.deepEqual(manual.library[0].encounter[2].custom, guardCreature.custom);
  assert.equal(manual.library[0].totalXp, 150);

  // Taking them out is the same road back: a creature leaves the card (its
  // line going at 0), whether from the bestiary or typed in by hand.
  await new Promise((resolve) => setTimeout(resolve, 5));
  const noGuard = encounterReducer(manual, { type: 'removeCombatant', id: guard.id });
  assert.equal(monstersIn(noGuard.combat), 2);
  assert.deepEqual(noGuard.library[0].encounter.map((item) => [item.name, item.qty]), [['Goblin', 1], ['Hobgoblin', 1]]);
  const hob = noGuard.combat.combatants.find((c) => c.name === 'Hobgoblin');
  const noHob = encounterReducer(noGuard, { type: 'removeCombatant', id: hob.id });
  assert.deepEqual(noHob.library[0].encounter.map((item) => [item.name, item.qty]), [['Goblin', 1]]);
  assert.equal(noHob.library[0].totalXp, 50);
  const after = noHob.fights.find((f) => f.id === noHob.activeFightId);
  assert.equal(after.encounter, noHob.library[0]);
  assert.equal(isFightSuperseded(noHob.library[0], after), false);
});

test('opening the page opens on the builder with the fight closed; a cloud reload keeps it', () => {
  const card = { id: 7, name: 'Wolves', encounter: [] };
  const fight = { id: 9, encounterId: 7, fight: { round: 2, combatants: [] } };
  const payload = {
    library: [card],
    fightsData: { activeFightId: 9, items: [fight] },
    draftData: { encounter: [{ id: 'x', name: 'Wolf', qty: 1 }], encounterName: 'Wolves', currentEncounterId: 7 },
  };
  const opened = encounterReducer(createInitialState(), { type: 'hydrateStorage', payload, monsters: [], opening: true });
  assert.equal(opened.view, 'builder');
  assert.equal(opened.combat, null);
  assert.equal(opened.activeFightId, null);
  assert.deepEqual(opened.fights.map((f) => f.id), [9]);
  // The composer held a library encounter: it is loaded again from its card.
  assert.deepEqual(opened.encounter, []);
  assert.equal(opened.currentEncounterId, null);

  const unsaved = encounterReducer(createInitialState(), {
    type: 'hydrateStorage',
    payload: { ...payload, draftData: { ...payload.draftData, currentEncounterId: null } },
    monsters: [],
    opening: true,
  });
  assert.equal(unsaved.encounter.length, 1);
  assert.equal(unsaved.encounterName, 'Wolves');

  const reloaded = encounterReducer(createInitialState(), { type: 'hydrateStorage', payload, monsters: [], opening: false });
  assert.equal(reloaded.view, 'combat');
  assert.equal(reloaded.activeFightId, 9);
  assert.equal(reloaded.currentEncounterId, 7);
});

test('launching directly from Library still restarts its saved encounter', () => {
  let state = encounterReducer(createInitialState(), {
    type: 'addMonster', monster: { name: 'Goblin', source: 'MM', cr: '1/4' },
  });
  state = encounterReducer(state, { type: 'launchCurrentEncounter' });
  const entry = state.library[0];
  const relaunched = encounterReducer(state, {
    type: 'launchLibraryEncounter', entry, monsters: [{ name: 'Goblin', source: 'MM', cr: '1/4' }],
  });
  assert.deepEqual(relaunched.library, state.library);
  assert.equal(relaunched.combat.encounterId, entry.id);
  assert.equal(relaunched.fights.length, 1);
  assert.notEqual(relaunched.activeFightId, state.activeFightId);
});

test('closing an encounter deactivates it but keeps the fight resumable', () => {
  let state = encounterReducer(createInitialState(), { type: 'launchCurrentEncounter' });
  state = { ...state, combat: buildCombat([], [{ name: 'Aria', hpMax: 22 }], null, () => 0.5) };
  state = encounterReducer(state, { type: 'nextTurn' });
  const fightId = state.activeFightId;
  assert.ok(fightId, 'expected an active fight to close');

  const closed = encounterReducer(state, { type: 'closeCombat' });
  assert.equal(closed.combat, null);
  assert.equal(closed.activeFightId, null);
  assert.equal(closed.view, 'builder');
  const saved = closed.fights.find((fight) => fight.id === fightId);
  assert.ok(saved, 'closing must not delete the fight snapshot');

  const resumed = encounterReducer(closed, { type: 'resumeFight', entry: saved, monsters: [] });
  assert.equal(resumed.view, 'combat');
  assert.equal(resumed.activeFightId, fightId);
  assert.equal(resumed.combat.combatants[0].name, 'Aria');
});

test('external fight refresh keeps linked sheet vitals, reminders included, while updating monsters', () => {
  const player = {
    id: 'player', type: 'player', sourceId: 'character', name: 'Aria', hpMax: 30,
    hpCurrent: 20, tempHP: 4, maxHPBonus: 2, activeConditions: ['prone'], deathSaves: { success: 0, fail: 0 },
  };
  const monster = { id: 'monster', type: 'monster', name: 'Ogre', hpMax: 50, hpCurrent: 50 };
  const state = encounterReducer(createInitialState(), {
    type: 'resumeFight', entry: { id: 'fight', fight: { combatants: [player, monster] } },
  });
  const incoming = {
    id: 'fight', fight: { combatants: [
      { ...player, hpCurrent: 30, tempHP: 0, maxHPBonus: 0, activeConditions: [], activeEffects: [{ key: 'custom', text: 'Guidance' }] },
      { ...monster, hpCurrent: 12 },
    ] },
  };
  const next = encounterReducer(state, { type: 'syncExternalFight', entry: incoming });
  const pc = next.combat.combatants.find((item) => item.id === player.id);
  assert.equal(pc.hpCurrent, 20);
  assert.equal(pc.tempHP, 4);
  assert.equal(pc.maxHPBonus, 2);
  assert.deepEqual(pc.activeConditions, ['prone']);
  // A linked player's reminders are the sheet's, never a stale fight copy's.
  assert.deepEqual(pc.activeEffects, []);
  assert.equal(next.combat.combatants.find((item) => item.id === monster.id).hpCurrent, 12);
  assert.equal(encounterReducer(state, { type: 'syncExternalFight', entry: { ...incoming, id: 'other' } }), state);
});

// A room sent from the battle map is written straight into storage. A builder
// tab that was already open has to take it on board, or the arrays it persists
// whole will delete it and leave the pieces on the map pointing at nothing.
test('a fight written from outside is merged instead of being persisted away', () => {
  const state = {
    ...createInitialState(),
    fights: [{ id: 'f1', name: 'Ambush', savedAt: 10, fight: { combatants: [] } }],
    library: [{ id: 'e1', name: 'Ambush' }],
    activeFightId: 'f1',
  };

  const room = { id: 'f2', name: 'Ebonscar — room 3', savedAt: 20, encounterId: 'e2', fight: { combatants: [] } };
  const merged = encounterReducer(state, {
    type: 'absorbExternal',
    fights: [room],
    library: [{ id: 'e2', name: 'Ebonscar — room 3' }],
  });
  assert.deepEqual(merged.fights.map((fight) => fight.id), ['f2', 'f1']);
  assert.deepEqual(merged.library.map((entry) => entry.id), ['e2', 'e1']);

  // A fight already held is replaced, not duplicated: the map writes hit points
  // into fights that are not the one on screen.
  const wounded = { id: 'f1', name: 'Ambush', savedAt: 30, fight: { combatants: [{ id: 0, hpCurrent: 3 }] } };
  const applied = encounterReducer(merged, { type: 'absorbExternal', fights: [wounded], library: [] });
  assert.equal(applied.fights.length, 2);
  assert.equal(applied.fights.find((fight) => fight.id === 'f1').fight.combatants[0].hpCurrent, 3);

  // Nothing new means the same state object, so absorbing cannot trigger a save
  // that absorbs again.
  assert.equal(encounterReducer(applied, { type: 'absorbExternal', fights: [], library: [] }), applied);
});

// The bug behind "the same encounter three times in the import dialog": a
// launch supersedes the fight before it, but the rows of those earlier launches
// come back from the cloud, and a merge that only compared fight ids took each
// one for a fight this device had never seen.
test('an older fight of an encounter already held is not a second fight', () => {
  const state = {
    ...createInitialState(),
    fights: [{ id: 'f2', name: 'Wolves', savedAt: 20, encounterId: 'e1', fight: { combatants: [] } }],
    library: [{ id: 'e1', name: 'Wolves', updatedAt: '2026-08-07T09:00:00.000Z' }],
    activeFightId: null,
  };

  const stale = { id: 'f1', name: 'Wolves', savedAt: 10, encounterId: 'e1', fight: { combatants: [] } };
  const merged = encounterReducer(state, { type: 'absorbExternal', fights: [stale], library: [] });
  assert.deepEqual(merged.fights.map((fight) => fight.id), ['f2']);

  // The other way round: a newer fight of the same encounter supersedes ours.
  const newer = { id: 'f3', name: 'Wolves', savedAt: 30, encounterId: 'e1', fight: { combatants: [] } };
  const applied = encounterReducer(merged, { type: 'absorbExternal', fights: [newer], library: [] });
  assert.deepEqual(applied.fights.map((fight) => fight.id), ['f3']);
});

// The other half of the same report: an encounter updated over and over showed
// its first version here, because a card whose id was known was dropped.
test('a newer version of a saved encounter replaces the one held', () => {
  const state = {
    ...createInitialState(),
    fights: [],
    library: [{ id: 'e1', name: 'Wolves', updatedAt: '2026-08-07T09:00:00.000Z' }],
  };
  const newer = { id: 'e1', name: 'Wolves (5)', updatedAt: '2026-08-07T12:00:00.000Z' };
  const applied = encounterReducer(state, { type: 'absorbExternal', fights: [], library: [newer] });
  assert.deepEqual(applied.library, [newer]);
});

// Enemy vitals from the fight row (written by the map or another builder),
// arriving over realtime or as an RPC answer.
test('the fight row is the authority for enemy vitals on screen', () => {
  let state = encounterReducer(createInitialState(), { type: 'launchCurrentEncounter' });
  const combat = {
    ...buildCombat([], [], null, () => 0.5),
    fightId: 77,
    combatants: [{
      id: 0,
      name: 'Ogre',
      type: 'monster',
      initiative: 12,
      hpCurrent: 59,
      hpMax: 59,
      activeConditions: [],
      activeEffects: [],
      isDead: false,
    }],
  };
  state = { ...state, combat, activeFightId: 77 };

  const row = {
    turn: 5, // structure in the row does not replace the fight on screen
    combatants: [{ id: 0, type: 'monster', hpCurrent: 12, hpMax: 59, activeConditions: ['prone'], activeEffects: [], isDead: false }],
  };
  const hit = encounterReducer(state, { type: 'absorbFightVitals', fightId: 77, fight: row });
  assert.equal(hit.combat.combatants[0].hpCurrent, 12);
  assert.deepEqual(hit.combat.combatants[0].activeConditions, ['prone']);
  assert.equal(hit.combat.combatants[0].name, 'Ogre');
  // Snapshotted like every other change, so the fight on disk agrees too.
  assert.equal(hit.fights.find((fight) => fight.id === 77).fight.combatants[0].hpCurrent, 12);

  // Our own write coming back changes nothing: same state, so no save.
  assert.equal(encounterReducer(hit, { type: 'absorbFightVitals', fightId: 77, fight: row }), hit);

  // Somebody else's fight is not ours to apply.
  const other = encounterReducer(hit, {
    type: 'absorbFightVitals',
    fightId: 78,
    fight: { combatants: [{ ...row.combatants[0], hpCurrent: 1 }] },
  });
  assert.equal(other, hit);
});

// The battle map's "next turn" (commit_fight_turn) advances turnRevision; the
// fight on screen follows it, by combatant, and only from a newer revision.
test('the fight on screen takes a turn moved on the battle map, never an older one', () => {
  let state = encounterReducer(createInitialState(), { type: 'launchCurrentEncounter' });
  const combatant = (id, name) => ({
    id, name, type: 'monster', initiative: 10, hpCurrent: 7, hpMax: 7, activeConditions: [], activeEffects: [], isDead: false,
  });
  // Reordered here since the row was written: the bandit leads on screen.
  const combat = {
    ...buildCombat([], [], null, () => 0.5),
    fightId: 77,
    combatants: [combatant(1, 'Bandit'), combatant(0, 'Ogre'), combatant(2, 'Wolf')],
    currentTurn: 0,
    round: 1,
  };
  state = { ...state, combat, activeFightId: 77 };
  const row = (currentTurn, round, turnRevision) => ({
    currentTurn,
    round,
    turnRevision,
    combatants: [combatant(0, 'Ogre'), combatant(1, 'Bandit'), combatant(2, 'Wolf')],
  });

  const moved = encounterReducer(state, { type: 'absorbFightTurn', fightId: 77, fight: row(2, 3, 4) });
  assert.equal(moved.combat.combatants[moved.combat.currentTurn].name, 'Wolf');
  assert.equal(moved.combat.round, 3);
  assert.equal(moved.combat.turnRevision, 4);
  assert.equal(snapshotFight(moved.combat).turnRevision, 4, 'saved back with the revision it saw');
  assert.equal(restoreFight({ id: 77, fight: snapshotFight(moved.combat) }, []).turnRevision, 4);

  // The echo, or a late row from an earlier step: same state, nothing to save.
  assert.equal(encounterReducer(moved, { type: 'absorbFightTurn', fightId: 77, fight: row(2, 3, 4) }), moved);
  assert.equal(encounterReducer(moved, { type: 'absorbFightTurn', fightId: 77, fight: row(0, 1, 3) }), moved);
  // A row without a revision (a vitals answer, an old save) moves nothing.
  assert.equal(encounterReducer(state, { type: 'absorbFightTurn', fightId: 77, fight: { ...row(1, 1), turnRevision: undefined } }), state);
  // Somebody else's fight is not ours to apply.
  assert.equal(encounterReducer(state, { type: 'absorbFightTurn', fightId: 78, fight: row(1, 1, 9) }), state);
  // The turn moved on here keeps the revision, so the database knows it is ours.
  assert.equal(snapshotFight(nextTurn(moved.combat)).turnRevision, 4);
});

// A creature placed on the battle map joins the stored fight as the builder
// would add it: by initiative, the letters going on, the turn kept.
test('creatures joining a stored fight from the map', () => {
  const goblin = { name: 'Goblin', source: 'XMM', dex: 14, hp: { average: 7 }, ac: [15] };
  const combat = buildCombat([{ monsterData: goblin, qty: 2 }], [], null, () => 0.5);
  combat.currentTurn = 1;
  const entry = { id: 77, fight: snapshotFight(combat) };
  const current = entry.fight.combatants[1].id;

  const plan = joinMonstersToFight(entry, goblin, 2, [goblin], () => 0.99);
  assert.deepEqual(plan.baseIds.sort(), entry.fight.combatants.map((c) => String(c.id)).sort());
  assert.equal(plan.joinedIds.length, 2);
  const joined = plan.combatants.filter((c) => plan.joinedIds.includes(String(c.id)));
  assert.deepEqual(joined.map((c) => c.label), ['C', 'D'], 'the letters go on');
  assert.ok(joined.every((c) => c.hpCurrent === 7 && c.monsterRef?.name === 'Goblin'));
  // Highest initiative first, as the builder sorts.
  const order = plan.combatants.map((c) => c.initiative);
  assert.deepEqual(order, [...order].sort((a, b) => b - a));
  assert.equal(plan.combatants.length, 4);
  assert.ok(plan.combatants.some((c) => c.id === current));
});

// The row tells the fight on screen what joined on the map (rosterRevision),
// never twice and never from an older row.
test('the fight on screen takes the creatures that joined on the battle map', () => {
  const goblin = { name: 'Goblin', source: 'XMM', dex: 14, hp: { average: 7 }, ac: [15] };
  let state = encounterReducer(createInitialState(), { type: 'launchCurrentEncounter' });
  const combat = { ...buildCombat([{ monsterData: goblin, qty: 1 }], [], null, () => 0.5), fightId: 77 };
  state = { ...state, combat, activeFightId: 77 };
  const plan = joinMonstersToFight({ id: 77, fight: snapshotFight(combat) }, goblin, 1, [goblin], () => 0.99);
  const row = {
    ...snapshotFight(combat),
    combatants: plan.combatants.map((c) => (plan.joinedIds.includes(String(c.id)) ? { ...c, joinedRevision: 1 } : c)),
    rosterRevision: 1,
  };

  const took = encounterReducer(state, { type: 'absorbFightRoster', fightId: 77, fight: row, monsters: [goblin] });
  assert.equal(took.combat.combatants.length, 2);
  assert.equal(took.combat.rosterRevision, 1);
  const added = took.combat.combatants.find((c) => plan.joinedIds.includes(String(c.id)));
  assert.equal(added.monsterData, goblin, 'restored against the bestiary');
  // Saved back with the revision it saw, and the newcomer's own.
  const saved = snapshotFight(took.combat);
  assert.equal(saved.rosterRevision, 1);
  assert.equal(saved.combatants.find((c) => c.id === added.id).joinedRevision, 1);

  // The card the map saved with them becomes the fight's copy, so the fight
  // on screen never saves an older card back over it.
  const card = { id: 9, name: 'Crypt', updatedAt: '2026-12-10T10:00:00.000Z', encounter: [] };
  const withCard = encounterReducer(state, {
    type: 'absorbFightRoster', fightId: 77, fight: row, monsters: [goblin], encounter: card,
  });
  assert.equal(withCard.fights.find((f) => f.id === 77).encounter, card);

  // The echo, an older row, somebody else's fight: nothing.
  assert.equal(encounterReducer(took, { type: 'absorbFightRoster', fightId: 77, fight: row, monsters: [goblin] }), took);
  assert.equal(encounterReducer(state, { type: 'absorbFightRoster', fightId: 77, fight: { ...row, rosterRevision: 0 }, monsters: [] }), state);
  assert.equal(encounterReducer(state, { type: 'absorbFightRoster', fightId: 78, fight: row, monsters: [] }), state);
});

test('a local fight cache never replays enemy vitals over a cloud fight', () => {
  let state = encounterReducer(createInitialState(), { type: 'launchCurrentEncounter' });
  const ogre = {
    id: 0, name: 'Ogre', type: 'monster', initiative: 12, hpCurrent: 20, hpMax: 59,
    activeConditions: [], activeEffects: [], isDead: false,
  };
  state = { ...state, combat: { ...buildCombat([], [], null, () => 0.5), fightId: 77, combatants: [ogre] }, activeFightId: 77 };
  const stale = { id: 77, fight: { combatants: [{ ...ogre, hpCurrent: 59 }], currentTurn: 0, round: 3 } };

  const kept = encounterReducer(state, { type: 'syncExternalFight', entry: stale, monsters: [], preserveMonsterVitals: true });
  assert.equal(kept.combat.combatants[0].hpCurrent, 20, 'the cached HP is ignored');
  assert.equal(kept.combat.round, 3, 'the cached structure still arrives');

  const local = encounterReducer(state, { type: 'syncExternalFight', entry: stale, monsters: [] });
  assert.equal(local.combat.combatants[0].hpCurrent, 59, 'without a cloud fight the cache is the record');
});

// A fight is kept as its snapshot and rebuilt from it, so anything the snapshot
// forgets the GM loses on the next save. The face was being forgotten.
test('a saved fight keeps the party’s faces as well as their colours', () => {
  const combat = buildCombat([], [{
    name: 'Adhara',
    sourceId: 'char-adhara',
    hpMax: 24,
    initMod: 2,
    color: '#5c8fe0',
    portraitPath: 'faces/adhara.png',
  }], null, () => 0.5);

  const entry = { id: combat.fightId, fight: snapshotFight(combat) };
  const restored = restoreFight(entry, []);
  assert.equal(restored.combatants[0].color, '#5c8fe0');
  assert.equal(restored.combatants[0].portraitPath, 'faces/adhara.png');
});

// Tidying the library is not leaving it. Asking whether the active fight
// survived, when there was no active fight, answered "no" and closed the page
// the GM was reading.
test('deleting a library entry leaves the view where the GM was', () => {
  const state = {
    ...createInitialState(),
    view: 'library',
    library: [{ id: 1 }, { id: 2 }],
    fights: [{ id: 900, encounterId: 1, fight: { combatants: [] } }],
  };

  const after = encounterReducer(state, { type: 'deleteLibraryEncounter', id: 1 });
  assert.deepEqual(after.library.map((entry) => entry.id), [2]);
  assert.deepEqual(after.fights, [], 'a fight without its encounter has no card to live on');
  assert.equal(after.view, 'library');
  assert.equal(after.activeFightId, null);

  // Deleting the encounter of the fight actually being run does close it: there
  // is nothing left on screen to show.
  const running = {
    ...state,
    view: 'combat',
    activeFightId: 900,
    combat: { fightId: 900, combatants: [] },
  };
  const closed = encounterReducer(running, { type: 'deleteLibraryEncounter', id: 1 });
  assert.equal(closed.view, 'builder');
  assert.equal(closed.combat, null);
  assert.equal(closed.activeFightId, null);

  // Another encounter's card, while a fight runs, leaves that fight alone.
  const elsewhere = encounterReducer(running, { type: 'deleteLibraryEncounter', id: 2 });
  assert.equal(elsewhere.view, 'combat');
  assert.equal(elsewhere.activeFightId, 900);
  assert.ok(elsewhere.combat);
});

test('closing with no active encounter changes nothing', () => {
  const state = createInitialState();
  assert.equal(encounterReducer(state, { type: 'closeCombat' }), state);
});

test('the reducer routes every reminder action through the fight snapshot', () => {
  let state = encounterReducer(createInitialState(), { type: 'launchCurrentEncounter' });
  state = { ...state, combat: buildCombat([], [{ name: 'Aria', hpMax: 22 }], null, () => 0.5) };
  const id = state.combat.combatants[0].id;

  state = encounterReducer(state, { type: 'addCombatantEffect', id, payload: { text: 'Guidance' } });
  state = encounterReducer(state, { type: 'addCombatantEffect', id, payload: { text: 'Bless' } });
  state = encounterReducer(state, { type: 'removeCombatantEffect', id, effectId: 'Bless' });
  assert.deepEqual(state.combat.combatants[0].activeEffects, [{ key: 'custom', text: 'Guidance' }]);
  assert.deepEqual(state.fights[0].fight.combatants[0].activeEffects, [{ key: 'custom', text: 'Guidance' }]);

  state = encounterReducer(state, { type: 'clearCombatantEffects', id });
  assert.deepEqual(state.combat.combatants[0].activeEffects, []);
  assert.deepEqual(state.fights[0].fight.combatants[0].activeEffects, []);
});

// The guard the sync chain was missing. Three separate surfaces each enumerated
// the synced fields by hand, and each silently dropped `activeConditions` — the
// field was declared, mapped, allowed through the database, and still lost.
// This fails on the next field that any of them forgets.
test('a fight snapshot persists and restores every synced vital', () => {
  const combatant = {
    id: 0,
    type: 'player',
    name: 'Aria',
    sourceId: 'char-1',
    initiative: 12,
    ac: 15,
    hpMax: 22,
    hpCurrent: 9,
    tempHP: 3,
    maxHPBonus: 2,
    deathSaves: { success: 1, fail: 2 },
    activeConditions: ['prone', 'poisoned'],
  };

  const saved = snapshotFight({ combatants: [combatant], currentTurn: 0, round: 2 }).combatants[0];
  const restored = restoreFight({ id: 1, fight: { combatants: [saved], currentTurn: 0, round: 2 } }, []).combatants[0];

  for (const field of SYNCED_VITALS) {
    assert.ok(field.combat in saved, `${field.combat} is missing from the fight snapshot`);
    assert.ok(field.combat in restored, `${field.combat} is missing after restore`);
  }
  assert.equal(restored.hpCurrent, 9);
  assert.equal(restored.tempHP, 3);
  assert.equal(restored.maxHPBonus, 2);
  assert.deepEqual(restored.deathSaves, { success: 1, fail: 2 });
  assert.deepEqual(restored.activeConditions, ['poisoned', 'prone']);
});

// A monster is dead at 0 HP and has no death saves to fail, so the snapshot must
// keep its own flag rather than re-deriving it from the vitals.
test('a snapshot keeps a dead monster dead', () => {
  const monster = { id: 1, type: 'monster', name: 'Goblin', hpMax: 7, hpCurrent: 0, isDead: true };
  assert.equal(snapshotFight({ combatants: [monster] }).combatants[0].isDead, true);
});

// Importing a campaign roster is a sixth surface that used to hand-list the
// synced fields, so a player arrived in the fight without the conditions their
// sheet already showed.
const CAMPAIGN_ROW = {
  id: 'char-1',
  name: 'Aria',
  updated_at: '2026-01-01',
  data: {
    name: 'Aria',
    maxHP: 22,
    currentHP: 9,
    tempHP: 3,
    deathSaves: { success: 1, fail: 2 },
    activeConditions: ['prone', 'blinded'],
  },
};

test('an imported campaign player carries every synced vital', () => {
  const player = toEncounterPlayer(CAMPAIGN_ROW, { id: 'camp-1', name: 'Camp' });

  for (const key of SYNCED_DATA_KEYS) {
    assert.ok(key in player, `${key} is missing from an imported campaign player`);
  }
  assert.deepEqual(player.activeConditions, ['blinded', 'prone']);
  assert.equal(player.tempHP, 3);
  assert.deepEqual(player.deathSaves, { success: 1, fail: 2 });
  assert.equal(player.sourceId, 'char-1');
});

test('launching a fight keeps an imported player conditions', () => {
  const player = toEncounterPlayer(CAMPAIGN_ROW, { id: 'camp-1', name: 'Camp' });
  const combat = buildCombat([], [player], 1, () => 0.5);

  assert.deepEqual(combat.combatants[0].activeConditions, ['blinded', 'prone']);
});

// The import reducer rebuilt the party member field by field, so conditions
// were dropped between the campaign row and the party list.
test('importing a campaign player keeps their conditions in the party', () => {
  const player = toEncounterPlayer(CAMPAIGN_ROW, { id: 'camp-1', name: 'Camp' });
  const state = encounterReducer(createInitialState(), { type: 'importCampaignPlayers', players: [player] });
  const imported = state.players.find((p) => p.sourceId === 'char-1');

  assert.ok(imported, 'the campaign player was not imported');
  for (const key of SYNCED_DATA_KEYS) {
    assert.ok(key in imported, `${key} is missing from the imported party member`);
  }
  assert.deepEqual(imported.activeConditions, ['blinded', 'prone']);
});

// The whole path a GM actually walks: campaign row -> import -> launch fight.
test('a fight launched from an imported party starts with the sheet conditions', () => {
  const player = toEncounterPlayer(CAMPAIGN_ROW, { id: 'camp-1', name: 'Camp' });
  const state = encounterReducer(createInitialState(), { type: 'importCampaignPlayers', players: [player] });
  const combat = buildCombat([], state.players.filter((p) => p.sourceId), 1, () => 0.5);

  assert.deepEqual(combat.combatants[0].activeConditions, ['blinded', 'prone']);
});

// Initiative at launch: one row per creature, and the GM's choice for a row
// reaches exactly that creature's roll.
test("the launch roster lists every creature on its own, with the tracker's letters", () => {
  const goblin = { name: 'Goblin', dex: 14 };
  const ogre = { name: 'Ogre', dex: 8 };
  const rows = initiativeRoster(
    [{ monsterData: goblin, qty: 2 }, { monsterData: ogre, qty: 1 }],
    [{ name: 'Aria', activeConditions: ['poisoned'] }],
  );
  assert.deepEqual(rows.map((row) => [row.side, row.name, row.key]), [
    ['party', 'Aria', 'player:0'],
    ['monsters', 'Goblin A', 'monster:0:0'],
    ['monsters', 'Goblin B', 'monster:0:1'],
    ['monsters', 'Ogre A', 'monster:1:0'],
  ]);
  assert.deepEqual(rows[0].sources, { adv: false, disadv: true }, 'a player brings their own conditions');
});

test('a launch choice gives one creature advantage or disadvantage on initiative', () => {
  // Every d20 comes up 10, then 20, alternately: a single roll is 10, advantage 20, disadvantage 10.
  const rngFor = () => { let i = 0; return () => [0.45, 0.95][i++ % 2]; };
  const goblin = { name: 'Goblin', dex: 10, hp: { average: 7 }, ac: [15] };
  const encounter = [{ monsterData: goblin, qty: 2 }];
  const plain = buildCombat(encounter, [], null, rngFor());
  assert.deepEqual(plain.combatants.map((c) => c.initiative).sort(), [10, 20]);

  const chosen = buildCombat(encounter, [], null, rngFor(), { initiative: { 'monster:0:1': 'adv' } });
  const byLabel = Object.fromEntries(chosen.combatants.map((c) => [c.label, c.initiative]));
  assert.equal(byLabel.A, 10);
  assert.equal(byLabel.B, 20, 'the second goblin kept the higher die');

  // A player's own disadvantage and the GM's advantage cancel to one die.
  const players = [{ name: 'Aria', hpMax: 10, initMod: 0, activeConditions: ['poisoned'] }];
  // Here the dice come up 20, then 10: one die is 20, disadvantage keeps 10.
  const highFirst = () => { let i = 0; return () => [0.95, 0.45][i++ % 2]; };
  const own = buildCombat([], players, null, highFirst());
  assert.equal(own.combatants[0].initiative, 10, 'disadvantage keeps the lower');
  const cancelled = buildCombat([], players, null, highFirst(), { initiative: { 'player:0': 'adv' } });
  assert.equal(cancelled.combatants[0].initiative, 20, 'a straight roll: one die');
});

test('a speed with a condition reads as one, and hover is not a speed', async () => {
  const { formatSpeed } = await import('../../../../../src/shared/bestiary/monsterUtils.js');
  assert.equal(formatSpeed({ walk: 10, fly: { number: 60, condition: '(hover)' }, canHover: true }), '10 ft., fly 60 ft. (hover)');
  assert.equal(formatSpeed({ walk: 30, swim: 30 }), '30 ft., swim 30 ft.');
  assert.equal(formatSpeed(null), '—');
});

test('a reroll keeps each creature\'s own advantage or disadvantage on initiative', () => {
  // The dice come up 20, then 10: one die is 20, disadvantage keeps 10.
  const highFirst = () => { let i = 0; return () => [0.95, 0.45][i++ % 2]; };
  const combat = { currentTurn: 0, combatants: [{ id: 0, name: 'Aria', initMod: 0, initiative: 3, activeConditions: ['poisoned'] }] };
  assert.equal(rerollInitiative(combat, highFirst()).combatants[0].initiative, 10);
});

// User decision 2026-11-10: only a dead monster is passed over; a character
// keeps their turn dead or alive.
test('next turn passes over dead monsters but never a character', () => {
  const combat = {
    currentTurn: 0,
    round: 1,
    combatants: [
      { id: 0, type: 'monster', isDead: false },
      { id: 1, type: 'monster', isDead: true },
      { id: 2, type: 'player', isDead: true },
      { id: 3, type: 'monster', isDead: false },
    ],
  };
  const first = nextTurn(combat);
  assert.equal(first.currentTurn, 2, 'the dead goblin is passed over, the dead hero is not');
  assert.equal(nextTurn(first).currentTurn, 3);
  assert.equal(prevTurn(first).currentTurn, 0);
});

// A fight restored before the bestiary loaded has no stat blocks, only the
// references it was stored with; saving it again must keep them.
test('a fight saved before the bestiary loaded keeps which creatures it holds', () => {
  const stored = { combatants: [{ id: 0, name: 'Goblin', type: 'monster', initiative: 12, hpCurrent: 7, hpMax: 7, monsterRef: { name: 'Goblin', source: 'XMM' } }] };
  const resaved = snapshotFight(restoreFight({ id: 1, fight: stored }, []));
  assert.deepEqual(resaved.combatants[0].monsterRef, { name: 'Goblin', source: 'XMM' });
});
