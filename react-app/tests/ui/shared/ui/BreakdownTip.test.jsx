import { fireEvent, render, screen } from '@testing-library/react';
import { expect, test } from 'vitest';
import BreakdownTip from '../../../../src/shared/ui/BreakdownTip.jsx';

const PARTS = [
  { source: 'Chain Shirt', amount: 13 },
  { source: 'DEX (max +2)', amount: 2 },
  { source: 'Shield', amount: 2 },
];

// The AC tile's lines (user request 2026-12-10): opened by a click on the
// figure, not by passing over it, and closed by another.
test('a click on the figure lists what makes it, and their total', async () => {
  render(
    <>
      <BreakdownTip title="Armor Class 17" parts={PARTS}><span>17</span></BreakdownTip>
      <button type="button">elsewhere</button>
    </>,
  );
  const figure = screen.getByRole('button', { name: 'Armor Class 17' });
  fireEvent.mouseOver(figure);
  expect(screen.queryByText('Chain Shirt')).toBeNull();

  fireEvent.click(figure);
  expect(await screen.findByText('Chain Shirt')).toBeTruthy();
  expect(screen.getByText('13')).toBeTruthy();
  expect(screen.getAllByText('+2')).toHaveLength(2);
  expect(screen.getByText('Total')).toBeTruthy();
  expect(figure.getAttribute('aria-expanded')).toBe('true');

  fireEvent.click(figure);
  expect(figure.getAttribute('aria-expanded')).toBe('false');
});

test('a figure with nothing to list is shown as it is', () => {
  render(<BreakdownTip title="Armor Class 18" parts={[]}><span>18</span></BreakdownTip>);
  expect(screen.queryByRole('button')).toBeNull();
  expect(screen.getByText('18')).toBeTruthy();
});
