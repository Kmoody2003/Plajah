// Plajah Vegetation — the Species document (docs/plajah-vegetation.md §2.1).
//
// A species is a small parameter set, not an asset: the grower regenerates any number of distinct trees from it at
// any detail level, and every Plajah world reads the same shape. Pure data — no three.js — so growth, measuring and
// validation run in node tests.

/** Radius of the crown at a height, both as fractions of the tree's height (0 = ground, 1 = top). */
export interface ProfilePoint { y: number; r: number }

export interface TreeSpecies {
  kind: 'tree';
  id: string;
  name: string;
  /** Mature height in metres (instances scale ±20% around it). */
  height: number;
  /** Growth architecture: 'colonize' (broadleaf/organic space colonization, default) or 'conifer' (tiered horizontal bough whorls). */
  growth?: 'colonize' | 'conifer';
  /** Conifer whorl architecture (used when `growth === 'conifer'`). */
  conifer?: {
    /** Number of horizontal bough tiers from `crownBase` to the leader spire (typically 12..24). */
    whorls: number;
    /** Primary boughs radiating per whorl (typically 4..7). */
    branchesPerWhorl: number;
    /** Mid-bough gravity droop (0 horizontal … 0.55 heavy spruce sweep). */
    droop: number;
    /** Upward curl at the outer needle tips (0 flat … 0.45 upturned fir tips). */
    tipTilt: number;
    /** Lateral 2nd-order shoot pairs fanning left/right off each primary bough (1..4). */
    subBranches: number;
    /** Vertical tier irregularity / open sky-gap jitter (0 uniform … 0.6 airy tiered shelves). */
    boughGap: number;
    /** Optional short bare lower dead-branch stubs below the live crown (0..8). */
    deadLowerStubs?: number;
  };
  trunk: {
    /** Where the crown starts, as a fraction of the height (below it: bare trunk). */
    crownBase: number;
    /** Trunk radius at the ground, metres (before flare). */
    radius: number;
    /** Root flare: extra radius at the ground as a multiple of the radius. */
    flare: number;
    /** Lean of the trunk's top from vertical, as a fraction of the height. */
    lean: number;
    /** How much the trunk wanders (0 straight … 1 twisty). */
    wobble: number;
    /** Twisted trunks (spiralling strands in the art): turns over the trunk's length. */
    twist: number;
    /** Roots above ground: count and reach (multiple of the trunk radius). */
    roots: number; rootReach: number;
    /** Furrowed / fluted bark carved into the geometry (0 smooth … ~0.15 deep ridges, as a fraction of the radius). */
    furrow?: number;
    /** Gnarled trunk: slow bulges and burls round and along the trunk and big limbs (0 … ~0.25 of the radius). */
    gnarl?: number;
    /** Plank buttress roots (0 … 1): tall thin root walls near the trunk, twisting, branching, sinking into the ground. */
    buttress?: number;
  };
  crown: {
    /** The crown's silhouette from the front: radius against height. Measured from the art (fromArt/profile). */
    profile: ProfilePoint[];
    /** Depth of the crown relative to its width (side view width / front view width). */
    depthScale: number;
    /** Space colonization: attractor count, kill distance and influence radius (metres), node step (metres). */
    attractors: number; kill: number; influence: number; step: number;
    /** + branches turn up toward the light, − they droop (willow). */
    gravitropism: number;
    /** Giant scaffold limbs grown off the trunk before the crown fills in (old-growth trees): how many. */
    limbs?: number;
  };
  branches: {
    /** Pipe model exponent (Leonardo ~2–2.5): parent r^n = Σ child r^n. */
    pipe: number;
    /** Radius of the finest twig, metres. */
    tipRadius: number;
  };
  leaves: {
    /** Leaf-cluster card texture (cut from the art or scanned botanical frond) with alpha; cells across × down in the atlas. */
    atlas: string; cells: [number, number];
    /** Cards per twig tip, card size (metres) and ±jitter. */
    perTip: number; size: number; sizeJitter: number;
    /** 0–1: share of inner crown branches that also carry a cluster (dense street and park crowns); default none. */
    inner?: number;
    /** Hanging strands (willow): cards hang down from the tips instead of facing out. */
    hang?: boolean;
    /** Card 3D silhouette shape: 'flat' (legacy quad), 'arch' (gently V-creased arched 3D frond), 'cross-arch' (paired intersecting arched sprays). */
    cardShape?: 'flat' | 'arch' | 'cross-arch';
    /** Arch/cup bend depth for 'arch'/'cross-arch' cards (fraction of card size, default 0.16). */
    archBend?: number;
    /** Optional explicit leaf tangent-space normal map URL. */
    normalMap?: string;
    /** Optional explicit leaf waxy-cuticle roughness map URL. */
    roughnessMap?: string;
    /** Auto-derive tangent normal + waxy roughness + alpha-dilated RGB from scanned albedo when explicit maps aren't set. */
    derivePbr?: boolean;
    /** Base foliage roughness (default 0.62 for botanical waxy leaves, 0.8 for matte stylized). */
    roughness?: number;
    /** Alpha cutout threshold (default 0.42). */
    alphaTest?: number;
    /** Per-instance subtle natural foliage tint variation across neighboring trees (0..0.35). */
    hueJitter?: number;
    /** Colour multiplier, light-through colour, and the glow from the art (bioluminescent species). */
    tint: number; transmission: number;
    glow?: { color: number; strength: number; beat: number };
  };
  bark: {
    map: string; normal?: string; roughnessMap?: string; tint: number;
    /** Glowing conduit veins in the bark (Cyber Forest). */
    veins?: { map: string; color: number; strength: number };
    /** Moss on the bark: up-facing limbs and the lower trunk, patchy in the crevices. */
    moss?: { color: number; amount: number };
    /** Glowing conduit cables (Cyber Forest): `count` cords spiral up the trunk, one along each of the `limbs` biggest limbs. */
    conduits?: { count: number; limbs?: number; radius: number; color: number; turns?: number };
  };
  wind: {
    /** 0 rigid … 1 floppy: trunk bow, branch sway, leaf flutter. */
    trunk: number; branch: number; flutter: number;
  };
  provenance: {
    /** The art this species was measured from, and the sources of its textures (with licence lines). */
    art: string[];
    textures?: { file: string; source: string; licence: string }[];
    /** Art-fidelity score per view (0–1), written by the fromArt fitter. */
    scores?: Record<string, number>;
  };
}

