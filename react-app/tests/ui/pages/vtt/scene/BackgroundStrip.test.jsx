import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, vi } from 'vitest';

vi.mock('../../../../../src/shared/cloud/api/vttMapImages.js', () => ({
  signMapImage: vi.fn(async (path) => `signed:${path}`),
}));

const { default: BackgroundStrip } = await import('../../../../../src/pages/vtt/scene/BackgroundStrip.jsx');

beforeEach(() => {
  window.localStorage.clear();
});

function renderStrip(props = {}) {
  const handlers = {
    onSelect: vi.fn(), onAdd: vi.fn(), onRemove: vi.fn(), onRename: vi.fn(), onReorder: vi.fn(),
  };
  render(
    <BackgroundStrip
      backgrounds={['day.webp', 'dusk.webp', 'night.webp']}
      selected="dusk.webp"
      {...handlers}
      {...props}
    />,
  );
  return handlers;
}

test('a thumbnail and the arrows pick a background, wrapping round the ends', () => {
  const { onSelect } = renderStrip({ selected: 'night.webp' });
  expect(screen.getByRole('button', { name: 'Show background 3' })).toHaveAttribute('aria-pressed', 'true');

  fireEvent.click(screen.getByRole('button', { name: 'Show background 1' }));
  expect(onSelect).toHaveBeenLastCalledWith('day.webp');
  fireEvent.click(screen.getByRole('button', { name: 'Next background' }));
  expect(onSelect).toHaveBeenLastCalledWith('day.webp');
  fireEvent.click(screen.getByRole('button', { name: 'Previous background' }));
  expect(onSelect).toHaveBeenLastCalledWith('dusk.webp');
  fireEvent.keyDown(screen.getByRole('group', { name: 'Backgrounds' }), { key: 'ArrowRight' });
  expect(onSelect).toHaveBeenLastCalledWith('day.webp');
});

test('removing a background deletes it only on the second click', () => {
  const { onRemove } = renderStrip();
  fireEvent.click(screen.getByRole('button', { name: 'Remove background 2' }));
  expect(onRemove).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Confirm removing background 2' }));
  expect(onRemove).toHaveBeenCalledWith('dusk.webp');
});

test('a single background has no arrows, and the add tile takes a file', () => {
  const { onAdd } = renderStrip({ backgrounds: ['day.webp'], selected: 'day.webp' });
  expect(screen.queryByRole('button', { name: 'Next background' })).toBeNull();
  const file = new File(['x'], 'room.png', { type: 'image/png' });
  const input = document.querySelector('input[type="file"]');
  fireEvent.change(input, { target: { files: [file] } });
  expect(onAdd).toHaveBeenCalledWith(file);
});

test('the slider folds to a small button and opens again, and remembers it', () => {
  renderStrip();
  fireEvent.click(screen.getByRole('button', { name: 'Hide the backgrounds' }));
  expect(screen.queryByRole('group', { name: 'Backgrounds' })).toBeNull();
  expect(screen.getByRole('button', { name: 'Show the backgrounds' })).toHaveTextContent('2 / 3');
  expect(window.localStorage.getItem('gb:vtt:background-strip-collapsed')).toBe('1');

  fireEvent.click(screen.getByRole('button', { name: 'Show the backgrounds' }));
  expect(screen.getByRole('group', { name: 'Backgrounds' })).toBeInTheDocument();
  expect(window.localStorage.getItem('gb:vtt:background-strip-collapsed')).toBe('0');
});

const TITLES = { 'day.webp': 'Tavern by day', 'night.webp': 'Tavern by night' };

test('titles show on the thumbnails and the search keeps the ones whose title matches', () => {
  const { onSelect } = renderStrip({ titles: TITLES });
  expect(screen.getByRole('button', { name: 'Show background 1, Tavern by day' })).toHaveTextContent('Tavern by day');

  fireEvent.change(screen.getByRole('searchbox', { name: 'Search backgrounds by title' }), { target: { value: 'night' } });
  expect(screen.queryByRole('button', { name: /Show background 1/ })).toBeNull();
  // Numbered by place in the whole list, not in what the search left.
  expect(screen.getByRole('button', { name: 'Show background 3, Tavern by night' })).toBeInTheDocument();
  // The one on show is filtered out: the arrow keys start from what is left.
  fireEvent.keyDown(screen.getByRole('group', { name: 'Backgrounds' }), { key: 'ArrowRight' });
  expect(onSelect).toHaveBeenLastCalledWith('night.webp');

  fireEvent.change(screen.getByRole('searchbox', { name: 'Search backgrounds by title' }), { target: { value: 'cellar' } });
  expect(screen.getByText('No background has that title.')).toBeInTheDocument();
});

