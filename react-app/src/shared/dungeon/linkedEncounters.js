// Resolve an Encounter Builder from a tool group: the campaign's group, over
// lists from this browser's registry and from the cloud alike (a GM who
// prepared on one machine may run the game on another).

import { normalizeLinkGroupId } from '../instances/linkGroupId.js';

// Campaigns keep this group independently of their hexcrawl board. Rows may
// spell it `linkGroupId` (local registry) or `link_group_id` (cloud).
export function pickEncounterInstanceInGroup(encounters, linkGroupId, selectedId = null) {
  const group = normalizeLinkGroupId(linkGroupId);
  if (!group) return null;
  const found = (encounters || []).filter((entry) => (
    normalizeLinkGroupId(entry?.linkGroupId ?? entry?.link_group_id) === group
  ));
  // An explicit choice must still be linked. Never redirect a stale selection
  // silently to a different builder.
  if (selectedId) return found.find((entry) => entry.id === selectedId) || null;
  // Preserve automatic routing for campaigns with only one linked builder.
  return found.length === 1 ? found[0] : null;
}

