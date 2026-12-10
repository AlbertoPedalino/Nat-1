// Initiative on the battle map (06_battle_map.sql; its rules in routines/01_fights.sql).
//
// The turn is the fight's: `currentTurn` and `round` inside its
// encounter_fights row. A scene shows one fight (`map_scene_turns`), and the
// database projects it onto the pieces as `turn_order` / `turn_active`, which
// players read through the token RLS they already have. So a player's (and
// the projector's) turn order is built from the pieces they can see, and a
// creature they cannot see is simply not in it. The GM reads the fight itself
// and sees every combatant, placed or not.
//
// Everything here is pure: the callers own the reads and the writes.

import { combatantLabel, combatantToToken } from './encounterImport.js';
import { characterPlacement, previewToken } from './placement.js';
import { rosterEntry } from '../../campaign/roster.js';
import { fightRowFor, parseSourceRef, sameFight } from './encounterSync.js';
import { DEAD_CONDITION_KEY, normalizeConditions } from '../../character/combat/conditions.js';
import { isSecretPiece } from '../scene/scene.js';

function wholeNumber(value, fallback) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.floor(number) : fallback;
}

export function toSceneTurns(row) {
  if (!row?.scene_id) return null;
  return {
    sceneId: row.scene_id,
    instanceId: row.instance_id || null,
    fightId: row.fight_id || null,
    round: row.round == null ? null : wholeNumber(row.round, null),
  };
}

// Whether a scene is showing a fight at all.
export function showsFight(turns) {
  return Boolean(turns?.instanceId && turns?.fightId);
}

// What commit_fight_turn compares before it moves anything.
export function turnBase(fight) {
  return {
    currentTurn: Math.max(0, wholeNumber(fight?.currentTurn, 0)),
    round: Math.max(1, wholeNumber(fight?.round, 1)),
    turnRevision: Math.max(0, wholeNumber(fight?.turnRevision, 0)),
  };
}

// Whether a piece has a place in the turn order of the fight its scene shows
// (the database's projection, `turn_order`): it is in that fight.
export function inTurnOrder(token) {
  const order = Number(token?.turnOrder);
  return Number.isInteger(order) && order >= 1;
}

// The order as one viewer's pieces carry it. One entry per slot: a creature
// with two pieces is still one turn.
export function turnEntriesFromTokens(tokens) {
  const bySlot = new Map();
  for (const token of tokens || []) {
    if (!inTurnOrder(token)) continue;
    const order = Number(token.turnOrder);
    if (bySlot.has(order)) continue;
    bySlot.set(order, {
      key: `slot:${order}`,
      order,
      player: Boolean(token.characterId),
      active: Boolean(token.turnActive),
      name: token.secretLabel || token.label || '',
      color: token.color || null,
      imageUrl: token.imageUrl || null,
      className: token.className || null,
      characterId: token.characterId || null,
      dead: isTokenDead(token),
      tokenId: token.id,
      onBoard: true,
      hiddenFromPlayers: isSecretPiece(token),
    });
  }
  return [...bySlot.values()].sort((a, b) => a.order - b.order);
}

function isTokenDead(token) {
  return normalizeConditions(token?.conditions).includes(DEAD_CONDITION_KEY);
}

function tokenForCombatant(tokens, combatant, fight) {
  if (combatant?.type === 'player') {
    if (!combatant.sourceId) return null;
    return tokens.find((token) => token.characterId === String(combatant.sourceId)) || null;
  }
  return tokens.find((token) => {
    const ref = parseSourceRef(token.sourceRef);
    return sameFight(ref, fight) && ref.combatantId === String(combatant?.id);
  }) || null;
}

// How a combatant with no piece on the board shows: as the piece it will be
// once placed, the one dragged from the strip — a creature's
// (combatantToToken), a party member's from their roster entry
// (characterPlacement: portrait, colour, class), else from what the fight
// keeps of them.
function offBoardLook(combatant, { roster, portraits }) {
  if (combatant?.type !== 'player') return previewToken(combatantToToken(combatant));
  const member = rosterEntry(roster, combatant.sourceId) || {
    characterId: combatant.sourceId, name: combatant.name, color: combatant.color, portraitPath: combatant.portraitPath,
  };
  return characterPlacement(member, portraits).token;
}

