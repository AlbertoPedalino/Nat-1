import { beforeEach, describe, expect, test, vi } from 'vitest';

const mocks = vi.hoisted(() => {
  const eq = vi.fn(async () => ({ error: null }));
  const remove = vi.fn(async () => ({ error: null }));
  const list = vi.fn(async () => ({ data: [], error: null }));
  const upload = vi.fn(async () => ({ error: null }));
  const bucket = { list, remove, upload };
  const client = {
    from: vi.fn(() => ({ delete: vi.fn(() => ({ eq })) })),
    storage: { from: vi.fn(() => bucket) },
  };
  return { bucket, client, eq, list, remove, upload };
});

vi.mock('../../../../../src/shared/cloud/supabaseClient.js', () => ({
  requireClient: () => mocks.client,
}));

import { deleteCampaignMapImages } from '../../../../../src/shared/cloud/api/vttMapImages.js';
import { deleteScene } from '../../../../../src/shared/cloud/api/vttScenes.js';
import { deleteToken, setTokenVisibility } from '../../../../../src/shared/cloud/api/vttTokens.js';
import {
  addSceneBackground,
  removeSceneBackground,
  removeSceneImage,
  replaceSceneImage,
} from '../../../../../src/shared/cloud/api/vttScenePictures.js';
import { updateDrawing } from '../../../../../src/shared/cloud/api/vttDrawings.js';

