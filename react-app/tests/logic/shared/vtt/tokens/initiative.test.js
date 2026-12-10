import test from 'node:test';
import assert from 'node:assert/strict';
import {
  sceneFightChoices,
  sceneJoinTarget,
  showsFight,
  showsTurnOrder,
  toSceneTurns,
  turnBase,
  turnEntriesFromFight,
  turnEntriesFromTokens,
} from '../../../../../src/shared/vtt/tokens/initiative.js';

const turns = { sceneId: 's1', instanceId: 'inst', fightId: '77', round: 2 };

test('the scene row and the base a step is checked against', () => {
  assert.deepEqual(
    toSceneTurns({ scene_id: 's1', instance_id: 'inst', fight_id: '77', round: 2 }),
    turns,
  );
  assert.equal(toSceneTurns(null), null);
  assert.equal(showsFight(toSceneTurns({ scene_id: 's1', instance_id: null, fight_id: null, round: null })), false);
  assert.equal(showsFight(turns), true);
  assert.deepEqual(turnBase({ currentTurn: 2, round: 3, turnRevision: 5 }), { currentTurn: 2, round: 3, turnRevision: 5 });
  assert.deepEqual(turnBase({}), { currentTurn: 0, round: 1, turnRevision: 0 }, 'a fight saved before turn revisions');
});

test('players build the order from the pieces they can see, one entry per slot', () => {
  const entries = turnEntriesFromTokens([
    { id: 't3', label: 'Hero', turnOrder: 3, turnActive: false, characterId: 'pc' },
    { id: 't1', label: 'Goblin A', turnOrder: 1, turnActive: true, conditions: ['dead'] },
    { id: 't1b', label: 'Goblin A (copy)', turnOrder: 1, turnActive: true },
    { id: 'tx', label: 'Torch', turnOrder: null },
  ]);
  assert.deepEqual(entries.map((entry) => [entry.order, entry.name, entry.active, entry.dead]), [
    [1, 'Goblin A', true, true],
    [3, 'Hero', false, false],
  ]);
});

test('the GM sees every combatant, marked when the table does not', () => {
  const fightRow = {
    id: '77',
    instance_id: 'inst',
    fight: {
      currentTurn: 1,
      round: 2,
      combatants: [
        { id: 0, name: 'Goblin', label: 'A', type: 'monster' },
        { id: 1, name: 'Goblin', label: 'B', type: 'monster' },
        { id: 2, name: 'Boss', type: 'monster', isDead: true },
        { id: 3, name: 'Hero', type: 'player', sourceId: 'pc' },
      ],
    },
  };
  const tokens = [
    { id: 'a', label: 'Goblin A', sourceRef: 'inst:77:0', layer: 'tokens' },
    { id: 'b', label: 'Goblin B', sourceRef: 'inst:77:1', layer: 'gm', hiddenFromPlayers: true },
    { id: 'other', label: 'Old goblin', sourceRef: 'inst:12:2', layer: 'tokens' },
    { id: 'h', label: 'Hero', characterId: 'pc', layer: 'tokens' },
  ];
  const entries = turnEntriesFromFight(fightRow, tokens, turns);
  assert.deepEqual(entries.map((entry) => [entry.name, entry.active, entry.onBoard, entry.hiddenFromPlayers, entry.dead]), [
    ['Goblin A', false, true, false, false],
    ['Goblin B', true, true, true, false],
    ['Boss', false, false, true, true],
    ['Hero', false, true, false, false],
  ]);
  assert.deepEqual(turnEntriesFromFight(fightRow, tokens, { ...turns, fightId: null }), [], 'nothing shown');
});

test('fight choices come from the imported pieces, newest first', () => {
  const tokens = [
    { id: 'a', sourceRef: 'inst:77:0' },
    { id: 'b', sourceRef: 'inst:77:1' },
    { id: 'c', sourceRef: 'inst:12:0' },
    { id: 'd', sourceRef: 'elsewhere:99:0' },
    { id: 'e', sourceRef: 'inst:404:0' }, // its encounter was deleted
    { id: 'h', characterId: 'pc', turnActive: true },
  ];
  const fights = {
    77: { id: '77', instance_id: 'inst', name: 'Ambush', updated_at: '2026-10-24T10:00:00Z' },
    12: { id: '12', instance_id: 'inst', name: 'Bridge', updated_at: '2026-10-20T10:00:00Z' },
    99: { id: '99', instance_id: 'not-elsewhere', name: 'Wrong', updated_at: '2026-10-25T10:00:00Z' },
  };
  assert.deepEqual(sceneFightChoices(tokens, fights).map((choice) => [choice.fightId, choice.name]), [
    ['77', 'Ambush'],
    ['12', 'Bridge'],
  ]);
});

