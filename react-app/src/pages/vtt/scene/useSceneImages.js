import { useCallback } from 'react';
import {
  addSceneBackground,
  removeSceneBackground,
  removeSceneImage,
  replaceSceneImage,
} from '../../../shared/cloud/api/vttScenePictures.js';
import { updateScene } from '../../../shared/cloud/api/vttScenes.js';
import {
  backgroundEntries, backgroundTitle, backgroundTitleFromFile, reorderedBackgrounds, sceneView, viewPatch,
  withBackgroundEntries,
} from '../../../shared/vtt/scene/scene.js';
import { failureMessage, runBusy } from '../../../shared/ui/busyAction.js';
import { useAsk } from '../../../shared/ui/AskProvider.jsx';
import { useLatest } from '../../../shared/ui/useLatest.js';
import { askBackgroundTitle } from './askBackgroundTitle.jsx';
import { useDeferredSceneWrite } from './useDeferredSceneWrite.js';

// Written straight after the change: a pause here would leave a window in
// which a removal could be undone by the older list still waiting to go out.
const BACKGROUNDS_SAVE_DELAY = 0;

// The scene's pictures: uploading or removing the battlemap and backgrounds,
// naming and ordering the backgrounds, and switching what is on show. While
// the projector is frozen (not following), the GM's switch changes only their
// own view (gmView).
export function useSceneImages({
  scene, onSceneChange, role, notify, setBusy, beginSceneEdit, noteSceneWrite, setGmView,
  projectorFollowingRef, backgroundForViewport,
}) {
  const { askText } = useAsk();
  // The scene as it is once the GM has answered a title panel: it may have
  // moved on (an echo, another change) while the panel was open.
  const sceneRef = useLatest(scene);
  // Every picture change takes the same shape: one cloud call returning the
  // updated row, plus a cleanup that may fail without failing the change.
  const runSceneImageChange = useCallback(async (change, failure, success) => {
    return runBusy({ setBusy, notify }, async () => {
      const result = await change();
      onSceneChange(result.scene);
      if (result.cleanupError) {
        notify('warning', 'The picture was saved, but an old uploaded file could not be cleaned up.');
      }
      return result;
    }, failure, { success });
  }, [notify, onSceneChange]);

  const handleUploadMap = useCallback(
    (file) => runSceneImageChange(() => replaceSceneImage(scene, file), 'Could not upload that image.', 'Map uploaded.'),
    [runSceneImageChange, scene],
  );
  const handleRemoveMap = useCallback(
    () => runSceneImageChange(() => removeSceneImage(scene), 'Could not remove that picture.', 'Map removed.'),
    [runSceneImageChange, scene],
  );

  // A new background is named as it comes in, in its title panel (the strip
  // searches by title): an emptied box uploads it untitled, Cancel does not
  // upload it. It goes on show at once — unless presentation is frozen: then
  // it is the GM's private preparation like any other pick.
  const handleUploadBackground = useCallback(async (file) => {
    const title = await askBackgroundTitle(askText, { file, initial: backgroundTitleFromFile(file?.name) });
    if (title == null) return;
    const show = projectorFollowingRef.current;
    const result = await runSceneImageChange(
      () => addSceneBackground(sceneRef.current, file, { show, title }),
      'Could not upload that image.',
      'Background uploaded.',
    );
    if (result?.path) setGmView({ shownImage: 'background', backgroundPath: result.path });
  }, [askText, runSceneImageChange, sceneRef]);

  // Without a path: the background currently on this GM's screen.
  const handleRemoveBackground = useCallback((path) => {
    const target = typeof path === 'string' ? path : backgroundForViewport;
    if (!target) return null;
    return runSceneImageChange(
      () => removeSceneBackground(scene, target),
      'Could not remove that picture.',
      'Background removed.',
    );
  }, [backgroundForViewport, runSceneImageChange, scene]);

  // Renaming and reordering rewrite the list only: shown at once, written
  // right after, guarded against the echo of an older row.
  const saveBackgrounds = useDeferredSceneWrite(
    { sceneId: scene.id, beginSceneEdit, noteSceneWrite, notify },
    'backgrounds', BACKGROUNDS_SAVE_DELAY, 'Could not save the backgrounds.',
  );
  const showBackgrounds = useCallback((base, entries) => {
    onSceneChange(withBackgroundEntries(base, entries));
    saveBackgrounds(entries);
  }, [onSceneChange, saveBackgrounds]);

  const handleRenameBackground = useCallback(async (path) => {
    const current = backgroundTitle(scene, path);
    // An emptied box clears the title.
    const typed = await askBackgroundTitle(askText, { path, initial: current });
    if (typed == null || typed === current) return;
    const latest = sceneRef.current;
    showBackgrounds(latest, backgroundEntries(latest, { titles: { ...latest.backgroundTitles, [path]: typed } }));
  }, [askText, scene, sceneRef, showBackgrounds]);

  const handleReorderBackgrounds = useCallback((paths) => {
    const entries = reorderedBackgrounds(scene, paths);
    if (entries) showBackgrounds(scene, entries);
  }, [scene, showBackgrounds]);

  // Mode switch and background pick are one move: the GM's view changes, and
  // the row follows unless presentation is frozen.
  const changeView = useCallback(async (next, failure) => {
    setGmView(next);
    // A frozen selection is private preparation. The public scene row remains
    // on its previous picture until the GM explicitly resumes sharing.
    if (role.isGm && !projectorFollowingRef.current) return;
    const patch = viewPatch(sceneView(scene), next);
    if (!Object.keys(patch).length) return;
    onSceneChange({ ...scene, ...patch });
    try {
      noteSceneWrite(await updateScene(scene.id, patch));
    } catch (cause) {
      notify('error', failureMessage(failure, cause));
    }
  }, [noteSceneWrite, notify, onSceneChange, role.isGm, scene]);

  const handleShownImageChange = useCallback(
    (shownImage) => changeView(
      { shownImage, backgroundPath: backgroundForViewport },
      'Could not switch the picture.',
    ),
    [backgroundForViewport, changeView],
  );
  const handleSelectBackground = useCallback(
    (backgroundPath) => changeView(
      { shownImage: 'background', backgroundPath },
      'Could not switch the background.',
    ),
    [changeView],
  );

  return {
    handleUploadMap, handleRemoveMap, handleUploadBackground, handleRemoveBackground,
    handleRenameBackground, handleReorderBackgrounds, handleShownImageChange, handleSelectBackground,
  };
}
