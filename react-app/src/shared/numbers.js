// Reading numbers and keeping them inside a range, the same way everywhere.

// `value` as a number, or `fallback` when it does not read as a finite one.
export function numberOr(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

// `value` as a number above zero, or `fallback` for zero, a negative or
// anything that does not read as a finite number (a cap or a count that is
// "not set" when 0).
export function positiveOr(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

// A stored number, or null when there is none: missing, empty or not a number
// (Number(null) is 0, which is how a missing total once read as a zero).
export function numberOrNull(value) {
  if (value == null || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

// `value` held between `min` and `max`. A range whose max fell below its min
// (a container smaller than the minimum size) gives min, never a value past it.
export function clamp(value, min, max) {
  return Math.max(min, Math.min(Math.max(min, max), value));
}

// `value` to the nearest tenth.
export function roundToTenth(value) {
  return Math.round(value * 10) / 10;
}

// A whole number in range: rounded, then clamped. Anything that does not read
// as a number gives `fallback` (min unless said otherwise).
export function clampInt(value, min, max, fallback = min) {
  const n = Math.round(Number(value));
  return Number.isFinite(n) ? clamp(n, min, max) : fallback;
}

// A whole amount as it is being typed (coins, an XP change, a step of hit
// points): digits only, no leading zeros, '' while empty.
export function wholeNumberText(value) {
  return String(value ?? '').replace(/\D/g, '').replace(/^0+(?=\d)/, '');
}

// A number typed by hand ('2,5' and '2.5' alike), or null for an empty or
// unreadable field.
export function typedNumber(raw) {
  const text = String(raw ?? '').trim();
  if (!text) return null;
  const n = Number(text.replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

// Whether `value` lies within a range typed by hand: `min` and `max` are the
// fields' text ('' leaves that end open).
export function withinTypedRange(value, min, max) {
  const low = typedNumber(min);
  const high = typedNumber(max);
  return (low == null || value >= low) && (high == null || value <= high);
}

// The total of a breakdown — [{ source, amount }], one line per thing that
// adds to a figure (Armor Class, Initiative) — so the figure shown and the
// lines listed under it can never disagree.
export function breakdownTotal(parts) {
  return (parts || []).reduce((sum, part) => sum + (Number(part?.amount) || 0), 0);
}
