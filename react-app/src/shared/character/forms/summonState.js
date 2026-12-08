import { storedCreatureHp } from './creatureHp.js';

// The creatures a spell leaves on the field until they fall or are sent away
// (Find Steed's Otherworldly Steed): the ones a spell's `summonedCreature`
// marks `tracked` (SummonedCreaturePanel). Kept on the character by creature
// name, `C.summons`:
//   { [name]: { form, creatureType, spellLevel, hpCurrent } }
//   form          the stat block version summoned (Otherworldly Steed (Fey))
//   creatureType  the type chosen where the stat block lets you choose one
//   spellLevel    the slot it was cast with: its stat block scales with it
//   hpCurrent     creatureHp.js: null while at full
// Only one of each: casting the spell again replaces it.

export function getSummon(C, name) {
  const summon = C?.summons?.[name];
  return summon && typeof summon === 'object' ? summon : null;
}

function withSummon(C, name, summon) {
  const summons = { ...(C?.summons || {}) };
  if (summon) summons[name] = summon;
  else delete summons[name];
  return { summons };
}

// Brought to the field at full HP, replacing the one there.
export function summonPatch(C, name, { form = '', creatureType = '', spellLevel = 0 } = {}) {
  return withSummon(C, name, { form, creatureType, spellLevel: Number(spellLevel) || 0, hpCurrent: null });
}

export function setSummonHpPatch(C, name, nextHp, maxHp) {
  const summon = getSummon(C, name);
  return summon ? withSummon(C, name, { ...summon, hpCurrent: storedCreatureHp(nextHp, maxHp) }) : null;
}

export function dismissSummonPatch(C, name) {
  return withSummon(C, name, null);
}
