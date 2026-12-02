/**
 * rigMaps.ts — how other skeletons' bone names map onto the Plajah body contract.
 *
 * The table lives in rigMaps.json, so the Blender export script (scripts/avatar/mh_export.py) reads the very same map.
 * Bones a map doesn't list are merged into their nearest listed ancestor when a body is converted.
 */
import maps from './rigMaps.json';
import { BONE_BY_NAME } from './bodyContract';

export type RigFamily = 'makehuman_game_engine' | 'mixamo' | 'cmu';

export const RIG_MAPS: Record<RigFamily, Record<string, string>> = {
  makehuman_game_engine: maps.makehuman_game_engine,
  mixamo: maps.mixamo,
  cmu: maps.cmu,
};

/** The contract bone for a source bone, or null when the source bone is to be merged into its parent. */
export function toContractBone(family: RigFamily, sourceBone: string): string | null {
  const m = RIG_MAPS[family][sourceBone];
  return m && BONE_BY_NAME.has(m) ? m : null;
}

/** Guess which family a skeleton is from its bone names. */
export function detectRigFamily(boneNames: readonly string[]): RigFamily | null {
  let best: RigFamily | null = null, bestHits = 0;
  for (const f of Object.keys(RIG_MAPS) as RigFamily[]) {
    const hits = boneNames.filter((n) => n in RIG_MAPS[f]).length;
    if (hits > bestHits) { best = f; bestHits = hits; }
  }
  return bestHits >= 10 ? best : null;
}
