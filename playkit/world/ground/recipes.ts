// playkit/world/ground/recipes.ts
//
// Playkit ground: what a ground is made of, as data. A recipe says how a surface looks, how soft it is and how it answers a foot or a tyre; the renderer
// (renderer.ts), the marks (marks.ts) and the game all read the same one. No game names and no per-game code belong here.

type RGB = readonly [number, number, number];

export interface GroundRecipe {
  key: string;
  /** colour (linear) of the low and the high places */
  low: RGB; high: RGB;
  /** colour is multiplied by this where the ground is pressed */
  pressed: RGB;
  rough: number; roughPressed: number;
  /** 0..1 how strongly single grains flash in the sun */
  sparkle: number;
  /** 0..1 light that passes through and softens the shaded side */
  soft: number;
  /** half height of the natural relief, metres */
  relief: number;
  /** where water stands: metres against the undisturbed ground at full wetness; null: it never does */
  water: number | null;
  /** metres a pressure of 1 (a walking adult's foot) sinks */
  sink: number;
  /** height of the pushed-up edge as a share of the depth, and the width of the wall in metres */
  rim: number; wall: number;
  /** grip, 1 = dry tarmac; and how much of it is lost at full wetness */
  grip: number; gripWet: number;
  /** which footstep sound family */
  sound: string;
}

export const SNOW: GroundRecipe = {
  key: 'snow', low: [0.7, 0.77, 0.87], high: [0.86, 0.88, 0.91], pressed: [0.86, 0.92, 1.0], rough: 0.62, roughPressed: 0.42, sparkle: 1, soft: 0.55,
  relief: 0.045, water: null, sink: 0.12, rim: 0.28, wall: 0.03, grip: 0.32, gripWet: 0.08, sound: 'snow',
};
export const MUD: GroundRecipe = {
  key: 'mud', low: [0.045, 0.03, 0.02], high: [0.13, 0.088, 0.058], pressed: [0.62, 0.6, 0.58], rough: 0.72, roughPressed: 0.36, sparkle: 0, soft: 0,
  relief: 0.05, water: -0.012, sink: 0.055, rim: 0.42, wall: 0.035, grip: 0.45, gripWet: 0.2, sound: 'mud',
};
/** a country road in dry weather: trodden hard, grit and small stones showing */
export const DIRT: GroundRecipe = {
  key: 'dirt', low: [0.16, 0.115, 0.075], high: [0.3, 0.225, 0.155], pressed: [0.86, 0.86, 0.86], rough: 0.93, roughPressed: 0.86, sparkle: 0, soft: 0,
  relief: 0.018, water: null, sink: 0.012, rim: 0.3, wall: 0.018, grip: 0.62, gripWet: 0.15, sound: 'dirt',
};

