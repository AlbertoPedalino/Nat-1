import { extractFixedProficiencyLabels } from '../progression/typedProficiencies.js';
import { wildShapeSaveBonus, wildShapeSaveProficient, wildShapeSkillBonus } from '../forms/wildShapeForm.js';
import { getProficiencyBonus } from '../progression/proficiency.js';
import { abilityModifier } from '../progression/abilityModifier.js';
import { abilityModifierPart, abilityScore } from '../progression/abilityScores.js';
import { characterClassFeatures, primaryClassLevel } from '../progression/classLevel.js';
import { XP_THRESHOLDS } from '../progression/xp.js';
import { collectSheetEffects } from './sheetEffects.js';
import { getNormalizedChoices } from '../progression/choiceNormalization.js';
import { matchKey, stripSource } from '../../content/nameKeys.js';
import { SKILLS } from '../../content/rulesVocabulary.js';
import { asArray } from '../../lists.js';
import { breakdownTotal, clamp } from '../../numbers.js';
import { EXHAUSTION_MAX } from '../combat/conditions.js';

const SKILL_ABILITY = Object.freeze(Object.fromEntries(SKILLS.map((skill) => [skill.name, skill.ability])));

// Exhaustion (XPHB 2024) is graded 1–6, not a boolean condition, so it lives in
// sheet.exhaustionLevel rather than CONDITION_EFFECTS. Each level: −2 to every
// D20 Test and −5 ft Speed; level 6 = death. The numbers live here as the single
// source — consumers (rollD20, Movement) derive penalties from these helpers.
const EXHAUSTION_D20_PER_LEVEL = 2;
const EXHAUSTION_SPEED_PER_LEVEL = 5;
export function clampExhaustion(level) {
  return clamp(Math.floor(Number(level) || 0), 0, EXHAUSTION_MAX);
}
export function exhaustionD20Penalty(level = 0) {
  return EXHAUSTION_D20_PER_LEVEL * clampExhaustion(level);
}
export function exhaustionSpeedPenalty(level = 0) {
  return EXHAUSTION_SPEED_PER_LEVEL * clampExhaustion(level);
}

// The d20 modifier actually used once Exhaustion is applied. Every roll-button
// display calls this so the shown number matches what rollD20 produces (rollD20
// applies the same penalty to the live roll). Single source = no per-site drift.
// Displays show the effective value but still pass the RAW bonus to the roller,
// which subtracts the penalty itself — so the penalty is counted exactly once.
export function effectiveD20Modifier(rawBonus, exhaustionLevel = 0) {
  return rawBonus - exhaustionD20Penalty(exhaustionLevel);
}

export { SPELL_LEVEL_LABELS } from '../spells/spellTables.js';
const XP_TABLE = XP_THRESHOLDS; // single source of truth: shared/character/xp.js

export { XP_TABLE };

export const getFinal = abilityScore;

export const getMod = abilityModifier;

export const getPB = getProficiencyBonus;

// Whether YOUR class grants a save proficiency for `stat` (your own, computed
// with your Proficiency Bonus). Wild Shape keeps these (RAW 2024).
// A saving throw proficiency of the character's own: their first class's, a
// `saveProficiency` sheet effect (Gloom Stalker's Iron Mind), or a feat's pick
// (Resilient: the `<feat slot>_save_prof` choice).
function hasOwnSaveProficiency(C, stat) {
  if (!C) return false;
  if ((C.clsSnapshot?.proficiency || []).includes(stat)) return true;
  const picked = Object.entries(C.choices || {}).some(([key, value]) => (
    /_save_prof$/.test(key) && asArray(value).some((entry) => String(entry).toLowerCase() === stat)
  ));
  if (picked) return true;
  return collectSheetEffects(C).some((effect) => (
    matchKey(effect.type) === 'saveproficiency'
    && asArray(effect.abilities || effect.ability).some((ability) => String(ability).toLowerCase() === stat)
  ));
}

export function hasSaveProficiency(C, stat) {
  // RAW 2024: while transformed you retain your own save proficiencies AND gain
  // the form's, so the marker shows for either.
  if (hasOwnSaveProficiency(C, stat)) return true;
  return wildShapeSaveProficient(C, stat);
}

