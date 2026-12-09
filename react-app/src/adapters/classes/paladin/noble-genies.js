import { createAdapterBindings } from '../../adapterBindings.js';

export default function install(registry, context = {}) {
  const {
    registerSubclassAdapter,
    registerSubclassSheetActions,
    registerSubclassSheetResources,
    registerSubclassSheetEffects,
    registerSubclassRuntimeConfig,
  } = createAdapterBindings(registry, context);
registerSubclassAdapter("Paladin_Noble Genies", function (cls, lv, specs) {
  if (lv >= 3) {
    specs.push({
      key: 'subclass_noble_genies_skill',
      label: "Genie's Splendor — Skill Proficiency",
      type: 'skill_choice',
      from: ['Acrobatics', 'Intimidation', 'Performance', 'Persuasion'],
      count: 1,
      level: 3
    });
  }
});

registerSubclassSheetActions("Paladin_Noble Genies", [
  {
    "name": "Elemental Smite",
    "cat": "special",
    "resKey": "paladin_channel_div",
    "minLevel": 3,
    "subOptions": [
      { "name": "Dao's Crush", "desc": "The target is Grappled (escape DC = spell save DC) and Restrained while Grappled." },
      { "name": "Djinni's Escape", "desc": "Teleport up to 30 ft to an unoccupied space you can see. Until end of your next turn you are semi-incorporeal (Resistance to Bludgeoning/Piercing/Slashing; immune to Grappled/Prone/Restrained)." },
      { "name": "Efreeti's Fury", "desc": "Deal an extra 2d4 Fire damage to the target, and deal 2d4 Fire damage to one creature of your choice within 30 ft of the target.", "rollers": [{ kind: 'damage', formula: "2d4", label: "2d4 fire" }] },
      { "name": "Marid's Surge", "desc": "Each creature within a 10-ft Emanation of the target must succeed on a STR saving throw (spell save DC) or be pushed up to 15 ft from the target and knocked Prone." }
    ]
  },
  {
    "name": "Elemental Rebuke",
    "cat": "reaction",
    "resKey": "noble_genies_rebuke",
    "minLevel": 15,
    rollers: [{ kind: 'damage', formula: "2d10", label: ({ formula }) => `${formula} + CHA elemental` }]
  },
  {
    "name": "Noble Scion",
    "cat": "bonus",
    "resKey": "noble_genies_scion",
    "minLevel": 20
  }
]);
registerSubclassSheetResources("Paladin_Noble Genies", [
  {
    "key": "noble_genies_rebuke",
    "name": "Elemental Rebuke",
    "recharge": "LR",
    "minLevel": 15,
    "max": "abilityMod:cha", "minMax": 1
  },
  {
    "key": "noble_genies_scion",
    "name": "Noble Scion",
    "recharge": "LR",
    "minLevel": 20,
    "max": () => 1
  }
]);

registerSubclassSheetEffects("Paladin_Noble Genies", [
  { type: "acFormula", key: "paladin_noble_genies_genies_splendor", label: "Genie's Splendor", base: 10, abilities: ["dex", "cha"], allowShield: true, requiresNoArmor: true, minLevel: 3 },
]);

}

