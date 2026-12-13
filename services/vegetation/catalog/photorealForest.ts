// services/vegetation/catalog/photorealForest.ts
//
// Photoreal Botanical Temperate, Pacific-Northwest & Great-Lakes Species Catalog.
// One unified species library shared across ALL Plajah games (Apex, Era Clash 3D, Ravencrest,
// Rift Realm, Lexicon, Game Studio) built on real scanned bark & botanical branch sheets
// (`/games/ravencrest/assets/trees/`, CC0 Poly Haven / TextureCan sources — see SOURCES.md)
// + Plajah's Conifer Whorl Grower & Space-Colonization + Arched 3D Frond system.

import type { GrassSpecies, PlantSpecies, TreeSpecies } from '../species';

const TEX = '/games/ravencrest/assets/trees/';

/**
 * Pacific Northwest / Great Lakes Douglas Fir (28-34 m tall):
 * Tall straight reddish-brown furrowed trunk with clear lower bole (28% bare trunk),
 * weathered lower deadwood stubs, 19 ascending horizontal/drooping bough whorls with
 * crisp sky gaps between tiers, and arched needle frond clusters.
 */
export const PNW_DOUGLAS_FIR: TreeSpecies = {
  kind: 'tree',
  id: 'pnw-douglas-fir',
  name: 'Pacific Douglas Fir',
  height: 30,
  growth: 'conifer',
  conifer: {
    whorls: 22,
    branchesPerWhorl: 6,
    droop: 0.30,
    tipTilt: 0.24,
    subBranches: 2,
    boughGap: 0.24,
    deadLowerStubs: 4,
  },
  trunk: {
    crownBase: 0.22,
    radius: 0.52,
    flare: 1.85,
    lean: 0.015,
    wobble: 0.14,
    twist: 0.06,
    roots: 6,
    rootReach: 2.4,
    furrow: 0.10,
    gnarl: 0.05,
    buttress: 0.35,
  },
  crown: {
    profile: [
      { y: 0.26, r: 0.17 },
      { y: 0.38, r: 0.195 },
      { y: 0.52, r: 0.175 },
      { y: 0.66, r: 0.145 },
      { y: 0.80, r: 0.10 },
      { y: 0.91, r: 0.052 },
      { y: 0.98, r: 0.014 },
    ],
    depthScale: 0.96,
    attractors: 420,
    kill: 0.65,
    influence: 3.2,
    step: 0.55,
    gravitropism: -0.18,
  },
  branches: { pipe: 2.35, tipRadius: 0.022 },
  leaves: {
    atlas: TEX + 'pine_color.png',
    cells: [1, 1],
    perTip: 2,
    size: 2.85,
    sizeJitter: 0.28,
    cardShape: 'cross-arch',
    archBend: 0.18,
    derivePbr: true,
    roughness: 0.60,
    alphaTest: 0.35,
    hueJitter: 0.09,
    tint: 0xd6e4c4,
    transmission: 0x8ea848,
  },
  bark: {
    map: TEX + 'pine_color_1k.jpg',
    normal: TEX + 'pine_normal_1k.jpg',
    roughnessMap: TEX + 'pine_roughness_1k.jpg',
    tint: 0xcab6a2,
    moss: { color: 0x3b4e27, amount: 0.26 },
  },
  wind: { trunk: 0.12, branch: 0.42, flutter: 0.55 },
  provenance: {
    art: ['plajah://photoreal-forest/pnw-douglas-fir'],
    textures: [{ file: 'pine_color_1k.jpg', source: 'TextureCan #588', licence: 'CC0' }],
  },
};

/**
 * Alpine / Nordic Spruce (24 m tall):
 * Steep conical evergreen silhouette with sweeping drooping lower boughs starting
 * closer to the forest floor (18% crown base) and deep blue-spruce needle shading.
 */