export function getSaveBonus(C, stat) {
  // Your own save bonus uses your scores (already swapped to the beast's physical
  // scores while transformed) + your PB if class-proficient.
  const own = getMod(getFinal(C, stat)) + (hasOwnSaveProficiency(C, stat) ? getPB(C) : 0);
  // RAW 2024: if the form's listed save modifier is higher than yours, use it.
  const formSave = wildShapeSaveBonus(C, stat);
  return formSave != null ? Math.max(own, formSave) : own;
}

// Passive, always-on bonuses to Initiative. Adapters (class/subclass/species/feat)
// grant these via sheet effects:
//   { type: 'initiativeProficiency' }            → + Proficiency Bonus (Alert feat)
//   { type: 'initiativeAbilityMod', ability:'wis'} → + ability modifier  (e.g. Gloom Stalker)
//   { type: 'initiativeFlat', value: n }         → + flat n
// Plus Jack of All Trades (+½ PB), derived from the same trait that feeds skills.
// Conditional bonuses (e.g. Bard Dance "Tandem Footwork", which expends a Bardic
// Inspiration) are intentionally NOT collected here — they are display-only.
// Returns a breakdown [{ source, amount }] so callers can also show a tooltip.
export function collectInitiativeModifiers(C) {
  const out = [];
  let hasFullProficiency = false;
  collectSheetEffects(C).forEach((e) => {
    const t = matchKey(e.type);
    if (t === 'initiativeproficiency') {
      hasFullProficiency = true;
      out.push({ source: e.note || e.ownerName || 'Proficiency', amount: getPB(C) });
    } else if (t === 'initiativeabilitymod' && e.ability) {
      const part = abilityModifierPart(C, e.ability);
      out.push({ source: e.note || e.ownerName || part.source, amount: part.amount });
    } else if (t === 'initiativeflat' && e.value != null) {
      out.push({ source: e.note || e.ownerName || 'Bonus', amount: Number(e.value) || 0 });
    }
  });
  // Jack of All Trades adds ½ PB only to checks that don't already include PB,
  // so skip it when something (e.g. Alert) already grants full Proficiency Bonus.
  if (!hasFullProficiency && hasHalfProficiencyOnUntrainedChecks(C)) {
    out.push({ source: 'Jack of All Trades', amount: Math.floor(getPB(C) / 2) });
  }
  return out;
}

// Final Initiative modifier: DEX mod + adapter bonuses − exhaustion D20 penalty.
export function getInitiative(C, sheet) {
  const dex = getMod(getFinal(C, 'dex'));
  const bonus = breakdownTotal(collectInitiativeModifiers(C));
  return dex + bonus - exhaustionD20Penalty(sheet?.exhaustionLevel);
}

export function normSkill(s) {
  if (!s || typeof s !== 'string') return '';
  return s.toLowerCase().replace(/[^a-z]/g, '');
}

function skillChoiceLabel(value) {
  const raw = stripSource(value);
  const typed = raw.match(/^(skill|tool|language|weapon):(.+)$/i);
  if (typed) return typed[1].toLowerCase() === 'skill' ? typed[2].trim() : '';
  return raw;
}

function valuesIncludeSkill(values, skillName) {
  const nsk = normSkill(skillName);
  if (!nsk) return false;
  return asArray(values)
    .some((value) => normSkill(skillChoiceLabel(value)) === nsk);
}

function proficiencyBearingFeatures(C) {
  return [
    C?.backgroundSnapshot,
    C?.speciesSnapshot,
    ...characterClassFeatures(C),
    ...(C?.allFeatSnapshots || []),
  ].filter(Boolean);
}

function collectFixedProficiencyLabels(C, fields) {
  const features = proficiencyBearingFeatures(C);
  return features.flatMap((feature) => asArray(fields)
    .flatMap((field) => extractFixedProficiencyLabels(feature[field])));
}

function collectFixedSkillLabels(C) {
  return collectFixedProficiencyLabels(C, ['skillProficiencies', 'skillToolLanguageProficiencies']);
}

