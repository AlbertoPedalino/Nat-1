import { fireEvent, render, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import SummonedCreaturePanel from '../../../../../src/pages/charsheet/forms/SummonedCreaturePanel.jsx';
import { SheetActionsProvider } from '../../../../../src/pages/charsheet/state/SheetActionsContext.jsx';

const STEED = 'Otherworldly Steed';
const slam = (type) => [{ name: 'Otherworldly Slam', entries: [`{@damage 1d8 + summonSpellLevel} ${type} damage.`] }];

vi.mock('../../../../../src/pages/charsheet/forms/useSummonedCreatureRecords.js', () => ({
  useSummonedCreatureRecords: () => ({
    status: 'ready',
    records: [{
      name: STEED,
      source: 'XPHB',
      summonedBySpell: 'Find Steed|XPHB',
      summonedBySpellLevel: 2,
      size: ['L'],
      type: { type: { choose: ['celestial', 'fey', 'fiend'] } },
      ac: [{ special: '10 + 1 per spell level' }],
      hp: { special: "5 + 10 per spell level (the steed has a number of Hit Dice [d10s] equal to the spell's level)" },
      str: 18, dex: 12, con: 14, int: 6, wis: 12, cha: 8,
      _versions: [
        { name: `${STEED} (Celestial)`, source: 'XPHB', type: 'celestial', action: slam('Radiant') },
        { name: `${STEED} (Fey)`, source: 'XPHB', type: 'fey', action: slam('Psychic') },
      ],
    }],
  }),
}));

const descriptor = { name: STEED, source: 'XPHB', minimumSpellLevel: 2, tracked: true };
const paladin = (summons) => ({ className: 'Paladin', level: 5, ...(summons ? { summons } : {}) });

function renderPanel(character) {
  const onUpdateCharacter = vi.fn();
  render(
    <SheetActionsProvider value={{ onUpdateCharacter }}>
      <SummonedCreaturePanel descriptor={descriptor} character={character} castLevel={2} abilityMod={3} spellAttackBonus={6} spellSaveDc={14} />
    </SheetActionsProvider>,
  );
  const saved = () => onUpdateCharacter.mock.calls.map(([update]) => update(character));
  return { saved };
}

test('Find Steed summons the picked form at the picked slot', () => {
  const { saved } = renderPanel(paladin());
  fireEvent.click(screen.getByRole('button', { name: 'Fey' }));
  fireEvent.click(screen.getByRole('button', { name: /Summon \(level 2 slot\)/ }));
  expect(saved()[0].summons[STEED]).toEqual({ form: `${STEED} (Fey)`, creatureType: '', spellLevel: 2, hpCurrent: null });
});

test('a summoned steed keeps its form and slot, tracks its HP and can be dismissed', () => {
  const { saved } = renderPanel(paladin({ [STEED]: { form: `${STEED} (Fey)`, creatureType: '', spellLevel: 3, hpCurrent: null } }));
  // 5 + 10 per spell level, at level 3; no picker while it is on the field.
  expect(screen.getAllByText('35').length).toBeGreaterThan(1);
  expect(screen.queryByRole('button', { name: /Summon/ })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Celestial' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: `Damage ${STEED}` }));
  expect(saved()[0].summons[STEED].hpCurrent).toBe(34);
  fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
  expect(saved()[1].summons).toEqual({});
});
