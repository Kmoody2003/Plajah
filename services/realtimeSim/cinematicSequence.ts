export interface Shot {
  name: string;
  seconds: number;
  sample: (progress: number, seconds: number, dt: number) => void;
}

/** A single clock for camera, actors and sound. Clip boundaries preserve overshoot. */
export function sequence(shots: Shot[]) {
  if (!shots.length || shots.some(s => !Number.isFinite(s.seconds) || s.seconds <= 0))
    throw new RangeError('Shots require positive finite durations');
  const duration = shots.reduce((n,s) => n + s.seconds, 0);
  return {
    duration,
    sample(time: number, dt = 0) {
      let local = Math.max(0, Math.min(duration, time));
      for (const shot of shots) {
        if (local < shot.seconds || shot === shots[shots.length - 1]) {
          shot.sample(Math.min(1, local / shot.seconds), time, dt);
          return shot.name;
        }
        local -= shot.seconds;
      }
    }
  };
}
