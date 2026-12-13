// What a part may cost to draw, by what it is for and the GPU tier. `low` is the baseline every Plajah game must
// hold: Intel Arc iGPU in a browser at 60 fps (game_dev_canon). Numbers are per UNIQUE part: a game draws
// identical parts (twenty players with the same blade) as one instanced draw per material, which is what keeps
// a 20v20 arena inside ~0.1 ms CPU per draw on r184.
import type { BudgetClass, GpuTier } from './types';

export interface Budget {
  /** LOD0 triangles; LOD1 and LOD2 get LOD_SHARE of it. */
  triangles: number;
  /** Materials (one draw each) at LOD0. Lower LODs may not use more. */
  draws: number;
  /** Largest texture edge in px (reserved: v1 materials are untextured PBR). */
  texture: number;
}

export const BUDGETS: Record<BudgetClass, Record<GpuTier, Budget>> = {
  hand: { low: { triangles: 2500, draws: 4, texture: 512 }, high: { triangles: 6000, draws: 5, texture: 1024 } },
  large: { low: { triangles: 4000, draws: 4, texture: 512 }, high: { triangles: 9000, draws: 5, texture: 2048 } },
  cosmetic: { low: { triangles: 1500, draws: 3, texture: 512 }, high: { triangles: 4000, draws: 4, texture: 1024 } },
  prop: { low: { triangles: 2500, draws: 4, texture: 512 }, high: { triangles: 6000, draws: 5, texture: 1024 } },
  // a whole building (docs/plajah-3d-asset-pipeline.md §3.2): triangles are cheap next to draws on r184 (CPU-bound
  // submission), so a building spends geometry on real reveals and frames and holds its materials to one draw each;
  // a city block merges buildings per material, so these draws are shared across the block. Textures are the shared
  // tiled sets (playkit/materials), declared at full size; the library loads them at half size on the low tier.
  building: { low: { triangles: 140000, draws: 10, texture: 2048 }, high: { triangles: 240000, draws: 12, texture: 2048 } },
  // a skyscraper (31–80 floors): repeated storeys, few per block, seen mostly at LOD1/LOD2 or as an impostor
  tower: { low: { triangles: 600000, draws: 10, texture: 2048 }, high: { triangles: 640000, draws: 12, texture: 2048 } },
};

/** Detail per LOD and the share of the LOD0 triangle budget each may use. */
export const LOD_DETAIL = [1, 0.5, 0.25] as const;
export const LOD_SHARE = [1, 0.5, 0.25] as const;
/** Screen coverage at which each LOD hands over (MSFT_lod hint and the three.js LOD distances). */
export const LOD_COVERAGE = [0.25, 0.08, 0.02] as const;

export const TIER_LABEL: Record<GpuTier, string> = { low: 'Intel Arc iGPU, 60 fps (baseline)', high: 'Discrete GPU / desktop app' };
