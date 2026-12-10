// Pure scene/token rules, shared by the cloud module and (later) the editor.
// No Supabase import here on purpose: this is the part that stays testable with
// plain `node --test`.

import { normalizeEffects } from '../../character/combat/combatEffects.js';
import { normalizeConditions } from '../../character/combat/conditions.js';
import { normalizeFog } from '../map/fog.js';
import { normalizeMapObjectKey, normalizeMapObjectStroke } from '../map/mapObjects.js';
import { VTT_COLORS } from '../colors.js';
import { normalizeImageAtmospheres } from './atmosphere.js';
import { normalizeImageFilters } from './imageFilters.js';
import { clamp, numberOr, roundToTenth } from '../../numbers.js';
import { normalizeHexColor, storedColor } from '../../ui/colors.js';
import { oneLine } from '../../ui/textCase.js';
import { moveItem } from '../../lists.js';
import { filterOptions } from '../../content/searchText.js';

export const LAYERS = Object.freeze(['map', 'tokens', 'gm']);
export const DEFAULT_GRID = Object.freeze({
  size: 70, offsetX: 0, offsetY: 0, visible: true, snapObjects: true, shape: 'square',
  color: storedColor(VTT_COLORS.accent), lineWidth: 1, hexColor: storedColor(VTT_COLORS.exploredHex),
  measureUnit: 'feet', milesPerCell: 6,
});

const MIN_CELL = 8;
const MAX_CELL = 512;
// Half a pixel is the thinnest line a screen will still hint at; past a few the
// squares stop being lines and start being walls.
const MIN_GRID_LINE = 0.5;
const MAX_GRID_LINE = 6;
const MAX_SPAN = 40;

// Columns a client is allowed to write on a token. The GM layer and the
// character link are deliberately absent: RLS rejects a player who touches
// them, and letting the editor send them by accident would turn a policy
// violation into a confusing runtime error.
export const TOKEN_PATCH_KEYS = Object.freeze([
  'x', 'y', 'w', 'h', 'z', 'label', 'color', 'image_path', 'image_url', 'conditions',
  'hp_current', 'hp_max', 'source_ref', 'show_hp', 'effects', 'icon_key', 'icon_stroke_width', 'rotation',
]);

export function normalizeGrid(grid) {
  const source = grid && typeof grid === 'object' ? grid : {};
  const size = clamp(Math.round(numberOr(source.size, DEFAULT_GRID.size)), MIN_CELL, MAX_CELL);
  return {
    size,
    // Offsets are kept exactly as calibrated. Folding them into one square looks
    // harmless, but every stored position (pieces, play area, drawings, hexes)
    // counts cells from the offset, so a fold moved all of them by a whole cell
    // on the next load. On hexes it was worse: rows repeat every √3 × size, not
    // every `size`, so a folded offset Y no longer lined the hexes up with the
    // picture at all.
    offsetX: numberOr(source.offsetX, 0),
    offsetY: numberOr(source.offsetY, 0),
    visible: source.visible !== false,
    // Whether scenery and uploaded pictures land on whole squares. Kept beside
    // the calibration rather than on each piece: it is how this map is being
    // built, not a property of the rug. Scenes written before the switch existed
    // have no key at all, and snapping is the behaviour they were built with.
    snapObjects: source.snapObjects !== false,
    // How the lines are drawn. A printed battlemap already has squares on it and
    // a dark ink over a dark cave is unreadable, so the pair travels with the
    // scene rather than being one look for every map anyone uploads.
    color: normalizeHexColor(source.color, DEFAULT_GRID.color),
    lineWidth: normalizeGridLineWidth(source.lineWidth),
    // Squares or hexes. Token x/y mean cell col/row on one and axial q/r on the
    // other, so this single key decides how every stored coordinate is read —
    // which is why a scene is one or the other and never carries both.
    shape: source.shape === 'hex' ? 'hex' : 'square',
    // What a hex the party has walked is tinted with. On the scene rather than
    // in the GM's browser, because the players and the projector are looking at
    // the same country and it cannot be green on one screen and blue on another.
    hexColor: normalizeHexColor(source.hexColor, DEFAULT_GRID.hexColor),
    // Which scale the ruler answers in, and how far one cell is on the
    // wilderness one. The two are kept apart so switching back to feet does not
    // throw away the miles this map was set up with.
    measureUnit: source.measureUnit === 'miles' ? 'miles' : 'feet',
    milesPerCell: normalizeMilesPerCell(source.milesPerCell) || DEFAULT_GRID.milesPerCell,
  };
}