// The effects in force (collectSheetEffects), plus those a saved sheet carries
// for adapters that could not load.
function collectRuntimeEffects(C) {
  const effects = [...collectSheetEffects(C)];

  const serialized = C?.adapterRuntime || {};
  [
    ...(serialized.classEffects || []),
    ...(serialized.subclassEffects || []),
    ...(serialized.speciesEffects || []),
    ...(serialized.featEffects || []),
  ].forEach((effect) => {
    const ownerLevel = Number(effect?.ownerLevel || primaryClassLevel(C));
    if (ownerLevel >= Number(effect?.minLevel || 1)) effects.push(effect);
  });

  return effects;
}

function hasHalfProficiencyOnUntrainedChecks(C) {
  return collectRuntimeEffects(C).some((effect) => {
    const type = matchKey(effect?.type);
    const bonus = String(effect?.bonus || '').toLowerCase();
    return type === 'jackofalltrades' || bonus.includes('halfproficiency');
  });
}

export function getSkillProficiency(C, skillName) {
  // normalizedChoices is the single source of truth for choice-derived skills and
  // expertise (built in the builder reducer, recomputed here if absent). Expertise
  // is checked first because it upgrades a skill that is also recorded as a plain
  // proficiency — otherwise the 'prof' match would mask it.
  const normalized = getNormalizedChoices(C);
  if (valuesIncludeSkill(normalized.expertise || [], skillName)) return 'exp';
  if (valuesIncludeSkill(normalized.skills || [], skillName)) return 'prof';
  // Fixed proficiencies from background/species/features are not choice-derived,
  // so they live outside normalizedChoices and are resolved separately.
  const bgFixed = (C?.backgroundSnapshot?.skillProficiencies || []).flatMap(sp => Object.keys(sp).filter(k => k !== 'choose'));
  if (valuesIncludeSkill(bgFixed, skillName)) return 'prof';
  if (valuesIncludeSkill(collectFixedSkillLabels(C), skillName)) return 'prof';
  return null;
}

export function getSkillTraining(C, skillName) {
  const proficiency = getSkillProficiency(C, skillName);
  if (proficiency === 'exp' || proficiency === 'prof') return proficiency;
  if (hasHalfProficiencyOnUntrainedChecks(C)) return 'half';
  return null;
}

// What `checkBonus` sheet effects add to every check of an ability, skills
// included: a flat `value`, or another ability's modifier (`bonusAbility`, at
// least `minBonus`) — Fey Wanderer's Otherworldly Glamour adds WIS to CHA.
function abilityCheckEffectBonus(C, ability) {
  return collectSheetEffects(C).reduce((sum, effect) => {
    if (matchKey(effect.type) !== 'checkbonus' || String(effect.ability || '').toLowerCase() !== ability) return sum;
    if (Number.isFinite(Number(effect.value))) return sum + Number(effect.value);
    if (!effect.bonusAbility) return sum;
    const bonus = getMod(getFinal(C, effect.bonusAbility));
    return sum + Math.max(Number(effect.minBonus ?? -Infinity), bonus);
  }, 0);
}

// An ability check's modifier: the ability's, plus what effects add to it.
export function getAbilityCheckBonus(C, ability) {
  return getMod(getFinal(C, ability)) + abilityCheckEffectBonus(C, ability);
}

export function getSkillBonus(C, skillName) {
  const m = getMod(getFinal(C, SKILL_ABILITY[skillName])) + abilityCheckEffectBonus(C, SKILL_ABILITY[skillName]);
  const training = getSkillTraining(C, skillName);
  let own = m;
  if (training === 'exp') own = m + getPB(C) * 2;
  else if (training === 'prof') own = m + getPB(C);
  else if (training === 'half') own = m + Math.floor(getPB(C) / 2);
  // RAW 2024 Wild Shape: keep your own skill proficiencies, but if the form's
  // listed skill modifier is higher than yours, use it.
  const formSkill = wildShapeSkillBonus(C, skillName);
  return formSkill != null ? Math.max(own, formSkill) : own;
}

// A passive check: 10 + the skill bonus.
export function passiveScore(C, skillName) {
  return 10 + getSkillBonus(C, skillName);
}

