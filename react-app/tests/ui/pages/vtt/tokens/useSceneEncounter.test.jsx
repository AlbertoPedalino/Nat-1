import { renderHook } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import { useSceneEncounter } from '../../../../../src/pages/vtt/tokens/useSceneEncounter.js';
import { buildCombat, snapshotFight } from '../../../../../src/shared/encounter/combat.js';

const mocks = vi.hoisted(() => ({
  getInstanceFight: vi.fn(),
  joinFightCombatants: vi.fn(),
  saveInstanceFight: vi.fn(),
  sendEncounterToBuilder: vi.fn(),
}));
vi.mock('../../../../../src/shared/cloud/api/encounterFights.js', () => ({
  FIGHT_UNAVAILABLE: 'FIGHT_UNAVAILABLE',
  getInstanceFight: mocks.getInstanceFight,
  joinFightCombatants: mocks.joinFightCombatants,
  saveInstanceFight: mocks.saveInstanceFight,
}));
vi.mock('../../../../../src/pages/encounterbuilder/sync/handoff.js', async (importOriginal) => ({
  ...(await importOriginal()),
  sendEncounterToBuilder: mocks.sendEncounterToBuilder,
}));

const GOBLIN = { name: 'Goblin', source: 'XMM', dex: 14, hp: { average: 7 }, ac: [15] };
const fightRow = (combatants, extra = {}) => ({
  id: 'f1', instance_id: 'enc', name: 'Crypt', fight: { ...snapshotFight({ combatants, currentTurn: 0, round: 1 }), ...extra },
});
const CARD = {
  id: 500, name: 'Crypt', quest: 'Act I', partyCount: 4, partyLevel: 3,
  createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z',
  encounter: [{ id: 'enc-1', name: 'Goblin', source: 'XMM', cr: '1/4', xp: 50, qty: 2 }],
};
const STANDING = {
  ...fightRow(buildCombat([{ monsterData: GOBLIN, qty: 2 }], [], null, () => 0.5).combatants),
  encounter: CARD,
};

// The database's answer: what it was sent, the newcomers marked.
function answerWith(row, { combatants, baseIds }) {
  const base = new Set(baseIds);
  return {
    applied: true,
    row: {
      ...row,
      fight: {
        ...row.fight,
        combatants: combatants.map((c) => (base.has(String(c.id)) ? c : { ...c, joinedRevision: 1 })),
        rosterRevision: 1,
      },
    },
  };
}

// By default the scene shows f1 and one of its creatures stands on the board.
const ON_BOARD = [{ id: 't1', sourceRef: 'enc:f1:0' }];

function setup({ turns = { instanceId: 'enc', fightId: 'f1' }, tokens = ON_BOARD } = {}) {
  const acceptFight = vi.fn();
  const ensure = vi.fn(async () => ({ id: 'enc_new' }));
  const notify = vi.fn();
  const { result } = renderHook(() => useSceneEncounter({
    scene: { id: 's1', name: 'Crypt map' },
    encounterBuilder: { ensure },
    sceneTurns: { turns },
    gmVitals: { fights: {}, acceptFight },
    tokens,
    monsters: [GOBLIN],
    roster: [],
    notify,
  }));
  return { result, acceptFight, ensure, notify };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getInstanceFight.mockResolvedValue(STANDING);
  mocks.joinFightCombatants.mockImplementation(async (_id, plan) => answerWith(STANDING, plan));
});

test('a creature joins the fight the scene shows', async () => {
  const { result, acceptFight, ensure } = setup();
  const joined = await result.current.joinCreatures(GOBLIN, 1);
  expect(joined).toMatchObject({ instanceId: 'enc', fightId: 'f1', name: 'Crypt' });
  expect(joined.combatants.map((c) => c.label)).toEqual(['C']);
  expect(joined.combatants[0].monsterData).toBe(GOBLIN);
  expect(mocks.joinFightCombatants).toHaveBeenCalledWith('f1', expect.objectContaining({ baseIds: ['0', '1'] }));
  expect(acceptFight).toHaveBeenCalled();
  expect(ensure).not.toHaveBeenCalled();
});

test('a join refused because the roster moved is tried again on the fresh row', async () => {
  const moved = fightRow([...STANDING.fight.combatants, { ...STANDING.fight.combatants[0], id: 2, label: 'C' }]);
  mocks.joinFightCombatants
    .mockResolvedValueOnce({ applied: false, row: moved })
    .mockImplementationOnce(async (_id, plan) => answerWith(moved, plan));
  const { result } = setup();
  const joined = await result.current.joinCreatures(GOBLIN, 1);
  expect(mocks.joinFightCombatants).toHaveBeenCalledTimes(2);
  expect(mocks.joinFightCombatants.mock.calls[1][1].baseIds).toEqual(['0', '1', '2']);
  expect(joined.combatants.map((c) => c.label)).toEqual(['D']);
});

test('a piece joining keeps its own hit points and conditions', async () => {
  const { result } = setup();
  const joined = await result.current.joinCreatures(GOBLIN, 1, {
    piece: { hpCurrent: 3, hpMax: 9, tempHp: 2, conditions: ['prone'] },
  });
  expect(joined.combatants[0]).toMatchObject({ hpCurrent: 3, hpMax: 9, tempHP: 2, activeConditions: ['prone'] });
});