// A character's death is their sheet's: the fight row only keeps a copy,
// refreshed while a builder tab runs. The GM's strip reads the piece.
test('in the GM order a character is dead or alive as their sheet says', () => {
  const fightRow = { fight: { currentTurn: 0, combatants: [
    { id: 0, type: 'player', sourceId: 'pc', name: 'Hero', isDead: false },
    { id: 1, type: 'player', sourceId: 'pc2', name: 'Revived', isDead: true },
    { id: 2, type: 'player', sourceId: 'away', name: 'Away', isDead: true },
  ] } };
  const tokens = [
    { id: 'h', characterId: 'pc', conditions: ['dead'] },
    { id: 'r', characterId: 'pc2', conditions: [] },
  ];
  assert.deepEqual(turnEntriesFromFight(fightRow, tokens, turns).map((entry) => entry.dead), [true, false, true]);
});

// A creature placed on the map joins the map's own fight: the one shown, else
// the latest its pieces belong to, else a new one (null).
test('a creature placed on the map joins the scene\'s fight', () => {
  const fights = {
    f1: { id: 'f1', instance_id: 'enc', name: 'Old', updated_at: '2026-12-01T00:00:00Z', fight: {} },
    f2: { id: 'f2', instance_id: 'enc', name: 'New', updated_at: '2026-12-09T00:00:00Z', fight: {} },
  };
  const tokens = [{ sourceRef: 'enc:f1:0' }, { sourceRef: 'enc:f2:3' }, { label: 'picture' }];
  assert.deepEqual(
    sceneJoinTarget({ instanceId: 'enc', fightId: 'f1' }, tokens, fights),
    { instanceId: 'enc', fightId: 'f1' },
    'the fight the scene shows',
  );
  assert.deepEqual(sceneJoinTarget(null, tokens, fights), { instanceId: 'enc', fightId: 'f2' });
  assert.equal(sceneJoinTarget({ instanceId: null, fightId: null }, [{ label: 'picture' }], fights), null);
});

// Bug 2026-12-10: every creature of the shown fight taken off the map, the
// scene still named it, and the next creature joined that old fight.
test('a fight with no creature left on the board is not joined, even while the scene shows it', () => {
  const fights = { f1: { id: 'f1', instance_id: 'enc', name: 'Old', updated_at: '2026-12-01T00:00:00Z', fight: {} } };
  const shown = { instanceId: 'enc', fightId: 'f1' };
  assert.equal(sceneJoinTarget(shown, [{ label: 'picture' }], fights), null, 'a new encounter is started');
  assert.equal(sceneJoinTarget(shown, [{ characterId: 'pc' }], fights), null, 'the party alone is no fight');
  assert.deepEqual(sceneJoinTarget(shown, [{ sourceRef: 'enc:f1:2' }], fights), shown);
});

// The strip shows only while a creature of the fight stands on the board
// (user decision 2026-12-10): with its creatures gone, the party alone is no
// fight. A party member off the board names their sheet, to be dragged on.
test('the order is shown only while a creature of the fight is on the board', () => {
  const turns = { instanceId: 'enc', fightId: 'f1' };
  const row = { instance_id: 'enc', fight: { currentTurn: 0, combatants: [
    { id: 0, name: 'Goblin', type: 'monster' },
    { id: 1, name: 'Ana', type: 'player', sourceId: 'char1' },
  ] } };
  const goblinPiece = { id: 't1', sourceRef: 'enc:f1:0', label: 'Goblin A' };
  const anaPiece = { id: 't2', characterId: 'char1', label: 'Ana' };

  const withGoblin = turnEntriesFromFight(row, [goblinPiece, anaPiece], turns);
  assert.equal(showsTurnOrder(withGoblin), true);
  const partyOnly = turnEntriesFromFight(row, [anaPiece], turns);
  assert.equal(showsTurnOrder(partyOnly), false, 'only the party on the board');
  const anaOff = turnEntriesFromFight(row, [goblinPiece], turns).find((entry) => entry.player);
  assert.equal(anaOff.characterId, 'char1');
  assert.equal(anaOff.onBoard, false);

  // A player's view: the order the pieces they can see carry.
  assert.equal(showsTurnOrder(turnEntriesFromTokens([{ ...anaPiece, turnOrder: 2 }])), false);
  assert.equal(showsTurnOrder(turnEntriesFromTokens([{ ...goblinPiece, turnOrder: 1 }, { ...anaPiece, turnOrder: 2 }])), true);
});

