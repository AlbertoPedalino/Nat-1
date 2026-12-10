import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { vi } from 'vitest';
import ClassPanel from '../../../../../src/pages/charbuilder/progression/ClassPanel.jsx';
import { AskProvider } from '../../../../../src/shared/ui/AskProvider.jsx';

const fighter = { name: 'Fighter', source: 'XPHB' };
const wizard = { name: 'Wizard', source: 'XPHB' };
const rogue = { name: 'Rogue', source: 'XPHB' };

function setup(overrides = {}) {
  const character = {
    className: fighter.name,
    classSource: fighter.source,
    classLevel: 1,
    level: 2,
    activeClassTab: 0,
    extraClasses: [{ name: rogue.name, source: rogue.source, level: 1 }],
    scoreMethod: 'manual',
    manualScores: { str: 16, dex: 16, con: 16, int: 16, wis: 16, cha: 16 },
    choices: {},
    ...overrides,
  };
  const dispatch = vi.fn();
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
  render(<ClassPanel state={{ data: { classes: [fighter, wizard, rogue] }, search: {} }} character={character} dispatch={dispatch} />, { wrapper: AskProvider });
  return { dispatch, confirm };
}

test.each([0, 1])('changing the class in tab %i requires confirmation and supports cancellation', async (activeClassTab) => {
  const { dispatch, confirm } = setup({ activeClassTab });
  fireEvent.click(screen.getByText('Wizard'));
  const dialog = await screen.findByRole('dialog', { name: 'Change class?' });
  expect(dialog).toHaveTextContent(activeClassTab ? 'Rogue (XPHB)' : 'Fighter (XPHB)');
  expect(dialog).toHaveTextContent('Wizard (XPHB)');
  expect(confirm).not.toHaveBeenCalled();
  expect(dispatch).not.toHaveBeenCalled();

  fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(dispatch).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('Wizard'));
  fireEvent.click(await screen.findByRole('button', { name: 'Change class' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(dispatch).toHaveBeenCalledOnce();
  expect(dispatch).toHaveBeenCalledWith({
    type: activeClassTab ? 'extra-class/select' : 'class/select',
    ...(activeClassTab ? { index: 0 } : {}),
    className: wizard.name,
    source: wizard.source,
    classObject: wizard,
  });
});

test.each([0, 1])('selecting the first class in empty tab %i needs no confirmation', (activeClassTab) => {
  const { dispatch, confirm } = setup(activeClassTab
    ? { activeClassTab, extraClasses: [{ name: '', source: '', level: 1 }] }
    : { className: '', classSource: '', extraClasses: [] });
  fireEvent.click(screen.getByText('Wizard'));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(confirm).not.toHaveBeenCalled();
  expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({
    type: activeClassTab ? 'extra-class/select' : 'class/select', className: 'Wizard',
  }));
});

test.each([0, 1])('clicking the already selected class in tab %i keeps its choices', (activeClassTab) => {
  const { dispatch, confirm } = setup({ activeClassTab });
  fireEvent.click(screen.getByText(activeClassTab ? 'Rogue' : 'Fighter'));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(confirm).not.toHaveBeenCalled();
  expect(dispatch).not.toHaveBeenCalled();
});

test('adding a multiclass and switching tabs need no confirmation', () => {
  const { dispatch, confirm } = setup();
  fireEvent.click(screen.getByRole('button', { name: 'Multiclass' }));
  expect(dispatch).toHaveBeenCalledWith({ type: 'multiclass/add' });
  fireEvent.click(screen.getByRole('button', { name: 'Rogue Lv 1' }));
  expect(dispatch).toHaveBeenCalledWith({ type: 'class-tab/set', tab: 1 });
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(confirm).not.toHaveBeenCalled();
});

test('removing a multiclass requires confirmation and supports cancellation', async () => {
  const { dispatch, confirm } = setup({ activeClassTab: 1 });
  fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
  const dialog = await screen.findByRole('dialog', { name: 'Remove multiclass?' });
  expect(dialog).toHaveTextContent('Rogue Lv 1');
  expect(confirm).not.toHaveBeenCalled();
  expect(dispatch).not.toHaveBeenCalled();

  fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(dispatch).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Remove class' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(dispatch).toHaveBeenCalledOnce();
  expect(dispatch).toHaveBeenCalledWith({ type: 'multiclass/remove', index: 0 });
});

test('removing an empty multiclass tab needs no confirmation', () => {
  const { dispatch } = setup({ activeClassTab: 1, extraClasses: [{ name: '', source: '', level: 1 }] });
  fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(dispatch).toHaveBeenCalledWith({ type: 'multiclass/remove', index: 0 });
});

test('the primary class tab has no Remove button', () => {
  setup();
  expect(screen.queryByRole('button', { name: 'Remove' })).not.toBeInTheDocument();
});

test('Escape dismisses the confirmation panel without replacing the class', async () => {
  const { dispatch } = setup();
  fireEvent.click(screen.getByText('Wizard'));
  fireEvent.keyDown(await screen.findByRole('dialog'), { key: 'Escape', code: 'Escape' });
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(dispatch).not.toHaveBeenCalled();
});