describe('VTT Storage cleanup', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.eq.mockResolvedValue({ error: null });
    mocks.list.mockResolvedValue({ data: [], error: null });
    mocks.remove.mockResolvedValue({ error: null });
    mocks.upload.mockResolvedValue({ error: null });
  });

  test('deleting a scene also removes every direct file in its safe Storage folder', async () => {
    mocks.list.mockResolvedValue({
      data: [
        { id: 'map-file', name: 'map.webp' },
        { id: 'token-file', name: 'handout.png' },
        { id: null, name: 'unexpected-folder' },
      ],
      error: null,
    });

    const result = await deleteScene('s1', 'c1');

    expect(mocks.client.from).toHaveBeenCalledWith('map_scenes');
    expect(mocks.eq).toHaveBeenCalledWith('id', 's1');
    expect(mocks.list).toHaveBeenCalledWith('c1/s1', expect.objectContaining({ limit: 100, offset: 0 }));
    expect(mocks.remove).toHaveBeenCalledWith(['c1/s1/map.webp', 'c1/s1/handout.png']);
    expect(result.cleanupError).toBeNull();
  });

  test('deleting an uploaded image token cleans its exact file without failing the row delete', async () => {
    const cleanupFailure = new Error('Storage unavailable');
    mocks.remove.mockResolvedValue({ error: cleanupFailure });

    const result = await deleteToken('token-1', 'c1/s1/token.png');

    expect(mocks.client.from).toHaveBeenCalledWith('map_tokens');
    expect(mocks.eq).toHaveBeenCalledWith('id', 'token-1');
    expect(mocks.remove).toHaveBeenCalledWith(['c1/s1/token.png']);
    expect(result.cleanupError).toBe(cleanupFailure);
  });

  test('replacing a battlemap persists the new path and removes the previous file', async () => {
    const now = vi.spyOn(Date, 'now').mockReturnValue(1234);
    const row = {
      id: 's1', campaign_id: 'c1', name: 'Scene', image_path: 'c1/s1/ya-map.webp',
      background_path: 'c1/s1/background.webp', shown_image: 'map', grid: {},
    };
    const single = vi.fn(async () => ({ data: row, error: null }));
    const select = vi.fn(() => ({ single }));
    const eq = vi.fn(() => ({ select }));
    const update = vi.fn(() => ({ eq }));
    mocks.client.from.mockReturnValueOnce({ update });

    const result = await replaceSceneImage({
      id: 's1', campaignId: 'c1', imagePath: 'c1/s1/old-map.webp',
      backgroundPath: 'c1/s1/background.webp', shownImage: 'map',
    }, { name: 'Map.webp' });

    expect(mocks.upload).toHaveBeenCalledWith('c1/s1/ya-map.webp', expect.anything(), expect.anything());
    expect(update).toHaveBeenCalledWith({ image_path: 'c1/s1/ya-map.webp', shown_image: 'map' });
    expect(mocks.remove).toHaveBeenCalledWith(['c1/s1/old-map.webp']);
    expect(result.scene.imagePath).toBe('c1/s1/ya-map.webp');
    expect(result.cleanupError).toBeNull();
    now.mockRestore();
  });

  test('removing the background on show passes the show to its neighbour and removes its file', async () => {
    const row = {
      id: 's1', campaign_id: 'c1', name: 'Scene', image_path: 'c1/s1/map.webp',
      background_path: 'c1/s1/night.webp', backgrounds: ['c1/s1/night.webp'], shown_image: 'background', grid: {},
    };
    const single = vi.fn(async () => ({ data: row, error: null }));
    const select = vi.fn(() => ({ single }));
    const eq = vi.fn(() => ({ select }));
    const update = vi.fn(() => ({ eq }));
    mocks.client.from.mockReturnValueOnce({ update });

    const result = await removeSceneBackground({
      id: 's1', campaignId: 'c1', imagePath: 'c1/s1/map.webp',
      backgroundPath: 'c1/s1/day.webp', backgrounds: ['c1/s1/day.webp', 'c1/s1/night.webp'], shownImage: 'background',
    }, 'c1/s1/day.webp');

    expect(update).toHaveBeenCalledWith({
      backgrounds: ['c1/s1/night.webp'], background_path: 'c1/s1/night.webp', shown_image: 'background',
    });
    expect(mocks.remove).toHaveBeenCalledWith(['c1/s1/day.webp']);
    expect(result.scene.backgroundPath).toBe('c1/s1/night.webp');
  });

  test('removing the last background clears its column and switches to the map', async () => {
    const row = {
      id: 's1', campaign_id: 'c1', name: 'Scene', image_path: 'c1/s1/map.webp',
      background_path: null, backgrounds: [], shown_image: 'map', grid: {},
    };
    const single = vi.fn(async () => ({ data: row, error: null }));
    const select = vi.fn(() => ({ single }));
    const eq = vi.fn(() => ({ select }));
    const update = vi.fn(() => ({ eq }));
    mocks.client.from.mockReturnValueOnce({ update });

    // A scene from before the list: only its single background column.
    const result = await removeSceneBackground({
      id: 's1', campaignId: 'c1', imagePath: 'c1/s1/map.webp',
      backgroundPath: 'c1/s1/background.webp', shownImage: 'background',
    }, 'c1/s1/background.webp');

    expect(update).toHaveBeenCalledWith({ backgrounds: [], background_path: null, shown_image: 'map' });
    expect(mocks.remove).toHaveBeenCalledWith(['c1/s1/background.webp']);
    expect(result.scene.backgroundPath).toBeNull();
  });

  test('adding a background keeps the others and puts the new one on show', async () => {
    const now = vi.spyOn(Date, 'now').mockReturnValue(5678);
    const newPath = `c1/s1/${(5678).toString(36)}-room.png`;
    const row = {
      id: 's1', campaign_id: 'c1', name: 'Scene', image_path: 'c1/s1/map.webp',
      background_path: newPath, backgrounds: ['c1/s1/old-background.webp', newPath], shown_image: 'background', grid: {},
    };
    const single = vi.fn(async () => ({ data: row, error: null }));
    const select = vi.fn(() => ({ single }));
    const eq = vi.fn(() => ({ select }));
    const update = vi.fn(() => ({ eq }));
    mocks.client.from.mockReturnValueOnce({ update });

    const result = await addSceneBackground({
      id: 's1', campaignId: 'c1', imagePath: 'c1/s1/map.webp',
      backgroundPath: 'c1/s1/old-background.webp', shownImage: 'map',
    }, { name: 'Room.png' });

    expect(update).toHaveBeenCalledWith({
      background_path: newPath,
      backgrounds: ['c1/s1/old-background.webp', newPath],
      shown_image: 'background',
    });
    expect(mocks.remove).not.toHaveBeenCalled();
    expect(result.path).toBe(newPath);
    expect(result.scene.backgrounds).toEqual(['c1/s1/old-background.webp', newPath]);
    now.mockRestore();
  });

  test('a background is added under the title the GM gave it, the others keep theirs', async () => {
    const now = vi.spyOn(Date, 'now').mockReturnValue(5678);
    const newPath = `c1/s1/${(5678).toString(36)}-room.png`;
    const single = vi.fn(async () => ({ data: { id: 's1', campaign_id: 'c1', grid: {} }, error: null }));
    const select = vi.fn(() => ({ single }));
    const eq = vi.fn(() => ({ select }));
    const update = vi.fn(() => ({ eq }));
    mocks.client.from.mockReturnValueOnce({ update });

    await addSceneBackground({
      id: 's1', campaignId: 'c1', backgroundPath: 'c1/s1/day.webp', backgrounds: ['c1/s1/day.webp'],
      backgroundTitles: { 'c1/s1/day.webp': 'Day' }, shownImage: 'map',
    }, { name: 'Room.png' }, { show: false, title: '  Back room ' });

    expect(update).toHaveBeenCalledWith({
      backgrounds: [{ path: 'c1/s1/day.webp', title: 'Day' }, { path: newPath, title: 'Back room' }],
    });
    now.mockRestore();
  });

  test('a background added behind a frozen presentation does not change what is shown', async () => {
    const now = vi.spyOn(Date, 'now').mockReturnValue(5678);
    const newPath = `c1/s1/${(5678).toString(36)}-room.png`;
    const single = vi.fn(async () => ({ data: { id: 's1', campaign_id: 'c1', grid: {} }, error: null }));
    const select = vi.fn(() => ({ single }));
    const eq = vi.fn(() => ({ select }));
    const update = vi.fn(() => ({ eq }));
    mocks.client.from.mockReturnValueOnce({ update });

    await addSceneBackground({
      id: 's1', campaignId: 'c1', backgroundPath: 'c1/s1/day.webp', shownImage: 'map',
    }, { name: 'Room.png' }, { show: false });

    expect(update).toHaveBeenCalledWith({ backgrounds: ['c1/s1/day.webp', newPath] });
    now.mockRestore();
  });

  test('removing the active battlemap switches to an available background', async () => {
    const row = {
      id: 's1', campaign_id: 'c1', name: 'Scene', image_path: null,
      background_path: 'c1/s1/background.webp', shown_image: 'background', grid: {},
    };
    const single = vi.fn(async () => ({ data: row, error: null }));
    const select = vi.fn(() => ({ single }));
    const eq = vi.fn(() => ({ select }));
    const update = vi.fn(() => ({ eq }));
    mocks.client.from.mockReturnValueOnce({ update });

    await removeSceneImage({
      id: 's1', campaignId: 'c1', imagePath: 'c1/s1/map.webp',
      backgroundPath: 'c1/s1/background.webp', shownImage: 'map',
    });

    expect(update).toHaveBeenCalledWith({ image_path: null, shown_image: 'background' });
    expect(mocks.remove).toHaveBeenCalledWith(['c1/s1/map.webp']);
  });

  test('campaign cleanup removes direct files and every scene folder', async () => {
    mocks.list.mockImplementation(async (folder) => {
      if (folder === 'c1') {
        return {
          data: [
            { id: null, metadata: null, name: 's1' },
            { id: null, metadata: null, name: 's2' },
            { id: 'legacy', name: 'legacy.webp' },
          ],
          error: null,
        };
      }
      if (folder === 'c1/s1') return { data: [{ id: 'map', name: 'map.webp' }], error: null };
      if (folder === 'c1/s2') return { data: [{ id: 'bg', name: 'background.webp' }], error: null };
      return { data: [], error: null };
    });

    await deleteCampaignMapImages('c1');

    expect(mocks.remove).toHaveBeenCalledWith(['c1/legacy.webp']);
    expect(mocks.remove).toHaveBeenCalledWith(['c1/s1/map.webp']);
    expect(mocks.remove).toHaveBeenCalledWith(['c1/s2/background.webp']);
  });

  test('visibility is stored separately without changing a normal editing layer', async () => {
    const row = {
      id: 'prop-1', scene_id: 's1', layer: 'map', hidden_from_players: true, x: 1, y: 2, w: 1, h: 1,
    };
    const single = vi.fn(async () => ({ data: row, error: null }));
    const select = vi.fn(() => ({ single }));
    const eq = vi.fn(() => ({ select }));
    const update = vi.fn(() => ({ eq }));
    mocks.client.from.mockReturnValueOnce({ update });

    const token = await setTokenVisibility('prop-1', true, 'map');

    expect(update).toHaveBeenCalledWith({ hidden_from_players: true });
    expect(token).toEqual(expect.objectContaining({ id: 'prop-1', layer: 'map', hiddenFromPlayers: true }));
  });

  test('revealing a legacy GM-layer row gives it a public editing layer', async () => {
    const row = {
      id: 'legacy-1', scene_id: 's1', layer: 'tokens', hidden_from_players: false, x: 1, y: 2, w: 1, h: 1,
    };
    const single = vi.fn(async () => ({ data: row, error: null }));
    const select = vi.fn(() => ({ single }));
    const eq = vi.fn(() => ({ select }));
    const update = vi.fn(() => ({ eq }));
    mocks.client.from.mockReturnValueOnce({ update });

    await setTokenVisibility('legacy-1', false, 'gm');

    expect(update).toHaveBeenCalledWith({ hidden_from_players: false, layer: 'tokens' });
  });
});

