import { beforeEach, expect, test, vi } from 'vitest';
import {
  CHOOSE_BUILDER_HINT,
  ensureCampaignEncounterBuilder,
} from '../../../../src/shared/campaign/useCampaignEncounterBuilder.js';
import { getInstance } from '../../../../src/shared/instances/instanceStore.js';

const mocks = vi.hoisted(() => ({
  readCampaignToolLinks: vi.fn(),
  setCampaignToolGroup: vi.fn(),
  listBuilders: vi.fn(),
  ensureInstanceInCloud: vi.fn(),
}));
vi.mock('../../../../src/shared/cloud/api/campaignTools.js', () => ({
  readCampaignToolLinks: mocks.readCampaignToolLinks,
  setCampaignToolGroup: mocks.setCampaignToolGroup,
}));
vi.mock('../../../../src/shared/instances/instanceSync.js', () => ({
  listToolInstances: async () => ({ rows: await mocks.listBuilders(), error: null }),
  ensureInstanceInCloud: mocks.ensureInstanceInCloud,
}));

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  mocks.ensureInstanceInCloud.mockResolvedValue(undefined);
  mocks.setCampaignToolGroup.mockResolvedValue(undefined);
});

test('the campaign\'s linked builder is the one used', async () => {
  mocks.readCampaignToolLinks.mockResolvedValue({ id: 'c1', name: 'Saga', link_group_id: 'link_a' });
  mocks.listBuilders.mockResolvedValue([{ id: 'enc_a', linkGroupId: 'link_a' }, { id: 'enc_b', linkGroupId: 'link_b' }]);
  expect((await ensureCampaignEncounterBuilder('c1')).id).toBe('enc_a');
  expect(mocks.ensureInstanceInCloud).not.toHaveBeenCalled();
});

test('a campaign with no builder and no group gets both, the builder first', async () => {
  mocks.readCampaignToolLinks.mockResolvedValue({ id: 'c1', name: 'Saga', link_group_id: null });
  mocks.listBuilders.mockResolvedValue([]);
  const made = await ensureCampaignEncounterBuilder('c1');
  expect(made.name).toBe('Saga encounters');
  expect(getInstance('encounters', made.id)?.linkGroupId).toBe(made.linkGroupId);
  expect(mocks.ensureInstanceInCloud).toHaveBeenCalledWith('encounters', made.id);
  expect(mocks.setCampaignToolGroup).toHaveBeenCalledWith('c1', made.linkGroupId);
  expect(mocks.ensureInstanceInCloud.mock.invocationCallOrder[0])
    .toBeLessThan(mocks.setCampaignToolGroup.mock.invocationCallOrder[0]);
});

test('a campaign with a group but no builder gets a builder in that group', async () => {
  mocks.readCampaignToolLinks.mockResolvedValue({ id: 'c1', name: 'Saga', link_group_id: 'link_a' });
  mocks.listBuilders.mockResolvedValue([]);
  const made = await ensureCampaignEncounterBuilder('c1');
  expect(made.linkGroupId).toBe('link_a');
  expect(mocks.setCampaignToolGroup).not.toHaveBeenCalled();
});

test('several linked builders and none chosen is the GM\'s call', async () => {
  mocks.readCampaignToolLinks.mockResolvedValue({ id: 'c1', name: 'Saga', link_group_id: 'link_a' });
  mocks.listBuilders.mockResolvedValue([{ id: 'enc_a', linkGroupId: 'link_a' }, { id: 'enc_b', linkGroupId: 'link_a' }]);
  await expect(ensureCampaignEncounterBuilder('c1')).rejects.toThrow(CHOOSE_BUILDER_HINT);
  expect(mocks.ensureInstanceInCloud).not.toHaveBeenCalled();
});
