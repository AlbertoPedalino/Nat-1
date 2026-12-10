// Turning an encounter's combatants into map pieces.
//
// The two tools store data very differently — encounters are local-first blobs,
// scenes are cloud rows — so this is a translation and not a shared model. It
// lives here, pure, because the mapping is where the judgement calls are.

import {
  findMonster, getHP, getMonsterTokenUrls, monsterRefFromTokenUrl,
} from '../../bestiary/monsterUtils.js';
import { makeSourceRef } from './encounterSync.js';
import { isMapObject } from '../map/mapObjects.js';
import { combatantBestiaryRef } from '../../encounter/combat.js';
import { numberOrNull } from '../../numbers.js';
import { SWATCH_COLORS } from '../../ui/swatches.js';

// D&D creature sizes in squares. A Large creature is the first that stops
// fitting in one, and Tiny still gets a whole square: two goblins sharing a
// cell is a rules argument, not a rendering one.
const SIZE_SPANS = { T: 1, S: 1, M: 1, L: 2, H: 3, G: 4 };

// Distinct enough to tell apart at token size, and stable per name so the same
// creature keeps its colour across imports: the shared swatches.

function sizeKey(monster) {
  const value = Array.isArray(monster?.size) ? monster.size[0] : monster?.size;
  return typeof value === 'string' ? value.toUpperCase().slice(0, 1) : '';
}

export function monsterSpan(monster) {
  return SIZE_SPANS[sizeKey(monster)] || 1;
}

export function colorForName(name) {
  const text = String(name || '');
  let hash = 0;
  for (let index = 0; index < text.length; index += 1) {
    hash = (hash * 31 + text.charCodeAt(index)) % 100000;
  }
  return SWATCH_COLORS[hash % SWATCH_COLORS.length];
}

// Combatants already carry a per-name letter (Goblin A, Goblin B) from the
// encounter builder; keeping it is what makes a token recognisable at the table.
export function combatantLabel(combatant) {
  const name = combatant?.name || 'Creature';
  return combatant?.label ? `${name} ${combatant.label}` : name;
}

// Players are already on the map as their own character pieces, and a monster
// must never be movable by them, so only monsters come across and none of them
// gets a character_id.
export function importableCombatants(combat) {
  return (combat?.combatants || []).filter((combatant) => (
    combatant && combatant.type !== 'player' && !combatant.isDead
  ));
}

export function combatantToToken(combatant, { layer = 'tokens', instanceId, fightId } = {}) {
  const span = monsterSpan(combatant?.monsterData);
  // A snapshotted combatant keeps `monsterRef` — the name and source — even
  // when the stat block itself was not re-linked. Art only needs those two, so
  // the picture survives an import made without the bestiary loaded; only the
  // size falls back to one square.
  const [artwork] = getMonsterTokenUrls(combatantBestiaryRef(combatant));
  return {
    layer,
    label: combatantLabel(combatant),
    // The colour is the ring around the art, and the fallback when the bestiary
    // image cannot be fetched.
    color: combatant?.shapeClr || colorForName(combatant?.name),
    // The real bestiary token, not a coloured circle: recognising a creature at
    // a glance is most of what a piece is for.
    image_url: artwork || null,
    w: span,
    h: span,
    // A monster's hit points belong to the piece — its sheet is the stat block,
    // which has no per-creature state. A player's piece leaves these null and
    // reads the character sheet instead.
    hp_current: roundedOrNull(combatant?.hpCurrent),
    hp_max: roundedOrNull(combatant?.hpMax),
    // Where it came from, so a browser with both tabs open can keep the two in
    // step. Null when imported outside that context — the piece still works, it
    // just stops hearing about the fight.
    source_ref: makeSourceRef(instanceId, fightId, combatant?.id),
    conditions: Array.isArray(combatant?.activeConditions) ? combatant.activeConditions : [],
  };
}

function roundedOrNull(value) {
  const n = numberOrNull(value);
  return n == null ? null : Math.round(n);
}

// What a creature picked from the bestiary looks like on the map before it is
// placed (the drag preview): the piece it will be once it has joined the
// scene's fight, its hit points the stat block's average.
export function monsterPreviewToken(monster, { layer = 'tokens' } = {}) {
  const hp = roundedOrNull(getHP(monster?.hp));
  return combatantToToken({
    name: monster?.name || 'Creature', monsterData: monster, hpCurrent: hp, hpMax: hp,
  }, { layer });
}

// The bestiary creature a piece with no fight behind it shows (one placed
// before every creature joined a fight): read off its token art, which names
// the book and the creature, else off its label without the letter.
export function pictureMonsterRef(token) {
  if (!token || token.characterId || token.sourceRef || isMapObject(token)) return null;
  const art = monsterRefFromTokenUrl(token.imageUrl);
  if (art) return art;
  const name = String(token.label || '').trim().replace(/\s+[A-Z]$/, '');
  return name ? { name } : null;
}

// That creature in the bestiary, or null: what may join a fight.
export function pictureMonster(token, monsters) {
  return findMonster(monsters, pictureMonsterRef(token));
}

// Lay the imported pieces out in a block, skipping squares that are taken. A
// creature wider than one cell reserves all of them, or a 2x2 ogre would be
// dropped on top of the goblin next to it.
export function layoutTokens(tokens, occupied = [], { columns = 6, origin = { x: 0, y: 0 } } = {}) {
  const taken = new Set(occupied.map((token) => `${Math.round(token.x)}:${Math.round(token.y)}`));
  const placed = [];
  let cursor = 0;

  for (const token of tokens) {
    let position = null;
    // Bounded so a pathological grid cannot spin here forever.
    for (let attempt = 0; attempt < 400 && !position; attempt += 1) {
      const col = origin.x + (cursor % columns);
      const row = origin.y + Math.floor(cursor / columns);
      cursor += 1;
      const cells = [];
      for (let dy = 0; dy < token.h; dy += 1) {
        for (let dx = 0; dx < token.w; dx += 1) cells.push(`${col + dx}:${row + dy}`);
      }
      if (cells.every((cell) => !taken.has(cell))) {
        cells.forEach((cell) => taken.add(cell));
        position = { x: col, y: row };
      }
    }
    placed.push({ ...token, ...(position || { x: origin.x, y: origin.y }) });
  }

  return placed;
}
