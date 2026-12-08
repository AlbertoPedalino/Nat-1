import test from 'node:test';
import assert from 'node:assert/strict';
import { clampCreatureHp, currentCreatureHp, storedCreatureHp } from '../../../../../src/shared/character/forms/creatureHp.js';

test('a creature is at full HP until hurt, and full again once healed to the top', () => {
  assert.equal(currentCreatureHp(null, 25), 25);
  assert.equal(currentCreatureHp(30, 25), 25);
  assert.equal(currentCreatureHp(-4, 25), 0);
  assert.equal(storedCreatureHp(12.4, 25), 12);
  assert.equal(storedCreatureHp(40, 25), null);
  assert.equal(clampCreatureHp(-1, 10), 0);
  assert.equal(clampCreatureHp('7', 10), 7);
});
