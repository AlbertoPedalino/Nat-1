import { clampCombatStats } from '../encounter/combatStats.js';
import { signed } from '../ui/numberFormat.js';
import { colorForName } from '../ui/swatches.js';
import { PIECE_LABEL_MAX } from '../vtt/scene/scene.js';

// A creature typed in by hand (a name, its hit points, AC, initiative
// modifier and token colour): not in the bestiary, so it carries its own
// numbers in `custom` where a bestiary creature has a stat block. It goes
// wherever a bestiary creature goes — picked in the Monsters panel
// (MonsterBrowser, offered there by CustomCreatureForm), counted on an
// encounter's card, joining a fight in the builder or on the battle map — and
// the code on the way asks isCustomCreature only where the two differ: its
// numbers, its key, and its picture (none: a coloured token).
export function customCreature({ name, hpMax, ac, initMod, color } = {}) {
  const label = String(name || '').trim().slice(0, PIECE_LABEL_MAX);
  if (!label) return null;
  // Without a colour picked, the one its name always gets (colorForName).
  return { name: label, source: '', custom: { ...clampCombatStats({ hpMax, ac, initMod }), color: color || colorForName(label) } };
}

export function isCustomCreature(monster) {
  return Boolean(monster?.custom);
}

// Two typed-in creatures are the same one only with the same numbers: a
// second "Bandit" with more hit points is a line of its own.
export function customCreatureKey(monster) {
  const { hpMax, ac, initMod, color } = monster.custom;
  return `${monster.name}__custom:${hpMax}:${ac}:${initMod}:${color || ''}`;
}

// How an encounter's line reads under its name: a bestiary creature by its
// book and challenge rating, a typed-in one by its own numbers.
export function encounterLineSummary(item) {
  const creature = item?.monsterData;
  if (isCustomCreature(creature)) {
    const { hpMax, ac, initMod } = creature.custom;
    return `Custom · HP ${hpMax} · AC ${ac} · Init ${signed(initMod)}`;
  }
  return `${item?.source || ''} · CR ${item?.cr}`;
}
