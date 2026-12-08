import DiceToast from '../../../shared/character/dice/DiceToast.jsx';
import { useStoreValue } from '../../../shared/valueStore.js';

// The sheet's dice toast: the last roll or notice, read from its store
// (useSheetRolls), so showing and closing it redraws this toast alone.
// A sheet that leaves its rolls to the map's toast still shows its notices.
// Always there, showing nothing until a roll: what a roll draws is worked
// out while the sheet opens (DiceToast's warmRolls), not as the first roll
// shows, when it restyled the whole page and the leaning ability scores
// shook.
export default function SheetDiceToast({ toastStore, showOwnRollToast }) {
  const toast = useStoreValue(toastStore);
  const shown = toast && (showOwnRollToast || toast.notice) ? toast : null;
  return <DiceToast toast={shown} onClose={() => toastStore.set(null)} />;
}
