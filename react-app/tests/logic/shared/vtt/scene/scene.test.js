import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_GRID,
  LAYERS,
  backgroundEntries,
  backgroundRemovalPatch,
  backgroundTitleFromFile,
  backgroundsMatching,
  moveBackground,
  normalizeBackgroundEntries,
  normalizeBackgrounds,
  reorderedBackgrounds,
  withBackgroundEntries,
  sceneView,
  viewBackgroundPath,
  viewImagePath,
  viewPatch,
  TOKEN_PATCH_KEYS,
  canMarkToken,
  canMoveToken,
  gridLineColor,
  isSecretPiece,
  isTokenVisibleToPlayers,
  isTokenInPlay,
  mapImageFolder,
  mapImagePath,
  normalizePlayArea,
  normalizeGrid,
  normalizeLayer,
  sanitizeName,
  sceneTitleFor,
  toScene,
  toToken,
  toTokenPatch,
} from '../../../../../src/shared/vtt/scene/scene.js';

test('grid size is clamped and offsets are kept exactly as calibrated', () => {
  assert.deepEqual(normalizeGrid(null), DEFAULT_GRID);
  assert.equal(normalizeGrid({ size: 2 }).size, 8);
  assert.equal(normalizeGrid({ size: 9999 }).size, 512);
  // Every stored position counts cells from the offset, and hex rows repeat
  // every √3 × size: folding moved pieces and broke hex alignment on reload.
  assert.equal(normalizeGrid({ size: 50, offsetX: 60 }).offsetX, 60);
  assert.equal(normalizeGrid({ size: 50, offsetY: -10 }).offsetY, -10);
  assert.equal(normalizeGrid({ size: 70, offsetY: 100, shape: 'hex' }).offsetY, 100);
  assert.equal(normalizeGrid({ size: 50, offsetX: 'nonsense' }).offsetX, 0);
  assert.equal(normalizeGrid({ visible: false }).visible, false);
  assert.equal(normalizeGrid({ size: 'nonsense' }).size, DEFAULT_GRID.size);
  // A scene saved before the switch existed was built with snapping on, so a
  // missing key must not silently free every rug on it.
  assert.equal(normalizeGrid({ size: 50 }).snapObjects, true);
  assert.equal(normalizeGrid({ snapObjects: false }).snapObjects, false);
});

test('the grid keeps a colour and a line width, and refuses nonsense for either', () => {
  assert.equal(normalizeGrid({ color: '#FF0000' }).color, '#ff0000');
  assert.equal(normalizeGrid({ color: 'red' }).color, DEFAULT_GRID.color);
  assert.equal(normalizeGrid({ color: '#fff' }).color, DEFAULT_GRID.color);
  assert.equal(normalizeGrid({ lineWidth: 2.5 }).lineWidth, 2.5);
  // Half a pixel apart, so a half-step drag is kept and a thousandth is not.
  assert.equal(normalizeGrid({ lineWidth: 2.3 }).lineWidth, 2.5);
  assert.equal(normalizeGrid({ lineWidth: 0 }).lineWidth, 0.5);
  assert.equal(normalizeGrid({ lineWidth: 99 }).lineWidth, 6);
  assert.equal(normalizeGrid({ lineWidth: 'thick' }).lineWidth, DEFAULT_GRID.lineWidth);
});

// The two scales live side by side and the unit says which one is being read,
// so a GM who switches to feet for a fight still has the map's miles when the
// party walks out of it.
test('the scene says which scale it is read at, and keeps both', () => {
  assert.equal(normalizeGrid({}).measureUnit, 'feet');
  assert.equal(normalizeGrid({ measureUnit: 'miles' }).measureUnit, 'miles');
  assert.equal(normalizeGrid({ measureUnit: 'leagues' }).measureUnit, 'feet');
  assert.equal(normalizeGrid({ milesPerCell: 24 }).milesPerCell, 24);
  assert.equal(normalizeGrid({ milesPerCell: 0.24 }).milesPerCell, 0.2);
  assert.equal(normalizeGrid({ milesPerCell: 500 }).milesPerCell, 100);
  // A scene saved before any of this has the default rather than a zero that
  // would leave the miles ruler saying nothing at all.
  assert.equal(normalizeGrid({}).milesPerCell, DEFAULT_GRID.milesPerCell);
  assert.equal(normalizeGrid({ milesPerCell: 'far' }).milesPerCell, DEFAULT_GRID.milesPerCell);
});