export const NORDIC_SPRUCE: TreeSpecies = {
  kind: 'tree',
  id: 'nordic-spruce',
  name: 'Alpine Nordic Spruce',
  height: 24,
  growth: 'conifer',
  conifer: {
    whorls: 21,
    branchesPerWhorl: 6,
    droop: 0.38,
    tipTilt: 0.26,
    subBranches: 2,
    boughGap: 0.20,
    deadLowerStubs: 2,
  },
  trunk: {
    crownBase: 0.14,
    radius: 0.42,
    flare: 1.75,
    lean: 0.012,
    wobble: 0.12,
    twist: 0.04,
    roots: 5,
    rootReach: 2.2,
    furrow: 0.08,
    gnarl: 0.04,
  },
  crown: {
    profile: [
      { y: 0.16, r: 0.21 },
      { y: 0.32, r: 0.195 },
      { y: 0.50, r: 0.155 },
      { y: 0.68, r: 0.115 },
      { y: 0.84, r: 0.068 },
      { y: 0.94, r: 0.032 },
      { y: 0.99, r: 0.01 },
    ],
    depthScale: 0.98,
    attractors: 380,
    kill: 0.6,
    influence: 3.0,
    step: 0.52,
    gravitropism: -0.32,
  },
  branches: { pipe: 2.3, tipRadius: 0.02 },
  leaves: {
    atlas: TEX + 'pine_color.png',
    cells: [1, 1],
    perTip: 2,
    size: 2.55,
    sizeJitter: 0.26,
    cardShape: 'cross-arch',
    archBend: 0.20,
    derivePbr: true,
    roughness: 0.58,
    alphaTest: 0.35,
    hueJitter: 0.08,
    tint: 0xc2d8c2,
    transmission: 0x7ca04e,
  },
  bark: {
    map: TEX + 'pine_color_1k.jpg',
    normal: TEX + 'pine_normal_1k.jpg',
    roughnessMap: TEX + 'pine_roughness_1k.jpg',
    tint: 0xbba694,
    moss: { color: 0x3a4d28, amount: 0.22 },
  },
  wind: { trunk: 0.14, branch: 0.45, flutter: 0.58 },
  provenance: {
    art: ['plajah://photoreal-forest/nordic-spruce'],
    textures: [{ file: 'pine_color_1k.jpg', source: 'TextureCan #588', licence: 'CC0' }],
  },
};

/**
 * Western Red Cedar (26 m tall):
 * Wide flared buttress base, broader sweeping tiered cedar sprays with generous open
 * gaps and warm olive-emerald sunlit rims.
 */
export const WESTERN_CEDAR: TreeSpecies = {
  kind: 'tree',
  id: 'western-cedar',
  name: 'Western Red Cedar',
  height: 26,
  growth: 'conifer',
  conifer: {
    whorls: 19,
    branchesPerWhorl: 6,
    droop: 0.34,
    tipTilt: 0.28,
    subBranches: 2,
    boughGap: 0.26,
    deadLowerStubs: 3,
  },
  trunk: {
    crownBase: 0.20,
    radius: 0.58,
    flare: 2.25,
    lean: 0.02,
    wobble: 0.20,
    twist: 0.10,
    roots: 7,
    rootReach: 2.8,
    furrow: 0.12,
    gnarl: 0.08,
    buttress: 0.55,
  },
  crown: {
    profile: [
      { y: 0.22, r: 0.24 },
      { y: 0.36, r: 0.23 },
      { y: 0.54, r: 0.185 },
      { y: 0.72, r: 0.135 },
      { y: 0.86, r: 0.075 },
      { y: 0.96, r: 0.024 },
    ],
    depthScale: 0.94,
    attractors: 400,
    kill: 0.65,
    influence: 3.2,
    step: 0.55,
    gravitropism: -0.24,
  },
  branches: { pipe: 2.35, tipRadius: 0.024 },
  leaves: {
    atlas: TEX + 'pine_color.png',
    cells: [1, 1],
    perTip: 2,
    size: 2.95,
    sizeJitter: 0.30,
    cardShape: 'cross-arch',
    archBend: 0.19,
    derivePbr: true,
    roughness: 0.56,
    alphaTest: 0.35,
    hueJitter: 0.10,
    tint: 0xd2e0b6,
    transmission: 0x90aa4c,
  },
  bark: {
    map: TEX + 'pine_color_1k.jpg',
    normal: TEX + 'pine_normal_1k.jpg',
    roughnessMap: TEX + 'pine_roughness_1k.jpg',
    tint: 0xd0b298,
    moss: { color: 0x42562a, amount: 0.32 },
  },
  wind: { trunk: 0.11, branch: 0.40, flutter: 0.52 },
  provenance: {
    art: ['plajah://photoreal-forest/western-cedar'],
    textures: [{ file: 'pine_color_1k.jpg', source: 'TextureCan #588', licence: 'CC0' }],
  },
};

/**
 * Great Lakes White Oak (19 m tall):
 * Sturdy gnarled trunk + wide scaffold limbs + layered cross-arched oak branch clusters
 * with natural muted olive-green foliage and deep interior crown shadow.
 */
