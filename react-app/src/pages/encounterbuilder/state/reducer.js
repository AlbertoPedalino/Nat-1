import {
  addManualCombatant, addMonsterCombatant, removeCombatant, restoreFight,
} from '../../../shared/encounter/combat.js';
import { nextTurn, prevTurn, rerollInitiative, setInitiative } from '../../../shared/encounter/initiative.js';
import {
  addCombatantEffect, applyHpCommand, applySheetVitals, clearCombatantConditions, clearCombatantEffects, removeCombatantEffect, setDeathSave, toggleCombatantCondition,
} from '../../../shared/encounter/combatantVitals.js';
import { addRoll } from '../../../shared/vtt/rolls/rollFeed.js';
import {
  createDefaultFumbleCategory,
  createDefaultFumbleTables,
  normalizeFumbleDice,
  normalizeFumbleTables,
} from '../rolls/fumbles.js';
import {
  createDefaultNegotiation,
  normalizeNegotiation,
  normalizeNegotiationThreshold,
  resolveNegotiation,
} from '../negotiation/negotiation.js';
import {
  hydrateEncounterItems, monsterKey, toEncounterMonster,
} from '../../../shared/bestiary/monsterUtils.js';
import { absorbMonsterVitals } from '../../../shared/encounter/fightVitals.js';
import { dedupeFightsByEncounter, dedupeLibraryById } from '../../../shared/encounter/library.js';
import { clampInt } from '../../../shared/numbers.js';
import { makeId } from '../../../shared/ids.js';
import { monsterFilterDefaults } from '../../../shared/bestiary/filters.js';
import {
  DEFAULT_PARTY, MAX_PARTY_LEVEL, createDefaultPlayers, setPartyCount, updatePlayer, removePlayer, importCampaignPlayers,
} from './partyState.js';
import {
  launchCombat, withCombat, closeCombat, syncCombatantVitals, absorbFightVitals, absorbActiveFightTurn, absorbActiveFightRoster,
} from './combatState.js';
import {
  absorbExternal, assignEncounterQuest, clearComposer, deleteFight, deleteLibraryEncounter, draftLibraryEntry, saveEntryToLibrary,
} from './libraryState.js';

export function createInitialState() {
  return {
    view: 'builder',
    filters: monsterFilterDefaults(),
    quickFilters: monsterFilterDefaults(),
    party: { ...DEFAULT_PARTY },
    players: createDefaultPlayers(),
    encounter: [],
    encounterName: '',
    encounterQuest: null,
    currentEncounterId: null,
    library: [],
    fights: [],
    activeFightId: null,
    combat: null,
    rollLog: [],
    fumbleTables: createDefaultFumbleTables(),
    negotiation: createDefaultNegotiation(),
    selectedStatblock: null,
    campaignNotice: '',
  };
}

export function encounterReducer(state, action) {
  let next = reduceEncounterState(state, action);
  if (next === state) return state;
  for (const [id, vitals] of Object.entries(next.characterVitals || {})) {
    next = syncCombatantVitals(next, id, vitals);
  }
  return next;
}