// The explored tint travels with the scene, so every window paints the same
// country.
test('the grid carries the colour a walked hex is tinted with', () => {
  assert.equal(normalizeGrid({ hexColor: '#2266AA' }).hexColor, '#2266aa');
  assert.equal(normalizeGrid({ hexColor: 'green' }).hexColor, DEFAULT_GRID.hexColor);
});

test('a grid line is drawn faint whatever colour it is given', () => {
  assert.equal(gridLineColor({ color: '#FFFFFF' }), '#ffffff40');
  assert.equal(gridLineColor(null), `${DEFAULT_GRID.color}40`);
});

test('an unknown layer falls back to tokens, never to gm', () => {
  assert.deepEqual(LAYERS, ['map', 'tokens', 'gm']);
  assert.equal(normalizeLayer('gm'), 'gm');
  assert.equal(normalizeLayer('secret'), 'tokens');
  assert.equal(normalizeLayer(undefined), 'tokens');
});

test('the scene name is a GM heading, never a player one', () => {
  const scene = { name: 'Ambush at the ford' };
  const campaignName = 'Curse of Strahd';
  assert.equal(sceneTitleFor(scene, { isGm: true, campaignName }), 'Curse of Strahd · Ambush at the ford');
  assert.equal(sceneTitleFor(scene, { isGm: false, campaignName }), 'Curse of Strahd');
  assert.equal(sceneTitleFor(scene, { campaignName }), 'Curse of Strahd', 'an unknown role is a player');
  assert.equal(sceneTitleFor(scene), 'Battle map', 'a campaign still loading says nothing about the map');
  assert.equal(sceneTitleFor(scene, { isGm: true }), 'Ambush at the ford');
  assert.equal(sceneTitleFor(null, { isGm: true, campaignName }), 'Curse of Strahd · Scene');
});

test('rows become editor shapes with usable numbers', () => {
  const scene = toScene({
    id: 's1',
    campaign_id: 'c1',
    name: '  Cripta   dei  Re  ',
    image_path: 'c1/s1/map.png',
    grid: { size: 64, offsetX: 12 },
    updated_at: '2026-08-02T10:00:00.000Z',
  });
  assert.equal(scene.name, 'Cripta dei Re');
  assert.equal(scene.grid.size, 64);
  assert.deepEqual(scene.atmospheres, {}, 'old scenes begin without an atmosphere on any picture');
  assert.equal(scene.fog, null, 'a scene without fog is not a scene in darkness');
  assert.equal(scene.updatedAt, Date.parse('2026-08-02T10:00:00.000Z'));
  assert.equal(toScene(null), null);

  const token = toToken({
    id: 't1', scene_id: 's1', layer: 'bogus', x: '3.5', w: 999, color: '#AABBCC', icon_key: 'door-open', icon_stroke_width: 3.2, rotation: -45,
  });
  assert.equal(token.layer, 'tokens');
  assert.equal(token.x, 3.5);
  assert.equal(token.w, 40, 'span is clamped');
  assert.equal(token.color, '#aabbcc');
  assert.equal(token.label, '');
  assert.equal(token.iconKey, 'door-open');
  assert.equal(token.iconStrokeWidth, 3.2);
  assert.equal(token.rotation, 315);
  assert.equal(token.hiddenFromPlayers, false);
  assert.equal(toToken({ id: 'hidden', layer: 'map', hidden_from_players: true }).hiddenFromPlayers, true);
  assert.equal(toToken({ id: 'legacy', layer: 'gm' }).hiddenFromPlayers, true);
});

