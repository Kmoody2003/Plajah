// Kith Party playthrough tutorials + telemetry (playkit/playthrough, docs/GAME_TELEMETRY.md).
// One kit per game session component: made when the session mounts, destroyed (session_end + flush) when it unmounts.
import { useEffect, useRef } from 'react';
import { createPlaythroughKit, type PlaythroughKit } from '../../playkit/playthrough';
import { PLAYTHROUGH_SCRIPTS } from '../../playkit/playthrough/scripts';
import type { GameId } from './catalog';

export type KithKit = Pick<PlaythroughKit, 'emit' | 'coach' | 'tm'>;

const noop: KithKit = {
  emit() {},
  coach: { active: false, start: () => false, signal() {}, skip() {}, setHidden() {}, reset() {}, isDone: () => true, stepId: null, destroy() {} },
  tm: { enabled: false, session: '', track() {}, flush() {}, playSeconds: () => 0, stop() {} },
};

/** A ref to this session's kit (stable across renders; safe to read inside rAF loops). */
export function useKithPlay(game: GameId, mode: string): React.MutableRefObject<KithKit> {
  const ref = useRef<KithKit>(noop);
  useEffect(() => {
    const id = `kith-${game}`;
    let kit: PlaythroughKit | null = null;
    try { kit = createPlaythroughKit({ game: id, script: PLAYTHROUGH_SCRIPTS[id], build: 'web', mode }); } catch { /* telemetry must never break a game */ }
    if (kit) ref.current = kit;
    return () => { kit?.destroy(); ref.current = noop; };
  }, [game]); // eslint-disable-line react-hooks/exhaustive-deps
  return ref;
}

/** 1-based finishing place of player `index` from standings() rows ({ index }). */
export const placeOf = (rows: Array<{ index: number }>, index = 0) => Math.max(1, rows.findIndex(r => r.index === index) + 1);
export const placeKey = (place: number, cap = 4) => (place >= cap + 1 ? `p${cap + 1}_up` : `p${place}`);