/** loose broken stone: a gravel trap, a road's shoulder. Deep, dry and rattling; it drains, so it never holds water */
export const GRAVEL: GroundRecipe = {
  key: 'gravel', low: [0.17, 0.155, 0.13], high: [0.42, 0.39, 0.34], pressed: [0.84, 0.83, 0.81], rough: 0.92, roughPressed: 0.9, sparkle: 0, soft: 0,
  relief: 0.022, water: null, sink: 0.03, rim: 0.55, wall: 0.04, grip: 0.5, gripWet: 0.06, sound: 'gravel',
};
/** wind-rippled sand: a beach, a dune, a bunker */
export const SAND: GroundRecipe = {
  key: 'sand', low: [0.4, 0.315, 0.21], high: [0.62, 0.51, 0.36], pressed: [0.82, 0.8, 0.77], rough: 0.95, roughPressed: 0.88, sparkle: 0.3, soft: 0.1,
  relief: 0.02, water: null, sink: 0.045, rim: 0.4, wall: 0.045, grip: 0.42, gripWet: -0.1, sound: 'sand',
};
/** what shows where grass is torn: dark topsoil, roots, crumbs */
export const TURF: GroundRecipe = {
  key: 'turf', low: [0.052, 0.038, 0.024], high: [0.15, 0.112, 0.066], pressed: [0.74, 0.72, 0.68], rough: 0.95, roughPressed: 0.82, sparkle: 0, soft: 0,
  relief: 0.024, water: null, sink: 0.02, rim: 0.5, wall: 0.03, grip: 0.5, gripWet: 0.22, sound: 'grass',
};
/** a wood's floor: leaves and needles over dark humus */
export const LITTER: GroundRecipe = {
  key: 'litter', low: [0.05, 0.034, 0.02], high: [0.235, 0.15, 0.075], pressed: [0.7, 0.68, 0.66], rough: 0.9, roughPressed: 0.78, sparkle: 0, soft: 0.1,
  relief: 0.03, water: null, sink: 0.022, rim: 0.18, wall: 0.035, grip: 0.55, gripWet: 0.2, sound: 'leaves',
};
/** cold volcanic ash and cinders: fine as flour, with a thin crust */
export const ASH: GroundRecipe = {
  key: 'ash', low: [0.042, 0.04, 0.041], high: [0.15, 0.143, 0.14], pressed: [0.62, 0.61, 0.62], rough: 0.96, roughPressed: 0.84, sparkle: 0.1, soft: 0,
  relief: 0.026, water: null, sink: 0.05, rim: 0.3, wall: 0.025, grip: 0.45, gripWet: 0.1, sound: 'ash',
};
export const GROUNDS: readonly GroundRecipe[] = [SNOW, MUD, DIRT, GRAVEL, SAND, TURF, LITTER, ASH];

/** How much ground a device gets. Where things are, how deep they are and how they grip is the same on all of them; only the drawing differs. */
export interface GroundTier {
  key: 'high' | 'mid' | 'phone' | 'low';
  /** finest triangle, metres; cells along a ring's side (a multiple of 4); how many rings */
  cell: number; cells: number; rings: number;
  /** texels along a 4 m square of marks */
  markTexels: number;
  /** steps of the short march that lets edges and clods shade the ground beside them; 0: none */
  shadeSteps: number;
  /** lay down shape first and shade each pixel once afterwards: pays where triangles are small. Off on phones, which would have to write the depth out and read it back */
  late: boolean;
  /** false: the surface keeps the terrain's own shape and marks are shading only */
  shape: boolean;
}
export const GROUND_TIERS: Record<GroundTier['key'], GroundTier> = {
  high: { key: 'high', cell: 0.02, cells: 128, rings: 9, markTexels: 256, shadeSteps: 8, late: true, shape: true },
  mid: { key: 'mid', cell: 0.04, cells: 96, rings: 8, markTexels: 128, shadeSteps: 4, late: true, shape: true },
  phone: { key: 'phone', cell: 0.08, cells: 64, rings: 8, markTexels: 64, shadeSteps: 0, late: false, shape: true },
  low: { key: 'low', cell: 0.64, cells: 32, rings: 6, markTexels: 64, shadeSteps: 0, late: false, shape: false },
};

/** the tier for a device class of playkit/platform/mobileStandard.ts */
export function groundTierFor(silicon: string): GroundTier {
  if (silicon === 'desktop-discrete' || silicon === 'desktop-spark-gb10') return GROUND_TIERS.high;
  if (
    silicon === 'desktop-igpu' ||
    silicon === 'apple-silicon' ||
    silicon === 'console-xbox-series' ||
    silicon === 'console-playstation-5' ||
    silicon === 'windows-arm-adreno'
  ) return GROUND_TIERS.mid;
  if (
    silicon === 'mobile-low' ||
    silicon === 'mobile-powervr-low' ||
    silicon === 'mobile-adreno-6xx' ||
    silicon === 'console-xbox-one' ||
    silicon === 'console-playstation-4' ||
    silicon === 'tv-fire-cube' ||
    silicon === 'tv-fire-stick' ||
    silicon === 'tv-android-ultra-low' ||
    silicon === 'xr-quest-xr2g1' ||
    silicon === 'software'
  ) return GROUND_TIERS.low;
  return GROUND_TIERS.phone;
}
