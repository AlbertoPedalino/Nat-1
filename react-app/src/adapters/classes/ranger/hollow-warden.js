import { createAdapterBindings } from '../../adapterBindings.js';
import { finalAbilityModifier } from '../../../shared/character/progression/abilityScores.js';
import { withModifier } from '../../../shared/ui/numberFormat.js';

export default function install(registry, context = {}) {
  const {
    registerSubclassAdapter,
    registerSubclassSheetActions,
    registerSubclassSheetResources,
    registerSubclassSheetEffects,
  } = createAdapterBindings(registry, context);

  // Hollow Warden Spells come from the subclass additionalSpells data. Wrath of the
  // Wild shares the Favored Enemy uses tracked on the Hunter's Mark spell.
  registerSubclassAdapter('Ranger_Hollow Warden', function () {});

  registerSubclassSheetActions('Ranger_Hollow Warden', [
    {
      name: 'Wrath of the Wild',
      cat: 'bonus',
      minLevel: 3,
    },
    // Hungering Might: once per turn, a hit while transformed and Bloodied
    // heals 1d10 + WIS. Its Constitution save bonus stays in the feature text.
    {
      name: 'Hungering Might',
      cat: 'attack',
      minLevel: 7,
      rollers: [{ kind: 'heal', formula: ({ character }) => withModifier('1d10', finalAbilityModifier(character, 'wis')) }],
    },
    {
      name: 'Persistent Wrath',
      cat: 'special',
      resKey: 'hollow_persist',
      minLevel: 15,
    },
  ]);

  registerSubclassSheetResources('Ranger_Hollow Warden', [
    {
      key: 'hollow_persist',
      name: 'Persistent Wrath',
      recharge: 'LR',
      minLevel: 15,
      max: 1,
    },
  ]);

}
