// playkit/parts/families/tower.ts
//
// Plajah Native Architectural Skyscraper & High-Rise Family (Modern Downtown Detroit x Dense NYC).
// Built cleanly on playkit/parts closed-shell primitives so every tower is deterministic, watertight,
// outward-oriented, fast to build (~5–20 ms), lean in triangles (~2.5k–18k LOD0), shares tiled 500 px/m
// scanned PBR + world-space weathered TSL materials, and includes engineered subterranean foundations
// (slurry walls, multi-level basement slabs, core pit, mat slab, drilled bedrock caissons, and optional
// subway mezzanine knock-out) inside the toggleable `subterranean` group.
//
// Frame: footprint centred on (0, 0), street grade at y = 0, primary entrance facing +Z.
import { lathe, loft, piece, place, type Shell } from '../mesh';
import type { CollisionShape, GenContext, PartFamily, Piece, Socket, V2, V3 } from '../types';
import { num, str } from './common';

export const TOWER_STYLES = [
  // Original 12 Detroit x NYC styles (IPT-001 .. IPT-100)
  'detroit_art_deco',
  'detroit_beaux_arts',
  'detroit_albert_kahn',
  'detroit_modern_revival',
  'nyc_prewar_setback',
  'nyc_midtown_curtain',
  'nyc_supertall_taper',
  'nyc_slender_pencil',
  'nyc_diagrid_tech',
  'nyc_cast_iron_loft',
  'nyc_brutalist_civic',
  'nyc_cantilever_mixed',
  // 5 Singapore & Modern China Glass-and-Steel styles (IPT-101 .. IPT-150)
  'sg_biophilic_sky_garden',
  'sg_skybridge_twin',
  'cn_twisting_supertall',
  'cn_lattice_megatall',
  'cn_stepped_tech_campus',
  // 5 Modern London, Europe & Transatlantic Art Deco styles (IPT-151 .. IPT-200)
  'ldn_tapered_shard',
  'ldn_diagrid_gherkin',
  'ldn_structural_exoskeleton',
  'eu_haussmann_modern',
  'eu_art_deco_cathedral',
  // 6 1920s-1940s Ornate Art Deco & Neo-Gothic Skyscraper styles (IPT-201 .. IPT-300)
  'gothic_1920s_cathedral_tower',
  'gothic_1930s_collegiate_spire',
  'deco_1920s_chrysler_crown',
  'deco_1920s_black_gold_radiator',
  'deco_1930s_rockefeller_slab',
  'deco_1940s_streamline_monument',
  // 4 Great Catholic Cathedral architectural traditions (IPT-301 .. IPT-325)
  'cathedral_french_high_gothic',
  'cathedral_german_twin_spire',
  'cathedral_italian_duomo_dome',
  'cathedral_romanesque_basilica',
] as const;
export type TowerStyle = (typeof TOWER_STYLES)[number];

export const TOWER_PLANS = [
  'rect', 'chamfer', 'octagon', 'L', 'U', 'H', 'cross', 'taper', 'shift', 'twin_podium', 'twist', 'ovoid',
] as const;
export type TowerPlan = (typeof TOWER_PLANS)[number];

export const TOWER_CROWNS = [
  'spire', 'ziggurat', 'sloped', 'diagrid_crown', 'lantern', 'parapet_fin', 'mansard', 'cantilever_deck', 'dome_cupola', 'open_frame',
  'crystal_shards', 'skybridge_park', 'ovoid_dome',
  'sunburst_deco', 'gothic_pinnacles', 'cathedral_twin_spires', 'cathedral_basilica_dome',
] as const;
export type TowerCrown = (typeof TOWER_CROWNS)[number];

export const TOWER_WALLS = [
  'limestone', 'carved_limestone', 'gothic_stone', 'travertine', 'aged_granite', 'marble', 'sandstone',
  'brick_red', 'brick_buff', 'brick_brown', 'terracotta', 'terracotta_red', 'timber_louver',
  'precast', 'boardformed', 'concrete', 'stucco', 'granite', 'metal_panel', 'champagne_metal', 'gunmetal', 'curtain',
] as const;

export const TOWER_TRIMS = [
  'limestone', 'carved_limestone', 'gothic_stone', 'travertine', 'aged_granite', 'marble', 'sandstone', 'cast_stone', 'granite',
  'terracotta', 'terracotta_red', 'timber_louver', 'bronze', 'champagne_metal', 'copper_bright', 'gold_trim', 'copper_patina',
  'gunmetal', 'steel_frame', 'titanium', 'metal_dark', 'precast', 'boardformed',
] as const;

export const TOWER_GLASS = [
  'glass', 'glass_blue', 'glass_cerulean', 'glass_emerald', 'glass_teal', 'glass_warm', 'glass_silver', 'glass_obsidian', 'stained_glass',
] as const;
export const TOWER_ACCENTS = [
  'bronze', 'champagne_metal', 'copper_bright', 'gold_trim', 'titanium', 'steel_frame', 'gunmetal', 'copper_patina', 'metal_dark', 'alu', 'terracotta_red', 'timber_louver',
] as const;
export const TOWER_BASES = ['colonnade', 'storefront', 'marquee_lobby', 'rusticated_plinth', 'sunken_plaza'] as const;
export const TOWER_WEATHERS = ['light', 'moderate', 'heavy', 'patina'] as const;

// ── Closed-shell geometric helpers ────────────────────────────────────────────────────────────────────────

function box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): Shell | null {
  const ax = Math.min(x0, x1), bx = Math.max(x0, x1);
  const ay = Math.min(y0, y1), by = Math.max(y0, y1);
  const az = Math.min(z0, z1), bz = Math.max(z0, z1);
  if (bx - ax < 0.03 || by - ay < 0.03 || bz - az < 0.03) return null;
  const ring = (y: number): V3[] => [[ax, y, az], [bx, y, az], [bx, y, bz], [ax, y, bz]];
  return loft([ring(ay), ring(by)]);
}

function prismPoly(poly: V2[], y0: number, y1: number): Shell | null {
  if (poly.length < 3 || y1 - y0 < 0.03) return null;
  const lo = poly.map(([x, z]) => [x, y0, z] as V3);
  const hi = poly.map(([x, z]) => [x, y1, z] as V3);
  return loft([lo, hi]);
}

function taperPrism(polyBot: V2[], polyTop: V2[], y0: number, y1: number): Shell | null {
  if (polyBot.length < 3 || polyBot.length !== polyTop.length || y1 - y0 < 0.03) return null;
  const lo = polyBot.map(([x, z]) => [x, y0, z] as V3);
  const hi = polyTop.map(([x, z]) => [x, y1, z] as V3);
  return loft([lo, hi]);
}

/** Closed rectangular strut connecting 3D points A -> B with thickness t. */
function beam(a: V3, b: V3, w: number, d = w): Shell | null {
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
  const L = Math.hypot(dx, dy, dz);
  if (L < 0.08 || w < 0.03 || d < 0.03) return null;
  const tx = dx / L, ty = dy / L, tz = dz / L;
  // Choose a stable up reference not parallel to t
  const ref: V3 = Math.abs(ty) < 0.92 ? [0, 1, 0] : [1, 0, 0];
  let ux = ty * ref[2] - tz * ref[1];
  let uy = tz * ref[0] - tx * ref[2];
  let uz = tx * ref[1] - ty * ref[0];
  const ul = Math.hypot(ux, uy, uz) || 1;
  ux /= ul; uy /= ul; uz /= ul;
  const vx = ty * uz - tz * uy;
  const vy = tz * ux - tx * uz;
  const vz = tx * uy - ty * ux;
  const hw = w * 0.5, hd = d * 0.5;
  const ring = (p: V3): V3[] => [
    [p[0] - ux * hw - vx * hd, p[1] - uy * hw - vy * hd, p[2] - uz * hw - vz * hd],
    [p[0] + ux * hw - vx * hd, p[1] + uy * hw - vy * hd, p[2] + uz * hw - vz * hd],
    [p[0] + ux * hw + vx * hd, p[1] + uy * hw + vy * hd, p[2] + uz * hw + vz * hd],
    [p[0] - ux * hw + vx * hd, p[1] - uy * hw + vy * hd, p[2] - uz * hw + vz * hd],
  ];
  return loft([ring(a), ring(b)]);
}

function scalePoly(poly: V2[], sx: number, sz: number, ox = 0, oz = 0): V2[] {
  return poly.map(([x, z]) => [x * sx + ox, z * sz + oz] as V2);
}

function rectPoly(hw: number, hd: number, ox = 0, oz = 0): V2[] {
  return [[-hw + ox, hd + oz], [hw + ox, hd + oz], [hw + ox, -hd + oz], [-hw + ox, -hd + oz]];
}

function chamferPoly(hw: number, hd: number, cut: number, ox = 0, oz = 0): V2[] {
  const c = Math.min(cut, hw * 0.42, hd * 0.42);
  if (c < 0.4) return rectPoly(hw, hd, ox, oz);
  return [
    [-hw + c + ox, hd + oz],
    [hw - c + ox, hd + oz],
    [hw + ox, hd - c + oz],
    [hw + ox, -hd + c + oz],
    [hw - c + ox, -hd + oz],
    [-hw + c + ox, -hd + oz],
    [-hw + ox, -hd + c + oz],
    [-hw + ox, hd - c + oz],
  ];
}

function octagonPoly(hw: number, hd: number, ox = 0, oz = 0): V2[] {
  const c = Math.min(hw, hd) * 0.42;
  return chamferPoly(hw, hd, c, ox, oz);
}

interface SubBox { ox: number; oz: number; hw: number; hd: number }

/** Decompose complex architectural footprints (L, U, H, cross, twin) into clean non-overlapping structural wings.
 *  CRITICAL: Upper tiers NEVER switch to a centered box that overhangs an open L/U/H cutout! Every upper tier either
 *  preserves the L/U/H/cross wing plan (shrinking strictly inside the tier below) or stays anchored strictly on top of
 *  the solid structural mass below it. */
function planWings(plan: TowerPlan, hw: number, hd: number, tierIdx: number, _tiers: number): SubBox[] {
  // Tier 0 establishes the full L / U / H courtyard massing; upper tiers (tierIdx >= 1) shrink strictly
  // symmetrically around the solid corner/spine anchor (set at end of tier 0) so ZERO overhang can ever occur!
  if (plan === 'L' && tierIdx === 0) {
    const wBar = hw * 0.56;
    const dBar = hd * 0.56;
    return [
      { ox: 0, oz: hd - dBar, hw, hd: dBar },
      { ox: -hw + wBar, oz: -dBar, hw: wBar, hd: hd - dBar },
    ];
  }
  if (plan === 'U' && tierIdx === 0) {
    const wLeg = hw * 0.34;
    const dBack0 = hd * 0.48;
    return [
      { ox: 0, oz: -hd + dBack0, hw, hd: dBack0 },
      { ox: -hw + wLeg, oz: dBack0, hw: wLeg, hd: hd - dBack0 },
      { ox: hw - wLeg, oz: dBack0, hw: wLeg, hd: hd - dBack0 },
    ];
  }
  if (plan === 'H' && tierIdx === 0) {
    const wWing = hw * 0.34;
    const dBridge0 = hd * 0.48;
    return [
      { ox: -hw + wWing, oz: 0, hw: wWing, hd },
      { ox: hw - wWing, oz: 0, hw: wWing, hd },
      { ox: 0, oz: 0, hw: hw - 2 * wWing + 0.25, hd: dBridge0 },
    ];
  }
  if (plan === 'cross') {
    const armW = hw * 0.58;
    const armD = hd * 0.58;
    if (tierIdx >= 2) {
      return [{ ox: 0, oz: 0, hw: armW * 0.96, hd: armD * 0.96 }];
    }
    return [
      { ox: 0, oz: 0, hw: armW, hd },
      { ox: -hw + (hw - armW) * 0.5, oz: 0, hw: (hw - armW) * 0.5 + 0.2, hd: armD },
      { ox: hw - (hw - armW) * 0.5, oz: 0, hw: (hw - armW) * 0.5 + 0.2, hd: armD },
    ];
  }
  if (plan === 'twin_podium' && tierIdx >= 0) {
    const gap = Math.max(2.2, hw * 0.16);
    const towerHw = (hw - gap * 0.5) * 0.5;
    if (towerHw >= 4.2) {
      return [
        { ox: -hw + towerHw, oz: 0, hw: towerHw, hd: hd * 0.88 },
        { ox: hw - towerHw, oz: 0, hw: towerHw, hd: hd * 0.88 },
      ];
    }
  }
  return [{ ox: 0, oz: 0, hw, hd }];
}

function rotatePoly(poly: V2[], rad: number, ox = 0, oz = 0): V2[] {
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return poly.map(([x, z]) => {
    const rx = x - ox;
    const rz = z - oz;
    return [ox + rx * c - rz * s, oz + rx * s + rz * c] as V2;
  });
}

function regularPoly(n: number, rx: number, rz: number, ox = 0, oz = 0, rotOffset = 0): V2[] {
  const pts: V2[] = [];
  for (let i = 0; i < n; i++) {
    // Counter-clockwise in (x, z) matching rectPoly so loft() produces strictly outward-oriented manifold shells!
    const a = rotOffset - (i * Math.PI * 2) / n;
    pts.push([ox + Math.cos(a) * rx, oz + Math.sin(a) * rz]);
  }
  return pts;
}

function tierPoly(plan: TowerPlan, hw: number, hd: number, ox = 0, oz = 0): V2[] {
  if (plan === 'octagon' || plan === 'twist') return octagonPoly(hw, hd, ox, oz);
  if (plan === 'ovoid') return regularPoly(10, hw, hd, ox, oz, Math.PI / 10);
  if (plan === 'chamfer' || plan === 'taper') return chamferPoly(hw, hd, Math.min(hw, hd) * 0.22, ox, oz);
  return rectPoly(hw, hd, ox, oz);
}

// ── Tower Part Family Definition ──────────────────────────────────────────────────────────────────────────