// The patch allowlist is the guard that keeps the client from sending columns
// RLS will reject: layer and character_id are the GM's business only.
test('a token patch drops everything outside the allowlist', () => {
  const patch = toTokenPatch({
    x: 4,
    y: '5',
    layer: 'gm',
    character_id: 'someone-else',
    scene_id: 'other-scene',
    id: 'spoofed',
    color: 'not-a-color',
    label: 'x'.repeat(200),
  });
  assert.deepEqual(Object.keys(patch).sort(), ['color', 'label', 'x', 'y']);
  assert.equal(patch.x, 4);
  assert.equal(patch.y, 5);
  assert.equal(patch.color, null);
  assert.equal(patch.label.length, 60);
  assert.equal(TOKEN_PATCH_KEYS.includes('layer'), false);
  assert.equal(TOKEN_PATCH_KEYS.includes('character_id'), false);
});

test('an empty patch stays empty so no pointless update is sent', () => {
  assert.deepEqual(toTokenPatch({}), {});
  assert.deepEqual(toTokenPatch(null), {});
});

test('map object patches store only safe Lucide-style keys and normalized rotation', () => {
  assert.deepEqual(toTokenPatch({ icon_key: 'door-open' }), { icon_key: 'door-open' });
  assert.deepEqual(toTokenPatch({ icon_stroke_width: 9 }), { icon_stroke_width: 4 });
  assert.deepEqual(toTokenPatch({ icon_stroke_width: 0 }), { icon_stroke_width: 0.5 });
  assert.deepEqual(toTokenPatch({ icon_key: '<svg onload=alert(1)>' }), { icon_key: null });
  assert.deepEqual(toTokenPatch({ rotation: 450 }), { rotation: 90 });
});

// Mirrors the RLS update policy in supabase/06_battle_map.sql. If one changes, this test
// is the reminder that the other has to follow.
test('only the GM moves anything; a player moves their own character token', () => {
  const mine = { id: 't1', layer: 'tokens', characterId: 'char-mine' };
  const theirs = { id: 't2', layer: 'tokens', characterId: 'char-theirs' };
  const loose = { id: 't3', layer: 'tokens', characterId: null };
  const secret = { id: 't4', layer: 'gm', characterId: 'char-mine' };
  const player = { isGm: false, ownedCharacterIds: ['char-mine'] };

  assert.equal(canMoveToken(mine, player), true);
  assert.equal(canMoveToken(theirs, player), false);
  assert.equal(canMoveToken(loose, player), false);
  assert.equal(canMoveToken(secret, player), false, 'the GM layer is never a player concern');
  assert.equal(canMoveToken(secret, { isGm: true }), true);
  assert.equal(canMoveToken(null, { isGm: true }), false);
});

// Mirrors map_token_in_play in the SQL. If one changes the other has to follow,
// or the editor dims a piece the database is still sending.
test('the play area decides by the square a piece stands on', () => {
  const area = { x: 2, y: 1, w: 4, h: 3 };
  assert.equal(isTokenInPlay({ x: 2, y: 1 }, area), true, 'the top-left corner is inside');
  assert.equal(isTokenInPlay({ x: 5, y: 3 }, area), true, 'the last cell is inside');
  assert.equal(isTokenInPlay({ x: 6, y: 3 }, area), false, 'one past the width is outside');
  assert.equal(isTokenInPlay({ x: 5, y: 4 }, area), false, 'one past the height is outside');
  assert.equal(isTokenInPlay({ x: 1, y: 1 }, area), false);
  assert.equal(isTokenInPlay({ x: -50, y: -50 }, area), false, 'the staging area is outside');
  // No area means the whole scene is in play, not that nothing is.
  assert.equal(isTokenInPlay({ x: 999, y: 999 }, null), true);
});

test('player visibility combines the explicit flag, legacy layer and play area', () => {
  const area = { x: 0, y: 0, w: 5, h: 5 };
  assert.equal(isTokenVisibleToPlayers({ layer: 'map', x: 1, y: 1 }, area), true);
  assert.equal(isTokenVisibleToPlayers({ layer: 'map', hiddenFromPlayers: true, x: 1, y: 1 }, area), false);
  assert.equal(isTokenVisibleToPlayers({ layer: 'gm', x: 1, y: 1 }, area), false);
  assert.equal(isTokenVisibleToPlayers({ layer: 'tokens', x: 8, y: 1 }, area), false);
  assert.equal(isTokenVisibleToPlayers(null, area), false);
});

