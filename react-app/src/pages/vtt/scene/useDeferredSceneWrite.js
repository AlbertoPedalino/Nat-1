import { useCallback } from 'react';
import { updateScene } from '../../../shared/cloud/api/vttScenes.js';
import { failureMessage } from '../../../shared/ui/busyAction.js';
import { useDebouncedCallback } from '../../../shared/ui/useDebouncedCallback.js';

// One scene field written after a pause (the grid, the play area, a
// picture's light, the background list): the caller shows the change at once,
// the row is written once the changes stop (only the last value), and the edit
// is guarded against its own echo (beginSceneEdit / noteSceneWrite) so an older
// row cannot undo it. A pending write is dropped on unmount.
export function useDeferredSceneWrite({
  sceneId, beginSceneEdit, noteSceneWrite, notify,
}, field, delay, failure, onSaved) {
  const write = useDebouncedCallback((value, finishEdit) => {
    updateScene(sceneId, { [field]: value })
      .then((saved) => {
        noteSceneWrite(saved);
        onSaved?.(saved);
      })
      .catch((cause) => notify('error', failureMessage(failure, cause)))
      .finally(finishEdit);
  }, delay);
  return useCallback((value) => write(value, beginSceneEdit(field)), [beginSceneEdit, field, write]);
}
