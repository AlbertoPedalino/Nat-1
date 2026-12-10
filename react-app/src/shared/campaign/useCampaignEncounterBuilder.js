import { useCallback, useEffect, useRef, useState } from 'react';
import { readCampaignToolLinks, setCampaignToolGroup } from '../cloud/api/campaignTools.js';
import { listToolInstances } from '../instances/instanceSync.js';
import { createLinkedInstance } from '../instances/instanceLinks.js';
import { makeLinkGroupId, normalizeLinkGroupId } from '../instances/linkGroupId.js';
import { pickEncounterInstanceInGroup } from '../dungeon/linkedEncounters.js';
import { useAuth } from '../cloud/auth/AuthProvider.jsx';
import { watchRevisions } from '../cloud/sync/recoveryTriggers.js';
import { syncKeys } from '../cloud/sync/syncKeys.js';
import { CAMPAIGN_BOARD_LINK_CHANGED_EVENT, INSTANCE_LINKS_CHANGED_EVENT, announceToolLinksChanged } from '../appEvents.js';
import { failureMessage } from '../ui/busyAction.js';

// The Encounter Builder a campaign's maps write their fights into: the one of
// the campaign's linked tools (the Linked tools menu's choice when it has
// several). The battle map's dungeon rooms and the creatures placed on a map
// both land there, so a creature on the board is always one the builder tracks.

export const CHOOSE_BUILDER_HINT = 'Choose this campaign\'s Encounter Builder for map fights in the Linked tools menu.';

// Which of the listed builders the campaign's map fights go to: `instance`,
// or none — `ambiguous` when the campaign's group has builders but none of
// them is the one (several and no choice, or a choice since unlinked), which
// is the GM's call. No builder at all is not ambiguous: one is made.
export function resolveCampaignBuilder(links, rows) {
  const instance = pickEncounterInstanceInGroup(rows, links?.link_group_id, links?.dungeon_encounter_id);
  const group = normalizeLinkGroupId(links?.link_group_id);
  const linked = group
    ? (rows || []).filter((row) => normalizeLinkGroupId(row?.linkGroupId ?? row?.link_group_id) === group)
    : [];
  return { instance, ambiguous: !instance && linked.length > 0 };
}

// The campaign's builder, made and linked when it has none (user decision
// 2026-12-10: placing a creature never stops at a missing link).
export async function ensureCampaignEncounterBuilder(campaignId) {
  if (!campaignId) throw new Error('This map belongs to no campaign.');
  const campaign = await readCampaignToolLinks(campaignId);
  if (!campaign) throw new Error('This campaign is no longer available.');
  const listed = await listToolInstances('encounters', { includeCloud: true });
  if (listed.error) throw new Error(listed.error);
  const { instance, ambiguous } = resolveCampaignBuilder(campaign, listed.rows);
  if (instance) return instance;
  if (ambiguous) throw new Error(CHOOSE_BUILDER_HINT);

  const groupId = normalizeLinkGroupId(campaign.link_group_id) || makeLinkGroupId();
  // The builder first, in the cloud, and only then the campaign pointing at its
  // group: a campaign never references a tool that is not there.
  const entry = await createLinkedInstance('encounters', groupId, {
    name: `${String(campaign.name || '').trim() || 'Campaign'} encounters`,
    cloud: true,
  });
  if (!normalizeLinkGroupId(campaign.link_group_id)) await setCampaignToolGroup(campaignId, groupId);
  announceToolLinksChanged();
  return { ...entry, linkGroupId: groupId };
}

// The campaign's links as the map holds them: its builder (`instance`, null
// while there is none to use), the campaign row (`campaign`: the dungeon reads
// its GM Board there), and `ensure()`, which answers the builder, making it
// when needed. Followed through the link events and the recovery triggers.
export function useCampaignEncounterBuilder({ campaignId, enabled }) {
  const { cloudEnabled, status, cloudActive } = useAuth();
  const [campaign, setCampaign] = useState(null);
  const [instance, setInstance] = useState(null);
  const [resolving, setResolving] = useState(false);
  const [linkHint, setLinkHint] = useState('');
  const instanceRef = useRef(null);
  instanceRef.current = instance;

  useEffect(() => {
    let cancelled = false;
    let request = 0;
    setCampaign(null);
    setInstance(null);
    setLinkHint('');
    if (!enabled || !campaignId) return () => { cancelled = true; };
    setResolving(true);
    const refresh = async () => {
      const ticket = ++request;
      try {
        const links = await readCampaignToolLinks(campaignId);
        if (cancelled || ticket !== request) return;
        setCampaign(links);
        const listed = await listToolInstances('encounters', { includeCloud: cloudActive });
        if (cancelled || ticket !== request) return;
        if (listed.error) throw new Error(listed.error);
        const { instance: found, ambiguous } = resolveCampaignBuilder(links, listed.rows);
        setInstance(found);
        setLinkHint(ambiguous ? CHOOSE_BUILDER_HINT : '');
      } catch (cause) {
        if (!cancelled && ticket === request) {
          setInstance(null);
          setLinkHint(failureMessage('Could not load campaign links.', cause));
        }
      } finally {
        if (!cancelled && ticket === request) setResolving(false);
      }
    };
    refresh();
    // Another device relinking the campaign or renaming an encounter builder.
    const stopRecovery = watchRevisions(
      [syncKeys.campaign(campaignId), syncKeys.myInstances('encounters')],
      () => refresh(),
    );
    window.addEventListener(CAMPAIGN_BOARD_LINK_CHANGED_EVENT, refresh);
    window.addEventListener(INSTANCE_LINKS_CHANGED_EVENT, refresh);
    window.addEventListener('storage', refresh);
    return () => {
      cancelled = true;
      stopRecovery();
      window.removeEventListener(CAMPAIGN_BOARD_LINK_CHANGED_EVENT, refresh);
      window.removeEventListener(INSTANCE_LINKS_CHANGED_EVENT, refresh);
      window.removeEventListener('storage', refresh);
    };
  }, [campaignId, enabled, cloudEnabled, cloudActive, status]);

  const ensure = useCallback(async () => {
    if (!enabled) throw new Error('Only the GM adds creatures to the campaign\'s fights.');
    if (instanceRef.current) return instanceRef.current;
    const made = await ensureCampaignEncounterBuilder(campaignId);
    instanceRef.current = made;
    setInstance(made);
    setLinkHint('');
    return made;
  }, [campaignId, enabled]);

  return {
    campaign,
    instance,
    resolving,
    ensure,
    linkHint: instance || resolving ? '' : linkHint,
  };
}
