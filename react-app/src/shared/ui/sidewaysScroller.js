import { useCallback, useRef, useState } from 'react';
import { useEventListener } from './useEventListener.js';
import { swallowNextClick } from './swallowNextClick.js';
import { DRAG_START_PX } from './longPress.js';

// A row that scrolls sideways with no scrollbar (the map's initiative order):
// a bar always on under the faces was noise. A finger or a trackpad scrolls
// it, a mouse drags it (useMouseDragScroll), and an entry cut off at its edge
// says there is more. Its text is not selectable, so a drag along it moves
// the row instead of selecting the names.
export const SIDEWAYS_SCROLLER_SX = Object.freeze({
  minWidth: 0,
  overflowX: 'auto',
  overflowY: 'hidden',
  scrollbarWidth: 'none',
  '&::-webkit-scrollbar': { display: 'none' },
  userSelect: 'none',
});

// A mouse drags such a row along, as a finger does (user decision 2026-12-11:
// not the wheel, whose sideways turn nobody expects). A press that travels is
// a drag, and the click that ends it does not reach the entry it was let go
// over (swallowNextClick); one that stays put is a click. `skip` is a selector
// for what a press may start a drag of its own from (a piece dragged onto the
// map). Spread the answer's `onPointerDown` on the row; `dragging` is true
// while it moves.
export function useMouseDragScroll(ref, { skip = null } = {}) {
  const pressRef = useRef(null);
  const [pressing, setPressing] = useState(false);
  const [dragging, setDragging] = useState(false);

  const onPointerDown = useCallback((event) => {
    if (event.pointerType !== 'mouse' || event.button !== 0) return;
    if (skip && event.target.closest?.(skip)) return;
    const row = ref.current;
    if (!row || row.scrollWidth <= row.clientWidth) return;
    pressRef.current = { x: event.clientX, scrollLeft: row.scrollLeft, moved: false };
    setPressing(true);
  }, [ref, skip]);

  useEventListener(window, 'pointermove', (event) => {
    const press = pressRef.current;
    const row = ref.current;
    if (!press || !row) return;
    const dx = event.clientX - press.x;
    if (!press.moved) {
      if (Math.abs(dx) < DRAG_START_PX) return;
      press.moved = true;
      setDragging(true);
    }
    row.scrollLeft = press.scrollLeft - dx;
  }, { enabled: pressing });

  const endPress = () => {
    const moved = Boolean(pressRef.current?.moved);
    pressRef.current = null;
    setPressing(false);
    setDragging(false);
    if (moved) swallowNextClick(ref.current);
  };
  useEventListener(window, 'pointerup', endPress, { enabled: pressing });
  useEventListener(window, 'pointercancel', endPress, { enabled: pressing });

  return { onPointerDown, dragging };
}