function reduceEncounterState(state, action) {
  switch (action.type) {
    case 'hydrateStorage':
      return hydrateState(state, action.payload, action.monsters, action.opening !== false);
    case 'setView':
      return { ...state, view: action.view, selectedStatblock: null };
    case 'setFilter':
      return { ...state, filters: { ...state.filters, [action.key]: action.value } };
    case 'toggleSource':
      return toggleSource(state, action.source);
    case 'setQuickFilter':
      return { ...state, quickFilters: { ...state.quickFilters, [action.key]: action.value } };
    case 'addMonster':
      return addMonster(state, action.monster);
    case 'changeMonsterQty':
      return changeMonsterQty(state, action.id, action.delta);
    case 'removeEncounterItem':
      return { ...state, encounter: state.encounter.filter((item) => item.id !== action.id) };
    case 'clearComposer':
      return { ...clearComposer(state), view: 'builder' };
    case 'setEncounterName':
      return { ...state, encounterName: action.value };
    case 'setEncounterQuest':
      return { ...state, encounterQuest: String(action.quest || '') };
    case 'setPartyCount':
      return setPartyCount(state, action.value);
    case 'setPartyLevel':
      return { ...state, party: { ...state.party, level: clampInt(action.value, 1, MAX_PARTY_LEVEL, state.party.level) } };
    case 'updatePlayer':
      return updatePlayer(state, action.index, action.patch);
    case 'removePlayer':
      return removePlayer(state, action.index);
    case 'importCampaignPlayers':
      return importCampaignPlayers(state, action.players);
    case 'saveEncounterToLibrary': {
      // Save to Library and Update in Library: the composer's card (or the one
      // the caller built from it), then an empty composer.
      const entry = action.entry || draftLibraryEntry(state);
      return entry ? saveEntryToLibrary(state, entry) : state;
    }
    case 'assignEncounterQuest':
      return assignEncounterQuest(state, action.id, action.quest);
    case 'deleteLibraryEncounter':
      return deleteLibraryEncounter(state, action.id);
    case 'clearLibrary':
      return { ...state, library: [], fights: [], currentEncounterId: null, activeFightId: null, combat: null };
    case 'loadLibraryEncounter':
      return {
        ...state,
        view: 'builder',
        encounter: hydrateEncounterItems(action.entry?.encounter, action.monsters),
        currentEncounterId: action.entry?.id || null,
        encounterName: action.entry?.name || '',
        encounterQuest: action.entry?.quest || null,
      };
    case 'launchCurrentEncounter': {
      // Launch from the composer: saved (new) or updated (loaded) like Save,
      // then started; the composer is emptied, the card launched.
      const entry = draftLibraryEntry(state);
      if (!entry) return state;
      return launchCombat(saveEntryToLibrary(state, entry), state.encounter, entry, action.initiative);
    }
    case 'launchLibraryEncounter':
      if (!action.entry) return state;
      return launchCombat(state, hydrateEncounterItems(action.entry.encounter, action.monsters), action.entry, action.initiative);
    case 'resumeFight':
      return withCombat(state, restoreFight(action.entry, action.monsters), { view: 'combat' });
    case 'syncExternalFight': {
      if (!state.combat || String(action.entry?.id) !== String(state.activeFightId)) return state;
      let combat = restoreFight(action.entry, action.monsters);
      // Saved fights own monster vitals and encounter effects. A linked player's
      // vitals come from the sheet: replaying a cached fight must never publish
      // its old HP over the character's confirmed state.
      for (const player of state.combat.combatants) {
        if (player.type === 'player' && player.sourceId) {
          combat = applySheetVitals(combat, player.sourceId, player);
        }
      }
      // With a cloud fight, enemy vitals come only from its row: a local
      // cache (another tab, an old map push) must never replay them.
      if (action.preserveMonsterVitals) combat = absorbMonsterVitals(combat, state.combat);
      return withCombat(state, combat);
    }
    case 'closeCombat':
      return closeCombat(state);
    case 'nextTurn':
      return state.combat ? withCombat(state, nextTurn(state.combat)) : state;
    case 'prevTurn':
      return state.combat ? withCombat(state, prevTurn(state.combat)) : state;
    case 'rerollInitiative':
      return state.combat ? withCombat(state, rerollInitiative(state.combat)) : state;
    case 'setInitiative':
      return state.combat ? withCombat(state, setInitiative(state.combat, action.id, action.value)) : state;
    case 'modifyHp':
    case 'setHp':
    case 'setTempHp':
    case 'modifyTempHp':
    case 'setMaxHp':
    case 'modifyMaxHp':
    case 'setMaxHpBonus':
      return state.combat ? withCombat(state, applyHpCommand(state.combat, action.id, action)) : state;
    case 'setDeathSave':
      return state.combat ? withCombat(state, setDeathSave(state.combat, action.id, action.saveType, action.value)) : state;
    case 'toggleCombatantCondition':
      return state.combat ? withCombat(state, toggleCombatantCondition(state.combat, action.id, action.key)) : state;
    case 'clearCombatantConditions':
      return state.combat ? withCombat(state, clearCombatantConditions(state.combat, action.id)) : state;
    case 'addCombatantEffect':
      return state.combat ? withCombat(state, addCombatantEffect(state.combat, action.id, action.payload)) : state;
    case 'removeCombatantEffect':
      return state.combat ? withCombat(state, removeCombatantEffect(state.combat, action.id, action.effectId)) : state;
    case 'clearCombatantEffects':
      return state.combat ? withCombat(state, clearCombatantEffects(state.combat, action.id)) : state;
    case 'syncCombatantVitals':
      return syncCombatantVitals(state, action.sourceId, action.vitals);
    case 'removeCombatant':
      return state.combat ? withCombat(state, removeCombatant(state.combat, action.id)) : state;
    case 'addMonsterCombatant':
      return state.combat ? withCombat(state, addMonsterCombatant(state.combat, action.monster)) : state;
    case 'addManualCombatant':
      return state.combat ? withCombat(state, addManualCombatant(state.combat, action.payload)) : state;
    case 'selectStatblock':
      return { ...state, selectedStatblock: action.payload };
    case 'closeStatblock':
      return { ...state, selectedStatblock: null };
    case 'addRoll':
      return { ...state, rollLog: addRoll(state.rollLog, action.entry, { local: action.local }) };
    case 'clearRollLog':
      return { ...state, rollLog: [] };
    case 'setFumbleDice':
      return updateFumbleCategory(state, action.categoryId, (category) => ({
        ...category,
        dice: normalizeFumbleDice(action.dice),
      }));
    case 'setFumbleEntry':
      return updateFumbleCategory(state, action.categoryId, (category) => ({
        ...category,
        entries: {
          ...category.entries,
          [String(action.result)]: String(action.value ?? ''),
        },
      }));
    case 'resetFumbleCategory':
      return {
        ...state,
        fumbleTables: {
          ...state.fumbleTables,
          [action.categoryId]: createDefaultFumbleCategory(action.categoryId),
        },
      };
    case 'setNegotiationAttitude':
      return {
        ...state,
        negotiation: createDefaultNegotiation(action.attitude, state.negotiation?.threshold),
      };
    case 'setNegotiationThreshold':
      return {
        ...state,
        negotiation: {
          ...state.negotiation,
          threshold: normalizeNegotiationThreshold(action.value),
        },
      };
    case 'resolveNegotiation':
      return {
        ...state,
        negotiation: resolveNegotiation(state.negotiation, action.outcome),
      };
    case 'resetNegotiation':
      return {
        ...state,
        negotiation: createDefaultNegotiation(
          state.negotiation?.attitude,
          state.negotiation?.threshold,
        ),
      };
    case 'deleteFight':
      return deleteFight(state, action.id);
    case 'absorbExternal':
      return absorbExternal(state, action);
    case 'absorbFightVitals':
      return absorbFightVitals(state, action.fightId, action.fight);
    case 'absorbFightTurn':
      return absorbActiveFightTurn(state, action.fightId, action.fight);
    case 'absorbFightRoster':
      return absorbActiveFightRoster(state, action.fightId, action.fight, action.monsters);
    default:
      return state;
  }
}

