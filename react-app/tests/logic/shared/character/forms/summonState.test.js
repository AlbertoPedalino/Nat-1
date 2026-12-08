import test from 'node:test';
import assert from 'node:assert/strict';
import { dismissSummonPatch, getSummon, setSummonHpPatch, summonPatch } from '../../../../../src/shared/character/forms/summonState.js';

const STEED = 'Otherworldly Steed';

test('a summon is kept by name at full HP, and casting again replaces it', () => {
  const C = { summons: { Other: { form: 'x' } } };
  const once = { ...C, ...summonPatch(C, STEED, { form: 'Otherworldly Steed (Fey)', creatureType: '', spellLevel: 3 }) };
  assert.deepEqual(getSummon(once, STEED), { form: 'Otherworldly Steed (Fey)', creatureType: '', spellLevel: 3, hpCurrent: null });
  assert.deepEqual(once.summons.Other, { form: 'x' });
  const hurt = { ...once, ...setSummonHpPatch(once, STEED, 20, 35) };
  assert.equal(getSummon(hurt, STEED).hpCurrent, 20);
  const again = { ...hurt, ...summonPatch(hurt, STEED, { form: 'Otherworldly Steed (Fiend)', spellLevel: 2 }) };
  assert.equal(getSummon(again, STEED).hpCurrent, null);
  assert.equal(getSummon(again, STEED).form, 'Otherworldly Steed (Fiend)');
});

test('HP is set only on a summon that is there; dismissing takes it away alone', () => {
  assert.equal(setSummonHpPatch({}, STEED, 3, 25), null);
  const C = { summons: { [STEED]: { form: '', spellLevel: 2, hpCurrent: 4 }, Other: {} } };
  assert.deepEqual(dismissSummonPatch(C, STEED), { summons: { Other: {} } });
});
