// The reference an imported piece carries to its combatant:
// `instanceId:fightId:combatantId`. Edits on the map go to that combatant in
// its fight row (fightVitals.js, the one authority for enemy vitals); a
// character's piece has none — its vitals belong to the sheet.

const SEPARATOR = ':';

export function makeSourceRef(instanceId, fightId, combatantId) {
  if (!instanceId || !fightId || combatantId == null) return null;
  // Ids come from our own storage, but a colon in one of them would silently
  // shift every field after it.
  const parts = [instanceId, fightId, combatantId].map((part) => String(part));
  return parts.some((part) => part.includes(SEPARATOR)) ? null : parts.join(SEPARATOR);
}

export function parseSourceRef(ref) {
  const parts = String(ref || '').split(SEPARATOR);
  if (parts.length !== 3 || parts.some((part) => !part)) return null;
  return { instanceId: parts[0], fightId: parts[1], combatantId: parts[2] };
}

// A fight row (encounter_fights) as the reference pieces and scenes use.
export function fightRowRef(row) {
  return row ? { instanceId: String(row.instance_id ?? ''), fightId: String(row.id ?? '') } : null;
}

// Whether two references — a parsed piece ref, a scene's shown fight, a
// fight row's (fightRowRef) — name the same fight. The builder instance counts:
// a fight id alone is not unique across instances.
export function sameFight(a, b) {
  if (!a?.instanceId || !a?.fightId || !b?.instanceId || !b?.fightId) return false;
  return String(a.instanceId) === String(b.instanceId) && String(a.fightId) === String(b.fightId);
}

// The loaded row of the fight a reference names, from rows kept by fight id
// (the GM's `fights`), or null: not loaded, deleted, or another instance's.
export function fightRowFor(fights, ref) {
  const row = ref?.fightId ? fights?.[String(ref.fightId)] : null;
  // Kept under its fight id: the instance is what is left to match.
  return row && sameFight({ instanceId: row.instance_id, fightId: ref.fightId }, ref) ? row : null;
}
