import { MAX_BACKGROUND_TITLE } from '../../../shared/vtt/scene/scene.js';
import BackgroundPicture from './BackgroundPicture.jsx';

// The background's title panel, over the map: the picture itself, and the
// title the strip finds it by. A new one (`file`) is offered its file's name;
// an uploaded one (`path`) its current title. Resolves the title ('' clears
// it), or null when the GM cancels — for a new one, nothing is uploaded.
export function askBackgroundTitle(askText, { file = null, path = null, initial = '' }) {
  const adding = Boolean(file);
  return askText({
    title: adding ? 'New background' : 'Rename background',
    label: 'Title',
    note: 'The strip at the bottom of the map finds backgrounds by title. It can stay empty.',
    initial,
    allowEmpty: true,
    maxLength: MAX_BACKGROUND_TITLE,
    surface: 'map',
    confirmLabel: adding ? 'Add background' : 'Save',
    preview: <BackgroundPicture file={file} path={path} width={240} height={135} />,
  });
}
