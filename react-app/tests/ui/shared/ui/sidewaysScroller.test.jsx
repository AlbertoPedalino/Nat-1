import { useRef } from 'react';
import { act, fireEvent, render } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { useMouseDragScroll } from '../../../../src/shared/ui/sidewaysScroller.js';

function Row({ onPick }) {
  const ref = useRef(null);
  const { onPointerDown } = useMouseDragScroll(ref, { skip: '[data-board-drag]' });
  return (
    <div ref={ref} data-testid="row" onPointerDown={onPointerDown}>
      <button type="button" onClick={onPick}>Goblin</button>
      <button type="button" data-board-drag="" onClick={onPick}>Orc</button>
    </div>
  );
}

// jsdom has no PointerEvent and lays nothing out: the events are built by hand,
// and the row is given a width and a content width.
function pointer(type, props = {}) {
  const event = new Event(type, { bubbles: true, cancelable: true });
  return Object.assign(event, { button: 0, pointerType: 'mouse', pointerId: 1, ...props });
}

function renderRow() {
  const onPick = vi.fn();
  const view = render(<Row onPick={onPick} />);
  const row = view.container.querySelector('[data-testid="row"]');
  Object.defineProperty(row, 'scrollWidth', { value: 600 });
  Object.defineProperty(row, 'clientWidth', { value: 200 });
  row.scrollLeft = 100;
  const [goblin, orc] = row.querySelectorAll('button');
  return { row, goblin, orc, onPick };
}

function press(target, steps) {
  act(() => { fireEvent(target, pointer('pointerdown', { clientX: steps[0] })); });
  steps.slice(1).forEach((x) => act(() => { fireEvent(window, pointer('pointermove', { clientX: x })); }));
  act(() => { fireEvent(window, pointer('pointerup', { clientX: steps.at(-1) })); });
}

test('a mouse dragged along the row scrolls it, and the release is no click', () => {
  const { row, goblin, onPick } = renderRow();
  press(goblin, [300, 280, 240]);
  expect(row.scrollLeft).toBe(160);
  fireEvent.click(goblin);
  expect(onPick).not.toHaveBeenCalled();
});

test('a press that stays put is a click', () => {
  const { row, goblin, onPick } = renderRow();
  press(goblin, [300, 302]);
  expect(row.scrollLeft).toBe(100);
  fireEvent.click(goblin);
  expect(onPick).toHaveBeenCalledOnce();
});

test('a finger, and a piece dragged onto the map, are left alone', () => {
  const { row, goblin, orc } = renderRow();
  act(() => { fireEvent(goblin, pointer('pointerdown', { pointerType: 'touch', clientX: 300 })); });
  act(() => { fireEvent(window, pointer('pointermove', { pointerType: 'touch', clientX: 200 })); });
  expect(row.scrollLeft).toBe(100);
  press(orc, [300, 200]);
  expect(row.scrollLeft).toBe(100);
});