// Reading the stored instance. On `opening` the page opens on the builder,
// never inside a fight (a fight is resumed or launched from its library card:
// closing the page closed it), with an empty composer unless it holds work not
// saved yet (an encounter already in the library is loaded again from its
// card). Reloading a cloud revision mid-session keeps the fight and the
// composer as they were.
function hydrateState(state, payload, monsters, opening) {
  const partyData = payload?.partyData;
  const draftData = payload?.draftData;
  const fightsData = payload?.fightsData || { activeFightId: null, items: [] };
  const library = dedupeLibraryById(Array.isArray(payload?.library) ? payload.library : state.library);
  const activeFight = !opening && fightsData.activeFightId
    ? fightsData.items.find((fight) => fight.id === fightsData.activeFightId)
    : null;
  const draftSaved = library.some((entry) => entry.id === draftData?.currentEncounterId);
  const composer = draftData && (!opening || !draftSaved) ? {
    encounter: draftData.encounter || state.encounter,
    encounterName: draftData.encounterName || '',
    encounterQuest: draftData.encounterQuest || null,
    currentEncounterId: opening ? null : draftData.currentEncounterId || null,
  } : {};
  return clearComposer({
    ...state,
    party: partyData?.party || state.party,
    players: Array.isArray(partyData?.players) && partyData.players.length ? partyData.players : state.players,
    library,
    // Storage may already hold the duplicates written before they were merged
    // on the way in, so they are collapsed here too rather than being read back
    // for the rest of the instance's life.
    fights: dedupeFightsByEncounter(fightsData.items, fightsData.activeFightId),
    activeFightId: activeFight ? activeFight.id : null,
    combat: activeFight ? restoreFight(activeFight, monsters) : null,
    view: activeFight ? 'combat' : 'builder',
    fumbleTables: normalizeFumbleTables(payload?.fumbleTables),
    negotiation: normalizeNegotiation(payload?.negotiation),
  }, composer);
}

function updateFumbleCategory(state, categoryId, updater) {
  const current = state.fumbleTables?.[categoryId];
  if (!current) return state;
  return {
    ...state,
    fumbleTables: {
      ...state.fumbleTables,
      [categoryId]: updater(current),
    },
  };
}

function toggleSource(state, source) {
  const set = new Set(state.filters.sources);
  if (set.has(source)) set.delete(source);
  else set.add(source);
  return { ...state, filters: { ...state.filters, sources: [...set] } };
}

function addMonster(state, monster) {
  if (!monster) return state;
  const key = monsterKey(monster);
  const existing = state.encounter.find((item) => monsterKey(item.monsterData || item) === key);
  if (existing) {
    return {
      ...state,
      encounter: state.encounter.map((item) => (
        item.id === existing.id ? { ...item, qty: clampInt(item.qty + 1, 1, 99, 1) } : item
      )),
    };
  }
  return {
    ...state,
    encounter: [...state.encounter, toEncounterMonster(monster, makeId('enc'))],
  };
}

function changeMonsterQty(state, id, delta) {
  const encounter = state.encounter
    .map((item) => (item.id === id ? { ...item, qty: item.qty + delta } : item))
    .filter((item) => item.qty > 0);
  return { ...state, encounter };
}