// Tenths of a mile are as fine as a wilderness scale ever needs, and a hundred
// miles a hex is already a hex the size of a kingdom.
export function normalizeMilesPerCell(value) {
  const miles = numberOr(value, 0);
  if (!(miles > 0)) return 0;
  return clamp(roundToTenth(miles), 0.1, 100);
}

// Also used when drawing, not only when saving: a number typed into the panel is
// on the scene long before it reaches the database, and a line five hundred
// pixels thick is a black screen.
export function normalizeGridLineWidth(value) {
  return clamp(
    Math.round(numberOr(value, DEFAULT_GRID.lineWidth) * 2) / 2,
    MIN_GRID_LINE,
    MAX_GRID_LINE,
  );
}

// The grid is a hint over the picture, never a lid on it: whatever colour it is
// given, it is drawn at a quarter strength so the map underneath keeps reading.
export function gridLineColor(grid) {
  const color = normalizeHexColor(grid?.color, DEFAULT_GRID.color);
  return `${color}40`;
}

// The part of the scene that is in play, in cells. Anything outside it is the
// GM's staging area, and RLS keeps it off the players' wire — this mirrors
// map_token_in_play so the editor can dim what it already knows is private.
// Same rectangle (or both missing).
export function samePlayArea(left, right) {
  if (!left || !right) return left === right;
  return left.x === right.x && left.y === right.y && left.w === right.w && left.h === right.h;
}

export function normalizePlayArea(value) {
  if (!value || typeof value !== 'object') return null;
  const x = Math.round(numberOr(value.x, 0));
  const y = Math.round(numberOr(value.y, 0));
  const w = Math.round(numberOr(value.w, 0));
  const h = Math.round(numberOr(value.h, 0));
  // A zero-width area would hide the entire map, which is never what someone
  // dragging a handle meant.
  if (w < 1 || h < 1) return null;
  return { x, y, w, h };
}

// Mirrors the SQL: the origin cell decides, so a creature straddling the edge is
// in or out by the square it stands on rather than by a majority of its bulk.
export function isTokenInPlay(token, playArea) {
  if (!playArea) return true;
  const x = numberOr(token?.x, 0);
  const y = numberOr(token?.y, 0);
  return x >= playArea.x
    && y >= playArea.y
    && x < playArea.x + playArea.w
    && y < playArea.y + playArea.h;
}
// Kept from the players: a piece or drawing on the GM layer, or hidden on its
// own. The one test of it: the map, the initiative strip, the menus and what is
// written to the database all ask here.
export function isSecretPiece(piece) {
  return Boolean(piece?.hiddenFromPlayers) || piece?.layer === 'gm';
}

export function isTokenVisibleToPlayers(token, playArea) {
  return Boolean(token && !isSecretPiece(token) && isTokenInPlay(token, playArea));
}

export function normalizeLayer(layer) {
  return LAYERS.includes(layer) ? layer : 'tokens';
}

export function sanitizeName(value, fallback = 'Scene') {
  return oneLine(value, 80) || fallback;
}

// The scene name is the GM's own note for the map ("Ambush at the ford", "Lair
// of the dead king"), so putting it above the players' board gives away what
// they are walking into: they are told which table they are at, and nothing
// about the map itself. RLS filters rows and not columns, so the name still
// travels with a live scene — this is the same kind of table etiquette as a
// screen the players are not meant to lean over, not a secret the way a
// GM-layer token is.
export const PLAYER_SCENE_TITLE = 'Battle map';