test('a play area with no extent is treated as none at all', () => {
  assert.deepEqual(normalizePlayArea({ x: 1, y: 2, w: 3, h: 4 }), { x: 1, y: 2, w: 3, h: 4 });
  assert.equal(normalizePlayArea({ x: 0, y: 0, w: 0, h: 5 }), null, 'zero width would hide the map');
  assert.equal(normalizePlayArea({ x: 0, y: 0, w: 5, h: -1 }), null);
  assert.equal(normalizePlayArea(null), null);
  assert.equal(normalizePlayArea('nope'), null);
  assert.deepEqual(normalizePlayArea({ x: 1.6, y: 0, w: 2.4, h: 2 }), { x: 2, y: 0, w: 2, h: 2 });
});

// Layers are an editing mode: what you are not working on cannot be nudged by
// accident, not even by the GM.
test('the active layer locks every piece that is not on it', () => {
  const prop = { id: 't1', layer: 'map', characterId: null };
  const piece = { id: 't2', layer: 'tokens', characterId: 'char-mine' };

  assert.equal(canMoveToken(prop, { isGm: true, activeLayer: 'map' }), true);
  assert.equal(canMoveToken(prop, { isGm: true, activeLayer: 'tokens' }), false);
  assert.equal(canMoveToken(piece, { isGm: true, activeLayer: 'tokens' }), true);
  assert.equal(canMoveToken(piece, { isGm: true, activeLayer: 'gm' }), false);

  // A player has no layer selector: the piece's own layer is the only rule.
  assert.equal(canMoveToken(piece, { isGm: false, ownedCharacterIds: ['char-mine'] }), true);
});

// A marker a player put down is theirs to move and pick up; one somebody else
// placed is not.
test('a player owns the markers they placed themselves', () => {
  const mine = { id: 't1', layer: 'tokens', characterId: null, createdBy: 'me' };
  const theirs = { id: 't2', layer: 'tokens', characterId: null, createdBy: 'someone' };
  const secret = { id: 't3', layer: 'gm', characterId: null, createdBy: 'me' };

  assert.equal(canMoveToken(mine, { userId: 'me' }), true);
  assert.equal(canMoveToken(theirs, { userId: 'me' }), false);
  assert.equal(canMoveToken(secret, { userId: 'me' }), false);
  assert.equal(canMoveToken(mine, {}), false, 'no signed-in user means no ownership');
});

// Marking is the one write anyone may make on a piece they can see, enemies
// included — it goes through the RPC, not the row policy.
test('anyone at the table may set conditions on what they can see', () => {
  assert.equal(canMarkToken({ layer: 'tokens' }, { isGm: false }), true);
  assert.equal(canMarkToken({ layer: 'map' }, { isGm: false }), true);
  assert.equal(canMarkToken({ layer: 'gm' }, { isGm: false }), false);
  assert.equal(canMarkToken({ layer: 'gm' }, { isGm: true }), true);
  assert.equal(canMarkToken({ layer: 'tokens', hiddenFromPlayers: true }, { isGm: false }), false);
  assert.equal(canMarkToken(null, { isGm: true }), false);
});

// A monster's conditions are its own row and go through the RPC; a character's
// are on their sheet, which only the owner and the GM may write. Offering the
// chips on somebody else's character would produce a refusal from the database,
// not a rule anyone agreed to.
test('a character can be marked by its owner or the GM, not by the rest of the party', () => {
  const mine = { layer: 'tokens', characterId: 'char-mine' };
  const theirs = { layer: 'tokens', characterId: 'char-theirs' };
  const monster = { layer: 'tokens', characterId: null };
  const player = { isGm: false, ownedCharacterIds: ['char-mine'] };

  assert.equal(canMarkToken(mine, player), true);
  assert.equal(canMarkToken(theirs, player), false);
  assert.equal(canMarkToken(monster, player), true, 'enemies stay markable by anyone');
  assert.equal(canMarkToken(theirs, { isGm: true }), true);
});

