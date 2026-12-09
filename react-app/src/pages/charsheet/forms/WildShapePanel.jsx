import { useMemo } from 'react';
import { Stack } from '@mui/material';
import { useSheetActions } from '../state/SheetActionsContext.jsx';
import { useCharacterPatch } from './useCharacterPatch.js';
import { beastSummary, findBeast, parseBeastRef } from '../../../shared/character/forms/beasts.js';
import { BeastStatBlock, BeastPickerRow } from './BeastStatBlock.jsx';
import CreaturePanel, { RuleLines } from './CreaturePanel.jsx';
import { useBeastsDb, useFeatureForms } from './useBeastsDb.js';
import {
  getActiveWildShape,
  enterWildShapePatch,
  exitWildShapePatch,
} from '../../../shared/character/forms/wildShapeForm.js';
import { featureFormSnapshot, wildShapeTempHp } from '../../../shared/character/forms/wildShapeRules.js';
import { classLevel, hasClassFeature } from '../../../shared/character/progression/classLevel.js';
import { UI_COLORS } from '../../../shared/ui/colors.js';
import { baseChoiceKey } from '../../../shared/character/progression/choiceUtils.js';
import EmptyLine from '../../../shared/ui/EmptyLine.jsx';
import { tempHpAfter } from '../../../shared/character/combat/vitals.js';
import { filterByBooks } from '../../../shared/content/booksView.js';

// Sheet panel for the Wild Shape action. Lists the player's known beast forms
// (chosen in the builder), and transforms into / reverts from one. Transform
// resolves the beast snapshot, writes it to C.wildShape, swaps in the beast HP
// pool and Temporary HP — every stat/AC/HP override flows from that one field.

const druidLevel = (C) => classLevel(C, 'Druid');

function knownFormRefs(C) {
  const choices = C?.choices || {};
  for (const [k, v] of Object.entries(choices)) {
    if (baseChoiceKey(k) === 'druid_wild_shape_forms') {
      return Array.isArray(v) ? v : (v ? [v] : []);
    }
  }
  return [];
}

export default function WildShapePanel({ action, character, sheet, resources, onResChange }) {
  const { onUpdateSheet } = useSheetActions();
  const patchCharacter = useCharacterPatch();
  const beastsDb = useBeastsDb();
  const featureForms = useFeatureForms();
  const resKey = action?.resKey;
  const usesLeft = resKey ? Number(resources?.[resKey] ?? 0) : Infinity;

  const lv = druidLevel(character);
  const active = getActiveWildShape(character);
  const refs = useMemo(() => knownFormRefs(character), [character]);
  const forms = useMemo(() => refs
    .map((ref) => ({ ref, beast: findBeast(beastsDb, ref), parsed: parseBeastRef(ref) }))
    .filter((f) => f.parsed), [refs, beastsDb]);
  // Forms a feature gives (Circle Forms: Bear Form, Cat Form), resolved for
  // this druid; no pick in the builder.
  const extraForms = useMemo(() => filterByBooks(featureForms, character)
    .filter((form) => hasClassFeature(character, form.requiresFeature))
    .map((form) => ({ form, snapshot: featureFormSnapshot(character, form) }))
    .filter((entry) => entry.snapshot), [featureForms, character]);

  const transform = (beast) => {
    if (!beast || !patchCharacter) return;
    // Wild Shape costs one use unless you're already shaped (switching forms is
    // re-casting Wild Shape, so it also spends a use). Block when none are left.
    if (resKey && typeof onResChange === 'function') {
      if (usesLeft <= 0) return;
      onResChange(resKey, -1);
    }
    patchCharacter((prev) => enterWildShapePatch(prev, beast, wildShapeTempHp(prev, beast, druidLevel(prev))));
    // The HP block reads Temp HP from sheet state, which isn't re-derived from the
    // character patch — mirror the Druid-level grant so it shows immediately.
    const granted = wildShapeTempHp(character, beast, druidLevel(character));
    onUpdateSheet?.({ tempHP: tempHpAfter(sheet?.tempHP, 'grantTempHp', granted) });
  };
  const revert = () => {
    // Temp HP persists after reverting, so only the form is ended here.
    patchCharacter?.(exitWildShapePatch());
  };

  if (active) {
    const b = active.beast;
    return (
      <CreaturePanel
        creature={b}
        meta="Wild Shape"
        onDismiss={revert}
        dismissLabel="Revert to normal form"
        rules={<RuleLines rules={WILD_SHAPE_RULES} />}
      >
        {b.tempHpGrant != null
          ? <BeastStatBlock b={b} typeLabel="Wild Shape form" hpLabel="Temp HP" showCr={false} />
          : <BeastStatBlock b={b} typeLabel="Beast" hpLabel="Form HP" tempHP={wildShapeTempHp(character, b, lv)} />}
      </CreaturePanel>
    );
  }

  // Choosing: the known forms, each with its own Transform.
  return (
    <CreaturePanel
      title="Known Beast Forms"
      choices={(
        <>
          {!forms.length && !extraForms.length ? (
            <EmptyLine>No forms chosen yet — pick beasts in the character builder (Class Choices → Wild Shape).</EmptyLine>
          ) : (
            <Stack spacing={0.5}>
              {forms.map(({ ref, beast, parsed }) => (
                <BeastPickerRow
                  key={ref}
                  beast={beast}
                  name={parsed.name}
                  source={beast?.source || parsed.source}
                  summary={beast ? beastSummary(beast) : 'Beast data unavailable'}
                  summaryColor={beast ? undefined : UI_COLORS.dangerMuted}
                  actionLabel="Transform"
                  onAction={() => transform(beast)}
                  actionDisabled={!beast || usesLeft <= 0}
                  typeLabel="Beast"
                  hpLabel="Form HP"
                />
              ))}
              {extraForms.map(({ form, snapshot }) => (
                <BeastPickerRow
                  key={`${form.name}|${form.source}`}
                  beast={snapshot}
                  name={form.name}
                  source={form.source}
                  summary={`${form.requiresFeature} · ${snapshot.size} · AC ${snapshot.ac ?? '—'} · Temp HP ${snapshot.tempHpGrant ?? 0}`}
                  actionLabel="Transform"
                  onAction={() => transform(snapshot)}
                  actionDisabled={usesLeft <= 0}
                  typeLabel="Wild Shape form"
                  hpLabel="Temp HP"
                />
              ))}
            </Stack>
          )}
        </>
      )}
      action={lv >= 2 ? {
        warn: usesLeft <= 0,
        note: usesLeft <= 0
          ? 'No Wild Shape uses left — finish a Short or Long Rest.'
          : `Transform spends one Wild Shape use (${usesLeft} left).`,
      } : null}
      rules={<RuleLines rules={WILD_SHAPE_RULES} />}
    />
  );
}

// What a druid keeps in a beast's shape (XPHB Wild Shape).
const WILD_SHAPE_RULES = [
  { title: 'Kept', text: "Your own HP, INT/WIS/CHA, features and proficiencies; saves and skills use the higher of your bonus or the form's." },
];

