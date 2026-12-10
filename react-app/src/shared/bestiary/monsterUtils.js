import { GAME_IMAGE_BASE } from '../content/gameData.js';
import { crKey, crXP } from './challengeRating.js';
import { clampInt, numberOr, positiveOr } from '../numbers.js';
import { makeId } from '../ids.js';
import { customCreature, customCreatureKey, isCustomCreature } from './customCreature.js';
import { sizeName } from '../content/rulesVocabulary.js';
import { asArray } from '../lists.js';
import { stripMarkup } from '../content/markupText.js';

export function getType(type) {
  if (!type) return '';
  if (typeof type === 'string') return type;
  if (Array.isArray(type)) return type.map(getType).filter(Boolean).join(' or ');
  if (typeof type === 'object') {
    if (type.type) return getType(type.type);
    if (type.choose) return getType(type.choose);
    if (type.from) return getType(type.from);
    return '';
  }
  return '';
}

// The type a stat block prints: none when the data hides it (Bear Form's
// `special` type).
export function displayType(type) {
  return type && typeof type === 'object' && type.typeHidden ? '' : getType(type);
}

export function getTypeTags(type) {
  if (!type || typeof type !== 'object' || !Array.isArray(type.tags)) return '';
  const tags = type.tags
    .map((tag) => {
      if (typeof tag === 'string') return tag;
      if (!tag || typeof tag !== 'object') return '';
      if (tag.prefixHidden) return tag.tag || '';
      return [tag.prefix, tag.tag].filter(Boolean).join(' ');
    })
    .filter(Boolean);
  return tags.length ? ` (${tags.join(', ')})` : '';
}

// The first entry of a 5etools record's `ac`: its number (null when only a
// special rule is given), what it comes from (markup reduced to words) and the
// special rule's text. Monsters, beasts and summons all read their AC here.
export function armorClassEntry(ac) {
  const first = Array.isArray(ac) ? ac[0] : ac;
  if (first == null) return { value: null, from: '', special: '' };
  if (typeof first === 'number') return { value: first, from: '', special: '' };
  return {
    value: positiveOr(first.ac, null),
    from: asArray(first.from).map((item) => stripMarkup(item)).join(', '),
    special: String(first.special || '').trim(),
  };
}

export function getAC(ac) {
  return armorClassEntry(ac).value ?? 10;
}

export function getACDesc(ac) {
  const { from } = armorClassEntry(ac);
  return from ? ` (${from})` : '';
}

// A creature's speeds in feet ({ walk, fly, swim, climb, burrow }, hover
// flagged) from a 5etools `speed`: a number of feet, or modes given as feet
// or { number, condition }.
export function creatureSpeeds(speed) {
  if (typeof speed === 'number') return { walk: speed };
  if (!speed || typeof speed !== 'object') return {};
  const out = {};
  ['walk', 'fly', 'swim', 'climb', 'burrow'].forEach((mode) => {
    const raw = speed[mode];
    if (raw == null) return;
    const feet = typeof raw === 'object' ? Number(raw.number) : Number(raw);
    if (Number.isFinite(feet)) out[mode] = feet;
  });
  if (speed.canHover || String(speed.fly?.condition || '').includes('hover')) out.hover = true;
  return out;
}

export function getHP(hp) {
  if (!hp) return 1;
  if (typeof hp === 'number') return hp;
  return hp.average || 1;
}

export function getSizeLabel(monster) {
  return sizeName(monster?.size);
}

export function formatAlignment(alignment) {
  if (!alignment) return '';
  if (Array.isArray(alignment)) return alignment.join(' ');
  return String(alignment);
}

// A speed is a number of feet or {number, condition} ("fly 60 ft. (hover)");
// `canHover` and `choose` are flags, not speeds.
export function formatSpeed(speed) {
  if (!speed) return '—';
  return Object.entries(speed)
    .filter(([key, value]) => value && key !== 'canHover' && key !== 'choose')
    .map(([key, value]) => {
      const feet = typeof value === 'object' ? value.number : value;
      if (feet == null || typeof feet === 'object') return '';
      const condition = typeof value === 'object' && value.condition ? ` ${value.condition.replace(/[[\]]/g, '')}` : '';
      return `${key === 'walk' ? '' : `${key} `}${feet} ft.${condition}`;
    })
    .filter(Boolean)
    .join(', ') || '—';
}

