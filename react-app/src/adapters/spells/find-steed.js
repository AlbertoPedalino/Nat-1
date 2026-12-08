import { installSpellDataAdapter } from '../spellAdapterHelpers.js';

// Find Steed (XPHB): the Otherworldly Steed, scaled to the slot, Celestial,
// Fey or Fiend. Tracked: it stays until it drops to 0 HP or is replaced, so
// the spell's card keeps it with its HP (SummonedCreaturePanel).
export default function install(registry, context = {}) {
  installSpellDataAdapter(registry, context, 'Find Steed', {
    summonedCreature: { name: 'Otherworldly Steed', source: 'XPHB', minimumSpellLevel: 2, tracked: true },
  });
}