export const TOWER: PartFamily = {
  id: 'tower',
  version: 1,
  label: 'Skyscraper Tower',
  category: 'building',
  budget: 'tower',
  blurb: 'Parametric Detroit x NYC skyscraper with multi-tier setbacks, structural fins/diagrids, articulated skyline crown, weathered 500 px/m PBR materials, and engineered subterranean foundations.',
  words: ['tower', 'skyscraper', 'highrise', 'art deco', 'supertall', 'midtown', 'detroit', 'nyc', 'diagrid', 'office tower', 'condo tower'],
  requiredSockets: ['ground'],
  params: [
    { key: 'style', label: 'Architectural Style', kind: 'choice', options: [...TOWER_STYLES], def: 'detroit_art_deco' },
    { key: 'plan', label: 'Floor Plan Geometry', kind: 'choice', options: [...TOWER_PLANS], def: 'chamfer' },
    { key: 'crown', label: 'Crown & Skyline', kind: 'choice', options: [...TOWER_CROWNS], def: 'ziggurat' },
    { key: 'wall', label: 'Primary Cladding', kind: 'choice', options: [...TOWER_WALLS], def: 'limestone' },
    { key: 'trim', label: 'Trim & Base Stone', kind: 'choice', options: [...TOWER_TRIMS], def: 'granite' },
    { key: 'glass', label: 'Curtain Glazing', kind: 'choice', options: [...TOWER_GLASS], def: 'glass_blue' },
    { key: 'accent', label: 'Metalwork / Mullions', kind: 'choice', options: [...TOWER_ACCENTS], def: 'bronze' },
    { key: 'width', label: 'Frontage Width', kind: 'number', min: 14, max: 78, step: 0.5, def: 34, unit: 'm' },
    { key: 'depth', label: 'Lot Depth', kind: 'number', min: 14, max: 68, step: 0.5, def: 30, unit: 'm' },
    { key: 'floors', label: 'Total Storeys', kind: 'number', min: 8, max: 92, step: 1, def: 34 },
    { key: 'floorH', label: 'Typical Floor Height', kind: 'number', min: 3.2, max: 4.6, step: 0.05, def: 3.7, unit: 'm' },
    { key: 'podiumFloors', label: 'Podium Storeys', kind: 'number', min: 1, max: 5, step: 1, def: 2 },
    { key: 'podiumH', label: 'Lobby Height', kind: 'number', min: 4.6, max: 7.2, step: 0.1, def: 5.8, unit: 'm' },
    // the tower's share of the lot above the podium: 1 = the shaft rises flush from the base (as before); 0.55 = a slim tower set back on a broad
    // retail / atrium podium that fills the block (width and depth are the podium's)
    { key: 'shaftScale', label: 'Tower Share of Podium', kind: 'number', min: 0.45, max: 1, step: 0.01, def: 1 },
    { key: 'tiers', label: 'Setback Tiers', kind: 'number', min: 1, max: 5, step: 1, def: 3 },
    { key: 'setbackRatio', label: 'Setback Taper Ratio', kind: 'number', min: 0.54, max: 0.92, step: 0.02, def: 0.78 },
    { key: 'bay', label: 'Structural Bay', kind: 'number', min: 2.8, max: 7.4, step: 0.1, def: 4.4, unit: 'm' },
    { key: 'finDepth', label: 'Vertical Fin Projection', kind: 'number', min: 0, max: 0.95, step: 0.05, def: 0.35, unit: 'm' },
    { key: 'spandrelRatio', label: 'Spandrel Share', kind: 'number', min: 0.20, max: 0.52, step: 0.02, def: 0.32 },
    { key: 'mechFloor', label: 'Mid-Tower Mechanical Band', kind: 'bool', def: true },
    { key: 'diagrid', label: 'Exterior Structural Diagrid', kind: 'bool', def: false },
    { key: 'cantilever', label: 'Cantilevered Sky-Terraces', kind: 'bool', def: false },
    { key: 'gargoyles', label: 'Carved Stone Gargoyles / Eagles', kind: 'bool', def: false },
    { key: 'flyingButtresses', label: 'Gothic Stone Flying Buttresses', kind: 'bool', def: false },
    { key: 'spireH', label: 'Spire / Mast Height', kind: 'number', min: 0, max: 65, step: 1, def: 18, unit: 'm' },
    { key: 'baseStyle', label: 'Street-Level Base', kind: 'choice', options: [...TOWER_BASES], def: 'marquee_lobby' },
    { key: 'basementLevels', label: 'Subterranean Levels', kind: 'number', min: 1, max: 5, step: 1, def: 3 },
    { key: 'caissonDepth', label: 'Bedrock Caisson Depth', kind: 'number', min: 8, max: 36, step: 1, def: 20, unit: 'm' },
    { key: 'subwayLink', label: 'Subway Mezzanine Knock-Out', kind: 'bool', def: false },
    { key: 'weather', label: 'Weathering Grade', kind: 'choice', options: [...TOWER_WEATHERS], def: 'moderate' },
    { key: 'includeSubterranean', label: 'Include Subterranean Geometry', kind: 'bool', def: true },
  ],
  name: (p) => {
    const labelMap: Record<string, string> = {
      detroit_art_deco: 'Detroit Art Deco Tower',
      detroit_beaux_arts: 'Detroit Beaux-Arts High-Rise',
      detroit_albert_kahn: 'Kahn Daylight Frame Tower',
      detroit_modern_revival: 'Modern Detroit Glass Tower',
      nyc_prewar_setback: 'Prewar Setback Skyscraper',
      nyc_midtown_curtain: 'Midtown Curtain-Wall Tower',
      nyc_supertall_taper: 'Tapered Supertall Spire',
      nyc_slender_pencil: 'Slender Pencil Supertall',
      nyc_diagrid_tech: 'Diagrid Exoskeleton Tower',
      nyc_cast_iron_loft: 'Cast-Iron Loft Tower',
      nyc_brutalist_civic: 'Brutalist Precast Tower',
      nyc_cantilever_mixed: 'Cantilevered Sky-Terrace Tower',
      sg_biophilic_sky_garden: 'Singapore Biophilic Sky-Garden Tower',
      sg_skybridge_twin: 'Marina Skybridge Twin Tower',
      cn_twisting_supertall: 'Twisting Helical Supertall',
      cn_lattice_megatall: 'Diamond-Lattice Megatall',
      cn_stepped_tech_campus: 'Cantilevered Tech Sky-Campus',
      ldn_tapered_shard: 'London Crystalline Shard Spire',
      ldn_diagrid_gherkin: 'London Ovoid Diagrid Tower',
      ldn_structural_exoskeleton: 'High-Tech Steel Exoskeleton Tower',
      eu_haussmann_modern: 'European Marble & Mansard Tower',
      eu_art_deco_cathedral: 'Transatlantic Art Deco Cathedral',
      gothic_1920s_cathedral_tower: '1920s Neo-Gothic Cathedral Skyscraper',
      gothic_1930s_collegiate_spire: '1930s Collegiate Gothic Stone Spire',
      deco_1920s_chrysler_crown: '1920s Jazz Age Sunburst Art Deco Tower',
      deco_1920s_black_gold_radiator: '1920s Black-and-Gold Ornate Art Deco Tower',
      deco_1930s_rockefeller_slab: '1930s Stepped Limestone Art Deco Tower',
      deco_1940s_streamline_monument: '1940s Monumental Art Deco Stone Tower',
      cathedral_french_high_gothic: 'French High Gothic Catholic Cathedral',
      cathedral_german_twin_spire: 'German Twin-Spire Gothic Catholic Cathedral',
      cathedral_italian_duomo_dome: 'Italian Renaissance & Marble Catholic Duomo',
      cathedral_romanesque_basilica: 'Romanesque-Byzantine Stone Catholic Basilica',
    };
    return `${labelMap[str(p, 'style')] ?? 'Ironport Tower'}, ${num(p, 'floors')}F`;
  },
  generate: generateTower,
};

