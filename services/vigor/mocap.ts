// Channel 8.8 Vigor — recorded motion, in a body-independent form (made by scripts/vigor/bakeMocap.mjs).
//
// Each frame is joint DIRECTIONS plus hip and ankle POSITIONS in units of the performer's leg length, in the
// presenter's space (x to their left, y up, z forward), so one take drives any body.
// Data from mocap.cs.cmu.edu (funded by NSF EIA-0196217).

import { repDepth, type ExerciseId } from './exercises';
import clips from './mocapClips.json';

export const MOCAP_CREDIT = 'Motion capture: mocap.cs.cmu.edu (funded by NSF EIA-0196217)';

/** index of each 3-vector within a frame (made from CMU takes 86_08, squat, and 14_14, jumping jack) */
export const F = {
  hip: 0, lAnkle: 3, rAnkle: 6, lKnee: 9, rKnee: 12, torso: 15, head: 18, lUpperArm: 21, lForeArm: 24, rUpperArm: 27, rForeArm: 30,
} as const;
export const FRAME_SIZE = 33;

export type Clip =
  /** one cycle that starts and ends in the same place */
  | { kind: 'loop'; source: string; frames: number[][] }
  /** lower and rise recorded separately, paced by the same curve as the code-driven moves */
  | { kind: 'rep'; source: string; down: number[][]; up: number[][] };

export const MOCAP = clips as unknown as Partial<Record<ExerciseId, Clip>>;

const mix = (a: number[], b: number[], k: number) => a.map((x, i) => x + (b[i] - x) * k);
const along = (frames: number[][], u: number) => {
  const x = Math.min(1, Math.max(0, u)) * (frames.length - 1);
  const i = Math.min(frames.length - 2, Math.floor(x));
  return mix(frames[i], frames[i + 1], x - i);
};

/** the pose at `reps` (2.5 is half way through the third rep) */
export function sampleClip(clip: Clip, reps: number): number[] {
  const p = ((reps % 1) + 1) % 1;
  if (clip.kind === 'loop') {
    const n = clip.frames.length, x = p * n, i = Math.floor(x) % n;
    return mix(clip.frames[i], clip.frames[(i + 1) % n], x - Math.floor(x));
  }
  const { down, up } = clip;
  // same phase boundaries as repDepth, so the coach beside them stays in step
  if (p < 0.42) return along(down, repDepth(p));
  if (p < 0.55) return mix(down[down.length - 1], up[0], (p - 0.42) / 0.13);
  if (p < 0.92) return along(up, 1 - repDepth(p));
  return mix(up[up.length - 1], down[0], (p - 0.92) / 0.08);
}