export type Species = TreeSpecies;

/** Crown radius (fraction of height) at height y (fraction), linearly between the profile's points; 0 outside. */
export function profileAt(profile: ProfilePoint[], y: number): number {
  if (!profile.length || y < profile[0].y || y > profile[profile.length - 1].y) return 0;
  for (let i = 0; i < profile.length - 1; i++) {
    const a = profile[i], b = profile[i + 1];
    if (y >= a.y && y <= b.y) { const t = (y - a.y) / Math.max(1e-6, b.y - a.y); return a.r + (b.r - a.r) * t; }
  }
  return profile[profile.length - 1].r;
}

/** Problems with a species document (empty = valid). */
export function validateSpecies(s: Species): string[] {
  const e: string[] = [];
  if (!(s.height > 0)) e.push('height must be > 0');
  if (s.trunk.crownBase < 0 || s.trunk.crownBase >= 1) e.push('trunk.crownBase must be in [0, 1)');
  const p = s.crown.profile;
  if (p.length < 2) e.push('crown.profile needs at least 2 points');
  for (let i = 1; i < p.length; i++) if (p[i].y <= p[i - 1].y) { e.push('crown.profile must rise in y'); break; }
  if (p.some((q) => q.r < 0)) e.push('crown.profile radii must be ≥ 0');
  if (s.crown.kill >= s.crown.influence) e.push('crown.kill must be smaller than crown.influence');
  if (s.crown.step <= 0) e.push('crown.step must be > 0');
  if (s.growth === 'conifer' && s.conifer) {
    if (!(s.conifer.whorls >= 3)) e.push('conifer.whorls must be ≥ 3');
    if (!(s.conifer.branchesPerWhorl >= 2)) e.push('conifer.branchesPerWhorl must be ≥ 2');
  }
  return e;
}

