import { createInstance, setInstanceLinkGroup } from './instanceStore.js';
import { ensureInstanceInCloud } from './instanceSync.js';
import { getSection } from './sectionRegistry.js';
import { makeLinkGroupId, normalizeLinkGroupId } from './linkGroupId.js';
import { INSTANCE_LINKS_CHANGED_EVENT } from '../appEvents.js';

// Links (or unlinks, with null) a local instance. The change is local first
// and synced like any other edit; views that show links are told directly.
export function setLocalInstanceLink(sectionKey, id, linkGroupId) {
  const entry = setInstanceLinkGroup(sectionKey, id, linkGroupId);
  if (!entry) return null;
  try {
    window.dispatchEvent(new CustomEvent(INSTANCE_LINKS_CHANGED_EVENT, {
      detail: { sectionKey, id, linkGroupId: entry.linkGroupId },
    }));
  } catch (_) {}
  return entry;
}

export function resolveGroupMerge(current, target, rows, idFactory = makeLinkGroupId) {
  const currentGroup = normalizeLinkGroupId(current?.linkGroupId);
  const targetGroup = normalizeLinkGroupId(target?.linkGroupId);
  const groupId = currentGroup || targetGroup || idFactory();
  const sourceGroups = new Set([currentGroup, targetGroup].filter(Boolean));
  const members = rows.filter((row) => (
    (row.sectionKey === current?.sectionKey && row.id === current?.id)
    || (row.sectionKey === target?.sectionKey && row.id === target?.id)
    || sourceGroups.has(normalizeLinkGroupId(row.linkGroupId))
  ));
  return {
    groupId,
    members,
    mergesGroups: Boolean(currentGroup && targetGroup && currentGroup !== targetGroup),
  };
}

// A new instance of a tool, made already in a link group: the one way a linked
// tool is made (the Links menu's "create", a campaign's builder for its map
// fights). Local first, as every instance; `cloud` sends it at once, for a
// caller about to have something point at it.
export async function createLinkedInstance(sectionKey, linkGroupId, { name, cloud = false } = {}) {
  const entry = createInstance(sectionKey, { name, linkGroupId });
  if (!entry) throw new Error(`Could not create the linked ${getSection(sectionKey)?.label || 'tool'} on this device.`);
  if (cloud) await ensureInstanceInCloud(sectionKey, entry.id);
  return entry;
}