function generateTower(p: Record<string, number | string | boolean>, ctx: GenContext) {
  const style = str(p, 'style') as TowerStyle;
  const plan = str(p, 'plan') as TowerPlan;
  const crown = str(p, 'crown') as TowerCrown;
  const wallKey = str(p, 'wall');
  const trimKey = str(p, 'trim');
  const glassKey = str(p, 'glass');
  const accentKey = str(p, 'accent');
  const baseStyle = str(p, 'baseStyle');

  const curtain = wallKey === 'curtain';
  const wallMat = curtain ? 'b_spandrel' : `b_${wallKey}`;
  const trimMat = `b_${trimKey}`;
  const glassMat = `b_${glassKey}`;
  const accentMat = `b_${accentKey}`;
  const roofMat = 'b_roof';

  const W = num(p, 'width');
  const D = num(p, 'depth');
  const hw = W * 0.5;
  const hd = D * 0.5;
  const totalFloors = Math.max(8, Math.round(num(p, 'floors')));
  const floorH = num(p, 'floorH');
  const podiumFloors = Math.min(Math.max(1, Math.round(num(p, 'podiumFloors'))), Math.floor(totalFloors * 0.35));
  const podiumH = num(p, 'podiumH');
  const tiers = Math.max(1, Math.min(5, Math.round(num(p, 'tiers'))));
  const setbackRatio = num(p, 'setbackRatio');
  const bay = num(p, 'bay');
  const finDepth = num(p, 'finDepth');
  const spandrelRatio = num(p, 'spandrelRatio');
  const mechFloor = Boolean(p.mechFloor);
  const hasDiagrid = Boolean(p.diagrid);
  const hasCantilever = Boolean(p.cantilever);
  const hasGargoyles = Boolean(p.gargoyles);
  const hasFlyingButtresses = Boolean(p.flyingButtresses);
  const spireH = num(p, 'spireH');
  const basementLevels = Math.max(1, Math.round(num(p, 'basementLevels')));
  const caissonDepth = num(p, 'caissonDepth');
  const subwayLink = Boolean(p.subwayLink);
  const includeSubterranean = p.includeSubterranean !== false;

  const detail = ctx.detail;
  const full = detail >= 1;
  const mid = detail >= 0.5;

  const pieces: Piece[] = [];
  const add = (name: string, mat: string, sh: Shell | null, opts?: { minor?: boolean; asym?: boolean; group?: string }) => {
    if (!sh || sh.indices.length === 0) return;
    pieces.push(piece(name, mat, sh, opts));
  };

  // ── Sculpted Closed-Shell Gothic & Art Deco Architectural Ornament Helpers ──

  /** Projecting 3D carved stone gargoyle / grotesque chimera (or winged Art Deco eagle) jutting from cornice corners! */
  const addGargoyle = (tag: string, mat: string, x: number, y: number, z: number, dx: number, dz: number, sc = 1.0) => {
    const L = Math.hypot(dx, dz) || 1;
    const ux = dx / L, uz = dz / L;
    const rx = -uz, rz = ux;
    // Carved corbel bracket anchored into masonry wall
    add(`${tag}-corb`, mat, beam([x - ux * 0.4 * sc, y - 0.55 * sc, z - uz * 0.4 * sc], [x + ux * 1.15 * sc, y - 0.08 * sc, z + uz * 1.15 * sc], 0.52 * sc, 0.58 * sc), { minor: true });
    // Crouched stone torso & projecting waterspout snout/neck
    add(`${tag}-body`, mat, beam([x, y, z], [x + ux * 1.85 * sc, y + 0.24 * sc, z + uz * 1.85 * sc], 0.46 * sc, 0.50 * sc), { minor: true });
    // Swept sculpted gothic dragon/eagle stone wings (left + right closed angled wing blades!)
    add(`${tag}-wl`, mat, beam(
      [x + ux * 0.35 * sc + rx * 0.18 * sc, y + 0.16 * sc, z + uz * 0.35 * sc + rz * 0.18 * sc],
      [x - ux * 0.32 * sc + rx * 1.18 * sc, y + 1.12 * sc, z - uz * 0.32 * sc + rz * 1.18 * sc],
      0.24 * sc, 0.46 * sc,
    ), { minor: true });
    add(`${tag}-wr`, mat, beam(
      [x + ux * 0.35 * sc - rx * 0.18 * sc, y + 0.16 * sc, z + uz * 0.35 * sc - rz * 0.18 * sc],
      [x - ux * 0.32 * sc - rx * 1.18 * sc, y + 1.12 * sc, z - uz * 0.32 * sc - rz * 1.18 * sc],
      0.24 * sc, 0.46 * sc,
    ), { minor: true });
    // Sculpted crested head / beak finial
    add(`${tag}-hd`, mat, beam([x + ux * 1.68 * sc, y + 0.22 * sc, z + uz * 1.68 * sc], [x + ux * 2.28 * sc, y + 0.48 * sc, z + uz * 2.28 * sc], 0.34 * sc, 0.34 * sc), { minor: true });
  };

  /** Carved Gothic octagonal stone turret pinnacle with crocketted needle spirelet */
  const addPinnacle = (tag: string, mat: string, x: number, y: number, z: number, r: number, h: number, minor = false) => {
    const segs = full ? 6 : 4;
    const baseH = h * 0.42;
    const prof: V2[] = [
      [0, 0],
      [r * 1.15, 0],
      [r * 1.15, baseH * 0.22],
      [r, baseH * 0.28],
      [r, baseH],
      [r * 1.12, baseH + 0.22],
      [r * 0.84, baseH + 0.35],
      [r * 0.42, baseH + (h - baseH) * 0.58],
      [r * 0.16, h * 0.94],
      [0, h],
    ];
    add(tag, mat, place(lathe(prof, segs), { t: [x, y, z] }), { minor });
  };

  /** Authentic Gothic stone flying buttress: stepped outer stone pier + pinnacle + dual angled stone flyers */
  const addFlyingButtress = (tag: string, mat: string, inX: number, inZ: number, outX: number, outZ: number, yBot: number, yTop: number) => {
    const pW = Math.max(0.85, Math.min(1.85, Math.hypot(outX - inX, outZ - inZ) * 0.36));
    const pierTop = yBot + (yTop - yBot) * 0.88;
    // Stepped outer stone pier
    add(`${tag}-p1`, mat, box(outX - pW * 0.65, yBot, outZ - pW * 0.65, outX + pW * 0.65, yBot + (pierTop - yBot) * 0.55, outZ + pW * 0.65));
    add(`${tag}-p2`, mat, box(outX - pW * 0.52, yBot + (pierTop - yBot) * 0.52, outZ - pW * 0.52, outX + pW * 0.52, pierTop, outZ + pW * 0.52));
    // Crown pinnacle atop outer buttress pier (adds counter-weight thrust just like real Gothic cathedrals!)
    addPinnacle(`${tag}-pin`, mat, outX, pierTop, outZ, pW * 0.58, Math.max(3.6, (yTop - yBot) * 0.28), !full);
    // Upper & lower angled stone flying-buttress arches spanning outer pier -> upper clerestory/tower wall
    const archThick = Math.max(0.45, pW * 0.48);
    add(`${tag}-fly1`, mat, beam([outX, pierTop - 0.6, outZ], [inX, yTop - 0.5, inZ], archThick, archThick * 1.45));
    if (full) {
      add(`${tag}-fly2`, mat, beam([outX, yBot + (pierTop - yBot) * 0.56, outZ], [inX, yBot + (yTop - yBot) * 0.72, inZ], archThick * 0.85, archThick * 1.2), { minor: true });
    }
  };

  /** Sculpted circular Gothic Rose Window with carved stone wheel tracery clearly proud in front of deep leaded stained glass */
  const addRoseWindow = (tag: string, stoneMat: string, cx: number, cy: number, cz: number, r: number, axis: 'z+' | 'z-' | 'x+' | 'x-') => {
    const segs = full ? 16 : 10;
    const diskThick = 0.48;
    const diskProf: V2[] = [[0, 0], [r, 0], [r, diskThick], [0, diskThick]];
    const ringProf: V2[] = [[0, 0], [r * 1.16, 0], [r * 1.16, diskThick * 1.05], [0, diskThick * 1.05]];
    const rot: V3 = axis === 'z+' ? [Math.PI / 2, 0, 0] : axis === 'z-' ? [-Math.PI / 2, 0, 0] : axis === 'x+' ? [0, 0, -Math.PI / 2] : [0, 0, Math.PI / 2];
    const pushOut = axis === 'z+' ? [0, 0, 0.18] : axis === 'z-' ? [0, 0, -0.18] : axis === 'x+' ? [0.18, 0, 0] : [-0.18, 0, 0];
    // Outer stone surround collar (0.50m) + deep leaded stained-glass disc proud at 0.66m + carved stone wheel tracery proud at 0.74m!
    add(`${tag}-ring`, stoneMat, place(lathe(ringProf, segs), { r: rot, t: [cx, cy, cz] }));
    add(`${tag}-glass`, 'b_stained_glass', place(lathe(diskProf, segs), { r: rot, t: [cx + pushOut[0], cy, cz + pushOut[2]] }));
    // Carved Gothic stone wheel tracery spokes + inner tracery ring + central oculus cleanly IN FRONT of glass face!
    if (mid) {
      const spokes = full ? 10 : 6;
      const frontOff = 0.18 + diskThick + 0.08;
      const sx = axis === 'z+' ? frontOff : axis === 'z-' ? -frontOff : 0;
      const sz = axis === 'x+' ? frontOff : axis === 'x-' ? -frontOff : 0;
      const spokeThick = Math.max(0.22, r * 0.062);
      for (let k = 0; k < spokes; k++) {
        const a = (k * Math.PI) / spokes;
        const c = Math.cos(a) * r * 1.02, s = Math.sin(a) * r * 1.02;
        if (axis === 'z+' || axis === 'z-') {
          add(`${tag}-sp${k}`, stoneMat, beam([cx - c, cy - s, cz + sx], [cx + c, cy + s, cz + sx], spokeThick), { minor: true });
        } else {
          add(`${tag}-sp${k}`, stoneMat, beam([cx + sz, cy - s, cz - c], [cx + sz, cy + s, cz + c], spokeThick), { minor: true });
        }
      }
      // Inner carved trefoil/quatrefoil traceried ring & central stone oculus boss proud of glass
      add(`${tag}-hub`, stoneMat, place(lathe([[0, 0], [r * 0.24, 0], [r * 0.24, diskThick * 1.45], [0, diskThick * 1.45]], 10), { r: rot, t: [cx + pushOut[0], cy, cz + pushOut[2]] }), { minor: true });
      // Mid-radius Gothic tracery ring segments connecting the spokes
      const midR = r * 0.62;
      const ringSegs = full ? 10 : 6;
      for (let k = 0; k < ringSegs; k++) {
        const a0 = (k * Math.PI * 2) / ringSegs;
        const a1 = ((k + 1) * Math.PI * 2) / ringSegs;
        if (axis === 'z+' || axis === 'z-') {
          add(`${tag}-mr${k}`, stoneMat, beam([cx + Math.cos(a0) * midR, cy + Math.sin(a0) * midR, cz + sx], [cx + Math.cos(a1) * midR, cy + Math.sin(a1) * midR, cz + sx], spokeThick * 0.85), { minor: true });
        } else {
          add(`${tag}-mr${k}`, stoneMat, beam([cx + sz, cy + Math.sin(a0) * midR, cz + Math.cos(a0) * midR], [cx + sz, cy + Math.sin(a1) * midR, cz + Math.cos(a1) * midR], spokeThick * 0.85), { minor: true });
        }
      }
    }
  };

  /** Sacred gilded Catholic Latin Cross crowning cathedral spires, gables & domes */
  const addCathedralCross = (tag: string, mat: string, x: number, y: number, z: number, h: number) => {
    const t = Math.max(0.24, h * 0.085);
    add(`${tag}-v`, mat, box(x - t * 0.5, y, z - t * 0.5, x + t * 0.5, y + h, z + t * 0.5));
    add(`${tag}-h`, mat, box(x - h * 0.34, y + h * 0.66 - t * 0.5, z - t * 0.5, x + h * 0.34, y + h * 0.66 + t * 0.5, z + t * 0.5));
  };

  /** Watertight pitched gable cathedral roof running along Z or X axis */
  const addGableRoof = (tag: string, mat: string, cx: number, cz: number, spanW: number, lenL: number, yEave: number, ridgeH: number, alongZ: boolean) => {
    const hwR = spanW * 0.5, hlR = lenL * 0.5;
    if (alongZ) {
      const r0: V3[] = [[cx - hwR, yEave, cz - hlR], [cx + hwR, yEave, cz - hlR], [cx, yEave + ridgeH, cz - hlR]];
      const r1: V3[] = [[cx - hwR, yEave, cz + hlR], [cx + hwR, yEave, cz + hlR], [cx, yEave + ridgeH, cz + hlR]];
      add(tag, mat, loft([r0, r1]));
    } else {
      const r0: V3[] = [[cx - hlR, yEave, cz + hwR], [cx - hlR, yEave, cz - hwR], [cx - hlR, yEave + ridgeH, cz]];
      const r1: V3[] = [[cx + hlR, yEave, cz + hwR], [cx + hlR, yEave, cz - hwR], [cx + hlR, yEave + ridgeH, cz]];
      add(tag, mat, loft([r0, r1]));
    }
  };

  // =========================================================================
  // MONUMENTAL CATHOLIC CATHEDRAL GENERATOR (All-Stone Grand Architecture!)
  // =========================================================================
  const isCathedral = style.startsWith('cathedral_');
  let peakY = 40;

  if (isCathedral) {
    const stoneMat = wallKey === 'curtain' ? 'b_carved_limestone' : wallMat;
    const roofPitchMat = style === 'cathedral_italian_duomo_dome' ? 'b_terracotta' : style === 'cathedral_romanesque_basilica' ? 'b_copper_patina' : 'b_slate';
    const crossMat = 'b_gold_trim';
    // Florence Duomo -> terracotta dome; Sacré-Cœur white marble -> sculpted white stone domes; others -> true weathered verdigris copper!
    const domeMat = style === 'cathedral_italian_duomo_dome'
      ? (trimKey === 'terracotta' ? 'b_terracotta' : wallKey === 'travertine' ? 'b_aged_granite' : 'b_copper_patina')
      : (wallKey === 'marble' ? stoneMat : 'b_copper_patina');

    // Grand cruciform cathedral proportions scaled cleanly to lot W (width across transepts) x D (length West->East)
    const cathW = Math.max(26, W);
    const cathD = Math.max(38, D);
    const cHw = cathW * 0.5;
    const cHd = cathD * 0.5;
    const naveH = Math.max(22, Math.min(46, totalFloors * 1.12));
    const aisleH = naveH * 0.52;
    const naveHw = Math.max(5.2, cHw * 0.34);
    const aisleHw = Math.max(8.5, cHw * 0.64);
    const ridgeH = style === 'cathedral_italian_duomo_dome' ? naveH * 0.24 : naveH * 0.42;
    const naveFrontZ = cHd * 0.90;
    const naveBackZ = -cHd * 0.72;
    const crossingZ = -cHd * 0.14;
    const transeptHd = Math.max(5.5, cHd * 0.17);
    const transeptHw = cHw * 0.96;

    // 1. Monumental Stepped Stone Parvis Plinth & Grounding Skirt (zero floating corners!)
    add('cath-skirt', 'b_aged_granite', box(-cHw * 1.04, -2.4, -cHd * 1.04, cHw * 1.04, 0.65, cHd * 1.04));
    add('cath-steps-1', trimMat, box(-aisleHw * 0.95, 0.65, naveFrontZ - 1.0, aisleHw * 0.95, 1.35, cHd * 1.02));
    add('cath-steps-2', trimMat, box(-aisleHw * 0.85, 1.35, naveFrontZ - 0.5, aisleHw * 0.85, 2.0, naveFrontZ + 2.4));

    // 2. Central Masonry Nave + Side Aisles + Projecting North/South Transepts (True Latin Cross!)
    add('cath-nave', stoneMat, box(-naveHw, 0.65, naveBackZ, naveHw, naveH, naveFrontZ));
    add('cath-aisles', stoneMat, box(-aisleHw, 0.65, naveBackZ + 2.0, aisleHw, aisleH, naveFrontZ - 1.5));
    add('cath-aisle-cornice', trimMat, box(-aisleHw - 0.4, aisleH - 0.5, naveBackZ + 1.8, aisleHw + 0.4, aisleH + 0.4, naveFrontZ - 1.2));
    add('cath-nave-cornice', trimMat, box(-naveHw - 0.45, naveH - 0.6, naveBackZ - 0.3, naveHw + 0.45, naveH + 0.45, naveFrontZ + 0.3));
    addGableRoof('cath-nave-roof', roofPitchMat, 0, (naveFrontZ + naveBackZ) * 0.5, naveHw * 2.08, naveFrontZ - naveBackZ, naveH + 0.4, ridgeH, true);

    // Projecting Transept Wings + Gable Roofs + Transept Rose Windows
    add('cath-transept', stoneMat, box(-transeptHw, 0.65, crossingZ - transeptHd, transeptHw, naveH * 0.96, crossingZ + transeptHd));
    add('cath-transept-cornice', trimMat, box(-transeptHw - 0.4, naveH * 0.96 - 0.5, crossingZ - transeptHd - 0.3, transeptHw + 0.4, naveH * 0.96 + 0.4, crossingZ + transeptHd + 0.3));
    addGableRoof('cath-transept-roof', roofPitchMat, 0, crossingZ, transeptHd * 2.06, transeptHw * 2.0, naveH * 0.96 + 0.35, ridgeH * 0.92, false);
    if (mid) {
      // Transept stained-glass Rose Windows (East/West faces of transept arms!)
      const trRoseR = Math.max(2.6, Math.min(5.2, transeptHd * 0.62));
      addRoseWindow('cath-rose-l', trimMat, -transeptHw, naveH * 0.62, crossingZ, trRoseR, 'x-');
      addRoseWindow('cath-rose-r', trimMat, transeptHw, naveH * 0.62, crossingZ, trRoseR, 'x+');
      addCathedralCross('cath-cross-l', crossMat, -transeptHw + 0.4, naveH * 0.96 + ridgeH * 0.92, crossingZ, 3.4);
      addCathedralCross('cath-cross-r', crossMat, transeptHw - 0.4, naveH * 0.96 + ridgeH * 0.92, crossingZ, 3.4);
    }

    // 3. Polygonal East Apse / Chevet Sanctuary & Ambulatory Chapels (-Z end)
    const apseR = naveHw * 1.12;
    add('cath-apse', stoneMat, prismPoly(regularPoly(8, apseR, apseR * 1.15, 0, naveBackZ), 0.65, naveH * 0.90));
    add('cath-apse-amb', stoneMat, prismPoly(regularPoly(8, apseR * 1.48, apseR * 1.48, 0, naveBackZ), 0.65, aisleH * 0.96));
    add('cath-apse-roof', roofPitchMat, place(lathe([[0, 0], [apseR * 1.06, 0], [apseR * 0.55, ridgeH * 0.55], [0, ridgeH * 0.85]], 8), { t: [0, naveH * 0.90, naveBackZ] }));

    // 4. Luminous Polychrome Stained-Glass Clerestory & Aisle Lancet Windows + Exterior Stone Flying Buttresses!
    const bayCount = full ? Math.max(4, Math.min(7, Math.floor((naveFrontZ - naveBackZ) / 9.5))) : 3;
    for (let bi = 0; bi < bayCount; bi++) {
      const bz = naveBackZ + 5.5 + ((naveFrontZ - naveBackZ - 13) * bi) / Math.max(1, bayCount - 1);
      if (Math.abs(bz - crossingZ) < transeptHd + 2.2) continue; // clear transept junction
      for (const side of [-1, 1]) {
        // Upper clerestory stained-glass lancet window set into the stone nave wall
        add(`cath-clw-${bi}-${side}`, 'b_stained_glass', box(side * naveHw - (side > 0 ? 0.25 : 0.15), aisleH + 2.2, bz - 1.35, side * naveHw + (side > 0 ? 0.15 : 0.25), naveH - 2.6, bz + 1.35));
        // Lower aisle stained-glass lancet window
        add(`cath-asw-${bi}-${side}`, 'b_stained_glass', box(side * aisleHw - (side > 0 ? 0.25 : 0.15), 3.4, bz - 1.15, side * aisleHw + (side > 0 ? 0.15 : 0.25), aisleH - 2.4, bz + 1.15));
        // Exterior Double-Tier Stone Flying Buttresses (authentic Gothic cathedral skeleton!)
        if (mid && (style === 'cathedral_french_high_gothic' || style === 'cathedral_german_twin_spire' || hasFlyingButtresses)) {
          addFlyingButtress(`cath-fb-${bi}-${side}`, trimMat, side * naveHw, bz, side * (aisleHw + 1.8), bz, 0.65, naveH - 1.0);
        } else if (mid) {
          // Classical stone pilasters on Renaissance/Romanesque basilicas
          add(`cath-pil-${bi}-${side}`, trimMat, box(side * aisleHw - 0.6, 0.65, bz - 0.65, side * aisleHw + 0.6, aisleH + 0.5, bz + 0.65));
        }
        // Sculpted stone gargoyles projecting boldly from the upper nave cornice!
        if (full && hasGargoyles && bi % 2 === 0) {
          addGargoyle(`cath-garg-${bi}-${side}`, trimMat, side * naveHw, naveH - 0.5, bz, side, 0, 1.22);
        }
      }
    }

    // 5. Grand West Front Facade (+Z): Triple Recessed Pointed Portals, Gallery of Kings & Giant Rose Window!
    const wfZ = naveFrontZ + 0.2;
    const wfHw = aisleHw * 1.04;
    const wfH = naveH * 1.16;
    const centerBayHw = Math.max(4.4, wfHw * 0.35);
    const twW = Math.max(3.4, (wfHw - centerBayHw) * 0.54);
    const twX = centerBayHw + twW * 0.96;
    add('cath-westfront', stoneMat, box(-wfHw, 0.65, wfZ - 3.6, wfHw, wfH, wfZ + 1.4));
    // Tripartite recessed West Entry Portals (Grand Center + 2 Flanking Side Portals aligned directly under Twin Towers!)
    const portals: Array<[number, number, number]> = [
      [0, Math.min(3.5, centerBayHw * 0.56), 10.6],
      [-twX, Math.min(2.3, twW * 0.48), 7.8],
      [twX, Math.min(2.3, twW * 0.48), 7.8],
    ];
    for (let pi = 0; pi < portals.length; pi++) {
      const [px, pw, ph] = portals[pi];
      // Deep stepped stone portal surround + recessed dark timber/bronze sanctuary doors
      add(`cath-port-f-${pi}`, trimMat, box(px - pw * 1.25, 1.8, wfZ + 0.6, px + pw * 1.25, ph + 1.4, wfZ + 2.6));
      add(`cath-port-d-${pi}`, 'b_bronze', box(px - pw * 0.72, 1.9, wfZ + 1.2, px + pw * 0.72, ph * 0.76, wfZ + 2.72));
      // Pointed Gothic triangular pediment gable crowning each doorway
      addGableRoof(`cath-port-gab-${pi}`, trimMat, px, wfZ + 1.75, pw * 2.65, 2.1, ph + 1.2, pw * 1.35, true);
    }
    // Gallery of Kings carved stone arcade frieze + engaged classical/Gothic pilasters across the West Front
    add('cath-kings-band', trimMat, box(-wfHw - 0.55, naveH * 0.42, wfZ + 0.5, wfHw + 0.55, naveH * 0.52, wfZ + 2.2));
    add('cath-wf-cornice', trimMat, box(-wfHw - 0.65, wfH - 1.1, wfZ - 3.8, wfHw + 0.65, wfH + 0.45, wfZ + 2.25));
    // Monumental engaged stone pilasters & blind-arcade ribs articulating the West Front (zero flat blank facade!)
    if (mid) {
      const pilXs = [-wfHw * 0.94, -centerBayHw * 1.04, centerBayHw * 1.04, wfHw * 0.94];
      for (let pi = 0; pi < pilXs.length; pi++) {
        const px = pilXs[pi];
        add(`cath-wf-pil-${pi}`, trimMat, box(px - 0.95, 0.65, wfZ + 0.85, px + 0.95, wfH + 0.8, wfZ + 2.35));
        if (style === 'cathedral_italian_duomo_dome' || style === 'cathedral_romanesque_basilica') {
          addPinnacle(`cath-wf-fin-${pi}`, trimMat, px, wfH + 0.6, wfZ + 1.4, 0.85, 5.4, !full);
        }
      }
      // Sculpted Gallery of Kings statue niche colonnettes across the frieze band!
      const nNiches = full ? 10 : 6;
      for (let ni = 0; ni < nNiches; ni++) {
        const nx = -wfHw * 0.85 + (wfHw * 1.70 * ni) / (nNiches - 1);
        add(`cath-king-col-${ni}`, stoneMat, box(nx - 0.24, naveH * 0.42, wfZ + 1.85, nx + 0.24, naveH * 0.52, wfZ + 2.48), { minor: true });
      }
    }
    // Colossal Sculpted Stone & Polychrome Stained-Glass West Rose Window (framed cleanly between the Twin Towers!)
    const westRoseR = Math.max(3.1, Math.min(6.2, centerBayHw * 0.80));
    addRoseWindow('cath-west-rose', trimMat, 0, naveH * 0.74, wfZ + 1.45, westRoseR, 'z+');
    // Central West Front pointed gable & summit gilded cross
    addGableRoof('cath-west-gable', stoneMat, 0, wfZ - 0.4, centerBayHw * 2.02, 3.4, wfH, ridgeH * 0.75, true);
    addCathedralCross('cath-west-cross', crossMat, 0, wfH + ridgeH * 0.75, wfZ + 0.8, 4.2);

    // 6. Cathedral Towers, Twin Gothic Spires, Colossal Duomo Cupola Dome, or Campanile!
    peakY = wfH + ridgeH;

    if (style === 'cathedral_french_high_gothic' || style === 'cathedral_german_twin_spire') {
      // Twin Monumental Buttressed West Front Bell Towers (flush with West Front, framing the Rose Window!)
      const twH = style === 'cathedral_german_twin_spire' ? Math.max(52, totalFloors * 2.1) : Math.max(44, totalFloors * 1.85);
      const spireAdd = style === 'cathedral_german_twin_spire' ? Math.max(28, spireH * 1.15) : 0;

      for (const side of [-1, 1]) {
        const tx = side * twX;
        const tz = wfZ + 1.48 - twW;
        // Lower & upper belfry tower stages with protruding vertical corner stone buttresses
        add(`cath-tw-lo-${side}`, stoneMat, box(tx - twW, 0.65, tz - twW, tx + twW, twH * 0.68, tz + twW));
        add(`cath-tw-hi-${side}`, stoneMat, box(tx - twW * 0.90, twH * 0.68, tz - twW * 0.90, tx + twW * 0.90, twH, tz + twW * 0.90));
        add(`cath-tw-crn-${side}`, trimMat, box(tx - twW * 0.98, twH - 0.9, tz - twW * 0.98, tx + twW * 0.98, twH + 1.2, tz + twW * 0.98));
        // Authentic Deep Recessed Gothic Louvered Belfry Bell-Chambers (dark bronze/slate louvers + carved vertical stone mullions!)
        add(`cath-belfry-${side}`, 'b_metal_dark', box(tx - twW * 0.44, twH * 0.72, tz - twW * 0.94, tx + twW * 0.44, twH * 0.94, tz + twW * 0.94));
        add(`cath-belfry2-${side}`, 'b_metal_dark', box(tx - twW * 0.94, twH * 0.72, tz - twW * 0.44, tx + twW * 0.94, twH * 0.94, tz + twW * 0.44));
        if (mid) {
          // Carved central stone mullion bar splitting each twin Gothic belfry lancet!
          add(`cath-bel-m1-${side}`, trimMat, box(tx - 0.34, twH * 0.71, tz - twW * 0.97, tx + 0.34, twH * 0.95, tz + twW * 0.97), { minor: true });
          add(`cath-bel-m2-${side}`, trimMat, box(tx - twW * 0.97, twH * 0.71, tz - 0.34, tx + twW * 0.97, twH * 0.95, tz + 0.34), { minor: true });
        }

        // 4 Corner stone buttress pilasters + carved corner turret pinnacles + bold projecting gargoyles!
        for (const cx of [-1, 1]) for (const cz of [-1, 1]) {
          const px = tx + cx * twW * 0.94;
          const pz = tz + cz * twW * 0.94;
          add(`cath-tw-but-${side}-${cx}-${cz}`, trimMat, box(px - 0.85, 0.65, pz - 0.85, px + 0.85, twH + 1.5, pz + 0.85));
          if (mid) {
            addPinnacle(`cath-tw-pin-${side}-${cx}-${cz}`, trimMat, px, twH + 1.2, pz, 0.95, style === 'cathedral_german_twin_spire' ? 11.5 : 7.5);
          }
          if (full && hasGargoyles) {
            addGargoyle(`cath-tw-garg-${side}-${cx}-${cz}`, trimMat, px, twH - 0.6, pz, cx, cz, 1.32);
          }
        }

        // German / St. Patrick's Twin Soaring Openwork Gothic Spires!
        if (spireAdd > 0) {
          const octR = twW * 0.80;
          add(`cath-oct-${side}`, stoneMat, prismPoly(regularPoly(8, octR, octR, tx, tz), twH, twH + spireAdd * 0.26));
          const spProf: V2[] = [
            [0, 0], [octR * 0.94, 0], [octR * 0.64, spireAdd * 0.34], [octR * 0.30, spireAdd * 0.72], [0.22, spireAdd * 0.96], [0, spireAdd],
          ];
          add(`cath-spire-${side}`, trimMat, place(lathe(spProf, 8), { t: [tx, twH + spireAdd * 0.24, tz] }));
          addCathedralCross(`cath-sp-cr-${side}`, crossMat, tx, twH + spireAdd * 1.22, tz, 4.8);
          peakY = Math.max(peakY, twH + spireAdd * 1.22 + 4.8);
        } else {
          peakY = Math.max(peakY, twH + 8.5);
        }
      }

      // Iconic Soaring Central Crossing Flèche Spire (Notre-Dame / Amiens / Cologne crossing spirelet!)
      const flecheBase = naveH + ridgeH * 0.85;
      const flecheH = Math.max(26, naveH * 1.15);
      addPinnacle('cath-fleche', 'b_copper_patina', 0, flecheBase - 1.5, crossingZ, Math.max(1.8, naveHw * 0.28), flecheH);
      addCathedralCross('cath-fleche-cross', crossMat, 0, flecheBase + flecheH - 1.8, crossingZ, 4.4);
      peakY = Math.max(peakY, flecheBase + flecheH + 3.0);
    } else if (style === 'cathedral_italian_duomo_dome') {
      // Colossal St. Peter's / Florence Duomo Ribbed Cupola Dome rising on a Columned Tambour Drum over the Crossing!
      const drumR = Math.max(7.2, Math.min(14.5, naveHw * 1.32));
      const drumH = Math.max(14, naveH * 0.56);
      const domeH = Math.max(18, drumR * 1.85);
      const drumY = naveH + 0.5;
      const segs = full ? 16 : 10;

      // Octagonal/Circular Columned Tambour Drum with Stained-Glass Clerestory & External Pilasters
      add('cath-drum-base', stoneMat, place(lathe([[0, 0], [drumR * 1.08, 0], [drumR * 1.08, 2.2], [drumR, 2.6], [drumR, drumH], [drumR * 1.08, drumH + 0.8], [0, drumH + 0.8]], segs), { t: [0, drumY, crossingZ] }));
      add('cath-drum-win', 'b_stained_glass', place(lathe([[0, 0], [drumR * 1.015, 0], [drumR * 1.015, drumH * 0.52], [0, drumH * 0.52]], segs), { t: [0, drumY + drumH * 0.24, crossingZ] }));
      if (mid) {
        const cols = full ? 12 : 8;
        for (let ci = 0; ci < cols; ci++) {
          const a = (ci * Math.PI * 2) / cols;
          const cx = Math.cos(a) * (drumR * 1.06);
          const cz = crossingZ + Math.sin(a) * (drumR * 1.06);
          add(`cath-drum-col-${ci}`, trimMat, box(cx - 0.55, drumY + 1.5, cz - 0.55, cx + 0.55, drumY + drumH + 0.8, cz + 0.55));
        }
      }
      // Monumental Ribbed Renaissance Cupola Dome + 8 Sculpted Stone Exterior Ribs + Glazed Lantern + Gilded Cross!
      const domeY = drumY + drumH + 0.6;
      const domeProf: V2[] = [
        [0, 0], [drumR * 1.02, 0], [drumR * 0.98, domeH * 0.25], [drumR * 0.84, domeH * 0.55], [drumR * 0.54, domeH * 0.82], [drumR * 0.24, domeH * 0.96], [0, domeH],
      ];
      add('cath-duomo-dome', domeMat, place(lathe(domeProf, segs), { t: [0, domeY, crossingZ] }));
      if (mid) {
        // 8 White Marble / Carved Stone Brunelleschi / Michelangelo Exterior Dome Ribs!
        const nRibs = 8;
        for (let ri = 0; ri < nRibs; ri++) {
          const a = (ri * Math.PI * 2) / nRibs;
          const ca = Math.cos(a), sa = Math.sin(a);
          add(`cath-drib-lo-${ri}`, trimMat, beam([ca * drumR * 1.01, domeY + 0.2, crossingZ + sa * drumR * 1.01], [ca * drumR * 0.85, domeY + domeH * 0.55, crossingZ + sa * drumR * 0.85], 0.52), { minor: true });
          add(`cath-drib-hi-${ri}`, trimMat, beam([ca * drumR * 0.85, domeY + domeH * 0.55, crossingZ + sa * drumR * 0.85], [ca * drumR * 0.25, domeY + domeH * 0.96, crossingZ + sa * drumR * 0.25], 0.44), { minor: true });
        }
      }
      const lanY = domeY + domeH - 0.4;
      const lanH = Math.max(7.5, drumR * 0.85);
      add('cath-duomo-lan', trimMat, place(lathe([[0, 0], [drumR * 0.26, 0], [drumR * 0.26, lanH * 0.62], [drumR * 0.30, lanH * 0.66], [drumR * 0.16, lanH * 0.88], [0, lanH]], 8), { t: [0, lanY, crossingZ] }));
      addCathedralCross('cath-duomo-cross', crossMat, 0, lanY + lanH - 0.2, crossingZ, 6.2);
      peakY = lanY + lanH + 6.2;

      // Classical Italian Giotto-style Flanking Campanile Bell Tower at front-right corner (clear of West Portals!)
      const cmpX = Math.min(cHw - 4.4, wfHw + 3.2);
      const cmpZ = wfZ - 3.6;
      const cmpH = Math.max(48, naveH * 1.95);
      add('cath-campanile', stoneMat, box(cmpX - 3.8, 0.65, cmpZ - 3.8, cmpX + 3.8, cmpH, cmpZ + 3.8));
      add('cath-camp-belfry', trimMat, box(cmpX - 4.2, cmpH - 0.6, cmpZ - 4.2, cmpX + 4.2, cmpH + 1.0, cmpZ + 4.2));
      addPinnacle('cath-camp-spire', domeMat, cmpX, cmpH + 0.9, cmpZ, 3.4, 14.0);
      addCathedralCross('cath-camp-cross', crossMat, cmpX, cmpH + 14.8, cmpZ, 3.8);
      peakY = Math.max(peakY, cmpH + 18.6);
    } else {
      // Romanesque / Byzantine Stone Basilica (Sacré-Cœur / St. Paul / Westminster — White/Stone Cluster Domes + Tall Campanile!)
      const mainR = Math.max(6.8, Math.min(12.5, naveHw * 1.24));
      const mainH = Math.max(16, mainR * 1.85);
      const drumY = naveH + 0.5;
      const segs = full ? 14 : 8;
      // Central elongated ovoid Byzantine dome over the crossing
      add('cath-rom-drum', stoneMat, place(lathe([[0, 0], [mainR * 1.04, 0], [mainR * 1.04, 11], [0, 11]], segs), { t: [0, drumY, crossingZ] }));
      const ovoidProf: V2[] = [
        [0, 0], [mainR, 0], [mainR * 0.96, mainH * 0.32], [mainR * 0.78, mainH * 0.64], [mainR * 0.44, mainH * 0.88], [0, mainH],
      ];
      add('cath-rom-dome', domeMat, place(lathe(ovoidProf, segs), { t: [0, drumY + 10.6, crossingZ] }));
      addCathedralCross('cath-rom-cross', crossMat, 0, drumY + 10.6 + mainH - 0.3, crossingZ, 5.4);
      peakY = drumY + 10.6 + mainH + 5.2;

      // 4 Flanking Romanesque Corner & Transept Cupolas (Sacré-Cœur iconic cluster silhouette, solidly seated!)
      const subR = Math.min(mainR * 0.52, twW * 0.88);
      const subH = subR * 1.65;
      const subSpots: Array<[number, number, number]> = [
        [-twX, wfZ - 1.1, wfH - 0.5],
        [twX, wfZ - 1.1, wfH - 0.5],
        [-transeptHw * 0.62, crossingZ, naveH * 0.94],
        [transeptHw * 0.62, crossingZ, naveH * 0.94],
      ];
      for (let si = 0; si < subSpots.length; si++) {
        const [sx, sz, sy] = subSpots[si];
        add(`cath-sub-d-${si}`, stoneMat, place(lathe([[0, 0], [subR * 1.04, 0], [subR * 1.04, 7.5], [0, 7.5]], 10), { t: [sx, sy, sz] }));
        add(`cath-sub-c-${si}`, domeMat, place(lathe([[0, 0], [subR, 0], [subR * 0.86, subH * 0.48], [subR * 0.42, subH * 0.86], [0, subH]], 10), { t: [sx, sy + 7.2, sz] }));
        addCathedralCross(`cath-sub-x-${si}`, crossMat, sx, sy + 7.2 + subH - 0.2, sz, 2.8);
      }
      // Tall Stone Campanile Bell Tower at East Apse / Corner
      const campH = Math.max(54, totalFloors * 2.0);
      add('cath-rom-camp', stoneMat, box(-4.4, 0.65, naveBackZ - 4.4, 4.4, campH, naveBackZ + 4.4));
      add('cath-rom-camp-top', trimMat, box(-4.8, campH - 0.6, naveBackZ - 4.8, 4.8, campH + 1.0, naveBackZ + 4.8));
      add('cath-rom-camp-dome', domeMat, place(lathe([[0, 0], [4.2, 0], [3.8, 4.5], [2.0, 9.2], [0, 12.0]], 10), { t: [0, campH + 0.9, naveBackZ] }));
      addCathedralCross('cath-rom-camp-x', crossMat, 0, campH + 12.8, naveBackZ, 4.5);
      peakY = Math.max(peakY, campH + 17.3);
    }
  } else {
  // =========================================================================
  // 1. ABOVE-GRADE GROUNDING PLINTH SKIRT (y = -2.4m .. +0.65m)
  //    Guarantees ZERO floating corners even on sloped Ironport streets!
  // =========================================================================
  const podiumPoly = tierPoly(plan === 'octagon' || plan === 'chamfer' ? plan : 'rect', hw, hd);
  const plinthPoly = scalePoly(podiumPoly, 1.025, 1.025);
  add('ground-skirt', 'b_granite', prismPoly(plinthPoly, -2.4, 0.55));

  // =========================================================================
  // 2. STREET-LEVEL PODIUM (y = 0.55m .. podiumTop)
  // =========================================================================
  const podiumUpperH = Math.max(0, podiumFloors - 1) * floorH;
  const podiumTop = podiumH + podiumUpperH;
  const podiumCorePoly = scalePoly(podiumPoly, 0.94, 0.94);

  // Recessed glazed lobby / storefront core
  add('podium-glass', glassMat, prismPoly(podiumCorePoly, 0.55, podiumTop - 0.5));
  // Podium base sill + cornice cap
  add('podium-cornice', trimMat, prismPoly(scalePoly(podiumPoly, 1.02, 1.02), podiumTop - 0.65, podiumTop + 0.15));

  // Street-level articulation by baseStyle (colonnade piers, storefront fascia, marquee lobby, rusticated stone)
  if (mid) {
    const cornerW = Math.min(2.6, W * 0.12);
    const cornerD = Math.min(2.6, D * 0.12);
    // Corner anchor piers
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        add('podium-corner', trimMat, box(
          sx * hw - (sx > 0 ? cornerW : 0), 0.55, sz * hd - (sz > 0 ? cornerD : 0),
          sx * hw + (sx < 0 ? cornerW : 0), podiumTop - 0.55, sz * hd + (sz < 0 ? cornerD : 0),
        ));
      }
    }
    // Intermediate colonnade / storefront piers along X (+Z and -Z faces) and Z (+X and -X faces)
    const bayStep = Math.max(3.4, full ? bay : bay * 1.5);
    const nX = Math.max(2, Math.floor((W - cornerW * 2) / bayStep));
    const pierW = baseStyle === 'rusticated_plinth' ? 1.15 : baseStyle === 'colonnade' ? 0.85 : 0.58;
    const pierD = baseStyle === 'colonnade' ? 1.25 : 0.72;
    for (let i = 1; i < nX; i++) {
      const px = -hw + cornerW + ((W - cornerW * 2) * i) / nX;
      // Leave central lobby portal wide open on +Z street front
      const inLobbyDoor = Math.abs(px) < Math.min(4.6, W * 0.18);
      if (!inLobbyDoor) {
        add('podium-pier-f', trimMat, box(px - pierW * 0.5, 0.55, hd - pierD, px + pierW * 0.5, podiumTop - 0.55, hd + 0.12));
      }
      add('podium-pier-b', trimMat, box(px - pierW * 0.5, 0.55, -hd - 0.12, px + pierW * 0.5, podiumTop - 0.55, -hd + pierD));
    }
    const nZ = Math.max(2, Math.floor((D - cornerD * 2) / bayStep));
    for (let i = 1; i < nZ; i++) {
      const pz = -hd + cornerD + ((D - cornerD * 2) * i) / nZ;
      add('podium-pier-l', trimMat, box(-hw - 0.12, 0.55, pz - pierW * 0.5, -hw + pierD, podiumTop - 0.55, pz + pierW * 0.5));
      add('podium-pier-r', trimMat, box(hw - pierD, 0.55, pz - pierW * 0.5, hw + 0.12, podiumTop - 0.55, pz + pierW * 0.5));
    }

    // Street-front entrance marquee canopy (+Z)
    const canopyW = Math.min(W * 0.44, 14);
    const canopyOut = baseStyle === 'marquee_lobby' ? 3.2 : baseStyle === 'colonnade' ? 2.4 : 1.9;
    const canopyY = Math.min(podiumH - 0.65, 4.9);
    add('entrance-marquee', accentMat, box(-canopyW * 0.5, canopyY, hd - 0.25, canopyW * 0.5, canopyY + 0.48, hd + canopyOut));
    if (full) {
      // Marquee fascia lip & tie-rods
      add('marquee-lip', trimMat, box(-canopyW * 0.5 - 0.1, canopyY + 0.48, hd + canopyOut - 0.18, canopyW * 0.5 + 0.1, canopyY + 0.72, hd + canopyOut + 0.08), { minor: true });
      for (const side of [-1, 1]) {
        add('marquee-rod', accentMat, beam(
          [side * canopyW * 0.36, canopyY + 0.48, hd + canopyOut * 0.82],
          [side * canopyW * 0.36, canopyY + 1.85, hd],
          0.11,
        ), { minor: true });
      }
      // Upper podium mezzanine spandrel band if podiumFloors >= 2
      for (let pf = 1; pf < podiumFloors; pf++) {
        const yBand = podiumH + (pf - 1) * floorH;
        add('podium-band', trimMat, prismPoly(scalePoly(podiumPoly, 1.005, 1.005), yBand - 0.45, yBand + 0.45), { minor: true });
      }
    }
    if (baseStyle === 'storefront' && full) {
      // Recessed warm lit retail backer behind ground-floor glazing
      add('retail-glow', 'b_shop_interior', prismPoly(scalePoly(podiumCorePoly, 0.92, 0.92), 0.75, podiumH - 1.1), { minor: true });
    }
    if (baseStyle === 'sunken_plaza') {
      // Granite plaza steps wrapping the entry podium
      add('plaza-step', 'b_granite', prismPoly(scalePoly(podiumPoly, 1.09, 1.09), -0.6, 0.22));
    }
  }

  // =========================================================================
  // 3. TOWER SHAFT — MULTI-TIER SETBACKS, CANTILEVERS, FINS, SPANDRELS & DIAGRID
  // =========================================================================
  const shaftFloors = Math.max(4, totalFloors - podiumFloors);
  const tierFloors: number[] = [];
  let rem = shaftFloors;
  for (let t = 0; t < tiers; t++) {
    const share = t === tiers - 1 ? rem : Math.max(2, Math.round(rem * (0.44 + (tiers - t) * 0.04)));
    tierFloors.push(Math.max(2, Math.min(rem - (tiers - 1 - t) * 2, share)));
    rem -= tierFloors[t];
  }
  if (rem > 0) tierFloors[tierFloors.length - 1] += rem;

  let curY = podiumTop;
  const shaftScale = Math.max(0.45, Math.min(1, Number.isFinite(num(p, 'shaftScale')) ? num(p, 'shaftScale') : 1));
  let curHw = hw * (style === 'nyc_slender_pencil' ? 0.76 : 0.92) * shaftScale;
  let curHd = hd * (style === 'nyc_slender_pencil' ? 0.76 : 0.92) * shaftScale;
  let curOx = 0;
  let curOz = 0;

  const isMasonry = !curtain && wallKey !== 'metal_panel';
  const mechTierTarget = mechFloor && shaftFloors >= 16 ? Math.floor(tiers * 0.5) : -1;

  // Sculptural global silhouettes:
  //   - Twisting spiral supertall (Shanghai Tower / Singapore/China helical glass)
  //   - Curved ovoid diagrid tower (London 30 St Mary Axe "Gherkin" / sculptural European glass)
  const isTwisting = style === 'cn_twisting_supertall' || plan === 'twist';
  const isOvoidSculpted = style === 'ldn_diagrid_gherkin' || plan === 'ovoid';
  const isSkybridgeTwin = style === 'sg_skybridge_twin';
  const isBiophilic = style === 'sg_biophilic_sky_garden';
  const isTechStack = style === 'cn_stepped_tech_campus';
  const isShard = style === 'ldn_tapered_shard';
  const isExoskeleton = style === 'ldn_structural_exoskeleton';
  const isLatticeMega = style === 'cn_lattice_megatall';
  const isEuDeco = style === 'eu_art_deco_cathedral';
  const isGothic1920s = style === 'gothic_1920s_cathedral_tower' || style === 'gothic_1930s_collegiate_spire';
  const isDeco1920s40s = style === 'deco_1920s_chrysler_crown' || style === 'deco_1920s_black_gold_radiator' || style === 'deco_1930s_rockefeller_slab' || style === 'deco_1940s_streamline_monument';
  const isOrnateStone = isGothic1920s || isDeco1920s40s;

  if (isTwisting || isOvoidSculpted) {
    // Continuous multi-ring watertight sculptural glass loft + helical ribs / ovoid diagrid!
    const shaftH = shaftFloors * floorH;
    const slices = full ? 12 : mid ? 8 : 5;
    const basePoly8 = isOvoidSculpted
      ? regularPoly(full ? 12 : 8, curHw, curHd, 0, 0, Math.PI / (full ? 12 : 8))
      : octagonPoly(curHw, curHd, 0, 0);
    const rings: V3[][] = [];
    const ringPolys: V2[][] = [];
    const ringYs: number[] = [];
    const totalTwistRad = isTwisting ? (Math.PI * 0.38) : 0;

    for (let s = 0; s <= slices; s++) {
      const u = s / slices;
      const y = curY + u * shaftH;
      let sc = 1.0;
      if (isOvoidSculpted) {
        // Organic cigar/ovoid bulge peaking at u = 0.36, tapering gracefully to crown dome!
        sc = 0.84 + Math.sin(u * Math.PI * 0.88 + 0.18) * 0.24 - Math.pow(u, 2.3) * 0.36;
      } else {
        // Twisting Shanghai/Shenzhen supertall taper
        sc = 1.0 - u * 0.34;
      }
      sc = Math.max(0.42, sc);
      const poly = rotatePoly(scalePoly(basePoly8, sc, sc), u * totalTwistRad);
      ringPolys.push(poly);
      ringYs.push(y);
      rings.push(poly.map(([x, z]) => [x, y, z] as V3));
    }
    add('sculpt-glass-body', glassMat, loft(rings));

    if (mid) {
      const nVerts = basePoly8.length;
      const ribThick = isOvoidSculpted ? Math.max(0.36, curHw * 0.026) : Math.max(0.46, curHw * 0.030);
      // Detailed architectural spandrel floor rings, mechanical louver drums, and helical structural fins!
      for (let s = 0; s < slices; s++) {
        const pA = ringPolys[s];
        const pB = ringPolys[s + 1];
        const yA = ringYs[s];
        const yB = ringYs[s + 1];
        // Protruding architectural floor-slab cornice rings on every slice
        if (s > 0) {
          const isMechBand = s === Math.floor(slices * 0.38) || s === Math.floor(slices * 0.72);
          const bandH = isMechBand ? 1.55 : 0.58;
          const bandScale = isMechBand ? 1.032 : 1.018;
          add(
            `sculpt-ring-${s}`,
            isMechBand ? (wallKey !== 'curtain' ? wallMat : trimMat) : trimMat,
            prismPoly(scalePoly(pA, bandScale, bandScale), yA - bandH * 0.5, yA + bandH * 0.5),
            { minor: !isMechBand && s % 2 === 1 },
          );
          // Warm timber / greenery biophilic sky-atrium ledge on mechanical breaks
          if (isMechBand && full) {
            add(`sculpt-atrium-${s}`, isTwisting ? 'b_greenery' : 'b_timber_louver', prismPoly(scalePoly(pA, 1.024, 1.024), yA + bandH * 0.5, yA + bandH * 0.5 + 0.95), { minor: true });
          }
        }
        // Diagonal / spiral exoskeleton steel struts
        for (let vi = 0; vi < nVerts; vi++) {
          const vNext = (vi + 1) % nVerts;
          const a = pA[vi];
          const b1 = pB[isOvoidSculpted ? vNext : vi];
          add(`sculpt-r1-${s}-${vi}`, accentMat, beam([a[0] * 1.018, yA, a[1] * 1.018], [b1[0] * 1.018, yB, b1[1] * 1.018], ribThick));
          if (isOvoidSculpted || hasDiagrid) {
            const b2 = pB[(vi + nVerts - 1) % nVerts];
            add(`sculpt-r2-${s}-${vi}`, accentMat, beam([a[0] * 1.018, yA, a[1] * 1.018], [b2[0] * 1.018, yB, b2[1] * 1.018], ribThick));
          }
          // Prominent sculpted vertical corner fin blade on twisting supertalls (Shanghai Tower spine!)
          if (isTwisting && vi % 2 === 0) {
            add(`sculpt-fin-${s}-${vi}`, trimMat, beam([a[0] * 1.035, yA, a[1] * 1.035], [pB[vi][0] * 1.035, yB, pB[vi][1] * 1.035], ribThick * 1.35));
          }
        }
      }
    }

    curY += shaftH;
    const topSc = isOvoidSculpted ? 0.56 : 0.66;
    curHw *= topSc;
    curHd *= topSc;
  } else {
  // Track the bounding footprint of the last tier so crowns ALWAYS align directly on top of solid wings!
  let crownAnchorOx = 0;
  let crownAnchorOz = 0;
  let crownAnchorHw = curHw;
  let crownAnchorHd = curHd;

  for (let t = 0; t < tiers; t++) {
    const nFl = tierFloors[t];
    const tH = nFl * floorH;
    const y0 = curY;
    const y1 = curY + tH;

    // Controlled architectural cantilever ONLY on explicit modern cantilevered styles (never classic masonry!)
    // Kept <= 10% of width AND supported underneath by heavy diagonal steel transfer struts!
    let tierOx = curOx;
    let tierOz = curOz;
    const allowShift = !isMasonry && (style === 'cn_stepped_tech_campus' || style === 'nyc_cantilever_mixed');
    if (allowShift && t > 0) {
      const dir = t % 2 === 1 ? 1 : -1;
      const maxShiftX = Math.min(curHw * 0.10, 1.6);
      const maxShiftZ = Math.min(curHd * 0.08, 1.2);
      tierOx = curOx + dir * maxShiftX;
      tierOz = curOz + (t % 3 === 0 ? -1 : 1) * maxShiftZ;
    }

    const effectivePlan: TowerPlan = isSkybridgeTwin ? 'twin_podium' : plan;
    const wings = planWings(effectivePlan, curHw, curHd, t, tiers);
    const isTapered = plan === 'taper' || style === 'nyc_supertall_taper' || isShard || isLatticeMega;
    const topScale = isShard ? 0.72 : isLatticeMega ? 0.86 : isTapered ? 0.84 : 1.0;

    // Anchor crown cleanly on the primary (largest) wing of the final tier so cupolas/spires never sit off-center!
    if (t === tiers - 1 && wings.length > 0) {
      const primary = wings[0];
      crownAnchorOx = tierOx + primary.ox;
      crownAnchorOz = tierOz + primary.oz;
      crownAnchorHw = primary.hw * (isTapered ? topScale : 1.0);
      crownAnchorHd = primary.hd * (isTapered ? topScale : 1.0);
    }

    for (let wi = 0; wi < wings.length; wi++) {
      const wg = wings[wi];
      const wOx = tierOx + wg.ox;
      const wOz = tierOz + wg.oz;
      const wHw = wg.hw;
      const wHd = wg.hd;

      const botPoly = tierPoly(effectivePlan, wHw, wHd, wOx, wOz);
      const topPoly = isTapered ? tierPoly(effectivePlan, wHw * topScale, wHd * topScale, wOx, wOz) : botPoly;

      // Primary glazed volume (slightly recessed behind piers/spandrels so mullions cast real shadows!)
      const glassInset = isMasonry ? 0.962 : 0.984;
      const gBot = scalePoly(botPoly, glassInset, glassInset, wOx * (1 - glassInset), wOz * (1 - glassInset));
      const gTop = scalePoly(topPoly, glassInset, glassInset, wOx * (1 - glassInset), wOz * (1 - glassInset));
      add(`t${t}-w${wi}-glass`, glassMat, taperPrism(gBot, gTop, y0, y1));

      // Solid setback terrace parapet & floor slab cap at top of tier
      const capPoly = scalePoly(topPoly, 1.018, 1.018, wOx * -0.018, wOz * -0.018);
      add(`t${t}-w${wi}-parapet`, trimMat, prismPoly(capPoly, y1 - 0.58, y1 + 0.58));
      add(`t${t}-w${wi}-roof`, roofMat, prismPoly(scalePoly(topPoly, 0.96, 0.96, wOx * 0.04, wOz * 0.04), y1 - 0.05, y1 + 0.12));

      // Singapore Biophilic Sky-Gardens: deep warm-timber soffits, cantilevered planters & lush green terrace notches!
      if (isBiophilic && mid) {
        const notchStep = full ? 7 : 11;
        for (let nf = notchStep; nf < nFl - 2; nf += notchStep) {
          const ny = y0 + nf * floorH;
          const nDeck = scalePoly(botPoly, 1.06, 1.06, wOx * -0.06, wOz * -0.06);
          add(`sg-deck-${t}-${wi}-${nf}`, trimMat, prismPoly(nDeck, ny - 0.50, ny + 0.25));
          add(`sg-foliage-${t}-${wi}-${nf}`, 'b_greenery', prismPoly(scalePoly(botPoly, 1.035, 1.035, wOx * -0.035, wOz * -0.035), ny + 0.25, ny + 2.10));
          // Warm architectural cedar/teak timber soffit underneath the overhanging upper garden ceiling (Parkroyal / CapitaSpring!)
          add(`sg-timber-${t}-${wi}-${nf}`, 'b_timber_louver', prismPoly(nDeck, ny + floorH * 1.55, ny + floorH * 1.55 + 0.55));
        }
      }

      // Engineered cantilevered transfer soffit + diagonal steel support struts + sky-terrace greenery
      if ((hasCantilever || isBiophilic || isTechStack) && t > 0 && mid) {
        add(`t${t}-w${wi}-soffit`, isBiophilic ? 'b_timber_louver' : accentMat, prismPoly(scalePoly(botPoly, 1.045, 1.045, wOx * -0.045, wOz * -0.045), y0 - 0.72, y0 + 0.10));
        if (allowShift && wi === 0) {
          // Visible diagonal steel transfer braces supporting any cantilevered overhang cleanly back to core
          for (const sz of [-1, 1]) {
            const overhangSide = tierOx >= curOx ? 1 : -1;
            add(`cant-brace-${t}-${sz}`, accentMat, beam(
              [wOx + overhangSide * wHw * 0.88, y0 - 0.65, wOz + sz * wHd * 0.72],
              [curOx + overhangSide * wHw * 0.35, y0 - floorH * 1.6, wOz + sz * wHd * 0.72],
              0.55,
            ));
          }
        }
        if (full || isBiophilic) {
          add(`t${t}-w${wi}-garden`, 'b_greenery', prismPoly(scalePoly(topPoly, 0.92, 0.92, wOx * 0.08, wOz * 0.08), y1 + 0.12, y1 + (isBiophilic ? 1.55 : 0.85)), { minor: !isBiophilic });
        }
      }

      // British High-Tech Structural Exoskeleton (London Lloyd's / Leadenhall external service cores & bracing!)
      if (isExoskeleton && wi === 0 && mid) {
        const coreR = Math.max(1.8, Math.min(3.2, wHw * 0.16));
        for (const side of [-1, 1]) {
          // External cylindrical/octagonal stainless elevator & HVAC service towers flanking +/-X
          const sx = wOx + side * (wHw + coreR * 0.85);
          add(`exo-core-${t}-${side}`, 'b_titanium', prismPoly(octagonPoly(coreR, coreR, sx, wOz - wHd * 0.3), y0, y1 + 2.2));
          add(`exo-core2-${t}-${side}`, 'b_steel_frame', prismPoly(octagonPoly(coreR * 0.78, coreR * 0.78, sx, wOz + wHd * 0.35), y0, y1 + 1.2));
          // Horizontal steel transfer collars linking service pods to main tower
          for (let fl = 4; fl < nFl; fl += 6) {
            const cy = y0 + fl * floorH;
            add(`exo-br-${t}-${side}-${fl}`, accentMat, box(Math.min(wOx + side * wHw, sx), cy, wOz - wHd * 0.45, Math.max(wOx + side * wHw, sx), cy + 0.75, wOz + wHd * 0.45), { minor: true });
          }
        }
      }

      // LOD2 stops at massing + major tier bands + crown so triangles collapse dramatically at range!
      if (!mid) {
        if (isMasonry) {
          const pw = Math.max(0.85, Math.min(2.2, wHw * 0.14));
          for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
            const cx = wOx + sx * (wHw - pw * 0.5);
            const cz = wOz + sz * (wHd - pw * 0.5);
            add(`t${t}-c`, wallMat, box(cx - pw * 0.5, y0, cz - pw * 0.5, cx + pw * 0.5, y1, cz + pw * 0.5));
          }
        }
        continue;
      }

      // ── Structural Corner Piers & Vertical Architectural Fins / Pilasters ──
      const cornerThick = isMasonry ? Math.max(0.9, Math.min(2.4, wHw * 0.15)) : Math.max(0.45, Math.min(1.1, wHw * 0.07));
      if (!isTapered) {
        for (const sx of [-1, 1]) {
          for (const sz of [-1, 1]) {
            const xA = wOx + sx * wHw - (sx > 0 ? cornerThick : 0);
            const xB = wOx + sx * wHw + (sx < 0 ? cornerThick : 0);
            const zA = wOz + sz * wHd - (sz > 0 ? cornerThick : 0);
            const zB = wOz + sz * wHd + (sz < 0 ? cornerThick : 0);
            add(`t${t}-w${wi}-cp`, isMasonry ? wallMat : accentMat, box(xA, y0, zA, xB, y1 + ((crown === 'parapet_fin' || isEuDeco) && t === tiers - 1 ? 3.2 : 0), zB));
          }
        }
      } else {
        for (let ci = 0; ci < botPoly.length; ci++) {
          const bPt = botPoly[ci];
          const tPt = topPoly[ci];
          add(`t${t}-w${wi}-rib`, isMasonry ? wallMat : accentMat, beam([bPt[0], y0, bPt[1]], [tPt[0], y1, tPt[1]], Math.max(0.42, cornerThick * 0.6)));
        }
      }

      // Vertical bay mullions / Art Deco fluted pilasters along each face of the tier
      const effectiveBay = full ? bay : bay * 1.85;
      const finMat = isMasonry ? wallMat : accentMat;
      const finW = isMasonry ? Math.max(0.46, bay * 0.24) : Math.max(0.14, Math.min(0.32, bay * 0.06));
      const finOut = Math.max(0.16, finDepth);
      const finTopExtra = (crown === 'parapet_fin' || isEuDeco) && t === tiers - 1 ? 3.8 : 0;

      if (!isTapered && !hasDiagrid) {
        const spanX = wHw * 2 - cornerThick * 2;
        const nFx = Math.min(full ? 12 : 6, Math.max(1, Math.floor(spanX / effectiveBay)));
        for (let i = 1; i < nFx; i++) {
          const fx = wOx - wHw + cornerThick + (spanX * i) / nFx;
          add(`t${t}-w${wi}-fx+`, finMat, box(fx - finW * 0.5, y0, wOz + wHd - 0.35, fx + finW * 0.5, y1 + finTopExtra, wOz + wHd + finOut));
          add(`t${t}-w${wi}-fx-`, finMat, box(fx - finW * 0.5, y0, wOz - wHd - finOut, fx + finW * 0.5, y1 + finTopExtra, wOz - wHd + 0.35));
        }
        const spanZ = wHd * 2 - cornerThick * 2;
        const nFz = Math.min(full ? 12 : 6, Math.max(1, Math.floor(spanZ / effectiveBay)));
        for (let i = 1; i < nFz; i++) {
          const fz = wOz - wHd + cornerThick + (spanZ * i) / nFz;
          add(`t${t}-w${wi}-fz+`, finMat, box(wOx + wHw - 0.35, y0, fz - finW * 0.5, wOx + wHw + finOut, y1 + finTopExtra, fz + finW * 0.5));
          add(`t${t}-w${wi}-fz-`, finMat, box(wOx - wHw - finOut, y0, fz - finW * 0.5, wOx - wHw + 0.35, y1 + finTopExtra, fz + finW * 0.5));
        }
      }

      // ── Horizontal Floor Spandrel Bands & Ornate Stone/Gold String Courses ──
      const spStep = full ? (nFl > 24 ? 2 : 1) : Math.max(2, Math.ceil(nFl / 7));
      const spH = Math.max(0.55, floorH * spandrelRatio);
      const spMat = (isEuDeco || style === 'deco_1920s_black_gold_radiator') ? 'b_gold_trim' : isOrnateStone ? trimMat : isMasonry ? wallMat : style === 'nyc_midtown_curtain' ? accentMat : trimMat;
      for (let fl = 0; fl < nFl; fl += spStep) {
        const fy = y0 + fl * floorH;
        const frac = fl / Math.max(1, nFl);
        const sScale = isTapered ? 1 - (1 - topScale) * frac : 1.0;
        const bandPoly = tierPoly(effectivePlan, wHw * sScale * 1.006, wHd * sScale * 1.006, wOx, wOz);
        add(`t${t}-w${wi}-sp${fl}`, spMat, prismPoly(bandPoly, fy, Math.min(y1, fy + spH)), { minor: fl % 2 === 1 });
      }

      // ── 1920s-1940s High-Level Stone Ornamentation: Carved Corner Pinnacles, Gargoyles & Setback Flying Buttresses! ──
      if (isOrnateStone && wi === 0 && mid) {
        // Carved decorative cornice frieze crown band + projecting stone corner turrets at top of every tier!
        add(`orn-frieze-${t}`, style === 'deco_1920s_black_gold_radiator' ? 'b_gold_trim' : trimMat, prismPoly(scalePoly(topPoly, 1.04, 1.04, wOx * -0.04, wOz * -0.04), y1 - 1.35, y1 + 0.65));
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
          const cx = wOx + sx * (wHw * topScale);
          const cz = wOz + sz * (wHd * topScale);
          // Gothic crocketted turret pinnacles OR Art Deco stepped stone finials at every tier corner!
          if (isGothic1920s || t === tiers - 1) {
            addPinnacle(`orn-pin-${t}-${sx}-${sz}`, style === 'deco_1920s_black_gold_radiator' ? 'b_gold_trim' : trimMat, cx, y1 + 0.45, cz, Math.max(0.75, Math.min(1.45, wHw * 0.08)), isGothic1920s ? 7.8 : 5.2, !full && t < tiers - 1);
          }
          // Projecting sculpted 3D stone Gargoyles / Art Deco Winged Eagles jutting boldly from the upper setback corners!
          if (full && hasGargoyles && (t >= Math.max(0, tiers - 2))) {
            const gargMat = style === 'deco_1920s_chrysler_crown' ? 'b_titanium' : style === 'deco_1920s_black_gold_radiator' ? 'b_gold_trim' : trimMat;
            addGargoyle(`orn-garg-${t}-${sx}-${sz}`, gargMat, cx, y1 - 0.55, cz, sx, sz, t === tiers - 1 ? 1.40 : 1.15);
          }
        }
        // Exterior Stone Flying Buttresses bracing upper Gothic skyscraper tiers (Woolworth / Tribune Tower iconic crown!)
        if (hasFlyingButtresses && t === tiers - 1 && tiers >= 2) {
          for (const sx of [-1, 1]) {
            addFlyingButtress(`orn-fb-x-${sx}`, trimMat, wOx + sx * wHw * 0.98, wOz, wOx + sx * (wHw + 2.6), wOz, y0, y1 - 1.0);
          }
          for (const sz of [-1, 1]) {
            addFlyingButtress(`orn-fb-z-${sz}`, trimMat, wOx, wOz + sz * wHd * 0.98, wOx, wOz + sz * (wHd + 2.6), y0, y1 - 1.0);
          }
        }
      }

      // ── Mid-Tower Mechanical / Louvered Wind-Pass Floor Band ──
      if (t === mechTierTarget && nFl >= 6) {
        const mFl = Math.floor(nFl * 0.52);
        const my0 = y0 + mFl * floorH;
        const my1 = my0 + floorH * 1.35;
        const mFrac = mFl / Math.max(1, nFl);
        const mScale = isTapered ? 1 - (1 - topScale) * mFrac : 1.0;
        const mPoly = tierPoly(effectivePlan, wHw * mScale * 0.995, wHd * mScale * 0.995, wOx, wOz);
        add(`t${t}-w${wi}-mech`, accentMat, prismPoly(mPoly, my0, my1));
        if (full) {
          add(`t${t}-w${wi}-mech-l1`, trimMat, prismPoly(tierPoly(effectivePlan, wHw * mScale * 1.02, wHd * mScale * 1.02, wOx, wOz), my0 - 0.2, my0 + 0.25), { minor: true });
          add(`t${t}-w${wi}-mech-l2`, trimMat, prismPoly(tierPoly(effectivePlan, wHw * mScale * 1.02, wHd * mScale * 1.02, wOx, wOz), my1 - 0.25, my1 + 0.2), { minor: true });
        }
      }

      // ── Exterior 3D Structural Steel Diagrid / Mega-Lattice X-Bracing ──
      if ((hasDiagrid || isLatticeMega || isExoskeleton) && wi === 0) {
        const moduleFloors = isLatticeMega ? (full ? 5 : 7) : (full ? 3 : 5);
        const modules = Math.max(1, Math.floor(nFl / moduleFloors));
        const modH = tH / modules;
        const diagCols = isLatticeMega ? (full ? 2 : 1) : (full ? Math.max(2, Math.min(5, Math.round((wHw * 2) / 9))) : 2);
        const strutW = Math.max(0.42, Math.min(0.85, wHw * (isLatticeMega ? 0.045 : 0.032)));
        for (let m = 0; m < modules; m++) {
          const ya = y0 + m * modH;
          const yb = ya + modH;
          const fa = m / modules;
          const fb = (m + 1) / modules;
          const sa = isTapered ? 1 - (1 - topScale) * fa : 1;
          const sb = isTapered ? 1 - (1 - topScale) * fb : 1;
          const hwa = wHw * sa + 0.22, hda = wHd * sa + 0.22;
          const hwb = wHw * sb + 0.22, hdb = wHd * sb + 0.22;
          for (const sz of [-1, 1]) {
            for (let c = 0; c < diagCols; c++) {
              const u0 = -1 + (2 * c) / diagCols;
              const u1 = -1 + (2 * (c + 1)) / diagCols;
              add(`dg-z-${t}-${m}-${c}`, accentMat, beam([wOx + u0 * hwa, ya, wOz + sz * hda], [wOx + u1 * hwb, yb, wOz + sz * hdb], strutW));
              add(`dg-z2-${t}-${m}-${c}`, accentMat, beam([wOx + u1 * hwa, ya, wOz + sz * hda], [wOx + u0 * hwb, yb, wOz + sz * hdb], strutW));
            }
          }
          for (const sx of [-1, 1]) {
            for (let c = 0; c < diagCols; c++) {
              const u0 = -1 + (2 * c) / diagCols;
              const u1 = -1 + (2 * (c + 1)) / diagCols;
              add(`dg-x-${t}-${m}-${c}`, accentMat, beam([wOx + sx * hwa, ya, wOz + u0 * hda], [wOx + sx * hwb, yb, wOz + u1 * hdb], strutW));
              add(`dg-x2-${t}-${m}-${c}`, accentMat, beam([wOx + sx * hwa, ya, wOz + u1 * hda], [wOx + sx * hwb, yb, wOz + u0 * hdb], strutW));
            }
          }
        }
      }
    }

    // Singapore Skybridge Twin: horizontal glass-and-steel elevated skybridge with visible diagonal support trusses!
    if (isSkybridgeTwin && wings.length >= 2 && (t === Math.max(0, tiers - 2) || t === tiers - 1)) {
      const bridgeY = y0 + tH * 0.62;
      const bridgeH = Math.max(4.8, floorH * 1.55);
      const bridgeD = curHd * 0.58;
      add(`sg-bridge-slab-${t}`, trimMat, box(tierOx - curHw * 0.66, bridgeY, tierOz - bridgeD, tierOx + curHw * 0.66, bridgeY + 1.05, tierOz + bridgeD));
      add(`sg-bridge-glass-${t}`, glassMat, box(tierOx - curHw * 0.58, bridgeY + 1.05, tierOz - bridgeD * 0.88, tierOx + curHw * 0.58, bridgeY + bridgeH, tierOz + bridgeD * 0.88));
      add(`sg-bridge-roof-${t}`, accentMat, box(tierOx - curHw * 0.66, bridgeY + bridgeH, tierOz - bridgeD, tierOx + curHw * 0.66, bridgeY + bridgeH + 0.85, tierOz + bridgeD));
      if (mid) {
        // Under-bridge structural steel transfer V-struts anchoring into both twin towers
        for (const sz of [-1, 1]) {
          add(`sg-br-s1-${t}-${sz}`, accentMat, beam([tierOx - curHw * 0.55, bridgeY - 5.2, tierOz + sz * bridgeD * 0.82], [tierOx - curHw * 0.18, bridgeY, tierOz + sz * bridgeD * 0.82], 0.55));
          add(`sg-br-s2-${t}-${sz}`, accentMat, beam([tierOx + curHw * 0.55, bridgeY - 5.2, tierOz + sz * bridgeD * 0.82], [tierOx + curHw * 0.18, bridgeY, tierOz + sz * bridgeD * 0.82], 0.55));
        }
      }
      if (full) {
        add(`sg-bridge-park-${t}`, 'b_greenery', box(tierOx - curHw * 0.52, bridgeY + bridgeH + 0.85, tierOz - bridgeD * 0.78, tierOx + curHw * 0.52, bridgeY + bridgeH + 2.05, tierOz + bridgeD * 0.78), { minor: true });
      }
    }

    // Advance height & anchor upper tiers STRICTLY inside the solid supporting mass below (zero floating shift!)
    curY = y1;
    curOx = tierOx;
    curOz = tierOz;
    if (isTapered) {
      curHw *= topScale;
      curHd *= topScale;
    } else if (t === 0 && effectivePlan === 'L' && tiers > 1) {
      // Lock upper shaft dead-center on the solid corner intersection of the L wing below!
      curOx = tierOx - curHw * 0.44;
      curOz = tierOz + curHd * 0.44;
      curHw = Math.max(5.5, curHw * 0.52);
      curHd = Math.max(5.5, curHd * 0.52);
    } else if (t === 0 && effectivePlan === 'U' && tiers > 1) {
      // Lock upper shaft dead-center on the solid rear spine of the U below!
      curOz = tierOz - curHd * 0.52;
      curHw = Math.max(5.5, curHw * 0.86);
      curHd = Math.max(5.5, curHd * 0.42);
    } else if (t === 0 && effectivePlan === 'H' && tiers > 1) {
      // Lock upper shaft strictly inside the solid central H-bridge below!
      curHw = Math.max(5.5, curHw * 0.84);
      curHd = Math.max(5.5, curHd * 0.44);
    } else if (t < tiers - 1) {
      curHw = Math.max(5.5, curHw * setbackRatio);
      curHd = Math.max(5.5, curHd * setbackRatio);
    }
  }
  // Snap crown coordinates directly onto the primary solid wing of the top tier so crowns/domes/spires NEVER hang off-center!
  if (plan === 'L' || plan === 'U' || plan === 'H' || plan === 'cross') {
    curOx = crownAnchorOx;
    curOz = crownAnchorOz;
    curHw = crownAnchorHw;
    curHd = crownAnchorHd;
  }
  }

  // =========================================================================
  // 4. ARTICULATED ARCHITECTURAL CROWN & SKYLINE SILHOUETTE
  // =========================================================================
  peakY = curY + 0.55;
  const crownW = curHw;
  const crownD = curHd;
  // Keep crown polygon centered on the top tier's actual solid wing (never an empty L/U/H void!)
  const crownPlan: TowerPlan = (plan === 'L' || plan === 'U' || plan === 'H' || plan === 'cross') ? 'rect' : plan;
  const crownBasePoly = tierPoly(crownPlan, crownW, crownD, curOx, curOz);

  if (crown === 'ziggurat') {
    const steps = full ? 4 : mid ? 3 : 2;
    let zy = curY;
    let zw = crownW * 0.84, zd = crownD * 0.84;
    for (let s = 0; s < steps; s++) {
      const sh = Math.max(2.6, floorH * (1.25 - s * 0.12));
      add(`crown-zig-${s}`, s % 2 === 0 ? trimMat : wallMat, prismPoly(tierPoly(plan, zw, zd, curOx, curOz), zy, zy + sh));
      if (mid) {
        add(`crown-zig-gl-${s}`, glassMat, prismPoly(tierPoly(plan, zw * 1.01, zd * 1.01, curOx, curOz), zy + 0.5, zy + sh - 0.6));
      }
      zy += sh;
      zw *= 0.72;
      zd *= 0.72;
    }
    peakY = zy;
  } else if (crown === 'sloped') {
    // Dramatic diagonal angled glass wedge crown (Hudson Yards / One Vanderbilt / Citigroup aesthetic)
    const ch = Math.max(8, Math.min(26, crownW * 1.1));
    const loRing: V3[] = [
      [curOx - crownW, curY, curOz + crownD],
      [curOx + crownW, curY, curOz + crownD],
      [curOx + crownW, curY, curOz - crownD],
      [curOx - crownW, curY, curOz - crownD],
    ];
    const hiRing: V3[] = [
      [curOx - crownW * 0.96, curY + ch, curOz + crownD * 0.96],
      [curOx + crownW * 0.96, curY + ch, curOz + crownD * 0.96],
      [curOx + crownW * 0.96, curY + 1.8, curOz - crownD * 0.96],
      [curOx - crownW * 0.96, curY + 1.8, curOz - crownD * 0.96],
    ];
    add('crown-sloped-glass', glassMat, loft([loRing, hiRing]));
    if (mid) {
      add('crown-sloped-frame', accentMat, beam([curOx - crownW, curY + ch, curOz + crownD], [curOx + crownW, curY + ch, curOz + crownD], 0.65));
      add('crown-sloped-r1', accentMat, beam([curOx - crownW, curY + ch, curOz + crownD], [curOx - crownW, curY + 1.8, curOz - crownD], 0.55));
      add('crown-sloped-r2', accentMat, beam([curOx + crownW, curY + ch, curOz + crownD], [curOx + crownW, curY + 1.8, curOz - crownD], 0.55));
    }
    peakY = curY + ch;
  } else if (crown === 'diagrid_crown') {
    const ch = Math.max(7, Math.min(20, floorH * 3.5));
    add('crown-dg-glass', glassMat, taperPrism(
      scalePoly(crownBasePoly, 0.92, 0.92, curOx * 0.08, curOz * 0.08),
      scalePoly(crownBasePoly, 0.72, 0.72, curOx * 0.28, curOz * 0.28),
      curY, curY + ch,
    ));
    if (mid) {
      const bP = crownBasePoly;
      const tP = scalePoly(crownBasePoly, 0.76, 0.76, curOx * 0.24, curOz * 0.24);
      for (let i = 0; i < bP.length; i++) {
        const j = (i + 1) % bP.length;
        add(`crown-dg-a${i}`, accentMat, beam([bP[i][0], curY, bP[i][1]], [tP[j][0], curY + ch, tP[j][1]], 0.45));
        add(`crown-dg-b${i}`, accentMat, beam([bP[j][0], curY, bP[j][1]], [tP[i][0], curY + ch, tP[i][1]], 0.45));
      }
      add('crown-dg-ring', accentMat, prismPoly(tP, curY + ch - 0.5, curY + ch + 0.4));
    }
    peakY = curY + ch + 0.4;
  } else if (crown === 'lantern') {
    const ch = Math.max(6, floorH * 2.6);
    add('crown-lantern', glassMat, prismPoly(tierPoly(plan, crownW * 0.78, crownD * 0.78, curOx, curOz), curY, curY + ch));
    add('crown-lantern-cap', accentMat, prismPoly(tierPoly(plan, crownW * 0.86, crownD * 0.86, curOx, curOz), curY + ch, curY + ch + 0.9));
    if (mid) {
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        const px = curOx + sx * crownW * 0.82;
        const pz = curOz + sz * crownD * 0.82;
        add('crown-lan-pier', trimMat, box(px - 0.7, curY, pz - 0.7, px + 0.7, curY + ch + 1.6, pz + 0.7));
      }
      add('crown-lan-glow', 'b_beacon', prismPoly(tierPoly(plan, crownW * 0.56, crownD * 0.56, curOx, curOz), curY + 0.8, curY + ch - 0.6), { minor: true });
    }
    peakY = curY + ch + 1.6;
  } else if (crown === 'mansard') {
    const mh = Math.max(4.5, floorH * 1.7);
    const topM = scalePoly(crownBasePoly, 0.74, 0.74, curOx * 0.26, curOz * 0.26);
    add('crown-mansard', style === 'detroit_beaux_arts' ? 'b_copper_patina' : 'b_slate', taperPrism(crownBasePoly, topM, curY, curY + mh));
    add('crown-mansard-crest', accentMat, prismPoly(scalePoly(topM, 1.03, 1.03, curOx * -0.03, curOz * -0.03), curY + mh, curY + mh + 0.85));
    peakY = curY + mh + 0.85;
  } else if (crown === 'dome_cupola') {
    const drumH = Math.max(4.2, floorH * 1.4);
    const r = Math.min(crownW, crownD) * 0.54;
    const segs = full ? 16 : mid ? 10 : 6;
    const drumProf: V2[] = [[0, 0], [r, 0], [r, drumH], [r * 0.94, drumH + 0.3], [0, drumH + 0.3]];
    add('crown-drum', trimMat, place(lathe(drumProf, segs), { t: [curOx, curY, curOz] }));
    const domeH = r * 1.05;
    const domeProf: V2[] = [
      [0, 0], [r * 0.92, 0], [r * 0.86, domeH * 0.35], [r * 0.64, domeH * 0.72], [r * 0.28, domeH * 0.94], [0, domeH],
    ];
    add('crown-dome', 'b_copper_patina', place(lathe(domeProf, segs), { t: [curOx, curY + drumH, curOz] }));
    peakY = curY + drumH + domeH;
  } else if (crown === 'cantilever_deck') {
    const deckH = 1.4;
    const overPoly = tierPoly(plan, crownW * 1.18, crownD * 1.14, curOx, curOz);
    add('crown-cant-deck', accentMat, prismPoly(overPoly, curY, curY + deckH));
    add('crown-cant-pav', glassMat, prismPoly(tierPoly(plan, crownW * 0.66, crownD * 0.62, curOx, curOz), curY + deckH, curY + deckH + floorH * 1.4));
    add('crown-cant-cap', trimMat, prismPoly(tierPoly(plan, crownW * 0.84, crownD * 0.78, curOx, curOz), curY + deckH + floorH * 1.4, curY + deckH + floorH * 1.4 + 0.8));
    if (full) {
      add('crown-cant-trees', 'b_greenery', prismPoly(tierPoly(plan, crownW * 1.02, crownD * 0.98, curOx, curOz), curY + deckH, curY + deckH + 0.75), { minor: true });
    }
    peakY = curY + deckH + floorH * 1.4 + 0.8;
  } else if (crown === 'open_frame') {
    const fh = Math.max(6.5, floorH * 2.4);
    const colW = Math.max(0.9, crownW * 0.14);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const px = curOx + sx * (crownW - colW * 0.5);
      const pz = curOz + sz * (crownD - colW * 0.5);
      add('crown-of-col', accentMat, box(px - colW * 0.5, curY, pz - colW * 0.5, px + colW * 0.5, curY + fh, pz + colW * 0.5));
    }
    add('crown-of-top-f', accentMat, box(curOx - crownW, curY + fh - 1.1, curOz + crownD - colW, curOx + crownW, curY + fh, curOz + crownD));
    add('crown-of-top-b', accentMat, box(curOx - crownW, curY + fh - 1.1, curOz - crownD, curOx + crownW, curY + fh, curOz - crownD + colW));
    add('crown-of-top-l', accentMat, box(curOx - crownW, curY + fh - 1.1, curOz - crownD, curOx - crownW + colW, curY + fh, curOz + crownD));
    add('crown-of-top-r', accentMat, box(curOx + crownW - colW, curY + fh - 1.1, curOz - crownD, curOx + crownW, curY + fh, curOz + crownD));
    peakY = curY + fh;
  } else if (crown === 'crystal_shards') {
    // Iconic London Shard / Shenzhen crystalline fractured glass pinnacle fins
    const shBase = Math.max(14, Math.min(44, floorH * 6.5));
    const finSpecs: Array<[number, number, number, number, number]> = [
      [-crownW * 0.55, -crownD * 0.25, crownW * 0.42, crownD * 0.38, shBase * 1.00],
      [crownW * 0.42, crownD * 0.30, crownW * 0.40, crownD * 0.34, shBase * 0.84],
      [-crownW * 0.15, crownD * 0.52, crownW * 0.38, crownD * 0.30, shBase * 0.72],
      [crownW * 0.45, -crownD * 0.45, crownW * 0.36, crownD * 0.34, shBase * 0.62],
    ];
    for (let i = 0; i < finSpecs.length; i++) {
      const [fx, fz, fw, fd, fh] = finSpecs[i];
      const bot = rectPoly(fw, fd, curOx + fx * 0.45, curOz + fz * 0.45);
      const top = rectPoly(Math.max(0.45, fw * 0.12), Math.max(0.45, fd * 0.12), curOx + fx * 0.18, curOz + fz * 0.18);
      add(`crown-shard-${i}`, glassMat, taperPrism(bot, top, curY - 0.5, curY + fh));
      if (mid) {
        add(`crown-shard-rib-${i}`, accentMat, beam([bot[0][0], curY, bot[0][1]], [top[0][0], curY + fh, top[0][1]], 0.32));
        add(`crown-shard-rib2-${i}`, accentMat, beam([bot[2][0], curY, bot[2][1]], [top[2][0], curY + fh, top[2][1]], 0.32));
      }
    }
    peakY = curY + shBase;
  } else if (crown === 'skybridge_park') {
    // Iconic Marina Bay Sands / Singapore cantilevered rooftop sky-park boat deck!
    const deckW = crownW * 1.52;
    const deckD = crownD * 1.12;
    const deckH = 2.6;
    add('crown-skypark-hull', accentMat, prismPoly(chamferPoly(deckW, deckD, deckD * 0.45, curOx, curOz), curY, curY + deckH));
    add('crown-skypark-pav', glassMat, prismPoly(chamferPoly(deckW * 0.58, deckD * 0.56, deckD * 0.2, curOx, curOz), curY + deckH, curY + deckH + floorH * 1.4));
    add('crown-skypark-canopy', 'b_titanium', prismPoly(chamferPoly(deckW * 0.72, deckD * 0.68, deckD * 0.25, curOx, curOz), curY + deckH + floorH * 1.4, curY + deckH + floorH * 1.4 + 0.75));
    if (mid) {
      add('crown-skypark-trees', 'b_greenery', prismPoly(chamferPoly(deckW * 0.90, deckD * 0.85, deckD * 0.35, curOx, curOz), curY + deckH, curY + deckH + 1.55));
    }
    peakY = curY + deckH + floorH * 1.4 + 0.75;
  } else if (crown === 'ovoid_dome') {
    // Smooth glazed London Gherkin / European dome apex with steel diagrid crown ring!
    const r = Math.min(crownW, crownD) * 0.98;
    const dh = Math.max(8, r * 1.15);
    const segs = full ? 14 : mid ? 10 : 6;
    const domeProf: V2[] = [
      [0, 0], [r, 0], [r * 0.90, dh * 0.36], [r * 0.66, dh * 0.70], [r * 0.32, dh * 0.92], [0, dh],
    ];
    add('crown-ovoid-glass', glassMat, place(lathe(domeProf, segs), { t: [curOx, curY - 0.3, curOz] }));
    if (mid) {
      add('crown-ovoid-ring', accentMat, prismPoly(regularPoly(segs, r * 1.02, r * 1.02, curOx, curOz), curY - 0.4, curY + 0.5));
      add('crown-ovoid-cap', 'b_beacon', place(lathe([[0, 0], [r * 0.22, 0], [r * 0.16, 1.4], [0, 1.8]], 8), { t: [curOx, curY + dh - 0.5, curOz] }), { minor: true });
    }
    peakY = curY + dh + 1.2;
  } else if (crown === 'sunburst_deco') {
    // Iconic 1920s-1930s Chrysler Building Tiered Metallic Sunburst Arch Crown + Winged Corner Gargoyles!
    const tiersCrown = full ? 6 : mid ? 4 : 3;
    let sy = curY;
    let sw = crownW * 0.90;
    let sd = crownD * 0.90;
    const crownMet = style === 'deco_1920s_black_gold_radiator' ? 'b_gold_trim' : accentMat;
    for (let s = 0; s < tiersCrown; s++) {
      const sh = Math.max(2.6, floorH * (1.28 - s * 0.11));
      const nextSw = sw * 0.78;
      const nextSd = sd * 0.78;
      const botP = octagonPoly(sw, sd, curOx, curOz);
      const topP = octagonPoly(nextSw, nextSd, curOx, curOz);
      add(`crown-sun-${s}`, crownMet, taperPrism(botP, topP, sy, sy + sh));
      if (mid) {
        // Recessed Art Deco sunburst glass arch band wrapping each terraced metallic tier (warm dusk reflection, never neon white!)
        add(`crown-sun-gl-${s}`, glassMat, taperPrism(scalePoly(botP, 1.015, 1.015, curOx * -0.015, curOz * -0.015), scalePoly(topP, 1.015, 1.015, curOx * -0.015, curOz * -0.015), sy + 0.45, sy + sh - 0.55), { minor: s > 2 });
      }
      sy += sh;
      sw = nextSw;
      sd = nextSd;
    }
    peakY = sy;
  } else if (crown === 'gothic_pinnacles') {
    // Iconic 1920s Woolworth / Tribune Tower Pierced Gothic Octagonal Lantern + 4 Tall Corner Pinnacles + Flying Buttresses!
    const lanH = Math.max(10, floorH * 3.8);
    const lanR = Math.min(crownW, crownD) * 0.64;
    add('crown-goth-oct', wallMat, prismPoly(regularPoly(8, lanR, lanR, curOx, curOz), curY, curY + lanH));
    add('crown-goth-win', 'b_stained_glass', prismPoly(regularPoly(8, lanR * 1.02, lanR * 1.02, curOx, curOz), curY + 1.5, curY + lanH - 2.0));
    add('crown-goth-cap', trimMat, prismPoly(regularPoly(8, lanR * 1.08, lanR * 1.08, curOx, curOz), curY + lanH - 0.5, curY + lanH + 0.8));
    // Steep faceted octagonal Gothic pyramid roof atop lantern
    const pyrH = Math.max(11, lanR * 2.1);
    add('crown-goth-pyr', style === 'gothic_1930s_collegiate_spire' ? 'b_copper_patina' : trimMat, place(lathe([[0, 0], [lanR * 1.04, 0], [lanR * 0.56, pyrH * 0.45], [0.22, pyrH * 0.95], [0, pyrH]], 8), { t: [curOx, curY + lanH + 0.7, curOz] }));
    if (mid) {
      // 4 Tall Gothic Corner Turret Pinnacles + Diagonal Flying-Buttress Struts bracing the octagonal lantern!
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        const px = curOx + sx * crownW * 0.88;
        const pz = curOz + sz * crownD * 0.88;
        addPinnacle(`crown-goth-pin-${sx}-${sz}`, trimMat, px, curY, pz, Math.max(1.0, crownW * 0.12), lanH * 1.25);
        add(`crown-goth-fly-${sx}-${sz}`, trimMat, beam([px, curY + lanH * 0.68, pz], [curOx + sx * lanR * 0.72, curY + lanH * 0.92, curOz + sz * lanR * 0.72], 0.52, 0.72));
        if (full && hasGargoyles) {
          addGargoyle(`crown-goth-garg-${sx}-${sz}`, trimMat, px, curY + lanH * 0.55, pz, sx, sz, 1.05);
        }
      }
    }
    peakY = curY + lanH + pyrH + 0.8;
  } else {
    // spire or parapet_fin: stepped mechanical penthouse + screen
    const ph = Math.max(3.6, floorH * 1.35);
    add('crown-pent', wallMat, prismPoly(tierPoly(plan, crownW * 0.68, crownD * 0.68, curOx, curOz), curY, curY + ph));
    add('crown-pent-cap', trimMat, prismPoly(tierPoly(plan, crownW * 0.72, crownD * 0.72, curOx, curOz), curY + ph, curY + ph + 0.5));
    peakY = curY + ph + 0.5;
  }

  // Optional NYC / Detroit Landmark Spire / Communications Mast
  const effectiveSpire = crown === 'spire' ? Math.max(14, spireH) : spireH;
  if (effectiveSpire >= 4) {
    const segs = full ? 12 : mid ? 8 : 5;
    const baseR = Math.max(0.85, Math.min(2.6, Math.min(crownW, crownD) * 0.16));
    const spireProf: V2[] = [
      [0, 0],
      [baseR, 0],
      [baseR * 0.72, effectiveSpire * 0.28],
      [baseR * 0.34, effectiveSpire * 0.68],
      [0.14, effectiveSpire * 0.96],
      [0, effectiveSpire],
    ];
    add('spire-mast', accentMat, place(lathe(spireProf, segs), { t: [curOx, peakY - 0.3, curOz] }));
    if (mid) {
      add('spire-beacon', 'b_beacon', place(lathe([[0, 0], [0.36, 0], [0.36, 0.75], [0, 0.9]], 6), { t: [curOx, peakY + effectiveSpire - 0.5, curOz] }), { minor: true });
    }
    peakY += effectiveSpire;
  }

  // Historic rooftop water tank on Detroit / NYC prewar masonry towers (minor detail at full LOD)
  if (full && (style === 'detroit_beaux_arts' || style === 'nyc_cast_iron_loft' || style === 'detroit_albert_kahn') && crown !== 'dome_cupola') {
    const tx = curOx - crownW * 0.42;
    const tz = curOz - crownD * 0.38;
    const r = 1.65;
    add('wt-stand', 'b_metal_dark', box(tx - r * 0.7, curY, tz - r * 0.7, tx + r * 0.7, curY + 2.4, tz + r * 0.7), { minor: true, asym: true });
    add('wt-drum', 'b_tank_wood', place(lathe([[0, 0], [r, 0], [r, 3.2], [0, 4.3]], 10), { t: [tx, curY + 2.4, tz] }), { minor: true, asym: true });
  }
  } // end else (non-cathedral skyscraper)

  // =========================================================================
  // 5. ENGINEERED SUBTERRANEAN FOUNDATION & BASEMENT STRUCTURE (`group: 'subterranean'`)
  //    Built like a real tower: slurry wall, multi-level basement slabs, central shear core pit,
  //    thick reinforced concrete mat foundation slab, drilled bedrock caissons, & optional subway knock-out!
  // =========================================================================
  if (includeSubterranean) {
    const bFloorH = 3.4;
    const basementDepth = basementLevels * bFloorH;
    const matThick = Math.max(1.4, Math.min(3.2, totalFloors * 0.045));
    const matTopY = -basementDepth;
    const matBotY = matTopY - matThick;
    const totalSubDepth = Math.max(caissonDepth, basementDepth + matThick + 4);
    const subHw = hw * 0.96;
    const subHd = hd * 0.96;
    const subOpts = { group: 'subterranean' };

    // Perimeter slurry retaining wall enclosure (hollowed visually via basement slabs & core when cut away,
    // modelled as 4 closed retaining walls + mat slab so every shell is strictly watertight!)
    const wallT = 0.85;
    add('sub-slurry-n', 'b_foundation', box(-subHw, matTopY, subHd - wallT, subHw, -0.2, subHd), subOpts);
    add('sub-slurry-s', 'b_foundation', box(-subHw, matTopY, -subHd, subHw, -0.2, -subHd + wallT), subOpts);
    add('sub-slurry-w', 'b_foundation', box(-subHw, matTopY, -subHd + wallT, -subHw + wallT, -0.2, subHd - wallT), subOpts);
    add('sub-slurry-e', 'b_foundation', box(subHw - wallT, matTopY, -subHd + wallT, subHw, -0.2, subHd - wallT), subOpts);

    // Reinforced concrete mat / raft foundation slab
    add('sub-mat-slab', 'b_foundation', box(-subHw - 0.6, matBotY, -subHd - 0.6, subHw + 0.6, matTopY, subHd + 0.6), subOpts);

    // Central elevator & structural shear core pit running from street grade down into mat slab
    const coreHw = Math.max(3.2, hw * 0.28);
    const coreHd = Math.max(3.2, hd * 0.28);
    add('sub-core-pit', 'b_precast', box(-coreHw, matBotY - 1.8, -coreHd, coreHw, -0.1, coreHd), subOpts);

    // Multi-level basement slabs (B1 .. B_N) at LOD0 & LOD1
    if (mid) {
      for (let b = 1; b < basementLevels; b++) {
        const sy = -b * bFloorH;
        add(`sub-slab-b${b}`, 'b_precast', box(-subHw + wallT, sy - 0.35, -subHd + wallT, subHw - wallT, sy, subHd - wallT), { ...subOpts, minor: true });
      }
    }

    // Grid of drilled bedrock caissons / deep foundation piers under the mat slab
    const caissonLen = Math.max(3.5, totalSubDepth - (basementDepth + matThick));
    const cCols = full ? Math.max(2, Math.min(5, Math.round(W / 11))) : 2;
    const cRows = full ? Math.max(2, Math.min(5, Math.round(D / 11))) : 2;
    const cRad = Math.max(0.55, Math.min(1.15, totalFloors * 0.016));
    const cSegs = full ? 8 : 6;
    const cProf: V2[] = [[0, 0], [cRad * 1.35, 0], [cRad * 1.35, 0.9], [cRad, 1.4], [cRad, caissonLen], [0, caissonLen]];
    for (let ix = 0; ix < cCols; ix++) {
      const cx = -subHw * 0.78 + (cCols > 1 ? (subHw * 1.56 * ix) / (cCols - 1) : subHw * 0.78);
      for (let iz = 0; iz < cRows; iz++) {
        const cz = -subHd * 0.78 + (cRows > 1 ? (subHd * 1.56 * iz) / (cRows - 1) : subHd * 0.78);
        add(`sub-caisson-${ix}-${iz}`, 'b_granite', place(lathe(cProf, cSegs), { t: [cx, matBotY - caissonLen, cz] }), subOpts);
      }
    }

    // Optional transit-connected subterranean subway mezzanine knock-out portal on +Z side
    if (subwayLink && mid) {
      const mY0 = -Math.min(basementDepth, 7.2);
      const mY1 = mY0 + 4.4;
      add('sub-subway-knockout', 'b_steel_frame', box(-4.5, mY0, subHd, 4.5, mY1, subHd + 4.2), { ...subOpts, minor: true });
    }
  }

  // =========================================================================
  // 6. SOCKETS & COLLISION ENVELOPE
  // =========================================================================
  const sockets: Socket[] = [
    { name: 'ground', kind: 'ground', pos: [0, 0, 0], up: [0, 1, 0], fwd: [0, 0, 1] },
  ];
  if (includeSubterranean) {
    sockets.push({ name: 'subterranean', kind: 'ground', pos: [0, 0, 0], up: [0, 1, 0], fwd: [0, 0, 1] });
  }

  // Compute exact outer bounds across all emitted geometry (above-grade + subterranean when enabled)
  const lo: V3 = [-hw, -2.4, -hd];
  const hi: V3 = [hw, peakY, hd];
  for (const pc of pieces) {
    for (let i = 0; i < pc.positions.length; i += 3) {
      const x = pc.positions[i], y = pc.positions[i + 1], z = pc.positions[i + 2];
      if (x < lo[0]) lo[0] = x; if (x > hi[0]) hi[0] = x;
      if (y < lo[1]) lo[1] = y; if (y > hi[1]) hi[1] = y;
      if (z < lo[2]) lo[2] = z; if (z > hi[2]) hi[2] = z;
    }
  }

  const collision: CollisionShape[] = [{
    type: 'box',
    center: [(lo[0] + hi[0]) * 0.5, (lo[1] + hi[1]) * 0.5, (lo[2] + hi[2]) * 0.5],
    half: [(hi[0] - lo[0]) * 0.5 + 0.05, (hi[1] - lo[1]) * 0.5 + 0.05, (hi[2] - lo[2]) * 0.5 + 0.05],
  }];

  return { pieces, sockets, collision };
}
