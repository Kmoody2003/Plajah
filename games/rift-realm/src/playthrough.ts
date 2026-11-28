// VESSELBOUND playthrough tutorial + telemetry (playkit/playthrough, docs/GAME_TELEMETRY.md).
// Lazy on purpose: glide.ts / danger modules are shared with the labs and the Studio view, which must not open a
// telemetry session. Only main.ts calls initPlaythrough(); before that every emit is a no-op.
import { createPlaythroughKit, type PlaythroughKit } from '../../../playkit/playthrough';
import { RIFT_REALM_PLAYTHROUGH } from '../../../playkit/playthrough/scripts/riftRealm';

let kit: PlaythroughKit | null = null;

export function initPlaythrough(mode?: string): PlaythroughKit {
  return (kit ??= createPlaythroughKit({
    game: 'rift-realm',
    script: RIFT_REALM_PLAYTHROUGH,
    build: String((import.meta as any).env?.VITE_GAME_BUILD ?? 'web'),
    mode,
  }));
}

const noopCoach = { active: false, start: () => false, signal() {}, skip() {}, setHidden() {}, reset() {}, isDone: () => true, stepId: null, destroy() {} };
const noopTm = { enabled: false, session: '', track() {}, flush() {}, playSeconds: () => 0, stop() {} };

export const play = {
  emit(name: string, props?: Record<string, string | number | boolean | undefined | null>) { kit?.emit(name, props); },
  get coach() { return kit?.coach ?? noopCoach; },
  get tm() { return kit?.tm ?? noopTm; },
};
