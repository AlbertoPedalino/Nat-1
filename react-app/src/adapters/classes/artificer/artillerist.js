import { createAdapterBindings } from '../../adapterBindings.js';
import { getArtificerConditionalBonusToolCount } from './artificerTools.js';
import { getActiveCannons } from '../../../shared/character/forms/eldritchCannonForm.js';
import { isRodStaffOrWand } from '../../../shared/character/inventory/itemKinds.js';
import { inferRuleFromLabel, weaponMatchesRule } from '../../../shared/character/proficiency/weaponRules.js';
import { hasItemFlag } from '../../../shared/character/inventory/itemFlags.js';
import { itemCardName } from '../../../shared/character/inventory/replicateMagicItem.js';
import { matchKey } from '../../../shared/content/nameKeys.js';

// Arcane Firearm (level 5): the sigils go on a Rod, Staff, Wand or Martial
// Ranged weapon — "Martial Ranged" read as the proficiency rules read it.
const MARTIAL_RANGED = inferRuleFromLabel('Martial Ranged');
const fitsArcaneFirearm = (item) => isRodStaffOrWand(item) || weaponMatchesRule(item, MARTIAL_RANGED);
const ARCANE_FIREARM = 'Arcane Firearm';
const ARCANE_FIREARM_FLAG = 'arcaneFirearm';
const ARCANE_FIREARM_LEVEL = 5;

// "When you cast an Artificer spell through the firearm, roll 1d8, and you gain
// a bonus to one of the spell's damage rolls equal to the number rolled."
// One button of its own on every Artificer spell that deals damage, cast
// through the item carrying the sigils (`castingItems`: True Strike's weapon,
// else the inventory, the firearm as focus). Never joined to a damage formula:
// it goes on one roll of the player's choice (one ray of Scorching Ray, the
// single roll every Fireball target shares), and it is a bonus, not a damage
// die, so a Critical Hit does not double it.
function arcaneFirearmRider({ entry, hasDamage, castingItems, ownerLevel, ownerClassName }) {
  if (!hasDamage || ownerLevel < ARCANE_FIREARM_LEVEL) return null;
  if (!entry?.ownerClassName || matchKey(entry.ownerClassName) !== matchKey(ownerClassName)) return null;
  const firearm = (castingItems || []).find((item) => hasItemFlag(item, ARCANE_FIREARM_FLAG));
  if (!firearm) return null;
  const through = itemCardName(firearm, ARCANE_FIREARM);
  return {
    id: 'arcane-firearm',
    rollers: [{ key: 'arcane-firearm', kind: 'damage', formula: '1d8', verb: 'Firearm', title: ARCANE_FIREARM }],
    modifierDetails: [{
      key: 'arcane-firearm',
      detailGroupLabel: ARCANE_FIREARM,
      detailTitle: `Cast through ${through}`,
      detailText: "Roll 1d8 once per casting and add it to one of the spell's damage rolls (one ray of Scorching Ray; the one roll all targets of a Fireball share). It is a bonus, not a damage die: a Critical Hit does not double it.",
    }],
  };
}

export default function install(registry, context = {}) {
  const {
    _ARTISAN_TOOLS,
    registerSubclassAdapter,
    registerSubclassSheetActions,
    registerSubclassSheetResources,
    registerSubclassSheetProficiencies,
    registerItemFlagDef,
    registerSubclassSpellRiders,
  } = createAdapterBindings(registry, context);
registerSubclassAdapter("Artificer_Artillerist", function (cls, lv, specs, ctx = {}) {
  if (lv < 3) return;
  const bonusCount = getArtificerConditionalBonusToolCount(ctx, ["Woodcarver's Tools"], cls);
  if (!bonusCount) return;
  specs.push({
    key: 'artillerist_bonus_tool',
    label: 'Artillerist - Bonus Artisan Tool',
    type: 'generic_choice',
    from: _ARTISAN_TOOLS,
    count: bonusCount,
    level: 3
  });
});

registerSubclassSheetActions("Artificer_Artillerist", [
  {
    "name": "Eldritch Cannon",
    "cat": "action",
    "resKey": "eldritch_cannon",
    "minLevel": 3,
    detailType: 'eldritchCannon',
    _alsoFilters: ['bonus', { key: 'reaction', minLevel: 9 }],
    // Creating the cannon costs an Action, so the card always lives under
    // Actions; its Bonus/Reaction options only exist while a cannon is active.
    _alsoFiltersCondition: (C) => getActiveCannons(C).length > 0
  },
  {
    name: ARCANE_FIREARM,
    cat: "special",
    minLevel: ARCANE_FIREARM_LEVEL,
    // The card picks the item carrying the sigils (the `arcaneFirearm` flag);
    // its text is the subclass feature's, found by name like every card.
    detailType: 'itemFlagPicker',
    itemFlag: ARCANE_FIREARM_FLAG,
  }
]);
// The item carrying the sigils: one at a time (carving them elsewhere moves
// them). Its 1d8 belongs to the spells cast through it (arcaneFirearmRider),
// never to the weapon's own attacks.
registerItemFlagDef(ARCANE_FIREARM_FLAG, {
  label: ARCANE_FIREARM,
  activeLabel: "Firearm",
  fits: fitsArcaneFirearm,
  maxCount: 1,
  requireClass: "Artificer",
  requireSubclass: "Artillerist",
  requireMinLevel: ARCANE_FIREARM_LEVEL,
});
registerSubclassSpellRiders("Artificer_Artillerist", [arcaneFirearmRider]);
registerSubclassSheetResources("Artificer_Artillerist", [
  {
    "key": "eldritch_cannon",
    "name": "Eldritch Cannon",
    "recharge": "LR",
    "max": () => 1
  }
]);
registerSubclassSheetProficiencies("Artificer_Artillerist", [
  { type: "tool", values: ["Woodcarver's Tools"], minLevel: 3 },
  { type: "weapon", values: ["Martial Ranged"], minLevel: 3 }
]);

}