export function sceneTitleFor(scene, { isGm = false, campaignName = '' } = {}) {
  const campaign = oneLine(campaignName);
  if (!isGm) return campaign || PLAYER_SCENE_TITLE;
  const name = sanitizeName(scene?.name);
  return campaign ? `${campaign} · ${name}` : name;
}

// The `backgrounds` column is the list in the GM's order. An entry is the
// storage path, or `{ path, title }` once the GM has named it: an untitled
// background stays a bare string, so rows written before titles read as they
// always did.
function backgroundEntryPath(entry) {
  const raw = typeof entry === 'string' ? entry : entry?.path;
  return typeof raw === 'string' ? raw.trim() : '';
}

export const MAX_BACKGROUND_TITLE = 60;

// One line; empty means "no title".
export function sanitizeBackgroundTitle(value) {
  return oneLine(value, MAX_BACKGROUND_TITLE);
}

// The title a new background is offered: its file's name, as words
// ("tavern_night.png" -> "tavern night").
export function backgroundTitleFromFile(fileName) {
  return sanitizeBackgroundTitle(String(fileName ?? '').replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' '));
}

// Every background of a scene, in the GM's order, without repeats. A scene
// made before the list existed holds only `background_path`: read as a list of
// one, so it needs no backfill. The shown one is kept even if a stale list
// misses it — it is in Storage and on screen.
export function normalizeBackgrounds(list, shownPath = null) {
  const paths = [];
  for (const entry of Array.isArray(list) ? list : []) {
    const path = backgroundEntryPath(entry);
    if (path && !paths.includes(path)) paths.push(path);
  }
  const shown = typeof shownPath === 'string' ? shownPath.trim() : '';
  if (shown && !paths.includes(shown)) paths.push(shown);
  return paths;
}

// The titles the column's entries carry, keyed by path. Untitled ones have no
// key.
export function normalizeBackgroundTitles(list) {
  const titles = {};
  for (const entry of Array.isArray(list) ? list : []) {
    const path = backgroundEntryPath(entry);
    const title = sanitizeBackgroundTitle(entry?.title);
    if (path && title && !(path in titles)) titles[path] = title;
  }
  return titles;
}

// A scene's background list, whether it came from the database (`toScene`) or
// is a partial object built by hand.
export function sceneBackgrounds(scene) {
  return normalizeBackgrounds(scene?.backgrounds, scene?.backgroundPath);
}

export function backgroundTitle(scene, path) {
  return scene?.backgroundTitles?.[path] || '';
}

// What the `backgrounds` column is written as: the paths in order, each with
// its title when it has one. Every write of the list goes through here so a
// reorder or a removal never drops the titles. `paths` and `titles` default to
// the scene's own.
export function backgroundEntries(scene, {
  paths = sceneBackgrounds(scene),
  titles = scene?.backgroundTitles,
} = {}) {
  return normalizeBackgrounds(paths).map((path) => {
    const title = sanitizeBackgroundTitle(titles?.[path]);
    return title ? { path, title } : path;
  });
}

// The column's entries cleaned for writing, titles kept.
export function normalizeBackgroundEntries(list) {
  return backgroundEntries(null, { paths: list, titles: normalizeBackgroundTitles(list) });
}

// The scene with its background list replaced by `entries` (as
// backgroundEntries writes them): the shape the editor shows before the row
// comes back.
export function withBackgroundEntries(scene, entries) {
  return {
    ...scene,
    backgrounds: normalizeBackgrounds(entries),
    backgroundTitles: normalizeBackgroundTitles(entries),
  };
}

// The order the GM dragged the backgrounds into. Only a permutation of the
// scene's own list counts: a list that has gained or lost one since (a
// removal landing mid-drag) is turned away rather than written.
export function reorderedBackgrounds(scene, paths) {
  const current = sceneBackgrounds(scene);
  const next = normalizeBackgrounds(paths);
  if (next.length !== current.length || next.some((path) => !current.includes(path))) return null;
  if (next.every((path, index) => path === current[index])) return null;
  return backgroundEntries(scene, { paths: next });
}

