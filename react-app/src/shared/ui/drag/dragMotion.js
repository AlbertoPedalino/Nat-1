// Pure motion math and style contract for the drag reorder (useDragReorder):
// the DM screen's notes, the battle map's background strip. The hook only
// reads rectangles and writes custom properties, so all the arithmetic stays
// testable outside a DOM.

export const FLIP_DURATION_MS = 180;

// The dragged card is moved by custom properties instead of by overwriting
// `transform` directly: the card keeps declaring its own transform in `sx`, so
// nothing can silently fight the drag over who owns that property.
export const OFFSET_X_VAR = '--drag-x';
export const OFFSET_Y_VAR = '--drag-y';
export const SLIDE_VAR = '--drag-slide';

// Exported so the card's `sx` and this module cannot drift apart: the card
// spreads these, the hook feeds the variables inside them.
export const DRAG_TRANSFORM = `translate3d(var(${OFFSET_X_VAR}, 0px), var(${OFFSET_Y_VAR}, 0px), 0)`;
export const DRAG_TRANSITION = `transform var(${SLIDE_VAR}, 0ms) ease`;

// Where the dragged card has to be pushed so it stays pinned under the pointer.
// `natural` is the rectangle the card occupies with no offset applied, which
// changes every time the grid reflows around the drag — feeding the fresh one
// in is what keeps the card from jumping when the others reorder mid-drag.
export function dragTranslate(pointer, grabOffset, natural) {
  return {
    x: pointer.x - grabOffset.x - natural.left,
    y: pointer.y - grabOffset.y - natural.top,
  };
}

// How far the pointer sits inside the card when the drag starts, so the card
// keeps the same spot under the cursor instead of snapping its corner to it.
export function grabOffsetFor(pointer, rect) {
  return { x: pointer.x - rect.left, y: pointer.y - rect.top };
}

// FLIP inversion: for every card that moved between two snapshots, the offset
// that puts it back where it was. Animating those offsets to zero turns the
// instant grid reflow into a slide.
export function flipOffsets(previous, next, skipId) {
  const offsets = new Map();
  next.forEach((rect, id) => {
    if (id === skipId) return;
    const before = previous.get(id);
    if (!before) return;
    const dx = before.left - rect.left;
    const dy = before.top - rect.top;
    if (dx || dy) offsets.set(id, { dx, dy });
  });
  return offsets;
}

// Pure drop-target math so the pointer handling stays a thin shell: picks the
// card whose centre is closest to the pointer, then decides whether the dragged
// item belongs before or after it.
export function resolveDropIndex(rects, point, fromIndex) {
  if (!Array.isArray(rects) || rects.length === 0) return fromIndex;
  let nearest = 0;
  let nearestDistance = Infinity;
  rects.forEach((rect, index) => {
    const centerX = rect.left + rect.width / 2;
    const centerY = rect.top + rect.height / 2;
    const distance = (point.x - centerX) ** 2 + (point.y - centerY) ** 2;
    if (distance < nearestDistance) {
      nearestDistance = distance;
      nearest = index;
    }
  });

  const rect = rects[nearest];
  const after = point.x > rect.left + rect.width / 2;
  let target = after ? nearest + 1 : nearest;
  // The dragged item still occupies its own slot, so dropping past it shifts
  // every later index down by one.
  if (Number.isInteger(fromIndex) && fromIndex < target) target -= 1;
  return Math.min(rects.length - 1, Math.max(0, target));
}
