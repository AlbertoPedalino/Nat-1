import test from 'node:test';
import assert from 'node:assert/strict';
import {
  dragTranslate, flipOffsets, grabOffsetFor, resolveDropIndex,
} from '../../../../../src/shared/ui/drag/dragMotion.js';

test('drop index follows the nearest card centre and accounts for the dragged slot', () => {
  const rects = [
    { left: 0, top: 0, width: 100, height: 100 },
    { left: 120, top: 0, width: 100, height: 100 },
    { left: 240, top: 0, width: 100, height: 100 },
  ];
  assert.equal(resolveDropIndex(rects, { x: 10, y: 50 }, 2), 0);
  assert.equal(resolveDropIndex(rects, { x: 300, y: 50 }, 0), 2);
  assert.equal(resolveDropIndex(rects, { x: 130, y: 50 }, 0), 0);
  assert.equal(resolveDropIndex([], { x: 0, y: 0 }, 1), 1);
});

test('the dragged card stays under the pointer after the grid reflows around it', () => {
  const grabOffset = grabOffsetFor({ x: 120, y: 60 }, { left: 100, top: 40 });
  assert.deepEqual(grabOffset, { x: 20, y: 20 });

  // Same slot, pointer moved: the card follows by the pointer delta.
  assert.deepEqual(
    dragTranslate({ x: 200, y: 90 }, grabOffset, { left: 100, top: 40 }),
    { x: 80, y: 30 },
  );
  // Pointer unchanged but the note was reordered into another slot: the
  // translation absorbs the jump instead of the card visibly teleporting.
  assert.deepEqual(
    dragTranslate({ x: 120, y: 60 }, grabOffset, { left: 400, top: 240 }),
    { x: -300, y: -200 },
  );
});

test('FLIP offsets invert the slots the other notes just slid into', () => {
  const previous = new Map([
    ['a', { left: 0, top: 0 }],
    ['b', { left: 200, top: 0 }],
    ['c', { left: 400, top: 0 }],
  ]);
  const next = new Map([
    ['a', { left: 200, top: 40 }],
    ['b', { left: 200, top: 0 }],
    ['c', { left: 0, top: 0 }],
  ]);

  const offsets = flipOffsets(previous, next, 'a');
  // 'a' is the dragged card: its transform belongs to the pointer, not the FLIP.
  assert.equal(offsets.has('a'), false);
  // 'b' never moved, so animating it would only cost a frame.
  assert.equal(offsets.has('b'), false);
  assert.deepEqual(offsets.get('c'), { dx: 400, dy: 0 });
});

test('FLIP ignores cards that appeared or vanished between snapshots', () => {
  const offsets = flipOffsets(
    new Map([['a', { left: 0, top: 0 }]]),
    new Map([['a', { left: 0, top: 100 }], ['new', { left: 300, top: 0 }]]),
    null,
  );
  assert.deepEqual([...offsets.keys()], ['a']);
  assert.deepEqual(offsets.get('a'), { dx: 0, dy: -100 });
});