// The GM's order: every combatant of the shown fight, with the piece that
// stands for it when there is one, else the look of the piece it will be.
// `hiddenFromPlayers` marks the turns the table does not see; `onBoard:
// false` the ones with no piece at all. `roster` and `portraits`: the
// campaign's characters and their faces.
export function turnEntriesFromFight(fightRow, tokens, turns, { roster = [], portraits = {} } = {}) {
  const fight = fightRow?.fight;
  const combatants = Array.isArray(fight?.combatants) ? fight.combatants : [];
  if (!combatants.length || !showsFight(turns)) return [];
  const { currentTurn } = turnBase(fight);
  const list = tokens || [];
  return combatants.map((combatant, index) => {
    const token = tokenForCombatant(list, combatant, turns);
    const look = token || offBoardLook(combatant, { roster, portraits });
    return {
      key: `combatant:${combatant?.id ?? index}`,
      combatantId: combatant?.id ?? null,
      player: combatant?.type === 'player',
      order: index + 1,
      active: index === currentTurn,
      name: token?.secretLabel || token?.label || combatantLabel(combatant),
      color: look.color || null,
      imageUrl: look.imageUrl || null,
      className: look.className || null,
      // A character's state is their sheet's, which their piece carries; the
      // fight keeps only a copy, refreshed while a builder tab runs.
      dead: combatant?.type === 'player' && token
        ? isTokenDead(token)
        : Boolean(combatant?.isDead),
      tokenId: token?.id || null,
      // A party member's sheet, for a piece dragged from the strip.
      characterId: combatant?.type === 'player' && combatant.sourceId ? String(combatant.sourceId) : null,
      onBoard: Boolean(token),
      hiddenFromPlayers: !token || isSecretPiece(token),
    };
  });
}

// Whether a creature of this fight stands on the board: a piece imported from
// it. A party member's piece is no fight of its own.
export function fightOnBoard(tokens, fight) {
  return (tokens || []).some((token) => sameFight(parseSourceRef(token?.sourceRef), fight));
}

// Whether an order is worth showing: a creature of the fight stands on the
// board (user decision 2026-12-10). The party alone is no fight — once its
// creatures are gone from the map, so is the strip (and the scene's fight:
// sceneJoinTarget).
export function showsTurnOrder(entries) {
  return (entries || []).some((entry) => !entry.player && entry.onBoard);
}

// The fights a GM can show on this scene: those its imported pieces came from,
// and only while the fight still exists. A deleted fight takes its pieces
// with it (routines/01_fights.sql), but not in the same instant
// everywhere: until their deletes arrive, they must not offer it as a
// nameless "Fight".
// `fights` maps fight id -> its row (name, fight), as loaded.
export function sceneFightChoices(tokens, fights = {}) {
  const choices = new Map();
  for (const token of tokens || []) {
    const ref = parseSourceRef(token?.sourceRef);
    if (!ref) continue;
    const key = `${ref.instanceId}:${ref.fightId}`;
    if (choices.has(key)) continue;
    // No row: deleted (or not loaded yet), or another instance's.
    const row = fightRowFor(fights, ref);
    if (!row) continue;
    choices.set(key, {
      key,
      instanceId: ref.instanceId,
      fightId: ref.fightId,
      name: row.name || 'Fight',
      updatedAt: Date.parse(row.updated_at) || 0,
    });
  }
  return [...choices.values()].sort((a, b) => b.updatedAt - a.updatedAt);
}

// The fight a creature placed on this scene joins (user decision 2026-12-10:
// the map's own, never one picked beforehand): the one the scene shows, else
// the most recent of its pieces' fights, else none — a new one is made. Only
// a fight with a creature on the board counts, as for the strip: a fight
// whose pieces were all taken off is over for the map, even while the scene
// still names it.
export function sceneJoinTarget(turns, tokens, fights = {}) {
  if (showsFight(turns) && fightOnBoard(tokens, turns)) return { instanceId: turns.instanceId, fightId: turns.fightId };
  const [latest] = sceneFightChoices(tokens, fights);
  return latest ? { instanceId: latest.instanceId, fightId: latest.fightId } : null;
}