// ── grass (docs/plajah-vegetation.md §2.1, phase 3) ─────────────────────────────────────────────────────────────

/** A grass species: blades placed on the GPU from the world cell's own hash (grass/field.ts) — nothing stored per blade. */
export interface GrassSpecies {
  kind: 'grass';
  id: string;
  name: string;
  blade: {
    /** Metres, and ± fraction per blade. */
    height: number; heightJitter: number;
    /** Width at the base, metres. */
    width: number;
    /** Forward curl of the tip (fraction of the height it bows over). */
    curve: number;
    /** Lean away from the clump's centre, radians. */
    splay: number;
  };
  /** Blades per m² where the ground says this species grows at full strength. */
  density: number;
  /** Clumping: noise cell size (metres) and how strongly density and height follow it (0 even … 1 tufty). */
  clump: { size: number; strength: number };
  color: {
    base: number; mid: number; tip: number;
    /** ± brightness per blade. */
    jitter: number;
    /** Bright streak down the blade's middle (the art's striated blades), 0…1. */
    streak: number;
  };
  /** Glowing tips (bioluminescent grass): colour, strength, from what fraction of the blade up, and beat response. */
  glow?: { color: number; strength: number; from: number; beat: number };
  /** Light through the blade when seen against the light / edge-on, 0…1. */
  translucency: number;
  wind: {
    /** Lean in the wind (0 stiff … 1 limp). */
    sway: number;
    /** Quick per-blade flutter. */
    flutter: number;
  };
  provenance: { art: string[]; scores?: Record<string, number> };
}

export function validateGrass(s: GrassSpecies): string[] {
  const e: string[] = [];
  if (!(s.blade.height > 0)) e.push('blade.height must be > 0');
  if (!(s.blade.width > 0)) e.push('blade.width must be > 0');
  if (s.blade.heightJitter < 0 || s.blade.heightJitter >= 1) e.push('blade.heightJitter must be in [0, 1)');
  if (!(s.density > 0)) e.push('density must be > 0');
  if (s.clump.strength < 0 || s.clump.strength > 1) e.push('clump.strength must be in [0, 1]');
  if (!(s.clump.size > 0)) e.push('clump.size must be > 0');
  return e;
}

export type AnySpecies = TreeSpecies | GrassSpecies | PlantSpecies | FungusSpecies;

// ── plants (ferns, bushes, flowers — docs/plajah-vegetation.md §2.1, phase 3) ───────────────────────────────────

/** A small plant grown as one mesh per variant (plants/build.ts) and instanced (plants/field.ts). */
export interface PlantSpecies {
  kind: 'plant';
  id: string;
  name: string;
  /** vine: strands hanging DOWN from the origin (height = hanging length); crystal: a gnarled plant with gem leaves
   *  and crystal flowers; stump: a broken stump with resin blobs, crystal clusters, cables and bands; carnivore: a
   *  thick stalk carrying an open toothed jaw, tendrils, cables. */
  form: 'fern' | 'bush' | 'flower' | 'vine' | 'crystal' | 'stump' | 'carnivore';
  /** Overall height (m) and spread radius (m). */
  height: number; spread: number;
  /** Fern: fronds; bush: stems; flower: blooms. */
  count: number;
  /** Fern: leaflet pairs per frond; bush: leaves per stem; flower: petals per bloom. */
  parts: number;
  /** Leaf / leaflet / petal size (m). */
  leaf: number;
  color: { stem: number; leaf: number; tip: number; vein?: number };
  /** Glow (flower petals, glowing leaf edges), colour and strength, plus the beat response. */
  glow?: { color: number; strength: number; beat: number; center?: number };
  /** Cyber details: glowing cables, resin, crystals, metal bands (colours). */
  accents?: { cable?: number; resin?: number; crystal?: number; metal?: number };
  wind: { sway: number; flutter: number };
  provenance: { art: string[] };
}

