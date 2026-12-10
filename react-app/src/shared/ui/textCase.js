// How a name is written for display, the same way everywhere: on one line,
// capitalized, cut to initials.

// Typed text made one line: runs of spaces and newlines become one space,
// the ends are trimmed, and it is cut at `max` characters. '' when nothing is
// left — the caller decides what an empty name falls back to.
export function oneLine(value, max = Infinity) {
  return String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
}

// First letter upper case, the rest as it is: "beast" -> "Beast".
export function capitalize(value) {
  const text = String(value ?? '');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

// Every word capitalized, underscores read as spaces; a hyphenated word is
// capitalized on both sides and an apostrophe does not start a word:
// "thieves' tools" -> "Thieves' Tools", "half-elf" -> "Half-Elf",
// "animal_handling" -> "Animal Handling". The rest of each word is kept.
export function titleCase(value) {
  return String(value ?? '')
    .replace(/_/g, ' ')
    .replace(/(^|[\s-])([a-z])/g, (_, before, letter) => before + letter.toUpperCase());
}

// Up to `count` initials of a name, upper case: "Goblin Boss" -> "GB".
export function initials(value, count = 2) {
  return String(value ?? '').split(/\s+/).filter(Boolean).slice(0, count)
    .map((word) => word[0].toUpperCase()).join('');
}

// What a token without a picture shows: the initials of its name, a '?' when
// it has none — never an empty disc.
export function tokenInitials(value, count = 2) {
  return initials(value, count) || '?';
}
