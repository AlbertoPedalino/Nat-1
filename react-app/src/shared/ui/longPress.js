// What a phone's own long press feels like, for every press-and-hold in the
// app (battle map, tokens, roll buttons, turns of the initiative, cards
// reordered by touch): held this long without wandering further than the
// slop, a touch is a long press; anything shorter is a tap.
export const LONG_PRESS_MS = 480;
export const LONG_PRESS_SLOP = 12;

// Whether a pointer that came down at `from` and is now at `at` has wandered
// past the slop: a hold let go, a press that became a drag rather than a click
// or a tap. Either is a point ({ x, y }) or an event or touch (clientX,
// clientY).
const pointOf = (point) => ({ x: point.clientX ?? point.x, y: point.clientY ?? point.y });
export function wanderedFrom(from, at) {
  const a = pointOf(from);
  const b = pointOf(at);
  return Math.hypot(b.x - a.x, b.y - a.y) > LONG_PRESS_SLOP;
}

// How far a mouse travels while pressed before the press is a drag rather
// than a click: a piece pulled out of a list, a row dragged along.
export const DRAG_START_PX = 7;

// How long after the finger lifts a click (or a phone's own context menu)
// still belongs to the long press, not to an ordinary tap: Android sends one,
// iOS mostly does not.
export const LONG_PRESS_AFTERMATH_MS = 700;

// The tick under the finger that says a hold took (where the phone can buzz:
// Android): one length for every hold, a roller's menu or a card picked up.
const LONG_PRESS_TICK_MS = 10;
export function longPressTick() {
  globalThis.navigator?.vibrate?.(LONG_PRESS_TICK_MS);
}

// One press-and-hold, the whole app's (useLongPress wraps it for a component;
// a gesture run outside React, a piece pulled out of a list, calls it
// directly). `press` is where the finger came down (anything with clientX and
// clientY); `onHold(at)` runs once it has stayed LONG_PRESS_MS, after the
// tick. The answer follows the finger: `moved(press)` lets the hold go once it
// wanders past LONG_PRESS_SLOP and says whether it still stands; `cancel()`
// lets it go; `pending` is true until it takes or is let go.
export function startHold(press, onHold) {
  const from = { x: press.clientX, y: press.clientY };
  let timer = setTimeout(() => {
    timer = null;
    longPressTick();
    onHold(from);
  }, LONG_PRESS_MS);
  const cancel = () => {
    clearTimeout(timer);
    timer = null;
  };
  return {
    get pending() { return timer !== null; },
    cancel,
    moved(at) {
      if (timer !== null && wanderedFrom(from, at)) cancel();
      return timer !== null;
    },
  };
}
