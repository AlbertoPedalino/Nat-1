import test from 'node:test';
import assert from 'node:assert/strict';
import { LONG_PRESS_MS, LONG_PRESS_SLOP, startHold, wanderedFrom } from '../../../../src/shared/ui/longPress.js';

test('a press wanders once it passes the slop, from points or events alike', () => {
  assert.equal(wanderedFrom({ x: 0, y: 0 }, { x: LONG_PRESS_SLOP, y: 0 }), false);
  assert.equal(wanderedFrom({ x: 0, y: 0 }, { clientX: LONG_PRESS_SLOP + 1, clientY: 0 }), true);
  assert.equal(wanderedFrom({ clientX: 5, clientY: 5 }, { clientX: 9, clientY: 9 }), false);
});

test('a hold takes after LONG_PRESS_MS, unless the finger wanders or it is let go', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const held = [];
  const hold = startHold({ clientX: 10, clientY: 20 }, (at) => held.push(at));
  assert.equal(hold.moved({ clientX: 14, clientY: 20 }), true, 'a small shake keeps it');
  t.mock.timers.tick(LONG_PRESS_MS);
  assert.deepEqual(held, [{ x: 10, y: 20 }]);
  assert.equal(hold.pending, false);

  const wandered = startHold({ clientX: 0, clientY: 0 }, () => held.push('no'));
  assert.equal(wandered.moved({ clientX: 40, clientY: 0 }), false);
  const letGo = startHold({ clientX: 0, clientY: 0 }, () => held.push('no'));
  letGo.cancel();
  t.mock.timers.tick(LONG_PRESS_MS);
  assert.equal(held.length, 1);
});
