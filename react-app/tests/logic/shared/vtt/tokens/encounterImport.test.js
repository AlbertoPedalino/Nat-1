import test from 'node:test';
import assert from 'node:assert/strict';
import { colorForName } from '../../../../../src/shared/ui/swatches.js';
import {
  combatantLabel,
  combatantToToken,
  importableCombatants,
  layoutTokens,
  monsterSpan,
  monsterPreviewToken,
  pictureMonsterRef,
} from '../../../../../src/shared/vtt/tokens/encounterImport.js';

test('creature size becomes the span in squares', () => {
  assert.equal(monsterSpan({ size: 'M' }), 1);
  assert.equal(monsterSpan({ size: ['L'] }), 2);
  assert.equal(monsterSpan({ size: 'h' }), 3);
  assert.equal(monsterSpan({ size: 'G' }), 4);
  assert.equal(monsterSpan({ size: 'T' }), 1, 'tiny still gets its own square');
  assert.equal(monsterSpan({}), 1, 'an unknown size is one square, never zero');
  assert.equal(monsterSpan(null), 1);
});

test('the same creature name always gets the same colour', () => {
  assert.equal(colorForName('Goblin'), colorForName('Goblin'));
  assert.match(colorForName('Goblin'), /^#[0-9a-f]{6}$/);
  assert.match(colorForName(''), /^#[0-9a-f]{6}$/);
});

test('the encounter letter is kept, because that is how the table refers to them', () => {
  assert.equal(combatantLabel({ name: 'Goblin', label: 'B' }), 'Goblin B');
  assert.equal(combatantLabel({ name: 'Goblin' }), 'Goblin');
  assert.equal(combatantLabel(null), 'Creature');
});

// Players are already on the map as their own pieces, and a monster a player
// could drag would be a bug, so only monsters cross over — with no character_id.
test('only living monsters are imported', () => {
  const combat = {
    combatants: [
      { id: 1, name: 'Goblin', type: 'monster' },
      { id: 2, name: 'Aria', type: 'player' },
      { id: 3, name: 'Ogre', type: 'monster', isDead: true },
    ],
  };
  assert.deepEqual(importableCombatants(combat).map((c) => c.name), ['Goblin']);
  assert.deepEqual(importableCombatants(null), []);

  const token = combatantToToken(combat.combatants[0]);
  assert.equal('characterId' in token, false, 'a monster must not be tied to a sheet');
  assert.equal(token.layer, 'tokens');
  assert.equal(combatantToToken(combat.combatants[0], { layer: 'gm' }).layer, 'gm');
});

test('conditions carried by the combatant come across', () => {
  const token = combatantToToken({ name: 'Goblin', activeConditions: ['prone'] });
  assert.deepEqual(token.conditions, ['prone']);
  assert.deepEqual(combatantToToken({ name: 'Goblin' }).conditions, []);
});

// Recognising a creature at a glance is most of what a piece is for, so the
// bestiary artwork comes across rather than a coloured circle.
test('a monster brings its bestiary token art and its hit points', () => {
  const token = combatantToToken({
    name: 'Goblin',
    hpCurrent: 4,
    hpMax: 7,
    monsterData: { name: 'Goblin', source: 'XMM' },
  });
  assert.match(token.image_url, /bestiary\/tokens\/XMM\/Goblin\.webp$/);
  assert.equal(token.hp_current, 4);
  assert.equal(token.hp_max, 7);
  // The colour survives as the ring, and as the fallback when the fetch fails.
  assert.match(token.color, /^#[0-9a-f]{6}$/);
});

// A creature picked from the bestiary is dragged as the piece it will be once
// it has joined the scene's fight.
test('a creature from the bestiary previews as its piece', () => {
  const token = monsterPreviewToken({ name: 'Ogre', source: 'XMM', size: 'L', hp: { average: 59 } });
  assert.equal(token.label, 'Ogre');
  assert.equal(token.w, 2);
  assert.equal(token.hp_current, 59);
  assert.equal(token.hp_max, 59);
  assert.match(token.image_url, /Ogre\.webp$/);
  assert.equal(token.source_ref, null);
});

// A piece placed before every creature joined a fight names its creature in
// its art (book and name), else in its label.
test('a piece with no fight is told by its art, else its label', () => {
  assert.deepEqual(pictureMonsterRef({
    label: 'Goblin B',
    imageUrl: 'https://raw.githubusercontent.com/x/y/main/bestiary/tokens/XMM/Goblin%20Boss.webp',
  }), { name: 'Goblin Boss', source: 'XMM' });
  assert.deepEqual(pictureMonsterRef({ label: 'Ogre C' }), { name: 'Ogre' });
  // Already a combatant, a character, a map object: nothing to join.
  assert.equal(pictureMonsterRef({ label: 'Ogre', sourceRef: 'i:f:1' }), null);
  assert.equal(pictureMonsterRef({ label: 'Ana', characterId: 'c1' }), null);
  assert.equal(pictureMonsterRef({ label: 'Pit', iconKey: 'trap' }), null);
});

// A fight restored without the bestiary has no stat block on its combatants,
// only the name and source it was snapshotted with. Reading the art from the
// stat block alone is what made every imported creature a skeleton.
test('artwork survives an import made without the bestiary', () => {
  const token = combatantToToken({
    name: 'Goblin',
    monsterRef: { name: 'Goblin', source: 'XMM' },
  });
  assert.match(token.image_url, /bestiary\/tokens\/XMM\/Goblin\.webp$/);
  // Size is the one thing that does need the stat block, and one square is the
  // safe guess.
  assert.equal(token.w, 1);
});

// No bestiary creature behind it (typed in by hand): a token of its colour
// with its name, never another creature's art (user decision 2026-12-10).
test('a creature with no stat block still gets a usable piece', () => {
  const token = combatantToToken({ name: 'Something' });
  assert.equal(token.image_url, null, 'no borrowed art');
  assert.match(token.color, /^#[0-9a-f]{6}$/);
  assert.equal(token.label, 'Something');
  assert.equal(token.hp_current, null);
  assert.equal(token.hp_max, null);
});

test('imported pieces are laid out without overlapping each other', () => {
  const tokens = Array.from({ length: 8 }, () => ({ w: 1, h: 1 }));
  const placed = layoutTokens(tokens, [], { columns: 3 });
  const seen = new Set(placed.map((token) => `${token.x}:${token.y}`));
  assert.equal(seen.size, 8);
  assert.deepEqual(placed[0], { w: 1, h: 1, x: 0, y: 0 });
  assert.deepEqual(placed[3], { w: 1, h: 1, x: 0, y: 1 });
});

test('a piece already on the map is not landed on', () => {
  const placed = layoutTokens([{ w: 1, h: 1 }], [{ x: 0, y: 0 }], { columns: 3 });
  assert.notDeepEqual({ x: placed[0].x, y: placed[0].y }, { x: 0, y: 0 });
});

// A 2x2 ogre reserves four squares: counting only its origin would let the next
// creature be dropped inside it.
test('a large creature reserves every square it covers', () => {
  const placed = layoutTokens([{ w: 2, h: 2 }, { w: 1, h: 1 }, { w: 1, h: 1 }], [], { columns: 4 });
  const ogre = placed[0];
  const covered = new Set();
  for (let dy = 0; dy < 2; dy += 1) {
    for (let dx = 0; dx < 2; dx += 1) covered.add(`${ogre.x + dx}:${ogre.y + dy}`);
  }
  for (const token of placed.slice(1)) {
    assert.equal(covered.has(`${token.x}:${token.y}`), false, 'a piece landed inside the ogre');
  }
});

test("an imported creature's piece wears the builder's colour for it", () => {
  const piece = combatantToToken({ id: 0, name: 'Goblin', label: 'A', shapeClr: '#123456' });
  assert.equal(piece.color, '#123456');
  assert.equal(piece.label, 'Goblin A');
  assert.match(combatantToToken({ id: 1, name: 'Goblin' }).color, /^#/, 'none stored: the name picks one');
});
