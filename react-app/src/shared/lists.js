// Lists, the same way everywhere: "one value or a list of them" made a list,
// an item moved to another place, alphabetical order.
import { clampInt } from './numbers.js';

// A list as is, a single value as a one-item list, nothing (null/undefined)
// as an empty list.
export function asArray(value) {
  if (value == null) return [];
  return Array.isArray(value) ? value : [value];
}

// Like asArray, but nested lists and Sets are flattened into one list.
export function flattenList(value) {
  if (value == null) return [];
  if (Array.isArray(value)) return value.flatMap(flattenList);
  if (value instanceof Set) return Array.from(value).flatMap(flattenList);
  return [value];
}

// The item at `from` taken out and put back at `to` (kept inside the list),
// the others closing up around it: a drag drop, or a step left or right. The
// same list comes back when nothing moves.
export function moveItem(list, from, to) {
  if (!Number.isInteger(from) || from < 0 || from >= list.length) return list;
  const target = clampInt(to, 0, list.length - 1, from);
  if (target === from) return list;
  const next = [...list];
  const [moved] = next.splice(from, 1);
  next.splice(target, 0, moved);
  return next;
}

const TEXT_ORDER = new Intl.Collator('en', { sensitivity: 'base' });

// Alphabetical order, the same in every list: English rules, case and accents
// ignored, whatever the browser's language.
export function compareText(a, b) {
  return TEXT_ORDER.compare(String(a ?? ''), String(b ?? ''));
}

export function byName(a, b) {
  return compareText(a?.name, b?.name);
}