export const GREAT_LAKES_OAK: TreeSpecies = {
  kind: 'tree',
  id: 'great-lakes-oak',
  name: 'Great Lakes White Oak',
  height: 19,
  growth: 'colonize',
  trunk: {
    crownBase: 0.34,
    radius: 0.62,
    flare: 2.15,
    lean: 0.03,
    wobble: 0.42,
    twist: 0.18,
    roots: 7,
    rootReach: 2.7,
    furrow: 0.10,
    gnarl: 0.16,
    buttress: 0.45,
  },
  crown: {
    profile: [
      { y: 0.32, r: 0.14 },
      { y: 0.44, r: 0.31 },
      { y: 0.58, r: 0.38 },
      { y: 0.72, r: 0.36 },
      { y: 0.85, r: 0.27 },
      { y: 0.94, r: 0.14 },
      { y: 1.0, r: 0.03 },
    ],
    depthScale: 0.94,
    attractors: 720,
    kill: 0.72,
    influence: 3.4,
    step: 0.58,
    gravitropism: 0.12,
    limbs: 6,
  },
  branches: { pipe: 2.3, tipRadius: 0.026 },
  leaves: {
    atlas: TEX + 'oak_color.png',
    cells: [1, 1],
    perTip: 2,
    size: 1.95,
    sizeJitter: 0.30,
    cardShape: 'cross-arch',
    archBend: 0.16,
    derivePbr: true,
    roughness: 0.54,
    alphaTest: 0.35,
    hueJitter: 0.12,
    tint: 0xd4e2be,
    transmission: 0x9cb44c,
  },
  bark: {
    map: TEX + 'oak_color_1k.jpg',
    normal: TEX + 'oak_normal_1k.jpg',
    roughnessMap: TEX + 'oak_roughness_1k.jpg',
    tint: 0xc2b6aa,
    moss: { color: 0x45582c, amount: 0.24 },
  },
  wind: { trunk: 0.10, branch: 0.46, flutter: 0.65 },
  provenance: {
    art: ['plajah://photoreal-forest/great-lakes-oak'],
    textures: [{ file: 'oak_color_1k.jpg', source: 'Poly Haven bark_brown_02', licence: 'CC0' }],
  },
};

/**
 * Northern Silver Birch / Aspen (16 m tall):
 * Slender pale barked trunk, airy high crown with sunlit yellow-green fluttering leaves.
 */
export const SILVER_BIRCH: TreeSpecies = {
  kind: 'tree',
  id: 'silver-birch',
  name: 'Northern Silver Birch',
  height: 16,
  growth: 'colonize',
  trunk: {
    crownBase: 0.38,
    radius: 0.26,
    flare: 1.55,
    lean: 0.04,
    wobble: 0.32,
    twist: 0.06,
    roots: 4,
    rootReach: 1.8,
    furrow: 0.03,
    gnarl: 0.04,
  },
  crown: {
    profile: [
      { y: 0.36, r: 0.10 },
      { y: 0.50, r: 0.22 },
      { y: 0.66, r: 0.26 },
      { y: 0.80, r: 0.22 },
      { y: 0.92, r: 0.12 },
      { y: 1.0, r: 0.03 },
    ],
    depthScale: 0.92,
    attractors: 540,
    kill: 0.65,
    influence: 3.1,
    step: 0.52,
    gravitropism: 0.22,
    limbs: 4,
  },
  branches: { pipe: 2.2, tipRadius: 0.02 },
  leaves: {
    atlas: TEX + 'aspen_color.png',
    cells: [1, 1],
    perTip: 2,
    size: 1.55,
    sizeJitter: 0.28,
    cardShape: 'cross-arch',
    archBend: 0.15,
    derivePbr: true,
    roughness: 0.50,
    alphaTest: 0.35,
    hueJitter: 0.14,
    tint: 0xe2ecc4,
    transmission: 0xb6c052,
  },
  bark: {
    map: TEX + 'birch_color_1k.jpg',
    normal: TEX + 'birch_normal_1k.jpg',
    roughnessMap: TEX + 'birch_roughness_1k.jpg',
    tint: 0xe2ded6,
  },
  wind: { trunk: 0.20, branch: 0.62, flutter: 0.92 },
  provenance: {
    art: ['plajah://photoreal-forest/silver-birch'],
    textures: [{ file: 'birch_color_1k.jpg', source: 'TextureCan #221', licence: 'CC0' }],
  },
};

/**
 * Woodland Ash (21 m tall):
 * Upright graceful deciduous canopy breaking up conifer walls along road verges.
 */
