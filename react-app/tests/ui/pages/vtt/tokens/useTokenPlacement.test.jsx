import { act, renderHook } from '@testing-library/react';
import { useState } from 'react';
import { expect, test, vi } from 'vitest';
import { useTokenPlacement } from '../../../../../src/pages/vtt/tokens/useTokenPlacement.js';
import { createToken, updateToken } from '../../../../../src/shared/cloud/api/vttTokens.js';
import { getInstanceFight, saveInstanceFight } from '../../../../../src/shared/cloud/api/encounterFights.js';
import { persistFights } from '../../../../../src/pages/encounterbuilder/state/storage.js';

vi.mock('../../../../../src/shared/cloud/api/vttTokens.js', async (importOriginal) => ({
  ...(await importOriginal()),
  createToken: vi.fn(async (sceneId, row) => ({ id: `t${row.x}-${row.y}`, ...row })),
  updateToken: vi.fn(async (id, patch) => ({ id, sourceRef: patch.source_ref, label: patch.label })),
}));

vi.mock('../../../../../src/shared/cloud/api/encounterFights.js', () => ({
  getInstanceFight: vi.fn(async () => null),
  saveInstanceFight: vi.fn(async () => null),
  deleteInstanceFight: vi.fn(async () => {}),
}));

const SCENE = { id: 's1', campaignId: 'c1', grid: { type: 'square', size: 70 }, playArea: { x: 2, y: 3, w: 4, h: 4 } };

function setup({
  shown = 'battlemap', tokens: initial = [], sceneEncounter = null, monsters = [],
} = {}) {
  const notify = vi.fn();
  const { result } = renderHook(() => {
    const [tokens, setTokens] = useState(initial);
    const placement = useTokenPlacement({
      scene: SCENE, role: { isGm: true }, notify, activeLayer: 'map', tokens, setTokens,
      roster: [], monsterDb: { monsters }, dungeon: {}, setBusy: vi.fn(), setImportOpen: vi.fn(),
      setPlacementDrag: vi.fn(), shownImageForViewport: shown, sceneEncounter,
    });
    return { tokens, placement };
  });
  return { result, notify };
}

test('with no view to centre on, a new marker takes the first free cell of the play area', async () => {
  const { result } = setup({ tokens: [{ id: 'old', x: 2, y: 3 }] });
  await act(() => result.current.placement.handleAddToken({ label: ' Chest ' }));
  expect(createToken).toHaveBeenLastCalledWith('s1', expect.objectContaining({ x: 3, y: 3, layer: 'map', label: 'Chest' }));
  expect(result.current.tokens.map((t) => t.id)).toEqual(['old', 't3-3']);
});

test('nothing is placed while a background picture is on show', async () => {
  createToken.mockClear();
  const { result, notify } = setup({ shown: 'background' });
  await act(() => result.current.placement.handleAddToken({}));
  expect(createToken).not.toHaveBeenCalled();
  expect(notify).toHaveBeenCalledWith('warning', 'Switch to the battlemap before placing or moving pieces.');
});

const LAUNCHED = {
  id: 'f9',
  name: 'Bridge',
  encounterId: 'e1',
  fight: { combatants: [{ id: 0, name: 'Goblin', type: 'monster' }], currentTurn: 0, round: 1 },
};
const GOBLIN = [{ id: 0, name: 'Goblin', type: 'monster' }];

test('a fight launched before goes online ahead of its pieces when its row is missing', async () => {
  persistFights('enc_a', null, [LAUNCHED]);
  const order = [];
  getInstanceFight.mockResolvedValueOnce(null);
  saveInstanceFight.mockImplementationOnce(async () => { order.push('fight'); });
  createToken.mockImplementationOnce(async (sceneId, row) => { order.push('piece'); return { id: 'p1', ...row }; });
  const { result } = setup();
  await act(() => result.current.placement.handleImportEncounter(GOBLIN, { instanceId: 'enc_a', fightId: 'f9' }));
  expect(getInstanceFight).toHaveBeenCalledWith('f9');
  expect(saveInstanceFight).toHaveBeenCalledWith('enc_a', expect.objectContaining({ id: 'f9' }));
  expect(order).toEqual(['fight', 'piece']);
});

test('a fight already online is left as the database has it', async () => {
  persistFights('enc_a', null, [LAUNCHED]);
  saveInstanceFight.mockClear();
  getInstanceFight.mockResolvedValueOnce({ id: 'f9' });
  const { result } = setup();
  await act(() => result.current.placement.handleImportEncounter(GOBLIN, { instanceId: 'enc_a', fightId: 'f9' }));
  expect(saveInstanceFight).not.toHaveBeenCalled();
  expect(createToken).toHaveBeenLastCalledWith('s1', expect.objectContaining({ source_ref: 'enc_a:f9:0' }));
});

