import { useCallback, useEffect, useRef } from 'react';
import { LONG_PRESS_AFTERMATH_MS, startHold } from './longPress.js';

// A finger has no right button, so holding still is how a menu is asked for:
// on a piece or a mark of the battle map, on a turn of the initiative, on a
// roller (+ Advantage / + Disadvantage); and how a finger picks up a card to
// reorder it where a swipe must still scroll (useDragReorder's touchHold).
// One press-and-hold for the whole app: held LONG_PRESS_MS without wandering
// further than LONG_PRESS_SLOP, a touch is a long press; anything shorter is a
// tap. `onTakeover` ends whatever the press had started before the menu opens
// (on the map: what became a menu was never a drag).
//
// A press is a pointer event (the map's) or a touch's point (a roller's
// touchstart): anything with clientX and clientY. A mouse never holds: it has
// a right button. The hold itself is startHold (longPress.js).
//
// What follows a hold is the hold's, not a tap's: the click as the finger
// lifts and the phone's own context menu (Android sends both, iOS mostly
// neither). The caller reports the lift (`endLongPress`) and asks of such an
// event `swallowLongPressAftermath(event)`, which stops it and answers true.
// A menu opened another way while the finger is down (the phone's own context
// menu before the hold took) is `claimLongPress()`: the hold opens no second.
export function useLongPress(onTakeover) {
  const longPressRef = useRef(null);
  const pressingRef = useRef(false);
  const heldRef = useRef(false);
  const aftermathUntilRef = useRef(0);

  const cancelLongPress = useCallback(() => {
    longPressRef.current?.cancel();
    longPressRef.current = null;
  }, []);

  // `open(at)` once held. For a piece it is armed before the "can this be
  // moved" check: marking somebody else's monster is exactly what a player
  // needs the menu for. A new press ends the last one's aftermath.
  const armLongPress = useCallback((press, open) => {
    heldRef.current = false;
    aftermathUntilRef.current = 0;
    pressingRef.current = false;
    if (press.pointerType === 'mouse' || !open) return;
    cancelLongPress();
    pressingRef.current = true;
    longPressRef.current = startHold(press, (at) => {
      longPressRef.current = null;
      heldRef.current = true;
      onTakeover?.();
      open(at);
    });
  }, [cancelLongPress, onTakeover]);

  // The hold is let go of as soon as the finger moves.
  const cancelLongPressIfMoved = useCallback((press) => {
    if (longPressRef.current && !longPressRef.current.moved(press)) longPressRef.current = null;
  }, []);

  // The finger lifted: a hold that took keeps what follows for a moment.
  const endLongPress = useCallback(() => {
    cancelLongPress();
    pressingRef.current = false;
    if (!heldRef.current) return;
    heldRef.current = false;
    aftermathUntilRef.current = Date.now() + LONG_PRESS_AFTERMATH_MS;
  }, [cancelLongPress]);

  const claimLongPress = useCallback(() => {
    cancelLongPress();
    if (pressingRef.current) heldRef.current = true;
  }, [cancelLongPress]);

  const swallowLongPressAftermath = useCallback((event) => {
    if (!heldRef.current && Date.now() >= aftermathUntilRef.current) return false;
    event.preventDefault();
    event.stopPropagation();
    return true;
  }, []);

  useEffect(() => cancelLongPress, [cancelLongPress]);

  return {
    armLongPress,
    cancelLongPress,
    cancelLongPressIfMoved,
    endLongPress,
    claimLongPress,
    swallowLongPressAftermath,
  };
}
