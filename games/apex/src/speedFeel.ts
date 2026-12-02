// How fast the car should FEEL at a speed: one curve that every speed cue reads (the post-effect blur and edge, the chase camera's field of
// view, distance and height, the high-speed shake, the wind roar). Built around road speeds in mph, the way Kenne drives it: the cues start at
// ~20 mph, are well under way by 65-75 mph (a highway should feel fast), and past ~100 mph a "danger" layer adds more (it should feel too fast).
//
// The old cues ran on (speed - 18) / 62 with the speed in m/s but named "kmh": they only started at 40 mph and were full at 179 mph, so at
// 65-75 mph the blur was ~20% and the field of view had barely moved. That is the "feels like half the speed".

export const MPH = 2.23694;

export interface SpeedFeel {
  /** 0..1, the main cue strength (post-effect speed blur, peripheral edge) */
  fx: number;
  /** 0..1, the "too fast" layer above ~100 mph */
  danger: number;
  /** chase-camera vertical field of view, degrees */
  fov: number;
  /** multipliers on the chase camera's distance and height (it tucks in and drops toward the road at speed) */
  camDist: number;
  camH: number;
  /** camera shake amplitude in metres (road and wind buffeting) */
  shake: number;
  /** wind roar gain 0..1 */
  wind: number;
}

const clamp01 = (x: number): number => Math.max(0, Math.min(1, x));
const smooth = (x: number): number => { const t = clamp01(x); return t * t * (3 - 2 * t); };

/** the feel at `mps` metres per second; `baseFov` is the chase camera's standing field of view */
export function speedFeel(mps: number, baseFov = 54): SpeedFeel {
  const mph = Math.abs(mps) * MPH;
  // fx: 0 at 20 mph, ~0.6 at 70 mph, ~0.8 at 100 mph, 1 at 125 mph (a gentle ease-out, so the middle of the range carries the most change)
  const fx = clamp01(Math.pow(clamp01((mph - 20) / 105), 0.7));
  const danger = smooth((mph - 95) / 75);                                                   // builds from 95 mph, full by 170 mph
  return {
    fx,
    danger,
    fov: baseFov + 20 * fx + 9 * danger,
    camDist: 1 - 0.14 * fx - 0.06 * danger,
    camH: 1 - 0.18 * fx - 0.08 * danger,
    shake: 0.006 * smooth((mph - 50) / 40) + 0.05 * danger,
    wind: clamp01(Math.pow(mph / 140, 2)),
  };
}
