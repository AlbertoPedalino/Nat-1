import test from 'node:test';
import assert from 'node:assert/strict';
import { computeBestArmorClass, sheetArmorClass } from '../../../../../src/shared/character/combat/ac.js';

const shield = { name: 'Shield', type: 'S', ac: 2, equipped: true };

// The battle map and the encounter builder read the AC the sheet's tile shows:
// a Shield the character is not trained with adds nothing there either.
test('a stored sheet reads the AC its tile shows, an untrained Shield adding nothing', () => {
  const bare = { inventory: [] };
  const shielded = { inventory: [shield] };
  const base = sheetArmorClass(bare).value;
  assert.equal(base, computeBestArmorClass(bare, [], true).value);
  assert.equal(sheetArmorClass(bare).shieldUnproficient, false);
  assert.equal(sheetArmorClass(shielded).value, base);
  assert.equal(sheetArmorClass(shielded).shieldUnproficient, true);
  assert.equal(computeBestArmorClass(shielded, [shield], true).value, base + 2, 'trained, the same Shield counts');
});
