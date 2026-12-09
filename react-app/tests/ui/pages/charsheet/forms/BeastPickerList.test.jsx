import { render, screen } from '@testing-library/react';
import { expect, test } from 'vitest';
import { BeastPickerList } from '../../../../../src/pages/charsheet/forms/BeastStatBlock.jsx';

// Every creature picker (Wild Shape's forms, Wild Companion's familiars) is
// one list: its rows, or one line saying there are none.
test('a picker lists its rows, or says it has none', () => {
  const { rerender } = render(<BeastPickerList emptyText="No matches."><p>Owl</p><p>Cat</p></BeastPickerList>);
  expect(screen.getByText('Owl')).toBeInTheDocument();
  expect(screen.queryByText('No matches.')).toBeNull();
  rerender(<BeastPickerList emptyText="No matches.">{[].map(() => null)}</BeastPickerList>);
  expect(screen.getByText('No matches.')).toBeInTheDocument();
});
