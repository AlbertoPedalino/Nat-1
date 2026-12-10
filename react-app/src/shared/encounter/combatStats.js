import { clampInt } from '../numbers.js';
import { clampCombatHpMax } from '../character/combat/vitals.js';

// The numbers a fight allows for anything not read off a stat block — a
// party member (a typed-in row, a campaign sheet's summary, a launched
// combatant) or a creature typed in by hand (customCreature.js).
export function clampCombatStats({ initMod, ac, hpMax } = {}) {
  return {
    initMod: clampInt(initMod, -20, 30, 0),
    ac: clampInt(ac, 1, 99, 10),
    hpMax: clampCombatHpMax(hpMax),
  };
}