// Searching the strip by title, as every search in the app (searchText.js):
// each word typed has to be in the title. The same list back for no query.
export function backgroundsMatching(paths, titles, query) {
  return filterOptions(paths, query, (path) => titles?.[path] || '');
}

// One background taken out and put back at `index` (a drag, or Alt+arrow).
export function moveBackground(paths, path, index) {
  return moveItem(paths, paths.indexOf(path), index);
}

// What a client is looking at: which of the two modes, and in background mode
// which background. The scene row holds the published one; the GM may hold a
// private one while presentation is frozen, and the projector a frozen one.
export function sceneView(scene) {
  return {
    shownImage: scene?.shownImage === 'background' ? 'background' : 'map',
    backgroundPath: scene?.backgroundPath || null,
  };
}

// The background a view resolves to on this scene. A view pointing at a
// background that has since been removed falls back to the published one, then
// to the first left, rather than to an empty frame.
export function viewBackgroundPath(scene, view) {
  const list = sceneBackgrounds(scene);
  const wanted = view?.backgroundPath || null;
  if (wanted && list.includes(wanted)) return wanted;
  if (scene?.backgroundPath && list.includes(scene.backgroundPath)) return scene.backgroundPath;
  return list[0] || null;
}

// The scene columns to write to move the published view from `from` to `to`.
// Going to the battlemap leaves the chosen background alone, so coming back
// lands on the same one.
export function viewPatch(from, to) {
  const patch = {};
  const shownImage = to?.shownImage === 'background' ? 'background' : 'map';
  if (shownImage !== (from?.shownImage === 'background' ? 'background' : 'map')) patch.shownImage = shownImage;
  const backgroundPath = to?.backgroundPath || null;
  if (shownImage === 'background' && backgroundPath && backgroundPath !== (from?.backgroundPath || null)) {
    patch.backgroundPath = backgroundPath;
  }
  return patch;
}

export function viewImagePath(scene, view) {
  return view?.shownImage === 'background'
    ? viewBackgroundPath(scene, view)
    : scene?.imagePath || null;
}

// The scene patch for taking one background out. The one on show passes to its
// right-hand neighbour (the left one at the end of the list); with none left
// the table goes back to the battlemap rather than to an empty background.
export function backgroundRemovalPatch(scene, path) {
  const list = sceneBackgrounds(scene);
  const index = list.indexOf(path);
  if (index < 0) return null;
  const remaining = list.filter((entry) => entry !== path);
  let backgroundPath = scene?.backgroundPath || null;
  if (!backgroundPath || backgroundPath === path || !remaining.includes(backgroundPath)) {
    backgroundPath = remaining[Math.min(index, remaining.length - 1)] || null;
  }
  const shownImage = scene?.shownImage === 'background' && backgroundPath ? 'background' : 'map';
  return { backgrounds: backgroundEntries(scene, { paths: remaining }), backgroundPath, shownImage };
}

// Database row -> the shape the editor works with (camelCase, no nulls where a
// number is expected).
export function toScene(row) {
  if (!row?.id) return null;
  return {
    id: row.id,
    campaignId: row.campaign_id || null,
    name: sanitizeName(row.name),
    imagePath: row.image_path || null,
    // The background on show; always one of `backgrounds`.
    backgroundPath: row.background_path || null,
    backgrounds: normalizeBackgrounds(row.backgrounds, row.background_path),
    // The GM's names for them, keyed by path; only the GM's strip shows them.
    backgroundTitles: normalizeBackgroundTitles(row.backgrounds),
    // Which picture the table is looking at. The other one stays uploaded.
    shownImage: row.shown_image === 'background' ? 'background' : 'map',
    grid: normalizeGrid(row.grid),
    // Atmosphere per picture, keyed by storage path (`atmosphere.js`).
    atmospheres: normalizeImageAtmospheres(row.image_atmospheres),
    // Light filter per picture, keyed by storage path (`imageFilters.js`).
    imageFilters: normalizeImageFilters(row.image_filters),
    // null is "this scene has no fog", not "everything is hidden".
    fog: normalizeFog(row.fog),
    // The scene the players are currently shown. Only one per campaign.
    isLive: Boolean(row.is_live),
    playArea: normalizePlayArea(row.play_area),
    updatedAt: Date.parse(row.updated_at) || 0,
  };
}

