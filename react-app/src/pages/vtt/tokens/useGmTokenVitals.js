import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { openRealtimeChannel } from '../../../shared/cloud/realtimeChannel.js';
import { listTokenSecretHp, secretVitals } from '../../../shared/cloud/api/vttTokens.js';
import { listFightRevisions, listFightVitals } from '../../../shared/cloud/api/encounterFights.js';
import { diffRevisions, readChanged } from '../../../shared/cloud/sync/revisionDiff.js';
import { parseSourceRef } from '../../../shared/vtt/tokens/encounterSync.js';
import { newerFightRow, withGmTokenVitals } from '../../../shared/encounter/fightVitals.js';

// The GM's real hit points for the pieces of a scene. Public rows carry HP
// only while a bar is shown, so the GM reads the private sources instead:
// map_token_secrets for standalone pieces and the owning encounter_fights row
// for linked monsters. Both are GM-only under RLS, Realtime included; nothing
// here is ever written back to a piece.
export function useGmTokenVitals({ sceneId, tokens, enabled }) {
  const [byToken, setByToken] = useState({});
  const [fights, setFights] = useState({});
  const requestRef = useRef(0);
  const fightsRef = useRef(fights);
  fightsRef.current = fights;

  const fightKey = useMemo(() => [...new Set((tokens || [])
    .map((token) => parseSourceRef(token?.sourceRef)?.fightId)
    .filter(Boolean))].sort().join(','), [tokens]);

  const reload = useCallback(async () => {
    if (!enabled || !sceneId) return;
    const request = ++requestRef.current;
    const ids = fightKey ? fightKey.split(',') : [];
    const [secretHp, fightRows] = await Promise.all([
      listTokenSecretHp(sceneId).catch(() => null),
      listFightVitals(ids).catch(() => null),
    ]);
    if (request !== requestRef.current) return;
    if (secretHp) setByToken(secretHp);
    // Taken whole: this is the read that recovers from anything, a fight made
    // anew under the same id (its revision starting again) included.
    if (fightRows) setFights(Object.fromEntries(fightRows.map((row) => [String(row.id), row])));
  }, [enabled, fightKey, sceneId]);

  // The scene's recovery poll. Secret HP is a handful of integers and is read
  // whole; a fight's JSON is fetched only when its updated_at moved. Mount and
  // this channel's own SUBSCRIBED still use the full `reload`.
  const reconcile = useCallback(async () => {
    if (!enabled || !sceneId) return true;
    const request = ++requestRef.current;
    const ids = fightKey ? fightKey.split(',') : [];
    const [secretHp, revisions] = await Promise.all([
      listTokenSecretHp(sceneId).catch(() => null),
      listFightRevisions(ids).catch(() => null),
    ]);
    if (request !== requestRef.current) return true;
    if (secretHp) setByToken(secretHp);
    if (!secretHp || !revisions) return false;
    const diff = diffRevisions(
      revisions.map((row) => ({ id: String(row.id), version: Date.parse(row.updated_at) || 0 })),
      new Map(Object.entries(fightsRef.current).map(([id, row]) => [id, Date.parse(row?.updated_at) || 0])),
    );
    if (diff.clean) return true;
    const fresh = await readChanged(diff, {
      fetchAll: () => listFightVitals(ids),
      fetchSome: (changed) => listFightVitals(changed),
    }).catch(() => null);
    if (request !== requestRef.current) return true;
    if (!fresh) return false;
    const byId = new Map(fresh.map((row) => [String(row.id), row]));
    setFights((current) => Object.fromEntries(diff.ids
      .map((id) => [id, byId.has(id)
        // The poll's read may have left before a realtime event arrived.
        ? newerFightRow(current[id], byId.get(id))
        : (diff.changed.includes(id) ? null : current[id])])
      .filter(([, row]) => row)));
  }, [enabled, fightKey, sceneId]);

  useEffect(() => {
    if (!enabled || !sceneId) {
      requestRef.current += 1;
      setByToken({});
      setFights({});
      return undefined;
    }
    reload();
    const secrets = {
      table: 'map_token_secrets',
      onChange: (payload) => {
        const row = payload?.new;
        if (row?.token_id) {
          setByToken((current) => ({
            ...current, [row.token_id]: secretVitals(row),
          }));
        } else if (payload?.old?.token_id) {
          setByToken((current) => {
            const next = { ...current };
            delete next[payload.old.token_id];
            return next;
          });
        }
      },
    };
    const fightUpdates = {
      table: 'encounter_fights',
      event: 'UPDATE',
      filter: `id=in.(${fightKey})`,
      onChange: (payload) => {
        const row = payload?.new;
        if (row?.id) {
          setFights((current) => ({ ...current, [String(row.id)]: newerFightRow(current[String(row.id)], row) }));
        }
      },
    };
    // A fight deleted with its encounter: gone from here at once, not at the
    // next recovery read (the database takes its pieces off the map,
    // routines/01_fights.sql, and their own deletes follow). Realtime does
    // not filter deletes, so this hears every fight of the GM's (RLS) and
    // keeps only the ones it holds.
    const fightDeletes = {
      table: 'encounter_fights',
      event: 'DELETE',
      onChange: (payload) => {
        const id = payload?.old?.id;
        if (id == null) return;
        setFights((current) => {
          if (!Object.hasOwn(current, String(id))) return current;
          const next = { ...current };
          delete next[String(id)];
          return next;
        });
      },
    };
    const channel = openRealtimeChannel(`gb-gm-vitals-${sceneId}-${fightKey}`, {
      changes: fightKey ? [secrets, fightUpdates, fightDeletes] : [secrets, fightDeletes],
      // A reconnect does not replay missed events: read again.
      onStatus: (state) => { if (state === 'SUBSCRIBED') reload(); },
    });
    return () => {
      requestRef.current += 1;
      channel?.close();
    };
  }, [enabled, fightKey, reload, sceneId]);

  // A value this client just saved, shown before its realtime event arrives.
  // Merged: saving the hit points alone keeps the temporary ones.
  const setLocal = useCallback((tokenId, vitals) => {
    setByToken((current) => ({ ...current, [tokenId]: { ...current[tokenId], ...vitals } }));
  }, []);

  // A fight row this client was just handed (the answer to its own turn step),
  // kept unless a newer copy already arrived.
  const acceptFight = useCallback((row) => {
    if (!row?.id) return;
    setFights((current) => ({ ...current, [String(row.id)]: newerFightRow(current[String(row.id)], row) }));
  }, []);

  const overlay = useCallback(
    (list) => (enabled ? withGmTokenVitals(list, { byToken, fights }) : list),
    [byToken, enabled, fights],
  );

  // `enabled` and `fightIds`: what the scene's recovery watches for the GM.
  const fightIds = useMemo(() => (fightKey ? fightKey.split(',') : []), [fightKey]);
  return { overlay, reconcile, reload, setLocal, fights, acceptFight, enabled, fightIds };
}
