// Rolls shared with the table.
//
// Deliberately without persistence: a roll is something that was said out loud,
// not a record. It travels on the broadcast channel like the laser, is kept in
// memory while the page is open, and is gone on reload — nothing to clean up
// later and no history anybody has to prune.
//
// The payload is the sheet's own toast entry, so a roll reads on the map exactly
// as it read to the player who made it.

import { DICE_LIMITS } from '../../character/dice/dice.js';
import { normalizeRollIdentity } from '../../character/dice/rollLogPresentation.js';
import { makeId } from '../../ids.js';
import { rosterEntry } from '../../campaign/roster.js';
import { numberOrNull } from '../../numbers.js';
import { sharedDice, viewerDiceChoice } from '../../ui/diceSets.js';
import { sharedStyle, viewerStyleId } from '../../ui/shapes.js';

export const ROLL_TTL_MS = 8000;
export const MAX_FEED = 50;
export const MAX_ROLL_ID_LENGTH = 120;

const MAX_CHARACTER_ID_LENGTH = 120;
const MAX_ROLL_TOTAL_ABS = 1000000;
const VALID_MODES = new Set(['advantage', 'disadvantage']);

function boundedText(value, maxLength) {
  if (value === null || value === undefined) return '';
  return String(value).trim().slice(0, maxLength);
}

// A roll total, or null when there is none or it is out of range.
function rollTotal(value, maxAbs = MAX_ROLL_TOTAL_ABS) {
  const n = numberOrNull(value);
  return n != null && Math.abs(n) <= maxAbs ? n : null;
}

function normalizeSharedDie(die) {
  if (!die || typeof die !== 'object') return null;
  const faces = Number(die.faces);
  const value = Number(die.v);
  if (!Number.isSafeInteger(faces)
      || faces < DICE_LIMITS.minFaces
      || faces > DICE_LIMITS.maxFaces
      || !Number.isSafeInteger(value)
      || value < 1
      || value > faces) return null;

  const normalized = { v: value, faces };
  if (typeof die.kept === 'boolean') normalized.kept = die.kept;
  // A die taken off the total (rollNotation.js) is never a natural.
  if (die.sign === -1) normalized.sign = -1;
  return normalized;
}

function normalizeTimestamp(value) {
  const now = Date.now();
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) return now;
  // A remote clock may be slightly ahead, but a forged far-future timestamp
  // must not keep dice and bubbles alive forever.
  return Math.min(parsed, now + ROLL_TTL_MS);
}

// A dice roll as it goes out on the table's channel: the toast fields (label,
// detail, total, dice), who rolled it and for which piece, how the roller is
// drawn (`identity`: colour, shape, label — see normalizeRollIdentity), and
// who may see it, the dice the roller rolls with (`dice`: their style and
// colours, diceSets.js), so the table sees their dice, and the style the
// roller draws in (`style`, shapes.js), so the table sees their bubble. Every screen that rolls makes its entries
// here: the sheet, the map (custom and creature rolls) and the encounter
// builder.
export function makeRollEntry(toast, {
  idPrefix = 'roll', actorName = 'GM', characterId = null, sourceRef = null, identity = {}, note = '', visibility = 'gm',
} = {}) {
  return {
    ...toast,
    id: makeId(idPrefix),
    timestamp: Date.now(),
    actorName,
    characterId: characterId || null,
    sourceRef: sourceRef || null,
    ...normalizeRollIdentity(identity),
    note: note || '',
    visibility: visibility === 'public' ? 'public' : 'gm',
    thrown: Boolean(toast?.rolls?.length),
    dice: viewerDiceChoice(),
    style: viewerStyleId(),
  };
}

// A roll from the feed (normalizeRoll) back in a dice toast's shape, for the
// toast and the bubble over a piece.
export function rollToast(roll) {
  return {
    ...roll,
    timestamp: roll.at,
    meta: {
      ...(roll.mode ? { mode: roll.mode } : {}),
      ...(roll.bonus != null ? { bonus: roll.bonus } : {}),
      ...(roll.kind ? { kind: roll.kind } : {}),
    },
  };
}

export function normalizeRoll(entry) {
  if (!entry) return null;
  const label = boundedText(entry.label, 60);
  const detail = boundedText(entry.detail, 120);
  if (!label && !detail) return null;
  const characterId = boundedText(entry.characterId, MAX_CHARACTER_ID_LENGTH) || null;
  const actorName = boundedText(entry.actorName, 40);
  const suppliedId = boundedText(entry.id, MAX_ROLL_ID_LENGTH);
  const suppliedRolls = Array.isArray(entry.rolls) ? entry.rolls : [];
  // Reject an oversized shared pool before mapping it. Besides protecting the
  // renderer, keeping it whole-or-nothing avoids displaying a truncated set of
  // dice next to the producer's untruncated total.
  const rolls = suppliedRolls.length <= DICE_LIMITS.maxDice
    ? suppliedRolls.map(normalizeSharedDie).filter(Boolean)
    : [];
  const requestedMode = entry.meta?.mode ?? entry.mode;
  const requestedBonus = entry.meta?.bonus ?? entry.bonus;
  const at = normalizeTimestamp(entry.timestamp ?? entry.at);
  return {
    // Its own id: two identical rolls a second apart are two events, and the
    // feed has to show both.
    id: suppliedId || makeId('roll'),
    characterId,
    sourceRef: boundedText(entry.sourceRef, 360) || null,
    actorName,
    ...normalizeRollIdentity(entry),
    visibility: entry.visibility === 'gm' ? 'gm' : 'public',
    note: boundedText(entry.note, 240),
    label,
    detail,
    total: rollTotal(entry.total),
    rolls,
    // 'advantage' | 'disadvantage' | undefined, as the sheet records it.
    mode: VALID_MODES.has(requestedMode) ? requestedMode : null,
    // Carried so the bubble can lay the roll out exactly as the sheet's toast
    // did — dice, then the flat modifier, then the total.
    bonus: rollTotal(requestedBonus, DICE_LIMITS.modifierAbs),
    // What was rolled (a save, a skill, an attack, damage…: buildD20Meta's
    // `kind`), so the toast, the bubble and the log wear its colour on every
    // screen it reaches. An unknown kind is simply shown neutral.
    kind: boundedText(entry.meta?.kind ?? entry.kind, 24) || null,
    // Requests physical playback on an open map. Both the map roller and a
    // synced sheet roll set it; notices without dice never do.
    thrown: Boolean(entry.thrown && rolls.length),
    // The roller's dice; none (an older client's roll) is drawn in the
    // viewer's own.
    dice: sharedDice(entry.dice),
    // The roller's style, its bubble drawn in it; none is the viewer's own.
    style: sharedStyle(entry.style),
    at,
  };
}