export const FOREST_ASH: TreeSpecies = {
  kind: 'tree',
  id: 'forest-ash',
  name: 'Woodland Ash',
  height: 21,
  growth: 'colonize',
  trunk: {
    crownBase: 0.36,
    radius: 0.48,
    flare: 1.85,
    lean: 0.025,
    wobble: 0.30,
    twist: 0.10,
    roots: 6,
    rootReach: 2.3,
    furrow: 0.08,
    gnarl: 0.08,
  },
  crown: {
    profile: [
      { y: 0.34, r: 0.12 },
      { y: 0.48, r: 0.26 },
      { y: 0.64, r: 0.31 },
      { y: 0.78, r: 0.28 },
      { y: 0.90, r: 0.18 },
      { y: 1.0, r: 0.03 },
    ],
    depthScale: 0.95,
    attractors: 640,
    kill: 0.70,
    influence: 3.3,
    step: 0.56,
    gravitropism: 0.18,
    limbs: 5,
  },
  branches: { pipe: 2.28, tipRadius: 0.024 },
  leaves: {
    atlas: TEX + 'ash_color.png',
    cells: [1, 1],
    perTip: 2,
    size: 1.85,
    sizeJitter: 0.28,
    cardShape: 'cross-arch',
    archBend: 0.16,
    derivePbr: true,
    roughness: 0.54,
    alphaTest: 0.35,
    hueJitter: 0.11,
    tint: 0xd0e0bc,
    transmission: 0x98b04c,
  },
  bark: {
    map: TEX + 'oak_color_1k.jpg',
    normal: TEX + 'oak_normal_1k.jpg',
    roughnessMap: TEX + 'oak_roughness_1k.jpg',
    tint: 0xbeb4aa,
    moss: { color: 0x42542a, amount: 0.20 },
  },
  wind: { trunk: 0.13, branch: 0.50, flutter: 0.72 },
  provenance: {
    art: ['plajah://photoreal-forest/forest-ash'],
    textures: [{ file: 'oak_color_1k.jpg', source: 'Poly Haven bark_brown_02', licence: 'CC0' }],
  },
};

export const PHOTOREAL_CONIFERS = [PNW_DOUGLAS_FIR, NORDIC_SPRUCE, WESTERN_CEDAR];
export const PHOTOREAL_BROADLEAVES = [GREAT_LAKES_OAK, SILVER_BIRCH, FOREST_ASH];
export const PHOTOREAL_FOREST_TREES = [...PHOTOREAL_CONIFERS, ...PHOTOREAL_BROADLEAVES];

// ── Photoreal Roadside & Forest Understory Grass (earthy straw/ochre + muted woodland olive) ──

export const ROADSIDE_DRY_FESCUE: GrassSpecies = {
  kind: 'grass',
  id: 'roadside-dry-fescue',
  name: 'Roadside Dry Fescue & Straw',
  blade: { height: 0.42, heightJitter: 0.48, width: 0.028, curve: 0.42, splay: 0.58 },
  density: 32,
  clump: { size: 2.4, strength: 0.72 },
  color: { base: 0x2e2818, mid: 0x7a6c3e, tip: 0xb8a464, jitter: 0.28, streak: 0.22 },
  translucency: 0.42,
  wind: { sway: 0.68, flutter: 0.75 },
  provenance: { art: ['plajah://photoreal-forest/roadside-dry-fescue'] },
};

export const WOODLAND_OLIVE_TURF: GrassSpecies = {
  kind: 'grass',
  id: 'woodland-olive-turf',
  name: 'Woodland Olive Turf',
  blade: { height: 0.24, heightJitter: 0.42, width: 0.026, curve: 0.30, splay: 0.48 },
  density: 36,
  clump: { size: 3.1, strength: 0.55 },
  color: { base: 0x1d2614, mid: 0x455828, tip: 0x768642, jitter: 0.24, streak: 0.18 },
  translucency: 0.36,
  wind: { sway: 0.48, flutter: 0.55 },
  provenance: { art: ['plajah://photoreal-forest/woodland-olive-turf'] },
};

export const PHOTOREAL_UNDERSTORY_GRASS = [WOODLAND_OLIVE_TURF, ROADSIDE_DRY_FESCUE];

// ── Photoreal Forest-Edge Shrubs & Sword Ferns (eye-level cutbank transition) ──

export const WOODLAND_SWORD_FERN: PlantSpecies = {
  kind: 'plant',
  id: 'woodland-sword-fern',
  name: 'Pacific Sword Fern',
  form: 'fern',
  height: 0.85,
  spread: 1.15,
  count: 11,
  parts: 10,
  leaf: 0.18,
  color: { stem: 0x2a331c, leaf: 0x3b5224, tip: 0x627834, vein: 0x4c622c },
  wind: { sway: 0.45, flutter: 0.6 },
  provenance: { art: ['plajah://photoreal-forest/woodland-sword-fern'] },
};

export const ROADSIDE_SCRUB_SHRUB: PlantSpecies = {
  kind: 'plant',
  id: 'roadside-scrub-shrub',
  name: 'Roadside Woody Scrub Shrub',
  form: 'bush',
  height: 1.45,
  spread: 1.65,
  count: 14,
  parts: 9,
  leaf: 0.32,
  color: { stem: 0x3d3024, leaf: 0x445628, tip: 0x707e3c },
  wind: { sway: 0.35, flutter: 0.55 },
  provenance: { art: ['plajah://photoreal-forest/roadside-scrub-shrub'] },
};

export const PHOTOREAL_UNDERSTORY_PLANTS = [WOODLAND_SWORD_FERN, ROADSIDE_SCRUB_SHRUB];
