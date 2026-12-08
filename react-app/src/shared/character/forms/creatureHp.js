import { clamp } from '../../numbers.js';

// The hit points of a creature the character brings to the field (a summon,
// a companion, an Eldritch Cannon): the one place they are clamped and stored.
//
// Kept as `hpCurrent`, null while at full: the maximum comes from the stat
// block and can grow (a level up, a higher spell slot), so a number is only
// stored once the creature is hurt.

// A whole number of hit points in [0, max].
export function clampCreatureHp(value, maxHp) {
  const max = Math.max(0, Number(maxHp) || 0);
  return clamp(Math.round(Number(value) || 0), 0, max);
}

// The current hit points read from what is stored: full when never hurt.
export function currentCreatureHp(hpCurrent, maxHp) {
  if (hpCurrent == null) return Math.max(0, Number(maxHp) || 0);
  return clampCreatureHp(hpCurrent, maxHp);
}

// What to store for `next` hit points: null when back at full.
export function storedCreatureHp(next, maxHp) {
  const clamped = clampCreatureHp(next, maxHp);
  return clamped >= Math.max(0, Number(maxHp) || 0) ? null : clamped;
}