describe('drawing menu writes', () => {
  beforeEach(() => vi.clearAllMocks());

  test('only the fields the menu touched are written, in column form', async () => {
    const row = {
      id: 'd1', scene_id: 's1', layer: 'tokens', points: [{ x: 1, y: 1 }, { x: 5, y: 1 }],
      color: '#ff7a2a', width: 3, text: null, area: { shape: 'circle', filled: true },
      hidden_from_players: true,
    };
    const single = vi.fn(async () => ({ data: row, error: null }));
    const select = vi.fn(() => ({ single }));
    const eq = vi.fn(() => ({ select }));
    const update = vi.fn(() => ({ eq }));
    mocks.client.from.mockReturnValueOnce({ update });

    const drawing = await updateDrawing('d1', { text: '   ', hiddenFromPlayers: 1 });

    expect(mocks.client.from).toHaveBeenCalledWith('map_drawings');
    // An emptied label is removed; nothing else is sent.
    expect(update).toHaveBeenCalledWith({ text: null, hidden_from_players: true });
    expect(eq).toHaveBeenCalledWith('id', 'd1');
    expect(drawing.hiddenFromPlayers).toBe(true);
    expect(drawing.area).toEqual({ shape: 'circle', filled: true, effect: null });
  });

  test('an empty change writes nothing', async () => {
    expect(await updateDrawing('d1', {})).toBeNull();
    expect(mocks.client.from).not.toHaveBeenCalled();
  });
});
