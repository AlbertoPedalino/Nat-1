import { fireEvent, render, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import CreaturePanel, { RuleLines } from '../../../../../src/pages/charsheet/forms/CreaturePanel.jsx';

// Every creature panel lays its parts in one order: header, choices and the
// action closing them, HP, the stat block, rules, then the note.
test('the parts stand in one order, whatever the creature', () => {
  const onDismiss = vi.fn();
  const onSummon = vi.fn();
  const { container } = render(
    <CreaturePanel
      creature={{ name: 'Otherworldly Steed', source: 'XPHB' }}
      meta="Level 2 slot"
      onDismiss={onDismiss}
      choices={<p>CHOICES</p>}
      action={{ label: 'Summon', onClick: onSummon, note: 'ACTION NOTE' }}
      hp={{ current: 20, max: 25, onDelta: vi.fn(), plusLabel: 'Heal steed', minusLabel: 'Damage steed', stateLabel: 'gone' }}
      rules={<RuleLines rules={[{ title: 'Life Bond', text: 'RULE TEXT' }]} />}
      note="FOOTNOTE"
    >
      <p>STAT BLOCK</p>
    </CreaturePanel>,
  );
  const text = container.textContent;
  const order = ['Otherworldly Steed', 'Level 2 slot', 'CHOICES', 'Summon', 'ACTION NOTE', 'HP', 'STAT BLOCK', 'Life Bond.', 'RULE TEXT', 'FOOTNOTE'];
  const at = order.map((part) => text.indexOf(part));
  expect(at.every((index) => index >= 0)).toBe(true);
  expect([...at].sort((a, b) => a - b)).toEqual(at);
  fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
  fireEvent.click(screen.getByRole('button', { name: 'Summon' }));
  expect(onDismiss).toHaveBeenCalledTimes(1);
  expect(onSummon).toHaveBeenCalledTimes(1);
});

test('a part with nothing to show is left out', () => {
  render(<CreaturePanel title="Eldritch Cannon" icon={null} meta="0/1 active"><p>BOARDS</p></CreaturePanel>);
  expect(screen.getByText('Eldritch Cannon')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Dismiss' })).toBeNull();
  expect(screen.queryByText('HP')).toBeNull();
  expect(screen.getByText('BOARDS')).toBeInTheDocument();
});