// User report 2026-12-10: a combatant whose piece is not on the board lost its
// picture in the strip. It shows the piece it will be once placed: a
// creature's art (or its colour), a party member's portrait.
test('a combatant off the board keeps the look of the piece it will be', () => {
  const turns = { instanceId: 'enc', fightId: 'f1' };
  const row = { instance_id: 'enc', fight: { currentTurn: 0, combatants: [
    { id: 0, name: 'Goblin', type: 'monster', monsterRef: { name: 'Goblin', source: 'XMM' } },
    { id: 1, name: 'Ana', type: 'player', sourceId: 'char1', portraitPath: 'u/ana.webp', color: '#4f8fd6' },
    { id: 2, name: 'Guard', type: 'monster', custom: { hpMax: 9, ac: 12, initMod: 0, color: '#55b06d' } },
  ] } };
  const [goblin, ana, guard] = turnEntriesFromFight(row, [], turns, { portraits: { 'u/ana.webp': 'https://signed/ana' } });
  assert.match(goblin.imageUrl, /bestiary\/tokens\/XMM\/Goblin\.webp$/);
  assert.deepEqual([ana.imageUrl, ana.color], ['https://signed/ana', '#4f8fd6']);
  assert.deepEqual([guard.imageUrl, guard.color], [null, '#55b06d']);
  assert.equal(goblin.onBoard, false);
});

// The strip shows a party member off the board as the piece dragged from it:
// one description of that piece (characterPlacement), class included.
test('an off-board party member looks like the piece dragged from the strip', async () => {
  const { characterPlacement } = await import('../../../../../src/shared/vtt/tokens/placement.js');
  const { pieceFace } = await import('../../../../../src/shared/vtt/tokens/pieceFace.js');
  const turns = { instanceId: 'enc', fightId: 'f1' };
  const row = { instance_id: 'enc', fight: { currentTurn: 0, combatants: [
    { id: 1, name: 'Ana', type: 'player', sourceId: 'char1' },
  ] } };
  const roster = [{ characterId: 'char1', name: 'Ana', color: '#4f8fd6', className: 'Wizard', portraitPath: null }];
  const [ana] = turnEntriesFromFight(row, [], turns, { roster });
  const dragged = characterPlacement(roster[0]).token;
  assert.deepEqual([ana.imageUrl, ana.color, ana.className], [dragged.imageUrl, dragged.color, dragged.className]);
  assert.ok(pieceFace(ana).ClassIcon, 'no portrait: the class icon, as on the board');
  assert.equal(pieceFace({ label: 'Goblin' }).ClassIcon, null, 'a creature without art: its initials');
  assert.deepEqual(
    [pieceFace({ characterId: 'c', imageUrl: 'x' }).ringColor != null, pieceFace({ imageUrl: 'x', color: '#f00', imagePath: 'p' }).ringColor != null, pieceFace({ imageUrl: 'x' }).ringColor != null],
    [true, true, false],
  );
  // No disc behind a picture; a party member's ring in their colour.
  assert.equal(pieceFace({ imageUrl: 'x', color: '#f00' }).fill, 'transparent');
  assert.equal(pieceFace({ color: '#f00' }).fill, '#f00');
  assert.equal(pieceFace({ characterId: 'c', color: '#f00' }).ringColor, '#f00');
  assert.equal(pieceFace({ color: '#f00' }).ringColor, null);
});
