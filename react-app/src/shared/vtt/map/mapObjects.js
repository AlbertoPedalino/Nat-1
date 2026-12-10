import { titleCase } from '../../ui/textCase.js';
import { clamp } from '../../numbers.js';
// A map object stores only a kebab-case name: a Lucide icon's, or a
// game-icons.net drawing's after `game:` (pages/vtt/objects/gameDrawings.js).
// Rendering resolves the name through Lucide's own dynamic catalog or the
// drawings' generated files; arbitrary markup and image bytes can therefore
// never enter the token row.
export const GAME_DRAWING_PREFIX = 'game:';
const MAP_OBJECT_KEY_RE = /^(?:game:)?[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const DEFAULT_MAP_OBJECT_STROKE = 1.8;
export const MIN_MAP_OBJECT_STROKE = 0.5;
export const MAX_MAP_OBJECT_STROKE = 4;

export function normalizeMapObjectStroke(value) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return DEFAULT_MAP_OBJECT_STROKE;
  return clamp(parsed, MIN_MAP_OBJECT_STROKE, MAX_MAP_OBJECT_STROKE);
}

export function normalizeMapObjectKey(value) {
  const key = String(value || '').trim().toLowerCase();
  return key.length <= 80 && MAP_OBJECT_KEY_RE.test(key) ? key : null;
}

// Furniture rather than a creature: a Lucide object, or a picture the GM
// uploaded directly onto the map. The token maker also uploads its portrait to
// image_path, but gives the piece a colour for its ring; that colour is the
// durable distinction between a framed token and unframed scenery. Furniture
// gets resize/rotate handles, while a creature keeps its square.
export function isMapPiece(token) {
  if (!token || token.characterId) return false;
  return isMapObject(token) || (Boolean(token.imagePath) && !token.color);
}

// A map object: an icon standing on the map (a chest, a door, a trap), as
// opposed to scenery or a creature. It is restyled from its menu, and on a
// square grid it stands in the middle of its square (geometry.js).
export function isMapObject(token) {
  return Boolean(token?.iconKey);
}

export function mapObjectLabel(key) {
  const name = String(normalizeMapObjectKey(key) || '').replace(GAME_DRAWING_PREFIX, '');
  return titleCase(name.split('-').filter(Boolean).join(' '));
}
