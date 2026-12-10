import { useCallback } from 'react';
import {
  FIGHT_UNAVAILABLE,
  getInstanceFight,
  joinFightCombatants,
} from '../../../shared/cloud/api/encounterFights.js';
import { saveFightOnline } from './fightOnline.js';
import { joinMonstersToFight, restoreFight } from '../../../shared/encounter/combat.js';
import { combatantWithPieceVitals } from '../../../shared/encounter/combatantVitals.js';
import { sceneJoinTarget } from '../../../shared/vtt/tokens/initiative.js';
import { fightRowRef, sameFight } from '../../../shared/vtt/tokens/encounterSync.js';
import { combatantLabel, importableCombatants } from '../../../shared/vtt/tokens/encounterImport.js';
import { builderQuestNames, fightRowCardWithMonsters, sendEncounterToBuilder } from '../../encounterbuilder/sync/handoff.js';

// Every creature on the map is a combatant of a fight (user decision
// 2026-12-10): that is what gives its piece a stat block on click, hit points
// kept with the fight, a place in the initiative and a line in the Encounter
// Builder. This is the one way a creature joins: placed from Pieces, or a piece
// placed before this rule added to the encounter from its menu.
//
// It joins the scene's fight (sceneJoinTarget), and the encounter's card in
// the builder lists it with the others (fightRowCardWithMonsters). A scene with none
// starts one — named and filed under a quest by the GM first (`newEncounter`,
// asked for when `needsNewEncounter()`) — in the campaign's Encounter
// Builder, which is made and linked if the campaign has none yet; the scene
// then shows it as soon as a piece of it is placed (guard_token_turn,
// routines/01_fights.sql).

// A join races only another join or a builder save of the same fight, so a
// couple of fresh reads settle it.
const JOIN_ATTEMPTS = 3;

export function useSceneEncounter({
  scene, encounterBuilder, sceneTurns, gmVitals, tokens, monsters, roster, notify,
}) {
  // The creatures added to a fight that already exists, or null when it is gone.
  const joinStanding = useCallback(async (target, monster, count, piece) => {
    let row = await getInstanceFight(target.fightId);
    for (let attempt = 0; attempt < JOIN_ATTEMPTS; attempt += 1) {
      if (!sameFight(fightRowRef(row), target)) return null;
      const plan = joinMonstersToFight(row, monster, count, monsters);
      const joined = new Set(plan.joinedIds);
      const combatants = plan.combatants.map((combatant) => (
        joined.has(String(combatant.id)) ? combatantWithPieceVitals(combatant, piece) : combatant
      ));
      const encounter = fightRowCardWithMonsters(row, monster, count, monsters);
      let answer;
      try {
        answer = await joinFightCombatants(row.id, { baseIds: plan.baseIds, combatants, encounter });
      } catch (cause) {
        // The fight was just read, so this is the database lacking the join.
        if (cause?.code === FIGHT_UNAVAILABLE) {
          throw new Error(`Could not add to "${row.name || 'the fight'}": the database needs supabase/routines/01_fights.sql.`);
        }
        throw cause;
      }
      if (answer.row) gmVitals.acceptFight(answer.row);
      if (answer.applied) {
        return {
          instanceId: target.instanceId,
          fightId: target.fightId,
          name: answer.row?.name || row.name || 'Fight',
          combatants: restoreFight(answer.row, monsters).combatants
            .filter((combatant) => joined.has(String(combatant.id))),
        };
      }
      // Changed meanwhile: try again on what it is now.
      row = answer.row;
    }
    throw new Error('The fight kept changing while the creature joined it. Try again.');
  }, [gmVitals, monsters]);

  // A fight of its own, in the campaign's Encounter Builder: named and filed
  // as the GM asked (`newEncounter`), else after the map.
  const startFight = useCallback(async (monster, count, piece, newEncounter) => {
    const builder = await encounterBuilder.ensure();
    const link = sendEncounterToBuilder(builder.id, {
      name: String(newEncounter?.name || '').trim() || scene.name || 'Map',
      quest: newEncounter?.quest || null,
      groups: [{ monster, count }],
      monsters,
      roster,
    });
    // A piece joining keeps its state: written into the row, which is the
    // record, and its pieces read from that same entry.
    const fight = link.entry.fight;
    const entry = piece ? {
      ...link.entry,
      fight: { ...fight, combatants: fight.combatants.map((c) => (c.type === 'player' ? c : combatantWithPieceVitals(c, piece))) },
    } : link.entry;
    const reach = await saveFightOnline(builder.id, entry, 'The creature was added, but its fight is only in this browser.');
    if (reach) notify('warning', reach);
    return {
      instanceId: builder.id,
      fightId: link.fightId,
      name: link.name,
      combatants: importableCombatants(restoreFight(entry, monsters)),
    };
  }, [encounterBuilder, monsters, notify, roster, scene.name]);

  // Whether a creature placed now starts a new encounter: the scene has none.
  const needsNewEncounter = useCallback(
    () => !sceneJoinTarget(sceneTurns.turns, tokens, gmVitals.fights),
    [gmVitals.fights, sceneTurns.turns, tokens],
  );

  // The quests the campaign's builder files its encounters under, to offer
  // when a new one is named.
  const questOptions = useCallback(() => builderQuestNames(encounterBuilder.instance?.id), [encounterBuilder.instance]);

  // `count` of `monster` into the scene's fight. `piece`: a map piece whose
  // hit points, conditions and reminders the creature takes over.
  // `newEncounter`: { name, quest } for the encounter a scene without one
  // starts. Answers the fight ({ instanceId, fightId, name }) and the
  // combatants that joined it.
  const joinCreatures = useCallback(async (monster, count, { piece = null, newEncounter = null } = {}) => {
    if (!monster?.name) throw new Error('That creature is not in the bestiary.');
    const target = sceneJoinTarget(sceneTurns.turns, tokens, gmVitals.fights);
    const joined = target ? await joinStanding(target, monster, count, piece) : null;
    return joined || startFight(monster, count, piece, newEncounter);
  }, [gmVitals.fights, joinStanding, sceneTurns.turns, startFight, tokens]);

  return { joinCreatures, needsNewEncounter, questOptions };
}

// What the GM is told once creatures have joined: "Goblin C, Goblin D joined Crypt."
export function joinedMessage(joined) {
  return `${joined.combatants.map(combatantLabel).join(', ')} joined ${joined.name}.`;
}