export function toToken(row) {
  if (!row?.id) return null;
  return {
    id: row.id,
    sceneId: row.scene_id || null,
    layer: normalizeLayer(row.layer),
    // Visibility is independent from the editing layer. Legacy GM-layer rows
    // remain private even when they predate the dedicated column.
    hiddenFromPlayers: isSecretPiece({ hiddenFromPlayers: row.hidden_from_players, layer: row.layer }),
    x: numberOr(row.x, 0),
    y: numberOr(row.y, 0),
    w: clamp(numberOr(row.w, 1), 0.1, MAX_SPAN),
    h: clamp(numberOr(row.h, 1), 0.1, MAX_SPAN),
    z: Math.round(numberOr(row.z, 0)),
    characterId: row.character_id || null,
    label: typeof row.label === 'string' ? row.label : '',
    color: normalizeHexColor(row.color),
    imagePath: row.image_path || null,
    imageUrl: row.image_url || null,
    // A Lucide catalog key, never an SVG or image payload.
    iconKey: normalizeMapObjectKey(row.icon_key),
    iconStrokeWidth: normalizeMapObjectStroke(row.icon_stroke_width),
    rotation: ((numberOr(row.rotation, 0) % 360) + 360) % 360,
    // "<instance>:<fight>:<combatant>" for an imported piece, so the GM's own
    // browser can match it back to the encounter it came from.
    sourceRef: row.source_ref || null,
    // Bars are opt-in per piece: a board covered in them is noise.
    showHp: Boolean(row.show_hp),
    // Who put the piece down; a player may move and remove their own.
    createdBy: row.created_by || null,
    hpCurrent: Number.isFinite(Number(row.hp_current)) && row.hp_current !== null ? Number(row.hp_current) : null,
    hpMax: Number.isFinite(Number(row.hp_max)) && row.hp_max !== null ? Number(row.hp_max) : null,
    conditions: normalizeConditions(row.conditions),
    // Advantage/disadvantage rulings, same shape as a combatant's in the
    // encounter builder.
    effects: normalizeEffects(row.effects),
    // Where the piece stands in the fight its scene shows (routines/01_fights.sql),
    // kept by the database: 1-based, null when it is not in it.
    turnOrder: Number.isInteger(Number(row.turn_order)) && row.turn_order !== null ? Number(row.turn_order) : null,
    turnActive: Boolean(row.turn_active),
    // Filled from map_token_secrets, which only a GM can read at all.
    secretLabel: typeof row.secretLabel === 'string' ? row.secretLabel : '',
    updatedAt: Date.parse(row.updated_at) || 0,
  };
}

// The longest name a piece carries: what its composer lets you type, what a
// creature typed in by hand may be called, and what a write keeps.
export const PIECE_LABEL_MAX = 60;

