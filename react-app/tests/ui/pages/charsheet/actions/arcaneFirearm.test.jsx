import { expect, test } from 'vitest';
import { adapterRegistry } from '../../../../../src/adapters/registry.js';
import installArtillerist from '../../../../../src/adapters/classes/artificer/artillerist.js';
import { makeWeaponActions, spellWeaponAttack } from '../../../../../src/pages/charsheet/actions/weaponActions.js';
import { collectSpellRiders } from '../../../../../src/pages/charsheet/spells/spellModifiers.js';
import { collectEquipmentProficiencySets } from '../../../../../src/shared/character/proficiency/equipmentSets.js';

installArtillerist(adapterRegistry);
const fitsArcaneFirearm = (item) => adapterRegistry.getItemFlagDef('arcaneFirearm').fits(item);

// Artillerist's Arcane Firearm: an Artificer spell cast through the item
// carrying the sigils gets its own 1d8 button, added by hand to one damage
// roll. The weapon's own attacks never roll it.
const artillerist = (level) => ({
  className: 'Artificer',
  subclassShortName: 'Artillerist',
  level,
  classLevel: level,
  scoreMethod: 'manual',
  manualScores: { str: 10, dex: 14, con: 12, int: 16, wis: 10, cha: 10 },
  clsSnapshot: { startingProficiencies: { weapons: ['simple', 'martial'] } },
});
const heavyCrossbow = {
  name: 'Heavy Crossbow', source: 'XPHB', type: 'R', weaponCategory: 'martial',
  property: ['A', 'H', 'LD', '2H'], dmg1: '1d10', dmgType: 'P', equipped: true, equippedSlot: 'twoHands',
};
const firearm = { ...heavyCrossbow, flags: ['arcaneFirearm'] };

function crossbowDamage(C, item) {
  const actions = makeWeaponActions(C, [item], [item], [], collectEquipmentProficiencySets(C));
  return actions.find((action) => action.name === 'Heavy Crossbow').rollers[0].formula;
}

test('the sigils go on a rod, staff, wand or martial ranged weapon only', () => {
  expect(fitsArcaneFirearm({ name: 'Wand', type: 'WD' })).toBe(true);
  expect(fitsArcaneFirearm({ name: 'Rod', type: 'RD' })).toBe(true);
  expect(fitsArcaneFirearm({ name: 'Staff', type: 'SCF|XPHB', scfType: 'arcane' })).toBe(true);
  expect(fitsArcaneFirearm({ name: 'Crystal', type: 'SCF|XPHB', scfType: 'arcane' })).toBe(false);
  expect(fitsArcaneFirearm({ name: 'Staff of Fire', type: 'M', weaponCategory: 'simple', staff: true })).toBe(true);
  expect(fitsArcaneFirearm(heavyCrossbow)).toBe(true);
  expect(fitsArcaneFirearm({ name: 'Light Crossbow', type: 'R', weaponCategory: 'simple' })).toBe(false);
  expect(fitsArcaneFirearm({ name: 'Quarterstaff', type: 'M', weaponCategory: 'simple' })).toBe(false);
});

test("the weapon's own attacks never roll the 1d8", () => {
  expect(crossbowDamage(artillerist(5), firearm)).toBe('1d10+2');
  const strike = spellWeaponAttack(artillerist(5), firearm, { ability: 'int', inventory: [firearm], extraDamage: '1d6' });
  expect(strike.damageFormula).toBe('1d10+1d6+3');
});

const wand = { name: 'Wand', type: 'WD', flags: ['arcaneFirearm'] };
const firearmRider = (C, { entry, hasDamage = true, castingItems = [wand] }) => (
  collectSpellRiders(C, { hasDamage, entry, castingItems }).find((rider) => rider.id === 'arcane-firearm') || null
);
const fireball = { name: 'Fireball', level: 3, ownerClassName: 'Artificer' };

test('an Artificer spell cast through the firearm gets a 1d8 button of its own', () => {
  const rider = firearmRider(artillerist(5), { entry: fireball });
  expect(rider.rollers).toEqual([
    { key: 'arcane-firearm', kind: 'damage', formula: '1d8', verb: 'Firearm', title: 'Arcane Firearm' },
  ]);
  expect(rider.modifierDetails[0].detailTitle).toBe('Cast through Wand');
});

test("no 1d8 without damage, before level 5, without the sigils or for another class's spell", () => {
  expect(firearmRider(artillerist(5), { entry: fireball, hasDamage: false })).toBeNull();
  expect(firearmRider(artillerist(4), { entry: fireball })).toBeNull();
  expect(firearmRider(artillerist(5), { entry: fireball, castingItems: [{ name: 'Wand', type: 'WD' }] })).toBeNull();
  expect(firearmRider(artillerist(5), { entry: { ...fireball, ownerClassName: 'Wizard' } })).toBeNull();
  expect(firearmRider(artillerist(5), { entry: { ...fireball, ownerClassName: null } })).toBeNull();
});

test('True Strike rolls it only when made with the firearm itself', () => {
  const trueStrike = { name: 'True Strike', level: 0, ownerClassName: 'Artificer' };
  expect(firearmRider(artillerist(5), { entry: trueStrike, castingItems: [firearm] })).not.toBeNull();
  expect(firearmRider(artillerist(5), { entry: trueStrike, castingItems: [heavyCrossbow] })).toBeNull();
});
