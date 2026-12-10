import { BOARD_COLUMNS } from './layout.js';
import { clamp, clampInt } from '../../../shared/numbers.js';
import { moveItem } from '../../../shared/lists.js';

export const MIN_NOTE_HEIGHT = 160;
export const MAX_NOTE_HEIGHT = 1200;
export const MAX_NOTE_COLS = BOARD_COLUMNS;
// A third of the board: wide enough to read, narrow enough that three notes fit
// side by side before anyone resizes anything.
export const DEFAULT_NOTE_COLS = 4;
// `height: 0` means "grow with the content", the size a note has until the GM
// resizes it by hand.
export const AUTO_NOTE_HEIGHT = 0;
export const DEFAULT_NOTE_SIZE = Object.freeze({ cols: DEFAULT_NOTE_COLS, height: AUTO_NOTE_HEIGHT });
// Pre-12-column notes stored `span` as 1..3 thirds of the board.
const LEGACY_SPAN_TO_COLS = BOARD_COLUMNS / 3;

export function normalizeNoteSize(size) {
  const legacySpan = size?.cols == null && size?.span != null
    ? Number(size.span) * LEGACY_SPAN_TO_COLS
    : null;
  const cols = clampInt(
    legacySpan == null ? size?.cols : legacySpan,
    1,
    MAX_NOTE_COLS,
    DEFAULT_NOTE_SIZE.cols,
  );
  const rawHeight = Math.round(Number(size?.height));
  const height = Number.isFinite(rawHeight) && rawHeight > 0
    ? clamp(rawHeight, MIN_NOTE_HEIGHT, MAX_NOTE_HEIGHT)
    : AUTO_NOTE_HEIGHT;
  return { cols, height };
}

export function createNote(id) {
  return { id: String(id), title: '', body: '', size: { ...DEFAULT_NOTE_SIZE } };
}

export function addNote(notes, note) {
  return [...notes, note];
}

export function updateNote(notes, id, field, value) {
  if (field !== 'title' && field !== 'body') return notes;
  let changed = false;
  const next = notes.map((note) => {
    if (note.id !== id || note[field] === value) return note;
    changed = true;
    return { ...note, [field]: String(value) };
  });
  return changed ? next : notes;
}

export function resizeNote(notes, id, size) {
  const nextSize = normalizeNoteSize(size);
  let changed = false;
  const next = notes.map((note) => {
    if (note.id !== id) return note;
    const current = normalizeNoteSize(note.size);
    if (current.cols === nextSize.cols && current.height === nextSize.height) return note;
    changed = true;
    return { ...note, size: nextSize };
  });
  return changed ? next : notes;
}

export function removeNote(notes, id) {
  const next = notes.filter((note) => note.id !== id);
  return next.length === notes.length ? notes : next;
}

export function moveNote(notes, id, offset) {
  const from = notes.findIndex((note) => note.id === id);
  const to = from + Number(offset);
  // A step past either end stays put rather than landing on the end.
  if (!Number.isInteger(to) || to < 0 || to >= notes.length) return notes;
  return moveItem(notes, from, to);
}

// Drag reorder inserts at a position instead of swapping neighbours, so a note
// dragged across the board lands where it was dropped.
export function moveNoteTo(notes, id, index) {
  return moveItem(notes, notes.findIndex((note) => note.id === id), index);
}

// Reordering is a visual change, so the live region has to say out loud where a
// note landed. Untitled notes are named by position, which is all a screen
// reader has to go on.
export function describeNotePosition(notes, id) {
  const index = notes.findIndex((note) => note.id === id);
  if (index < 0) return '';
  const label = String(notes[index].title || '').trim() || `Note ${index + 1}`;
  return `${label} moved to position ${index + 1} of ${notes.length}`;
}

export function hasNoteContent(note) {
  return Boolean(note && (String(note.title || '').trim() || String(note.body || '').trim()));
}
