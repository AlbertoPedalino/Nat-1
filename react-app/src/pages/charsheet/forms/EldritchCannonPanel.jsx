import { useMemo, useState } from 'react';
import { Box, Button, Stack, Typography } from '@mui/material';
import { useSheetActions } from '../state/SheetActionsContext.jsx';
import ACDisplay from '../stats/ACDisplay.jsx';
import DefensesPanel from '../stats/DefensesPanel.jsx';
import { CreatureOptionRow, dismissButtonSx } from './BeastStatBlock.jsx';
import CreaturePanel from './CreaturePanel.jsx';
import CreatureHpBox from './CreatureHpBox.jsx';
import { useCharacterPatch } from './useCharacterPatch.js';
import { ACTION_COLORS } from '../../../shared/ui/entityColors.js';
import { ACTION_CATEGORY_LABELS } from '../../../shared/character/sheet/actionCategories.js';
import {
  CANNON_AC,
  CANNON_DAMAGE_IMMUNITIES,
  artificerLevel,
  cannonMaxHp,
  maxCannons,
  cannonDamageDice,
  protectorThpDice,
  getActiveCannons,
  addCannonPatch,
  removeCannonPatch,
  updateCannonHpPatch,
} from '../../../shared/character/forms/eldritchCannonForm.js';
import { withModifier } from '../../../shared/ui/numberFormat.js';
import { FONT_SIZES } from '../../../shared/ui/fonts.js';
import { SIZE_NAMES } from '../../../shared/content/rulesVocabulary.js';
import { spellcastingNumbers } from '../../../shared/character/spells/spellcastingNumbers.js';
import { CannonRulesSummary, CannonActionRow } from './EldritchCannonParts.jsx';
import { clampCreatureHp, currentCreatureHp } from '../../../shared/character/forms/creatureHp.js';
import { detailTitleSx } from '../layout/DetailPanel.jsx';
import { TEXT_STYLES } from '../../../shared/ui/textStyles.js';
import { useCostMode } from './useCostMode.js';
import CostModeToggle from './CostModeToggle.jsx';
import { INK_EDGE } from '../../../shared/ui/shadows.js';

// Sheet panel for the Artillerist's Eldritch Cannon (EFA 2024), in the
// creature panels' frame (CreaturePanel): "Activate" creates a cannon
// (spending the Long Rest use or a spell slot), and each active cannon has a
// board with its HP, AC and defenses, and its firing options — Flamethrower /
// Force Ballista / Protector (Bonus Action) plus, from level 9, Detonate
// (Reaction), each row tinted by the action-economy colour of its type.

// The sizes a cannon is made in.
const CANNON_SIZES = [{ value: 'S', label: 'Small' }, { value: 'T', label: 'Tiny' }];

// The cannon's defenses, as the character's Defenses box lists them.
const CANNON_DEFENSES = CANNON_DAMAGE_IMMUNITIES.map((type) => ({ kind: 'Immune', type }));

