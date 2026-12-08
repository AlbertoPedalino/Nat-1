import { useCallback } from 'react';
import { useSheetActions } from '../state/SheetActionsContext.jsx';

// How a feature panel (Wild Shape, a companion, a summon, the Eldritch Cannon)
// saves what its form module's patch builders answer: `patch` is a patch, or
// `(prev) => patch` built from the latest character, so quick clicks never
// work from a stale one; null changes nothing. Null, not a function, on a
// sheet that cannot be changed (read-only): a panel checks it before it spends
// a use or a slot.
export function useCharacterPatch() {
  const { onUpdateCharacter } = useSheetActions();
  const patchCharacter = useCallback((patch) => onUpdateCharacter((prev) => {
    const next = typeof patch === 'function' ? patch(prev) : patch;
    return next ? { ...prev, ...next } : prev;
  }), [onUpdateCharacter]);
  return onUpdateCharacter ? patchCharacter : null;
}
