import { SYNCED_DATA_KEYS } from '../combat/vitals.js';

export const CHARACTER_EXPORT_TYPE = 'gb-sheet-export';
export const CHARACTER_EXPORT_VERSION = 2;

// Only player-authored definition and play-state fields cross the export
// boundary. Database snapshots and adapter output are rebuilt after import.
const CHARACTER_DEFINITION_FIELDS = [
  'name', 'xp', 'classIconColor',
  'level', 'classLevel',
  'className', 'classSource', 'subclassShortName', 'subclassSource', 'extraClasses',
  'speciesName', 'speciesSource',
  'backgroundName', 'backgroundSource', 'backgroundAbilities', 'backgroundPattern',
  'scoreMethod', 'hpMode', 'hpManualRolls', 'pbScores', 'arrAssign', 'diceAssign', 'manualScores',
  'choices', 'equipChoices', 'selectedSkills', 'selectedLanguages', 'selectedTools',
  'selectedCantrips', 'selectedSpells', 'wizardSpellbook', 'wizardSpellMastery', 'wizardSignatureSpells',
  'inventory', 'currency',
];

const CHARACTER_PLAY_STATE_FIELDS = [
  // HP, death saves, conditions, reminders: the synced vitals, one list.
  ...SYNCED_DATA_KEYS,
  'usedHD', 'usedHDPools',
  'spellSlotsUsed', 'createdSpellSlots',
  'resources', 'freeCastUses',
  'inspiration', 'exhaustionLevel',
  'notes', 'consumedItemBonuses',
  // The weapon each weapon-attack spell is cast through (True Strike).
  'spellWeapons',
  // Class features with their own state (shared/character/forms/*Form.js).
  'wildShape', 'wildCompanion', 'eldritchCannons', 'primalCompanion',
  // Creatures a spell leaves on the field (shared/character/forms/summonState.js).
  'summons',
];

const EXTRA_CLASS_DEFINITION_FIELDS = [
  'name', 'source', 'level', 'subclassShortName', 'subclassSource',
  'selectedCantrips', 'selectedSpells',
  'wizardSpellbook', 'wizardSpellMastery', 'wizardSignatureSpells',
];

const ACTIVE_TOGGLE_FIELD = /^[A-Za-z][A-Za-z0-9_]*Active$/;

// The named fields of `source` that are set, as a new object.
export function pickFields(source, fields) {
  const out = {};
  fields.forEach((field) => {
    if (source[field] !== undefined) out[field] = source[field];
  });
  return out;
}

function pickActiveToggleFields(source) {
  const out = {};
  Object.keys(source).forEach((field) => {
    if (ACTIVE_TOGGLE_FIELD.test(field) && typeof source[field] === 'boolean') out[field] = source[field];
  });
  return out;
}

export function serializeCharacterForExport(character) {
  if (!character || typeof character !== 'object' || Array.isArray(character)) return character;

  const out = {
    ...pickFields(character, CHARACTER_DEFINITION_FIELDS),
    ...pickFields(character, CHARACTER_PLAY_STATE_FIELDS),
    ...pickActiveToggleFields(character),
  };

  if (Array.isArray(out.extraClasses)) {
    out.extraClasses = out.extraClasses.map((extra) => (
      extra && typeof extra === 'object' && !Array.isArray(extra)
        ? pickFields(extra, EXTRA_CLASS_DEFINITION_FIELDS)
        : extra
    ));
  }

  return out;
}

export function createCharacterExport(character) {
  return {
    type: CHARACTER_EXPORT_TYPE,
    version: CHARACTER_EXPORT_VERSION,
    data: serializeCharacterForExport(character),
  };
}

// The export file, saved through the browser as <name>.json. The builder and
// the library both download a character this way.
export function downloadCharacterExport(character, name) {
  const blob = new Blob([JSON.stringify(createCharacterExport(character), null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${name || 'character'}.json`;
  link.click();
  URL.revokeObjectURL(url);
}
