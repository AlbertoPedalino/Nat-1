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

// The AC tile lists what makes its figure (user request 2026-12-10): one line
// per source, and the figure is their total — never a second sum.
const dexterous = { scoreMethod: 'manual', manualScores: { dex: 18, con: 14 } };
const total = (parts) => parts.reduce((sum, part) => sum + part.amount, 0);

test('the armor class lists each thing that adds to it, and is their total', () => {
  const chain = { name: 'Chain Shirt', type: 'MA', ac: 13, equipped: true };
  const ring = { name: 'Ring of Protection', type: 'RG', bonusAc: '+1', equipped: true };
  const ac = computeBestArmorClass(dexterous, [chain, shield, ring], true);
  assert.deepEqual(ac.parts, [
    { source: 'Chain Shirt', amount: 13 },
    { source: 'DEX (max +2)', amount: 2 },
    { source: 'Shield', amount: 2 },
    { source: 'Ring of Protection', amount: 1 },
  ]);
  assert.equal(ac.value, 18);
  assert.equal(total(ac.parts), ac.value);
});

test('an untrained shield is listed at nothing, and a bare character stands on 10 + DEX', () => {
  const ac = sheetArmorClass({ ...dexterous, inventory: [shield] });
  assert.deepEqual(ac.parts, [
    { source: 'Base', amount: 10 },
    { source: 'DEX', amount: 4 },
    { source: 'Shield (not trained)', amount: 0 },
  ]);
  assert.equal(ac.value, total(ac.parts));
});