// Newest first, capped. The cap is what keeps a long session from growing the
// list without bound while nobody is looking at it.
export function addRoll(feed, entry, { local = false } = {}) {
  const roll = normalizeRoll(entry);
  if (!roll) return feed || [];
  const existing = (feed || []).find((item) => item.id === roll.id);
  if (existing) {
    return local && !existing.localOrigin
      ? feed.map((item) => item.id === roll.id ? { ...item, localOrigin: true } : item)
      : feed;
  }
  // Local is render-only metadata. It is deliberately supplied by the
  // receiving screen rather than accepted from the broadcast payload, so the
  // screen that made the roll can hide only its own speech bubble while still
  // keeping the roll in its log and physical-dice queue.
  return [{ ...roll, localOrigin: Boolean(local) }, ...(feed || [])].slice(0, MAX_FEED);
}

// Who a roll made from the map itself belongs to.
//
// A roll from a character sheet already knows whose it is. One made from the
// map's own roller does not, so it is attributed to the piece the roller has on
// this scene — which is also what gives it a bubble to appear over. The GM rolls
// as the GM: no piece, so the roll lands in the log alone.
export function rollAuthor({ isGm, ownedCharacterIds = [], tokens = [], roster = [] } = {}) {
  if (isGm) return { characterId: null, actorName: 'GM' };

  const owned = new Set(ownedCharacterIds);
  const piece = (tokens || []).find((token) => token.characterId && owned.has(token.characterId));
  const characterId = piece?.characterId || ownedCharacterIds[0] || null;
  const entry = rosterEntry(roster, characterId);

  return { characterId, actorName: entry?.name || 'Player', actorColor: entry?.color || null };
}

// The freshest roll from each person, and only while it is fresh. Older ones
// are history, and history lives in the log rather than on the board.
//
// One per roller, because a flurry of rolls would otherwise stack bubbles on
// top of each other over a single piece and bury the board in dice.
//
// A private roll (visibility 'gm': the GM's own while their switch is off) is
// left out unless `includePrivate` — the GM's own screen, which still sees the
// dice it threw. Whatever the table sees (a player's screen, the projector, the
// GM's player preview) drops them again: isPrivateRoll.
export function isPrivateRoll(roll) {
  return roll?.visibility === 'gm';
}

function latestPerRoller(feed, { now = Date.now(), ttl = ROLL_TTL_MS, includePrivate = false }, keyOf) {
  const seen = new Set();
  const current = [];
  for (const roll of feed || []) {
    if ((!includePrivate && isPrivateRoll(roll)) || now - roll.at > ttl) continue;
    const key = keyOf(roll);
    if (key === null || seen.has(key)) continue;
    seen.add(key);
    current.push(roll);
  }
  return current;
}

// When the next roll on screen runs out, so whoever shows bubbles and dice
// re-reads them exactly then and not on a clock. A one-second tick did the
// same job by re-rendering the whole map every second for as long as the log
// held a roll — which, the log being the feed, was forever — and that render
// landed in the middle of throws as a stutter. Null when nothing is live.
export function nextRollExpiry(feed, { now = Date.now(), ttl = ROLL_TTL_MS } = {}) {
  let next = null;
  for (const roll of feed || []) {
    const expires = roll.at + ttl;
    if (expires > now && (next === null || expires < next)) next = expires;
  }
  return next;
}

function pieceKey(roll) {
  if (roll.characterId) return `character:${roll.characterId}`;
  return roll.sourceRef ? `encounter:${roll.sourceRef}` : null;
}

// A bubble belongs over a character or a linked encounter combatant.
export function currentBubbles(feed, options = {}) {
  return latestPerRoller(
    feed,
    options,
    (roll) => (!roll.localOrigin ? pieceKey(roll) : null),
  );
}

// Dice land on the table when the producer requested physical playback. A
// character sheet publishes its chosen faces and the tray replays the movement
// while keeping those values on the faces that naturally land.
//
// Whoever threw them, including the GM, who has no piece for a bubble.
export function currentThrows(feed, options = {}) {
  return latestPerRoller(
    feed,
    options,
    (roll) => (roll.thrown && roll.rolls?.length ? pieceKey(roll) || `actor:${roll.actorName}` : null),
  );
}
