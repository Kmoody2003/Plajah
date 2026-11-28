// One call per game: telemetry + the playthrough tutorial, sharing one event stream.
//
//   const play = createPlaythroughKit({ game: 'rift-realm', script: RIFT_REALM_PLAYTHROUGH, build: '1.4' });
//   play.emit('jump');                 // tutorial signal (+ telemetry only if 'jump' is a catalog event)
//   play.emit('enemy_killed', { kind: 'wisp', boss: false });
//   play.coach.start();                // when gameplay actually begins (first-timers only)
//
// emit() sends to telemetry only names the catalog declares (services/gameTelemetry/catalog.ts), so
// per-press verbs like 'jump' can drive the tutorial without flooding the backend.
//
// Replay: ?tutorial=1, window.plajahPlaythrough.replay(), or the host page posting { type: 'plajah.tutorial.replay' }.

import { createTelemetry, type Telemetry, type TelemetryOptions, type TmProps, setTelemetryOptOut, telemetryOptedOut } from './telemetry';
import { createCoach, type Coach, type CoachOptions, type PlaythroughScript } from './coach';
import { catalogFor, STANDARD_EVENTS } from '../../services/gameTelemetry/catalog';

export * from './telemetry';
export * from './coach';

export interface PlaythroughKit {
  tm: Telemetry;
  coach: Coach;
  /** A game moment: advances the tutorial when it's the current step's signal; tracked when it's a catalog event. */
  emit(name: string, props?: TmProps): void;
  destroy(): void;
}

export function createPlaythroughKit(opts: Omit<TelemetryOptions, 'game'> & {
  game: string;
  script?: PlaythroughScript;
  coach?: Omit<CoachOptions, 'script' | 'track'>;
}): PlaythroughKit {
  const tm = createTelemetry(opts);
  const cat = catalogFor(opts.game);
  const tracked = new Set([...Object.keys(STANDARD_EVENTS), ...Object.keys(cat?.events ?? {})]);
  const script: PlaythroughScript = opts.script ?? { game: opts.game, version: 'none', title: cat?.title ?? opts.game, steps: [] };
  const coach = createCoach({ ...opts.coach, script, track: (n, p) => tm.track(n, p) });

  const onMsg = (e: MessageEvent) => {
    if (e.source !== window.parent || e.origin !== location.origin) return;
    const t = (e.data as { type?: string } | null)?.type;
    if (t === 'plajah.tutorial.replay') { coach.reset(); coach.start({ force: true }); }
    if (t === 'plajah.tutorial.skip') coach.skip();
  };
  window.addEventListener('message', onMsg);
  (window as any).plajahPlaythrough = {
    replay: () => { coach.reset(); return coach.start({ force: true }); },
    skip: () => coach.skip(),
    get step() { return coach.stepId; },
    signal: (n: string) => coach.signal(n),
    optOut: (off = true) => setTelemetryOptOut(off),
    get optedOut() { return telemetryOptedOut(); },
  };

  return {
    tm, coach,
    emit(name, props) {
      coach.signal(name);
      if (tracked.has(name)) tm.track(name, props);
    },
    destroy() { window.removeEventListener('message', onMsg); coach.destroy(); tm.stop(); },
  };
}