// Editor shape -> row columns, dropping anything not in the allowlist so a
// stray key never reaches the update statement.
export function toTokenPatch(patch) {
  const source = patch && typeof patch === 'object' ? patch : {};
  const row = {};
  for (const key of TOKEN_PATCH_KEYS) {
    if (!Object.prototype.hasOwnProperty.call(source, key)) continue;
    if (key === 'conditions') row.conditions = normalizeConditions(source.conditions);
    else if (key === 'effects') row.effects = normalizeEffects(source.effects);
    else if (key === 'color') row.color = normalizeHexColor(source.color);
    else if (key === 'label') row.label = String(source.label ?? '').slice(0, PIECE_LABEL_MAX);
    else if (key === 'image_path') row.image_path = source.image_path || null;
    else if (key === 'image_url') row.image_url = source.image_url || null;
    else if (key === 'icon_key') row.icon_key = normalizeMapObjectKey(source.icon_key);
    else if (key === 'icon_stroke_width') row.icon_stroke_width = normalizeMapObjectStroke(source.icon_stroke_width);
    else if (key === 'rotation') row.rotation = ((numberOr(source.rotation, 0) % 360) + 360) % 360;
    else if (key === 'source_ref') row.source_ref = source.source_ref || null;
    else if (key === 'show_hp') row.show_hp = Boolean(source.show_hp);
    else if (key === 'hp_current' || key === 'hp_max') {
      const value = Number(source[key]);
      row[key] = Number.isFinite(value) ? Math.round(value) : null;
    }
    else if (key === 'z') row.z = Math.round(numberOr(source.z, 0));
    else if (key === 'w' || key === 'h') row[key] = clamp(numberOr(source[key], 1), 0.1, MAX_SPAN);
    else row[key] = numberOr(source[key], 0);
  }
  return row;
}

// Mirrors the RLS update policy. The database is the authority; this only keeps
// the editor from offering a drag that would be rejected.
//
// `activeLayer` is an editing mode, not a permission: pieces on the layers you
// are not working in stay put, so dragging a background prop while arranging the
// party is impossible rather than merely careless. A player has no layer
// selector, so `null` means "whatever layer the piece is on".
export function canMoveToken(token, {
  isGm = false, ownedCharacterIds = [], activeLayer = null, userId = null,
} = {}) {
  if (!token) return false;
  if (activeLayer && token.layer !== activeLayer) return false;
  if (isGm) return true;
  if (isSecretPiece(token)) return false;
  // Their own character's piece, or a marker they put down themselves.
  if (token.characterId) return ownedCharacterIds.includes(token.characterId);
  return Boolean(userId) && token.createdBy === userId;
}

// Who may flag a condition on a piece.
//
// A monster's conditions live on its own row and go through
// set_token_conditions, so anyone at the table may mark an enemy. A character's
// live on their sheet, and only its owner or the GM may write that — routing a
// player's click there would be a refusal from the database rather than a rule
// anybody agreed to. Marking somebody else's character is a thing the table says
// out loud, not a thing one player does to another's sheet.
export function canMarkToken(token, { isGm = false, ownedCharacterIds = [] } = {}) {
  if (!token) return false;
  if (isGm) return true;
  if (isSecretPiece(token)) return false;
  if (token.characterId) return ownedCharacterIds.includes(token.characterId);
  return true;
}

// Storage paths are `<campaign_id>/<scene_id>/<file>`: the policies read the
// first folder to decide who may write, so the campaign id must lead.
export function mapImagePath(campaignId, sceneId, fileName, now = Date.now()) {
  const folder = mapImageFolder(campaignId, sceneId);
  if (!folder) return null;
  const clean = String(fileName || '')
    .toLowerCase()
    .replace(/[^a-z0-9._-]/g, '-')
    .replace(/-+/g, '-')
    .slice(-60) || 'map';
  return `${folder}/${now.toString(36)}-${clean}`;
}

export function mapImageCampaignFolder(campaignId) {
  const campaign = String(campaignId || '').trim();
  return /^[a-z0-9_-]+$/i.test(campaign) ? campaign : null;
}

// Deleting a scene removes this exact folder from Storage. Keep the validation
// deliberately strict: a malformed id must never turn cleanup into a broad
// bucket deletion.
export function mapImageFolder(campaignId, sceneId) {
  const campaign = mapImageCampaignFolder(campaignId);
  const scene = String(sceneId || '').trim();
  const safeId = /^[a-z0-9_-]+$/i;
  if (!campaign || !safeId.test(scene)) return null;
  return `${campaign}/${scene}`;
}