export default function EldritchCannonPanel({ action, character, sheet, resources, onResChange }) {
  const { onRoll, onShowToast } = useSheetActions();
  const patchCharacter = useCharacterPatch();
  const C = character;
  const [size, setSize] = useState('S');

  const lv = artificerLevel(C);
  const { abilityModifier: intMod, attack: spellAtk, dc } = spellcastingNumbers(C, 'int');
  const maxHp = cannonMaxHp(lv);
  const dmgDice = cannonDamageDice(lv);
  const thpFormula = withModifier(protectorThpDice(lv), intMod);

  const cannons = getActiveCannons(C);
  const capacity = maxCannons(lv);
  const canAddMore = cannons.length < capacity;

  // A cannon is created with the 1/Long Rest use or a spell slot.
  const resKey = action?.resKey; // 'eldritch_cannon'
  const costMode = useCostMode({
    character: C,
    sheet,
    usesLeft: resKey ? Number(resources?.[resKey] ?? 0) : 0,
    resKey,
    onResChange,
  });
  const { canPay: canCreate, cost, slotLevel } = costMode;

  const firingModes = useMemo(() => {
    const modes = [
      {
        key: 'flamethrower',
        name: 'Flamethrower',
        cat: 'bonus',
        rollers: [{ kind: 'damage', formula: dmgDice, label: `Dmg ${dmgDice} fire` }],
        desc: `The cannon blasts fire in a 15-foot Cone. Each creature there makes a DEX save (DC ${dc}), taking {@damage ${dmgDice}} Fire damage on a failure, or half on a success. Flammable objects not worn/carried start burning.`,
      },
      {
        key: 'ballista',
        name: 'Force Ballista',
        cat: 'bonus',
        attackBonus: spellAtk,
        rollers: [{ kind: 'damage', formula: dmgDice, label: `Dmg ${dmgDice} force` }],
        desc: `Make a ranged spell attack from the cannon at a creature or object within 120 ft. On a hit: {@damage ${dmgDice}} Force damage, and a creature is pushed up to 5 ft from the cannon.`,
      },
      {
        key: 'protector',
        name: 'Protector',
        cat: 'bonus',
        rollers: [{ kind: 'tempHp', formula: thpFormula, label: `Temp HP ${thpFormula}` }],
        desc: `The cannon emits positive energy: itself and each creature you choose within 10 ft gain Temporary HP equal to {@dice ${protectorThpDice(lv)}} + your INT modifier (minimum +1).`,
      },
    ];
    if (lv >= 9) {
      modes.push({
        key: 'detonate',
        name: 'Detonate',
        cat: 'reaction',
        rollers: [{ kind: 'damage', formula: '3d10', label: 'Dmg 3d10 force' }],
        desc: `Reaction when the cannon takes damage (within 60 ft): it detonates and is destroyed. Each creature within 20 ft makes a DEX save (DC ${dc}), taking {@damage 3d10} Force damage on a failure, or half on a success.`,
      });
    }
    return modes;
  }, [dc, dmgDice, thpFormula, spellAtk, lv]);

  const activate = () => {
    if (!canAddMore || !patchCharacter || !costMode.spend()) return;
    patchCharacter((prev) => addCannonPatch(prev, { size, hpCurrent: cannonMaxHp(artificerLevel(prev)) }));
  };

  const dismiss = (index) => patchCharacter?.((prev) => removeCannonPatch(prev, index));

  const applyHp = (index, delta) => {
    if (!patchCharacter || !delta) return;
    const cur = currentCreatureHp(cannons[index]?.hpCurrent, maxHp);
    const next = clampCreatureHp(cur + delta, maxHp);
    if (next === cur) return;
    patchCharacter((prev) => updateCannonHpPatch(prev, index, next));
  };

  // An object, not a creature: the creature panel's frame with no stat
  // block; its fourth part is a board for each active cannon (its HP, AC,
  // defenses and firing options).
  return (
    <CreaturePanel
      icon={null}
      title="Eldritch Cannon"
      meta={`${cannons.length}/${capacity} active`}
      choices={canAddMore ? (
        <>
          <CreatureOptionRow label="Size" value={size} onChange={setSize} options={CANNON_SIZES} />
          <CostModeToggle costMode={costMode} useLabel="Use" slotLabel="Slot" size="xs" sx={{ mb: 0.5 }} />
        </>
      ) : null}
      action={canAddMore ? {
        label: 'Activate Cannon',
        onClick: activate,
        disabled: !canCreate,
        warn: !canCreate,
        note: !canCreate
          ? 'No Long Rest use left and no spell slot to expend — finish a rest.'
          : `Creating spends ${cost === 'slot' ? `a level ${slotLevel} spell slot` : 'the 1/Long Rest use'}.`,
      } : null}
      rules={<CannonRulesSummary maxHp={maxHp} level={lv} />}
    >
      {cannons.length ? (
        <Stack spacing={0.75} sx={{ mb: 0.75 }}>
          {cannons.map((cannon, index) => (
            <Box key={index} sx={cannonBoardSx}>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                <Typography sx={{ ...detailTitleSx, fontSize: FONT_SIZES.xs }}>
                  {SIZE_NAMES[cannon?.size] || 'Small'} Cannon {capacity > 1 ? `#${index + 1}` : ''}
                </Typography>
                <Button
                  size="small"
                  variant="outlined"
                  onClick={() => dismiss(index)}
                  sx={{ ...dismissButtonSx, ml: 'auto' }}
                >
                  Dismiss
                </Button>
              </Box>
              <CreatureHpBox
                current={currentCreatureHp(cannon?.hpCurrent, maxHp)}
                max={maxHp}
                onDelta={(d) => applyHp(index, d)}
                plusLabel="Repair cannon"
                minusLabel="Damage cannon"
                stateLabel="destroyed"
                sx={{ mb: 0 }}
              />
              <Box sx={cannonDefenseSx}>
                <ACDisplay value={CANNON_AC} />
                <DefensesPanel items={CANNON_DEFENSES} sx={{ flex: 1, minWidth: 140 }} />
              </Box>
              {/* Firing options grouped by action economy */}
              {['bonus', 'reaction'].map((cat) => {
                const group = firingModes.filter((m) => m.cat === cat);
                if (!group.length) return null;
                return (
                  <Box key={cat}>
                    <Typography sx={{ ...TEXT_STYLES.label, fontSize: FONT_SIZES.xxxs, color: ACTION_COLORS[cat], mb: 0.25 }}>
                      {ACTION_CATEGORY_LABELS[cat]}
                    </Typography>
                    <Stack spacing={0.5}>
                      {group.map((mode) => (
                        <CannonActionRow
                          key={mode.key}
                          mode={mode}
                          exhaustionLevel={sheet?.exhaustionLevel}
                          onRoll={onRoll}
                          onShowToast={onShowToast}
                        />
                      ))}
                    </Stack>
                  </Box>
                );
              })}
            </Box>
          ))}
        </Stack>
      ) : null}
    </CreaturePanel>
  );
}

// One active cannon: an outlined board, so the dark HP box inside stands out
// as it does on the other creature panels.
const cannonBoardSx = {
  display: 'flex',
  flexDirection: 'column',
  gap: 0.5,
  p: 0.75,
  border: INK_EDGE,
  borderRadius: 1,
};

// AC shield beside the Defenses box, as in the character's header.
const cannonDefenseSx = {
  display: 'flex',
  alignItems: 'center',
  gap: '0.45rem',
  flexWrap: 'wrap',
};