test('arrow keys typed in the search move the caret, not the background', () => {
  const { onSelect } = renderStrip({ titles: TITLES });
  fireEvent.keyDown(screen.getByRole('searchbox', { name: 'Search backgrounds by title' }), { key: 'ArrowLeft' });
  expect(onSelect).not.toHaveBeenCalled();
});

test('the pencil asks to rename that background', () => {
  const { onRename } = renderStrip({ titles: TITLES });
  fireEvent.click(screen.getByRole('button', { name: 'Rename background 2' }));
  expect(onRename).toHaveBeenCalledWith('dusk.webp');
});

test('Alt+arrow on a thumbnail moves it one place, but not through a search', () => {
  const { onReorder } = renderStrip({ titles: TITLES });
  fireEvent.keyDown(screen.getByRole('button', { name: 'Show background 1, Tavern by day' }), { key: 'ArrowRight', altKey: true });
  expect(onReorder).toHaveBeenCalledWith(['dusk.webp', 'day.webp', 'night.webp']);
  fireEvent.keyDown(screen.getByRole('button', { name: 'Show background 1, Tavern by day' }), { key: 'ArrowLeft', altKey: true });
  expect(onReorder).toHaveBeenCalledTimes(1);

  fireEvent.change(screen.getByRole('searchbox', { name: 'Search backgrounds by title' }), { target: { value: 'tavern' } });
  fireEvent.keyDown(screen.getByRole('button', { name: 'Show background 3, Tavern by night' }), { key: 'ArrowLeft', altKey: true });
  expect(onReorder).toHaveBeenCalledTimes(1);
});

// jsdom lays nothing out: each thumbnail is given a 100px slot by its place
// among its siblings, so a reorder moves the slots like the real strip.
function stubSlots() {
  screen.getAllByRole('button', { name: /^Show background/ }).forEach((thumb) => {
    const wrap = thumb.parentElement;
    wrap.getBoundingClientRect = () => {
      const left = [...wrap.parentElement.children].indexOf(wrap) * 100;
      return { left, top: 0, right: left + 92, bottom: 52, width: 92, height: 52, x: left, y: 0 };
    };
  });
}

function pointer(type, props = {}) {
  const event = new Event(type, { bubbles: true, cancelable: true });
  return Object.assign(event, { button: 0, pointerId: 1, ...props });
}

test('dragging a thumbnail writes the new order once, on drop, and does not show it', () => {
  const { onReorder, onSelect } = renderStrip();
  stubSlots();
  const thumb = screen.getByRole('button', { name: 'Show background 1' });
  act(() => { fireEvent(thumb, pointer('pointerdown', { clientX: 40, clientY: 20 })); });
  act(() => { fireEvent(thumb, pointer('pointermove', { clientX: 250, clientY: 20 })); });
  expect(onReorder).not.toHaveBeenCalled();
  act(() => { fireEvent(window, pointer('pointerup', { clientX: 250, clientY: 20 })); });
  fireEvent.click(thumb);
  expect(onReorder).toHaveBeenCalledTimes(1);
  expect(onReorder).toHaveBeenCalledWith(['dusk.webp', 'night.webp', 'day.webp']);
  expect(onSelect).not.toHaveBeenCalled();
});

test('a press without a move is a plain click', () => {
  const { onReorder, onSelect } = renderStrip();
  stubSlots();
  const thumb = screen.getByRole('button', { name: 'Show background 1' });
  act(() => { fireEvent(thumb, pointer('pointerdown', { clientX: 40, clientY: 20 })); });
  act(() => { fireEvent(window, pointer('pointerup', { clientX: 40, clientY: 20 })); });
  fireEvent.click(thumb);
  expect(onReorder).not.toHaveBeenCalled();
  expect(onSelect).toHaveBeenCalledWith('day.webp');
});
