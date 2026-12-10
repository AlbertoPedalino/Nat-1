import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { expect, test } from 'vitest';
import { AskProvider, useAsk } from '../../../../src/shared/ui/AskProvider.jsx';

// Hands the test the provider's API, as a screen would use it.
function renderAsk() {
  const api = {};
  function Probe() {
    Object.assign(api, useAsk());
    return null;
  }
  render(<AskProvider><Probe /></AskProvider>);
  return api;
}

async function closed() {
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
}

test('a confirmation answers true for its main key and false for Cancel or Escape', async () => {
  const { askConfirm } = renderAsk();
  let answer;
  act(() => { askConfirm({ title: 'Delete it?', message: 'It goes for good.', confirmLabel: 'Delete', danger: true }).then((value) => { answer = value; }); });
  const panel = await screen.findByRole('dialog', { name: 'Delete it?' });
  expect(panel).toHaveTextContent('It goes for good.');
  fireEvent.click(within(panel).getByRole('button', { name: 'Delete' }));
  await waitFor(() => expect(answer).toBe(true));
  await closed();

  act(() => { askConfirm({ title: 'Delete it?' }).then((value) => { answer = value; }); });
  fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cancel' }));
  await waitFor(() => expect(answer).toBe(false));
  await closed();

  answer = undefined;
  act(() => { askConfirm({ title: 'Delete it?' }).then((value) => { answer = value; }); });
  fireEvent.keyDown(await screen.findByRole('dialog'), { key: 'Escape', code: 'Escape' });
  await waitFor(() => expect(answer).toBe(false));
});

test('a text answer comes back trimmed; Enter sends it; an empty box waits unless it may be empty', async () => {
  const { askText } = renderAsk();
  let answer;
  act(() => { askText({ title: 'Rename', label: 'Name', initial: 'Tavern' }).then((value) => { answer = value; }); });
  const panel = await screen.findByRole('dialog', { name: 'Rename' });
  const box = within(panel).getByRole('textbox', { name: 'Name' });
  expect(box).toHaveValue('Tavern');

  fireEvent.change(box, { target: { value: '   ' } });
  expect(within(panel).getByRole('button', { name: 'Save' })).toBeDisabled();
  fireEvent.change(box, { target: { value: '  Ambush ' } });
  fireEvent.submit(box);
  await waitFor(() => expect(answer).toBe('Ambush'));
  await closed();

  act(() => { askText({ title: 'Title', label: 'Title', initial: 'Day', allowEmpty: true }).then((value) => { answer = value; }); });
  const optional = await screen.findByRole('dialog', { name: 'Title' });
  fireEvent.change(within(optional).getByRole('textbox'), { target: { value: '' } });
  fireEvent.click(within(optional).getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(answer).toBe(''));
  await closed();

  act(() => { askText({ title: 'Title' }).then((value) => { answer = value; }); });
  fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cancel' }));
  await waitFor(() => expect(answer).toBeNull());
});

test('asking again while a question is open cancels the first', async () => {
  const { askConfirm, askText } = renderAsk();
  let first;
  act(() => { askConfirm({ title: 'First?' }).then((value) => { first = value; }); });
  await screen.findByRole('dialog', { name: 'First?' });
  act(() => { askText({ title: 'Second' }); });
  await waitFor(() => expect(first).toBe(false));
  expect(await screen.findByRole('dialog', { name: 'Second' })).toBeInTheDocument();
});

test('asking without the provider fails loudly instead of answering for the user', async () => {
  let api;
  function Probe() {
    api = useAsk();
    return null;
  }
  render(<Probe />);
  await expect(api.askConfirm({ title: 'Sure?' })).rejects.toThrow('AskProvider');
});
