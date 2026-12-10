import test from 'node:test';
import assert from 'node:assert/strict';
import { colorForName } from '../../../../src/shared/ui/swatches.js';
import { customCreature, encounterLineSummary, isCustomCreature } from '../../../../src/shared/bestiary/customCreature.js';
import {
  changeEncounterMonsterCount, hydrateEncounterItems, monsterKey, monsterTokenUrl, serializeEncounterItem,
} from '../../../../src/shared/bestiary/monsterUtils.js';
import { buildCombat, combatantCreature, restoreFight, snapshotFight } from '../../../../src/shared/encounter/combat.js';
import { combatantToToken, monsterPreviewToken } from '../../../../src/shared/vtt/tokens/encounterImport.js';

const GUARD = { name: ' Guard ', hpMax: '9', ac: 12, initMod: -1, color: '#4f8fd6' };

// A creature typed in by hand is a record of its own numbers, clamped as a
// fight allows them; without a name there is none.
test('a typed-in creature carries its numbers and colour', () => {
  const guard = customCreature(GUARD);
  assert.deepEqual(guard, { name: 'Guard', source: '', custom: { hpMax: 9, ac: 12, initMod: -1, color: '#4f8fd6' } });
  assert.equal(isCustomCreature(guard), true);
  assert.equal(customCreature({ name: '  ' }), null);
  assert.equal(customCreature({ name: 'Ooze', ac: 500 }).custom.ac, 99);
  assert.equal(customCreature({ name: 'Ooze' }).custom.color, colorForName('Ooze'), 'no colour picked: the one its name gets');
  assert.equal(monsterTokenUrl(guard), null, 'no art, never another creature\'s');
  assert.notEqual(monsterKey(guard), monsterKey(customCreature({ ...GUARD, hpMax: 20 })), 'other numbers, another line');
});

// On an encounter's card it is a line like any other, saved with its numbers
// (there is no bestiary to look it up in again) and worth no XP.
test('a typed-in creature survives the card: saved, read back, launched', () => {
  const guard = customCreature(GUARD);
  const lines = changeEncounterMonsterCount([], guard, 2);
  assert.deepEqual([lines[0].qty, lines[0].xp, lines[0].cr], [2, 0, '']);
  assert.equal(encounterLineSummary(lines[0]), 'Custom · HP 9 · AC 12 · Init -1');
  assert.equal(encounterLineSummary({ source: 'XMM', cr: '1/4' }), 'XMM · CR 1/4');
  const saved = lines.map(serializeEncounterItem);
  assert.deepEqual(saved[0].custom, guard.custom);
  // A bestiary creature of the same name is never taken for it.
  const [read] = hydrateEncounterItems(saved, [{ name: 'Guard', source: 'XMM', hp: { average: 11 } }]);
  assert.deepEqual(read.monsterData, guard);

  const combat = buildCombat([read], [], 'card', () => 0.5);
  assert.equal(combat.combatants.length, 2);
  const [first] = combat.combatants;
  assert.deepEqual([first.hpMax, first.ac, first.initMod, first.custom.color, first.monsterData], [9, 12, -1, '#4f8fd6', null]);
  const restored = restoreFight({ fight: snapshotFight(combat) }, []).combatants[0];
  assert.deepEqual(combatantCreature(restored), guard, 'the fight keeps what it is');
});

// On the battle map it is a token of its colour, not a skeleton.
test('a typed-in creature is a coloured token on the map', () => {
  const guard = customCreature(GUARD);
  const [combatant] = buildCombat([{ monsterData: guard, qty: 1 }], [], null, () => 0.5).combatants;
  const piece = combatantToToken(combatant, { instanceId: 'enc', fightId: 'f1' });
  assert.deepEqual([piece.image_url, piece.color, piece.hp_max], [null, '#4f8fd6', 9]);
  const preview = monsterPreviewToken(guard);
  assert.deepEqual([preview.image_url, preview.color, preview.hp_current], [null, '#4f8fd6', 9]);
  // A combatant typed in before creatures kept their record: no art either.
  assert.equal(combatantToToken({ name: 'Old guard', type: 'monster', hpMax: 5 }).image_url, null);
});

// One rule for art everywhere (user decision 2026-12-10): a bestiary creature
// by its book has its token, anything else is drawn by its initials.
test('a creature without a known book has no art either', () => {
  assert.match(monsterTokenUrl({ name: 'Goblin', source: 'XMM' }), /bestiary\/tokens\/XMM\/Goblin\.webp$/);
  assert.equal(monsterTokenUrl({ name: 'Goblin' }), null);
  assert.equal(monsterTokenUrl(null), null);
  assert.equal(combatantToToken({ name: 'Goblin', type: 'monster', monsterRef: { name: 'Goblin' } }).image_url, null);
});
