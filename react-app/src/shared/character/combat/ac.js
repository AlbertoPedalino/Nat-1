import { acBonusEntries } from '../sheet/effectBonuses.js';
import { collectSheetEffects } from '../sheet/sheetEffects.js';
import { wildShapeArmorClass } from '../forms/wildShapeForm.js';
import { abilityModifierPart } from '../progression/abilityScores.js';
import { armorEnhancement, miscAcBonusEntries } from '../inventory/itemBonus.js';
import { breakdownTotal } from '../../numbers.js';
import { matchKey } from '../../content/nameKeys.js';
import { wildShapeArmorClassWithRules } from '../forms/wildShapeRules.js';
import { isBodyArmor, isShield, itemBaseType } from '../inventory/itemKinds.js';
import { collectEquipmentProficiencySets } from '../proficiency/equipmentSets.js';
import { getArmorTrainingInfo } from '../proficiency/proficiencyQueries.js';

// The alternate AC formulas in force (Unarmored Defense, Draconic Resilience…):
// sheet effects of type `acFormula`, gated like every other effect
// (collectSheetEffects), one per key.
export function collectAcFormulas(character) {
  if (!character?.className) return [];
  const seen = new Set();
  return collectSheetEffects(character).flatMap((effect) => {
    const type = String(effect.type || '');
    if (type !== 'acFormula' && type !== 'unarmoredDefense') return [];
    const key = matchKey(effect.key || `${effect.sourceKey}_${type}_${(effect.abilities || []).join('_')}`);
    if (seen.has(key)) return [];
    seen.add(key);
    return [{
      ...effect,
      type: 'acFormula',
      key,
      label: effect.label || effect.note || 'Alternate AC',
      base: Number(effect.base) || 10,
      abilities: effect.abilities || ['dex'],
      allowShield: effect.allowShield !== false,
      requiresNoArmor: effect.requiresNoArmor !== false,
      minLevel: Number(effect.minLevel || 1),
    }];
  });
}

export function getEquippedArmor(character, items) {
  return (items || []).find((i) => i.equipped && isBodyArmor(i));
}

export function getEquippedShield(character, items) {
  return (items || []).find((i) => i.equipped && isShield(i));
}

// The equipped body armor's lines: the armor (its magic included, as the item
// is named) and the Dexterity it lets through — all of it for light armor, up
// to +2 for medium, none for heavy.
function armorItemBase(character, items) {
  const armor = getEquippedArmor(character, items);
  if (!armor) return null;
  const kind = itemBaseType(armor);
  const label = { LA: 'Light Armor', MA: 'Medium Armor', HA: 'Heavy Armor' }[kind];
  if (!label) return null;
  const parts = [{ source: armor.name || label, amount: (Number(armor.ac) || 10) + armorEnhancement(armor) }];
  if (kind === 'LA') parts.push(abilityModifierPart(character, 'dex'));
  if (kind === 'MA') parts.push(abilityModifierPart(character, 'dex', 2));
  return { parts, source: armor.name || label, label };
}

export function computeAcFormulaValue(character, formula) {
  return formula ? breakdownTotal(acFormulaParts(character, formula)) : null;
}

// An alternate formula's lines: its base (named after the formula) and each
// ability it adds (Unarmored Defense: 10, DEX, CON).
function acFormulaParts(character, formula) {
  return [
    { source: formula.label, amount: formula.base || 10 },
    ...(formula.abilities || ['dex']).map((ability) => abilityModifierPart(character, ability)),
  ];
}

// The best Armor Class the character has, with `parts`: one line per thing
// that adds to it ({ source, amount }), whose total is the `value` — the armor
// or formula it stands on, the shield, the features and the items on top.
export function computeBestArmorClass(character, items, shieldTrained) {
  const beastAc = wildShapeArmorClassWithRules(character, wildShapeArmorClass(character));
  if (beastAc) return beastAc;
  const shield = getEquippedShield(character, items);
  const hasShield = !!shield;
  // An untrained shield is listed at nothing, so the sheet says why it adds nothing.
  const shieldPart = hasShield
    ? (shieldTrained !== false
      ? { source: shield.name || 'Shield', amount: 2 + armorEnhancement(shield) }
      : { source: `${shield.name || 'Shield'} (not trained)`, amount: 0 })
    : null;
  const shieldBonus = shieldPart?.amount || 0;
  const wearingArmor = !!getEquippedArmor(character, items);
  const bonusParts = [...acBonusEntries(character, { wearingArmor }), ...miscAcBonusEntries(items)];
  // Bonuses that add up to nothing or less are left out, as they always were.
  const extras = breakdownTotal(bonusParts) > 0 ? bonusParts : [];
  const candidate = (base, { shieldAllowed = true, ...fields }) => {
    const parts = [...base, ...(shieldAllowed && shieldPart ? [shieldPart] : []), ...extras];
    return {
      ...fields,
      value: breakdownTotal(parts),
      parts,
      shieldApplied: hasShield && shieldAllowed,
      shieldBonus: shieldAllowed ? shieldBonus : 0,
    };
  };
  const withShield = (label) => `AC (${label}${hasShield ? ' + Shield' : ''})`;
  const candidates = [];

  const armor = armorItemBase(character, items);
  if (armor) {
    candidates.push(candidate(armor.parts, {
      source: armor.source, label: withShield(armor.label), formulaLabel: armor.label, sourceType: 'armor',
    }));
  }

  collectAcFormulas(character).forEach((f) => {
    if (f.requiresNoArmor && wearingArmor) return;
    if (!f.allowShield && hasShield) return;
    candidates.push(candidate(acFormulaParts(character, f), {
      shieldAllowed: f.allowShield,
      source: f.label, label: withShield(f.label), formulaLabel: f.label, sourceType: 'formula',
    }));
  });

  candidates.push(candidate([{ source: 'Base', amount: 10 }, abilityModifierPart(character, 'dex')], {
    source: 'Base AC', label: withShield('Base'), formulaLabel: '10 + DEX', sourceType: 'base',
  }));

  candidates.sort((a, b) => b.value - a.value);
  return candidates[0];
}

// A sheet's Armor Class, the one every reader shows: the sheet's AC tile, the
// battle map's pieces and the encounter builder. The best formula, and a
// Shield the character is not trained with adds nothing (`shieldUnproficient`
// flags it). `items` and `equipmentSets` default to the stored sheet's; an
// open sheet passes its live inventory and its memoized sets. Readers without
// the sheet open load the runtime adapters first, as for max HP.
export function sheetArmorClass(
  character,
  items = character?.inventory,
  equipmentSets = collectEquipmentProficiencySets(character),
) {
  const inventory = Array.isArray(items) ? items : [];
  const shield = getEquippedShield(character, inventory);
  const shieldUnproficient = shield
    ? !getArmorTrainingInfo(character, shield, null, equipmentSets).trained
    : false;
  return { ...computeBestArmorClass(character, inventory, !shieldUnproficient), shieldUnproficient };
}