export function validatePlant(s: PlantSpecies): string[] {
  const e: string[] = [];
  if (!(s.height > 0)) e.push('height must be > 0');
  if (!(s.spread > 0)) e.push('spread must be > 0');
  if (!(s.count >= 1)) e.push('count must be ≥ 1');
  if (!(s.parts >= 1)) e.push('parts must be ≥ 1');
  if (!(s.leaf > 0)) e.push('leaf must be > 0');
  return e;
}

// ── fungi (docs/plajah-vegetation.md §2.1, phase 4) ─────────────────────────────────────────────────────────────

/** A mushroom species: cap (surface of revolution), gills, stem (optionally twisted strands + glowing cables), roots,
 *  grown singly or as a cluster on a root ball, or as shelf brackets on a trunk (fungi/build.ts). */
export interface FungusSpecies {
  kind: 'fungus';
  id: string;
  name: string;
  form: 'cap' | 'shelf';
  cap: {
    /** Radius at the rim and dome height above the rim, metres (for the cluster's biggest member). */
    radius: number; height: number;
    /** 0 round dome … 1 flat top; how far the rim curls down (fraction of the radius); bulb: the cap swells past
     *  its equator and tucks back in (spore bulbs), 0…0.6. */
    flat: number; curl: number; bulb: number;
    /** Lumpy surface (fraction of the radius) and dark pits (spore pods). */
    lumps: number; pits: number;
  };
  gills: { count: number; depth: number };
  stem: {
    /** Height to the cap's underside and radius at the top / at the base (metres, biggest member). */
    height: number; radius: number; base: number;
    /** Twisted strands round the stem (0 = one smooth stem) and turns over its height; glowing cables round it. */
    strands: number; twist: number; cables: number;
    /** Lean of the top from vertical (fraction of the height) and bend. */
    lean: number;
  };
  roots: { count: number; reach: number };
  /** Cluster: members, spread (m), size falloff for the smaller ones, on a mossy root ball or straight from the ground. */
  cluster: { count: number; spread: number; falloff: number; ball: number };
  look: {
    capTop: number; capUnder: number; stem: number; root: number;
    /** Surface pattern on the cap: circuit traces (Cyber Forest), leopard spots (toadstool), none. */
    pattern: 'circuit' | 'spots' | 'none';
    patternColor: number;
    /** Jelly caps: light through the cap at the edges, 0…1; how shiny. */
    translucency: number; roughness: number;
    /** Glow of the pattern, the gills and the cables; beat response. */
    glow: { pattern: number; gills: number; cables: number; color: number; beat: number };
  };
  /** Spores drifting up from the caps (particles per mushroom, colour). */
  spores?: { count: number; color: number; rise: number };
  /** Gentle wobble when pushed (0 rigid … 1 jelly). */
  wobble: number;
  provenance: { art: string[]; scores?: Record<string, number> };
}

export function validateFungus(s: FungusSpecies): string[] {
  const e: string[] = [];
  if (!(s.cap.radius > 0)) e.push('cap.radius must be > 0');
  if (!(s.cap.height >= 0)) e.push('cap.height must be ≥ 0');
  if (s.cap.flat < 0 || s.cap.flat > 1) e.push('cap.flat must be in [0, 1]');
  if (s.cap.bulb < 0 || s.cap.bulb > 0.6) e.push('cap.bulb must be in [0, 0.6]');
  if (!(s.stem.radius > 0) || !(s.stem.base > 0)) e.push('stem radii must be > 0');
  if (s.form === 'cap' && !(s.stem.height > 0)) e.push('stem.height must be > 0 for capped mushrooms');
  if (!(s.cluster.count >= 1)) e.push('cluster.count must be ≥ 1');
  return e;
}