test('placing still happens, with a warning, when the fight cannot be put online', async () => {
  persistFights('enc_a', null, [LAUNCHED]);
  getInstanceFight.mockRejectedValueOnce(new Error('offline'));
  createToken.mockClear();
  const { result, notify } = setup();
  await act(() => result.current.placement.handleImportEncounter(GOBLIN, { instanceId: 'enc_a', fightId: 'f9' }));
  expect(notify).toHaveBeenCalledWith('warning', expect.stringContaining('its fight is not online'));
  expect(createToken).toHaveBeenCalledTimes(1);
});

const OGRE = { name: 'Ogre', source: 'XMM', size: 'L', hp: { average: 59 } };
const joining = (combatants, { needsNew = false } = {}) => ({
  joinCreatures: vi.fn(async () => ({ instanceId: 'enc', fightId: 'f1', name: 'Crypt', combatants })),
  needsNewEncounter: () => needsNew,
});

// A creature from Pieces is a combatant of the scene's fight: its piece points
// at it, so a click opens its stat block.
test('a creature placed from Pieces lands as the pieces of the combatants that joined', async () => {
  createToken.mockClear();
  const sceneEncounter = joining([
    { id: 4, name: 'Ogre', label: 'A', monsterData: OGRE, hpCurrent: 59, hpMax: 59 },
    { id: 5, name: 'Ogre', label: 'B', monsterData: OGRE, hpCurrent: 59, hpMax: 59 },
  ]);
  const { result, notify } = setup({ sceneEncounter });
  await act(() => result.current.placement.handlePlaceMonster(OGRE, 2, { layer: 'tokens', position: { x: 1, y: 1 } }));
  expect(sceneEncounter.joinCreatures).toHaveBeenCalledWith(OGRE, 2, { newEncounter: undefined });
  expect(createToken.mock.calls.map(([, row]) => [row.label, row.source_ref, row.w])).toEqual([
    ['Ogre A', 'enc:f1:4', 2],
    ['Ogre B', 'enc:f1:5', 2],
  ]);
  expect(notify).toHaveBeenCalledWith('success', 'Ogre A, Ogre B joined Crypt.');
});

test('a piece with no fight joins the scene\'s fight where it stands, keeping its hit points', async () => {
  const sceneEncounter = joining([{ id: 7, name: 'Ogre', label: 'C' }]);
  const picture = {
    id: 'p1', x: 3, y: 3, label: 'Ogre', hpCurrent: 20, hpMax: 59, conditions: ['prone'],
    imageUrl: 'https://x/bestiary/tokens/XMM/Ogre.webp',
  };
  const { result } = setup({ sceneEncounter, tokens: [picture], monsters: [OGRE] });
  await act(() => result.current.placement.handleJoinEncounter(picture));
  expect(sceneEncounter.joinCreatures).toHaveBeenCalledWith(OGRE, 1, { piece: picture, newEncounter: undefined });
  expect(updateToken).toHaveBeenCalledWith('p1', { source_ref: 'enc:f1:7', label: 'Ogre C' });
  expect(result.current.tokens[0]).toMatchObject({ id: 'p1', sourceRef: 'enc:f1:7', label: 'Ogre C', x: 3 });
});

test('a piece whose creature cannot be told is left alone, with the reason', async () => {
  const sceneEncounter = joining([]);
  const { result, notify } = setup({ sceneEncounter, monsters: [OGRE] });
  await act(() => result.current.placement.handleJoinEncounter({ id: 'p2', label: 'Chest' }));
  expect(sceneEncounter.joinCreatures).not.toHaveBeenCalled();
  expect(notify).toHaveBeenCalledWith('error', expect.stringMatching(/Could not tell which creature/));
});

// A map with no encounter asks for the new one's name and quest first; the
// creature is placed with the answer, or not at all.
test('a creature starting an encounter waits for its name and quest', async () => {
  createToken.mockClear();
  const sceneEncounter = joining([{ id: 0, name: 'Ogre', label: 'A', monsterData: OGRE }], { needsNew: true });
  const { result } = setup({ sceneEncounter });
  await act(() => result.current.placement.handlePlaceMonster(OGRE, 1, { layer: 'tokens' }));
  expect(sceneEncounter.joinCreatures).not.toHaveBeenCalled();
  expect(result.current.placement.newEncounterAsk).toBeTruthy();

  await act(() => result.current.placement.confirmNewEncounter({ name: 'Bridge ambush', quest: 'Act I' }));
  expect(sceneEncounter.joinCreatures).toHaveBeenCalledWith(OGRE, 1, { newEncounter: { name: 'Bridge ambush', quest: 'Act I' } });
  expect(createToken).toHaveBeenCalledTimes(1);
  expect(result.current.placement.newEncounterAsk).toBeNull();

  await act(() => result.current.placement.handlePlaceMonster(OGRE, 1, { layer: 'tokens' }));
  act(() => result.current.placement.cancelNewEncounter());
  expect(sceneEncounter.joinCreatures).toHaveBeenCalledTimes(1);
  expect(result.current.placement.newEncounterAsk).toBeNull();
});