// Storage policies read the first folder of the path to find the campaign, so
// the campaign id has to lead and survive a round trip.
test('map image paths lead with the campaign id and sanitize the file name', () => {
  const path = mapImagePath('c1', 's1', 'Cripta Dei Re!!.PNG', 0);
  assert.match(path, /^c1\/s1\/0-cripta-dei-re-\.png$/);
  assert.equal(mapImagePath(null, 's1', 'a.png'), null);
  assert.equal(mapImagePath('c1', null, 'a.png'), null);
  assert.equal(mapImageFolder('c1', 's1'), 'c1/s1');
  assert.equal(mapImageFolder('c1/../../other', 's1'), null);
  assert.equal(mapImageFolder('c1', ''), null);
});

test('scene names are trimmed with a fallback', () => {
  assert.equal(sanitizeName('   '), 'Scene');
  assert.equal(sanitizeName(null, 'Mappa'), 'Mappa');
  assert.equal(sanitizeName('a'.repeat(200)).length, 80);
});

test('a scene keeps every background, and a scene from before the list reads as a list of one', () => {
  assert.deepEqual(normalizeBackgrounds(['a.webp', ' a.webp ', '', 3, 'b.webp']), ['a.webp', 'b.webp']);
  assert.deepEqual(normalizeBackgrounds(null, 'old.webp'), ['old.webp']);
  assert.deepEqual(normalizeBackgrounds(['a.webp'], 'a.webp'), ['a.webp']);
  const scene = toScene({ id: 's', background_path: 'old.webp', shown_image: 'background' });
  assert.deepEqual(scene.backgrounds, ['old.webp']);
  assert.equal(viewImagePath(scene, sceneView(scene)), 'old.webp');
});

test('a view on a removed background falls back to the published one, then the first', () => {
  const scene = { imagePath: 'map.webp', backgroundPath: 'b', backgrounds: ['a', 'b'] };
  assert.equal(viewBackgroundPath(scene, { shownImage: 'background', backgroundPath: 'a' }), 'a');
  assert.equal(viewBackgroundPath(scene, { shownImage: 'background', backgroundPath: 'gone' }), 'b');
  assert.equal(viewBackgroundPath({ ...scene, backgroundPath: null }, { backgroundPath: null }), 'a');
  assert.equal(viewImagePath(scene, { shownImage: 'map', backgroundPath: 'a' }), 'map.webp');
});

test('switching views writes only the columns that moved', () => {
  const published = { shownImage: 'map', backgroundPath: 'a' };
  assert.deepEqual(viewPatch(published, { shownImage: 'background', backgroundPath: 'a' }), { shownImage: 'background' });
  assert.deepEqual(viewPatch(published, { shownImage: 'background', backgroundPath: 'b' }), {
    shownImage: 'background', backgroundPath: 'b',
  });
  // Back to the battlemap leaves the chosen background for the way back.
  assert.deepEqual(viewPatch({ shownImage: 'background', backgroundPath: 'b' }, { shownImage: 'map', backgroundPath: 'a' }), {
    shownImage: 'map',
  });
  assert.deepEqual(viewPatch(published, published), {});
});

test('removing a background hands the show to its neighbour, and the last one returns to the map', () => {
  const scene = { backgroundPath: 'b', backgrounds: ['a', 'b', 'c'], shownImage: 'background' };
  assert.deepEqual(backgroundRemovalPatch(scene, 'b'), { backgrounds: ['a', 'c'], backgroundPath: 'c', shownImage: 'background' });
  assert.deepEqual(backgroundRemovalPatch({ ...scene, backgroundPath: 'c' }, 'c'), {
    backgrounds: ['a', 'b'], backgroundPath: 'b', shownImage: 'background',
  });
  assert.deepEqual(backgroundRemovalPatch(scene, 'a'), { backgrounds: ['b', 'c'], backgroundPath: 'b', shownImage: 'background' });
  assert.deepEqual(backgroundRemovalPatch({ backgroundPath: 'a', backgrounds: ['a'], shownImage: 'background' }, 'a'), {
    backgrounds: [], backgroundPath: null, shownImage: 'map',
  });
  assert.equal(backgroundRemovalPatch(scene, 'missing'), null);
});