test('a piece at 0 hit points joins dead, as an edit on the map leaves it', async () => {
  const { result } = setup();
  const joined = await result.current.joinCreatures(GOBLIN, 1, { piece: { hpCurrent: 0, hpMax: 7 } });
  expect(joined.combatants[0].isDead).toBe(true);
});

test('a scene with no fight starts one in the campaign\'s builder, named after the map', async () => {
  mocks.sendEncounterToBuilder.mockReturnValue({
    fightId: 'f9', name: 'Crypt map', entry: { id: 'f9', fight: { combatants: [{ id: 0, name: 'Goblin', type: 'monster', hpCurrent: 7, hpMax: 7 }] } }, combatants: [],
  });
  const { result, ensure } = setup({ turns: null });
  const joined = await result.current.joinCreatures(GOBLIN, 2);
  expect(ensure).toHaveBeenCalled();
  expect(mocks.sendEncounterToBuilder).toHaveBeenCalledWith('enc_new', expect.objectContaining({
    name: 'Crypt map', groups: [{ monster: GOBLIN, count: 2 }],
  }));
  expect(mocks.saveInstanceFight).toHaveBeenCalledWith('enc_new', expect.objectContaining({ id: 'f9' }));
  expect(joined).toMatchObject({ instanceId: 'enc_new', fightId: 'f9' });
  expect(joined.combatants.map((c) => c.name)).toEqual(['Goblin']);
});

// Bug 2026-12-10: the creatures of the shown fight all taken off the map, the
// next one placed joined that old fight. With none on the board it is over
// for the map: the GM names a new encounter.
test('a shown fight with no creature left on the board makes way for a new encounter', async () => {
  mocks.sendEncounterToBuilder.mockReturnValue({
    fightId: 'f9', name: 'Bridge ambush', entry: { id: 'f9', fight: { combatants: [] } }, combatants: [],
  });
  const { result } = setup({ tokens: [{ id: 'pc', characterId: 'hero' }] });
  expect(result.current.needsNewEncounter()).toBe(true);
  await result.current.joinCreatures(GOBLIN, 1, { newEncounter: { name: 'Bridge ambush', quest: null } });
  expect(mocks.getInstanceFight).not.toHaveBeenCalled();
  expect(mocks.joinFightCombatants).not.toHaveBeenCalled();
  expect(mocks.sendEncounterToBuilder).toHaveBeenCalledWith('enc_new', expect.objectContaining({ name: 'Bridge ambush' }));
});

test('a shown fight that is gone makes way for a new one', async () => {
  mocks.getInstanceFight.mockResolvedValue(null);
  mocks.sendEncounterToBuilder.mockReturnValue({
    fightId: 'f9', name: 'Crypt map', entry: { id: 'f9', fight: { combatants: [] } }, combatants: [],
  });
  const { result } = setup();
  await result.current.joinCreatures(GOBLIN, 1);
  expect(mocks.joinFightCombatants).not.toHaveBeenCalled();
  expect(mocks.sendEncounterToBuilder).toHaveBeenCalled();
});

test('a database without the join says what it lacks instead of starting fights', async () => {
  mocks.joinFightCombatants.mockRejectedValue(Object.assign(new Error('missing'), { code: 'FIGHT_UNAVAILABLE' }));
  const { result } = setup();
  await expect(result.current.joinCreatures(GOBLIN, 1)).rejects.toThrow(/routines\/01_fights\.sql/);
  expect(mocks.sendEncounterToBuilder).not.toHaveBeenCalled();
});

// The encounter's card in the builder lists the creature too, saved anew, and
// is sent with the join as the fight's copy of it.
test('a creature joining is added to the encounter\'s card as well', async () => {
  const { result } = setup();
  await result.current.joinCreatures(GOBLIN, 1);
  const { encounter } = mocks.joinFightCombatants.mock.calls[0][1];
  expect(encounter).toMatchObject({ id: 500, name: 'Crypt', quest: 'Act I' });
  expect(encounter.encounter).toEqual([expect.objectContaining({ name: 'Goblin', qty: 3 })]);
  expect(Date.parse(encounter.updatedAt)).toBeGreaterThan(Date.parse(CARD.updatedAt));
  expect(encounter.totalXp).toBe(150);
});

test('a new encounter takes the name and quest the GM gave it', async () => {
  mocks.sendEncounterToBuilder.mockReturnValue({
    fightId: 'f9', name: 'Bridge ambush', entry: { id: 'f9', fight: { combatants: [] } }, combatants: [],
  });
  const { result } = setup({ turns: null });
  expect(result.current.needsNewEncounter()).toBe(true);
  await result.current.joinCreatures(GOBLIN, 1, { newEncounter: { name: 'Bridge ambush', quest: 'Act I' } });
  expect(mocks.sendEncounterToBuilder).toHaveBeenCalledWith('enc_new', expect.objectContaining({ name: 'Bridge ambush', quest: 'Act I' }));
});
