import { useMemo, useState } from 'react';
import { Stack } from '@mui/material';
import ScrollWell from '../../../shared/ui/ScrollWell.jsx';
import { useCharacterPatch } from './useCharacterPatch.js';
import SearchField from '../../../shared/ui/SearchField.jsx';
import { filterOptions } from '../../../shared/content/searchText.js';
import { beastSummary, findFamiliarBeasts } from '../../../shared/character/forms/beasts.js';
import { WILD_SHAPE_RESOURCE_KEY } from '../../../shared/character/forms/wildShapeForm.js';
import { BeastStatBlock, BeastPickerRow } from './BeastStatBlock.jsx';
import CreaturePanel, { RuleLines } from './CreaturePanel.jsx';
import { useBeastsDb } from './useBeastsDb.js';
import { useCreatureRolls } from './useCreatureRolls.js';
import {
  getActiveWildCompanion,
  getWildCompanionHp,
  setWildCompanionHpPatch,
  summonWildCompanionPatch,
  dismissWildCompanionPatch,
} from '../../../shared/character/forms/wildCompanionForm.js';
import { DetailNote } from '../layout/DetailPanel.jsx';
import { filterByBooks } from '../../../shared/content/booksView.js';
import EmptyLine from '../../../shared/ui/EmptyLine.jsx';
import { useCostMode } from './useCostMode.js';
import CostModeToggle from './CostModeToggle.jsx';

// Sheet panel for the Druid's Wild Companion (XPHB 2024). Casts Find Familiar by
// expending either a Wild Shape use or a spell slot: pick any Beast of CR 0 to
// summon as a Fey familiar that lasts until a Long Rest. The familiar is a
// separate creature (no transform / stat override) — its form is stored at
// C.wildCompanion for the stat block.

export default function WildCompanionPanel({ character, sheet, resources, onResChange }) {
  const patchCharacter = useCharacterPatch();
  // The familiar is its own creature: its rolls never take the druid's
  // exhaustion penalty.
  const { rollCheck, rollFormulaToast } = useCreatureRolls();
  const beastsDb = useBeastsDb();
  const [query, setQuery] = useState('');

  // Find Familiar is cast with a Wild Shape use or a spell slot.
  const costMode = useCostMode({
    character,
    sheet,
    usesLeft: Number(resources?.[WILD_SHAPE_RESOURCE_KEY] ?? 0),
    resKey: WILD_SHAPE_RESOURCE_KEY,
    onResChange,
  });
  const { canPay: canSummon, cost, slotLevel } = costMode;

  const active = getActiveWildCompanion(character);
  const familiars = useMemo(() => findFamiliarBeasts(filterByBooks(beastsDb, character)), [beastsDb, character]);
  // Match the app-wide search behaviour (accent-folding, multi-term) and the
  // builder's beast picker by searching name + CR + size through filterOptions.
  const visible = useMemo(
    () => filterOptions(familiars, query, (b) => `${b.name} ${b.cr} ${b.size}`),
    [familiars, query],
  );

  const summon = (beast) => {
    if (!beast || !patchCharacter || !costMode.spend()) return;
    patchCharacter(summonWildCompanionPatch(beast));
  };
  const dismiss = () => patchCharacter?.(dismissWildCompanionPatch());

  // Apply a signed HP delta to the familiar, resolving/clamping against the latest
  // state so rapid clicks never race off a stale current value.
  const applyHpDelta = (delta) => patchCharacter?.((prev) => (
    setWildCompanionHpPatch(prev, (getWildCompanionHp(prev)?.current ?? 0) + delta)
  ));

  if (active) {
    const b = active.beast;
    const hp = getWildCompanionHp(character);
    return (
      <CreaturePanel
        creature={b}
        meta="Familiar · Fey"
        onDismiss={dismiss}
        hp={hp ? {
          current: hp.current,
          max: hp.max,
          onDelta: applyHpDelta,
          plusLabel: 'Heal familiar',
          minusLabel: 'Damage familiar',
          stateLabel: 'down',
        } : null}
        rules={<RuleLines rules={FAMILIAR_RULES} />}
      >
        <BeastStatBlock b={b} typeLabel="Fey" hpLabel="HP" onRoll={rollCheck} onRollFormula={rollFormulaToast} />
      </CreaturePanel>
    );
  }

  // Choosing: how it is paid, then the beasts to summon, each with its own
  // Summon (the list is the choice and the action at once).
  return (
    <CreaturePanel
      title="Familiar"
      meta="CR 0 Beast · Fey"
      choices={(
        <>
          <CostModeToggle costMode={costMode} useLabel="Wild Shape" sx={{ mb: 0.5 }} />
          <SearchField
            value={query}
            onChange={setQuery}
            placeholder="Search beasts…"
            stopPropagation
            density="compact"
            sx={{ mb: 0.5 }}
          />
          {!familiars.length ? (
            <DetailNote sx={{ mt: 0 }}>Loading beasts…</DetailNote>
          ) : (
            <ScrollWell maxHeight={260} sx={{ p: 0.5 }}>
              <Stack spacing={0.5}>
                {visible.map((beast) => (
                  <BeastPickerRow
                    key={`${beast.name}|${beast.source}`}
                    beast={beast}
                    name={beast.name}
                    source={beast.source}
                    summary={beastSummary(beast)}
                    actionLabel="Summon"
                    onAction={() => summon(beast)}
                    actionDisabled={!canSummon}
                    typeLabel="Fey"
                  />
                ))}
                {!visible.length ? <EmptyLine>No matches.</EmptyLine> : null}
              </Stack>
            </ScrollWell>
          )}
          <DetailNote warn={!canSummon}>
            {!canSummon
              ? 'No Wild Shape uses or spell slots left — finish a rest.'
              : `Summoning spends ${cost === 'slot' ? `a level ${slotLevel} spell slot` : 'one Wild Shape use'}.`}
          </DetailNote>
        </>
      )}
      rules={<RuleLines rules={FAMILIAR_RULES} />}
    />
  );
}

// Find Familiar as Wild Companion casts it (XPHB).
const FAMILIAR_RULES = [
  { title: 'Fey spirit', text: "Rolls its own Initiative and acts on its own turn. It can't attack, but takes other actions normally." },
  { title: 'Vanishes', text: 'When you finish a Long Rest.' },
];