test('backgrounds carry their titles in the list, untitled ones stay bare paths', () => {
  const scene = toScene({
    id: 's',
    background_path: 'b',
    backgrounds: ['a', { path: 'b', title: '  Tavern   by night ' }, { path: 'c', title: '' }, { path: 'b', title: 'dup' }, 7],
  });
  assert.deepEqual(scene.backgrounds, ['a', 'b', 'c']);
  assert.deepEqual(scene.backgroundTitles, { b: 'Tavern by night' });
  assert.deepEqual(backgroundEntries(scene), ['a', { path: 'b', title: 'Tavern by night' }, 'c']);
  assert.deepEqual(normalizeBackgroundEntries(['a', { path: 'b', title: 'Inn' }, 'a']), ['a', { path: 'b', title: 'Inn' }]);
  assert.deepEqual(withBackgroundEntries(scene, ['c', { path: 'a', title: 'Day' }]).backgroundTitles, { a: 'Day' });
});

test('removing a background keeps the titles of the others', () => {
  const scene = {
    backgroundPath: 'a', backgrounds: ['a', 'b'], backgroundTitles: { a: 'Day', b: 'Night' }, shownImage: 'background',
  };
  assert.deepEqual(backgroundRemovalPatch(scene, 'b').backgrounds, [{ path: 'a', title: 'Day' }]);
});

test('a reorder is written only as a new order of the same backgrounds, titles kept', () => {
  const scene = { backgrounds: ['a', 'b', 'c'], backgroundTitles: { c: 'Cellar' } };
  assert.deepEqual(reorderedBackgrounds(scene, ['c', 'a', 'b']), [{ path: 'c', title: 'Cellar' }, 'a', 'b']);
  assert.equal(reorderedBackgrounds(scene, ['a', 'b', 'c']), null);
  assert.equal(reorderedBackgrounds(scene, ['a', 'b']), null);
  assert.equal(reorderedBackgrounds(scene, ['a', 'b', 'd']), null);
});

test('moving a background puts it at the drop position', () => {
  assert.deepEqual(moveBackground(['a', 'b', 'c'], 'a', 2), ['b', 'c', 'a']);
  assert.deepEqual(moveBackground(['a', 'b', 'c'], 'c', 0), ['c', 'a', 'b']);
  const same = ['a', 'b'];
  assert.equal(moveBackground(same, 'a', 0), same);
  assert.equal(moveBackground(same, 'a', -1), same);
  assert.equal(moveBackground(same, 'z', 1), same);
});

test('a new background is offered its file name as a title', () => {
  assert.equal(backgroundTitleFromFile('tavern_night-2.png'), 'tavern night 2');
  assert.equal(backgroundTitleFromFile('room'), 'room');
  assert.equal(backgroundTitleFromFile(undefined), '');
});

test('the search finds backgrounds by every word of their title', () => {
  const paths = ['a', 'b', 'c'];
  const titles = { a: 'Tavern by day', b: 'Tavern by night' };
  assert.deepEqual(backgroundsMatching(paths, titles, 'tavern'), ['a', 'b']);
  assert.deepEqual(backgroundsMatching(paths, titles, 'NIGHT tav'), ['b']);
  assert.deepEqual(backgroundsMatching(paths, titles, 'cellar'), []);
  assert.equal(backgroundsMatching(paths, titles, '  '), paths);
});

test('a piece is secret on the GM layer or when hidden on its own', () => {
  assert.equal(isSecretPiece({ layer: 'gm' }), true);
  assert.equal(isSecretPiece({ layer: 'tokens', hiddenFromPlayers: true }), true);
  assert.equal(isSecretPiece({ layer: 'tokens' }), false);
  assert.equal(isSecretPiece({ layer: 'map', hiddenFromPlayers: false }), false);
  assert.equal(isSecretPiece(null), false);
});
