/**
 * rigMaps.ts — how other skeletons' bone names map onto the Plajah body contract (and back).
 *
 * The table lives in rigMaps.json, so the Blender export script (scripts/avatar/mh_export.py),
 * Character Forge runtime (playkit/character/forgeRig.ts), mocap retargeter (services/mocap/retarget.ts),
 * and SAM 3D Body (MHR) intake all share the exact same canonical mapping.
 * Bones a map doesn't list are merged into their nearest listed ancestor when a body is converted.
 */
import maps from './rigMaps.json';
import { BONE_BY_NAME } from './bodyContract';

export type RigFamily = 'makehuman_game_engine' | 'mixamo' | 'cmu' | 'forge58' | 'mhr';

export const RIG_MAPS: Record<RigFamily, Record<string, string>> = {
  makehuman_game_engine: maps.makehuman_game_engine,
  mixamo: maps.mixamo,
  cmu: maps.cmu,
  forge58: maps.forge58,
  mhr: maps.mhr,
};

const REVERSE_MAPS: Record<RigFamily, Record<string, string>> = Object.fromEntries(
  (Object.keys(RIG_MAPS) as RigFamily[]).map((fam) => [
    fam,
    Object.fromEntries(Object.entries(RIG_MAPS[fam]).map(([src, dst]) => [dst, src])),
  ]),
) as Record<RigFamily, Record<string, string>>;

/** The contract bone for a source bone, or null when the source bone is to be merged into its parent. */
export function toContractBone(family: RigFamily, sourceBone: string): string | null {
  const m = RIG_MAPS[family][sourceBone];
  return m && BONE_BY_NAME.has(m) ? m : null;
}

/** The bone name in `family` corresponding to a canonical Plajah bodyContract bone, or null if absent. */
export function fromContractBone(family: RigFamily, contractBone: string): string | null {
  return REVERSE_MAPS[family][contractBone] ?? null;
}

/** Map a Character Forge (`forge58`) joint name to the canonical VRM 1.0 `bodyContract` bone name. */
export function forge58ToContract(boneName: string): string | null {
  if (BONE_BY_NAME.has(boneName)) return boneName;
  return toContractBone('forge58', boneName);
}

/** Map a canonical `bodyContract` bone name to its Character Forge (`forge58`) equivalent. */
export function contractToForge58(contractBone: string): string | null {
  return fromContractBone('forge58', contractBone);
}

/**
 * Resolve a requested bone name (canonical bodyContract, forge58, mixamo, or mhr) against a skeleton's
 * bone map. Exact matches always win; fallback checks stripped GLTFLoader suffixes (_1, _2) and
 * bidirectional aliases through the canonical Plajah body contract.
 */
export function findContractAwareBone<T>(byName: ReadonlyMap<string, T>, requested: string): T | undefined {
  const direct = byName.get(requested);
  if (direct !== undefined) return direct;
  const stripped = requested.replace(/_\d+$/, '');
  const strippedHit = byName.get(stripped);
  if (strippedHit !== undefined) return strippedHit;

  // Normalize requested name into canonical bodyContract space
  let canonical: string | null = BONE_BY_NAME.has(stripped) ? stripped : null;
  if (!canonical) {
    for (const fam of ['forge58', 'mixamo', 'mhr', 'makehuman_game_engine', 'cmu'] as const) {
      canonical = toContractBone(fam, stripped);
      if (canonical) break;
    }
  }
  if (!canonical) return undefined;

  const canonicalHit = byName.get(canonical);
  if (canonicalHit !== undefined) return canonicalHit;

  for (const fam of ['forge58', 'mixamo', 'mhr', 'makehuman_game_engine', 'cmu'] as const) {
    const alias = fromContractBone(fam, canonical);
    if (!alias) continue;
    const hit = byName.get(alias);
    if (hit !== undefined) return hit;
  }
  return undefined;
}

/** Guess which family a skeleton is from its bone names (or `'bodyContract'` when already canonical). */
export function detectRigFamily(boneNames: readonly string[]): RigFamily | null {
  let best: RigFamily | null = null;
  let bestHits = 0;
  let bestCoverage = 0;
  for (const f of Object.keys(RIG_MAPS) as RigFamily[]) {
    const map = RIG_MAPS[f];
    const size = Math.max(1, Object.keys(map).length);
    const hits = boneNames.filter((n) => n in map).length;
    const coverage = hits / size;
    if (hits > bestHits || (hits === bestHits && coverage > bestCoverage)) {
      best = f;
      bestHits = hits;
      bestCoverage = coverage;
    }
  }
  return bestHits >= 10 ? best : null;
}

/** True when the bone list already uses the canonical Plajah VRM 1.0 body contract naming. */
export function isBodyContractSkeleton(boneNames: readonly string[]): boolean {
  let hits = 0;
  for (const n of boneNames) if (BONE_BY_NAME.has(n)) hits++;
  return hits >= 12 && boneNames.includes('hips') && (boneNames.includes('leftUpperLeg') || boneNames.includes('leftUpperArm'));
}