export function formatDamageList(value, key) {
  if (!value) return '';
  if (!Array.isArray(value)) return String(value);
  return value
    .map((item) => {
      if (typeof item === 'string') return item;
      if (Array.isArray(item?.[key])) return item[key].join(', ');
      return '';
    })
    .filter(Boolean)
    .join(', ');
}

export function monsterKey(monster) {
  if (isCustomCreature(monster)) return customCreatureKey(monster);
  return `${monster?.name || ''}__${monster?.source || ''}`;
}

// The bestiary record a stored reference { name, source } points at. A saved
// encounter may omit the source (any book matches); a fight's monsterRef
// always names it (`strictSource`).
export function findMonster(monsters, ref, { strictSource = false } = {}) {
  if (!ref?.name || !Array.isArray(monsters)) return null;
  return monsters.find((monster) => monster.name === ref.name
    && ((!strictSource && !ref.source) || monster.source === ref.source)) || null;
}

// A bestiary creature's token art, or null: without its book there is no
// address, and a creature typed in by hand has none. Wherever art is missing
// (none, or it fails to load) the creature is shown by its initials — never
// another creature's picture.
export function monsterTokenUrl(monster) {
  if (isCustomCreature(monster) || !monster?.name || !monster?.source) return null;
  const encodedName = encodeURIComponent(String(monster.name).replace(/[’]/g, "'"));
  return `${GAME_IMAGE_BASE}bestiary/tokens/${monster.source}/${encodedName}.webp`;
}

// The creature a token art address above names ({ name, source }), or null:
// the way back from monsterTokenUrl, for a piece that kept only its art.
const TOKEN_ART = /\/bestiary\/tokens\/([^/]+)\/([^/?#]+)\.webp(?:[?#].*)?$/i;

export function monsterRefFromTokenUrl(url) {
  const art = String(url || '').match(TOKEN_ART);
  if (!art) return null;
  try {
    return { name: decodeURIComponent(art[2]), source: decodeURIComponent(art[1]) };
  } catch (_) {
    return null;
  }
}

// An encounter's list of creatures with `delta` more of `monster` (fewer when
// negative): its line goes up (to 99) or down, and goes at 0; a creature it
// lacks gets a line of its own when added, and nothing when taken away (the
// same list back). Every count of an encounter changes here: the builder's
// composer (+ / −), its reinforcements and fights, dungeon rooms and the
// creatures placed on the battle map.
export function changeEncounterMonsterCount(items, monster, delta = 1) {
  const list = Array.isArray(items) ? items : [];
  const n = clampInt(delta, -99, 99, 0);
  if (!monster || !n) return list;
  const key = monsterKey(monster);
  const existing = list.find((item) => monsterKey(item.monsterData || item) === key);
  if (existing) {
    return list
      .map((item) => (item === existing ? { ...item, qty: clampInt(item.qty + n, 0, 99, 0) } : item))
      .filter((item) => item.qty > 0);
  }
  return n > 0 ? [...list, { ...toEncounterMonster(monster, makeId('enc')), qty: n }] : list;
}

// A creature typed in by hand has no challenge rating: it adds no XP.
export function toEncounterMonster(monster, id) {
  const custom = isCustomCreature(monster);
  const cr = custom ? '' : crKey(monster?.cr);
  return {
    id,
    name: monster?.name || 'Monster',
    source: monster?.source || '',
    cr,
    xp: custom ? 0 : crXP(cr),
    qty: 1,
    monsterData: monster || null,
  };
}

// A line as saved: a bestiary creature by name and source, a typed-in one with
// its numbers (it is in no bestiary to look up again).
export function serializeEncounterItem(item) {
  const custom = item.monsterData?.custom || item.custom;
  return {
    name: item.name,
    source: item.source || item.monsterData?.source || '',
    cr: item.cr,
    xp: item.xp,
    qty: item.qty,
    ...(custom ? { custom } : {}),
  };
}

export function hydrateEncounterItems(items, monsters) {
  const db = Array.isArray(monsters) ? monsters : [];
  return (Array.isArray(items) ? items : []).map((item, index) => {
    const monsterData = item.custom ? customCreature({ name: item.name, ...item.custom }) : findMonster(db, item);
    const cr = item.custom ? '' : item.cr || crKey(monsterData?.cr);
    return {
      id: item.id || `enc-${index}-${item.name || 'monster'}`,
      name: item.name || monsterData?.name || 'Monster',
      source: item.source || monsterData?.source || '',
      cr,
      xp: numberOr(item.xp, crXP(cr)),
      qty: clampInt(item.qty, 1, 99, 1),
      monsterData,
    };
  });
}
