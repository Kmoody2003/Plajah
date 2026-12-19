// playkit/parts/families/industrial.ts
//
// Plajah Native Industrial, Steelworks, Refinery, Warehouse, Logistics, Port & Rail Architecture Family.
// Built cleanly on playkit/parts closed-shell primitives so every structure is deterministic, watertight,
// outward-oriented, fast to build, lean in triangles across LOD0/1/2, shares weathered 2K photographic
// PBR + world-space TSL materials, and sits on deep grounded foundation slabs (`y = -1.6 m`) so nothing
// ever floats on graded port/industrial aprons.
//
// Frame: footprint centred on (0, 0), finished apron grade at y = 0, primary dock/rail/front face toward +Z.
import { lathe, loft, piece, place, type Shell } from '../mesh';
import type { CollisionShape, GenContext, PartFamily, Piece, Socket, V2, V3 } from '../types';

const num = (p: Record<string, number | string | boolean>, k: string, def: number): number => {
  const v = Number(p[k]);
  return Number.isFinite(v) ? v : def;
};
const str = (p: Record<string, number | string | boolean>, k: string, def: string): string => (
  p[k] === undefined || p[k] === null ? def : String(p[k])
);
const bool = (p: Record<string, number | string | boolean>, k: string, def: boolean): boolean => (
  p[k] === undefined || p[k] === null ? def : Boolean(p[k])
);

export const INDUSTRIAL_ARCHETYPES = [
  // Group A: 100 Industrial Buildings
  'steel_blast_mill',
  'sawtooth_factory',
  'refinery_process_unit',
  'tank_farm_cluster',
  'auto_assembly_plant',
  'grain_paper_mill',
  'power_turbine_hall',
  'foundry_coke_works',
  // Group B: 100 Warehouse, Logistics, Port & Rail Buildings
  'cross_dock_fulfillment',
  'cold_storage_hub',
  'port_transit_shed',
  'rail_roundhouse_depot',
  'intermodal_rail_hub',
  'accessory_dock_yard',
] as const;
export type IndustrialArchetype = (typeof INDUSTRIAL_ARCHETYPES)[number];

export const IND_WALL_MATS = [
  'corrugated_steel', 'corrugated_rust', 'corrugated_blue', 'corrugated_green', 'corrugated_cream',
  'corten_rust', 'soot_brick', 'brick_red', 'brick_brown', 'industrial_concrete', 'precast', 'boardformed',
  'tank_white', 'tank_silver', 'metal_panel', 'painted_steel_navy', 'painted_steel_red',
] as const;

export const IND_ROOF_MATS = [
  'slag_dark', 'corrugated_steel', 'corrugated_rust', 'corrugated_blue', 'slate', 'industrial_concrete', 'corten_rust',
] as const;

export const IND_FRAME_MATS = [
  'metal_dark', 'steel_frame', 'corten_rust', 'painted_steel_red', 'painted_steel_navy', 'painted_steel_yellow', 'steam_pipe',
] as const;

export const IND_TANK_MATS = [
  'tank_white', 'tank_silver', 'corrugated_steel', 'corten_rust', 'industrial_concrete',
] as const;

// ── Closed-shell geometric helpers (matching tower.ts winding invariants) ───────────────────────────────

function box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): Shell | null {
  const ax = Math.min(x0, x1), bx = Math.max(x0, x1);
  const ay = Math.min(y0, y1), by = Math.max(y0, y1);
  const az = Math.min(z0, z1), bz = Math.max(z0, z1);
  if (bx - ax < 0.04 || by - ay < 0.04 || bz - az < 0.04) return null;
  const ring = (y: number): V3[] => [[ax, y, az], [bx, y, az], [bx, y, bz], [ax, y, bz]];
  return loft([ring(ay), ring(by)]);
}

function slab(cx: number, y0: number, cz: number, w: number, h: number, d: number): Shell | null {
  return box(cx - w * 0.5, y0, cz - d * 0.5, cx + w * 0.5, y0 + h, cz + d * 0.5);
}

/** Closed cylinder along +Y with optional taper (rTop). */
function cylY(cx: number, y0: number, cz: number, rBot: number, h: number, rTop = rBot, segs = 12): Shell | null {
  if (h < 0.05 || rBot < 0.04) return null;
  const prof: V2[] = [[0, 0], [rBot, 0], [Math.max(0.04, rTop), h], [0, h]];
  return place(lathe(prof, Math.max(6, segs)), { t: [cx, y0, cz] });
}

/** Closed domed vertical tank (cylinder + elliptical dome cap). */
function domedTank(cx: number, y0: number, cz: number, r: number, h: number, domeH: number, segs = 16): Shell | null {
  if (h < 0.5 || r < 0.5) return null;
  const prof: V2[] = [[0, 0], [r, 0], [r, h]];
  const rings = domeH > 0.1 ? 4 : 0;
  for (let i = 1; i <= rings; i++) {
    const a = (i / rings) * (Math.PI * 0.5);
    prof.push([Math.max(0.001, Math.cos(a) * r), h + Math.sin(a) * domeH]);
  }
  if (rings === 0) prof.push([0, h]);
  else prof[prof.length - 1] = [0, h + domeH];
  return place(lathe(prof, Math.max(8, segs)), { t: [cx, y0, cz] });
}

/** Closed sphere on origin. */
function sphere(cx: number, cy: number, cz: number, r: number, segs = 14): Shell | null {
  const latSegs = Math.max(6, Math.round(segs * 0.6));
  const prof: V2[] = [];
  for (let i = 0; i <= latSegs; i++) {
    const a = -Math.PI * 0.5 + (i / latSegs) * Math.PI;
    const x = i === 0 || i === latSegs ? 0 : Math.max(0.02, Math.cos(a) * r);
    prof.push([x, Math.sin(a) * r]);
  }
  return place(lathe(prof, Math.max(8, segs)), { t: [cx, cy, cz] });
}

/** Closed gable prism: ridge along X when `alongX = true`, else along Z. */
function gable(cx: number, y0: number, cz: number, w: number, d: number, rise: number, alongX = true): Shell | null {
  if (rise < 0.08 || w < 0.3 || d < 0.3) return null;
  const hw = w * 0.5, hd = d * 0.5;
  if (alongX) {
    // Loft from -X face to +X face (triangle cross-section in YZ)
    const r = (x: number): V3[] => [[x, y0, cz - hd], [x, y0, cz + hd], [x, y0 + rise, cz]];
    return loft([r(cx - hw), r(cx + hw)]);
  }
  const r = (z: number): V3[] => [[cx + hw, y0, z], [cx - hw, y0, z], [cx, y0 + rise, z]];
  return loft([r(cz - hd), r(cz + hd)]);
}

/** Closed asymmetric sawtooth north-light bay: vertical glazed face toward +Z (or -Z), sloped roof opposite. */
function sawtoothBay(cx: number, y0: number, cz: number, w: number, d: number, rise: number): Shell | null {
  const hw = w * 0.5, hd = d * 0.5;
  const r = (x: number): V3[] => [[x, y0, cz - hd], [x, y0, cz + hd], [x, y0 + rise, cz + hd * 0.72]];
  return loft([r(cx - hw), r(cx + hw)]);
}

/** Closed rectangular structural strut / pipe connecting A -> B. */
function beam(a: V3, b: V3, w: number, d = w): Shell | null {
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
  const L = Math.hypot(dx, dy, dz);
  if (L < 0.08 || w < 0.03 || d < 0.03) return null;
  const tx = dx / L, ty = dy / L, tz = dz / L;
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

function matName(id: string): string {
  return id.startsWith('b_') ? id : `b_${id}`;
}

export const INDUSTRIAL: PartFamily = {
  id: 'industrial',
  version: 1,
  label: 'Industrial & Logistics Building',
  category: 'building',
  budget: 'tower',
  blurb: 'Photoreal industrial plants, steel mills, refineries, silos, cross-dock warehouses, cold storage, port transit sheds, rail depots & dockyard structures.',
  params: [
    { key: 'archetype', label: 'Archetype', kind: 'choice', options: [...INDUSTRIAL_ARCHETYPES], def: 'cross_dock_fulfillment' },
    { key: 'wall', label: 'Wall cladding', kind: 'choice', options: [...IND_WALL_MATS], def: 'corrugated_steel' },
    { key: 'roof', label: 'Roof', kind: 'choice', options: [...IND_ROOF_MATS], def: 'slag_dark' },
    { key: 'frame', label: 'Steel frame / accent', kind: 'choice', options: [...IND_FRAME_MATS], def: 'metal_dark' },
    { key: 'tank', label: 'Tank / silo finish', kind: 'choice', options: ['tank_white', 'tank_silver', 'corrugated_steel', 'corten_rust', 'industrial_concrete'], def: 'tank_white' },
    { key: 'w', label: 'Width', kind: 'number', min: 6, max: 110, step: 1, def: 38, unit: 'm' },
    { key: 'd', label: 'Depth', kind: 'number', min: 6, max: 85, step: 1, def: 24, unit: 'm' },
    { key: 'h', label: 'Main eave height', kind: 'number', min: 4, max: 46, step: 0.5, def: 11, unit: 'm' },
    { key: 'stacks', label: 'Stacks / columns', kind: 'number', min: 0, max: 5, step: 1, def: 1 },
    { key: 'stackH', label: 'Stack / tower height', kind: 'number', min: 10, max: 78, step: 1, def: 34, unit: 'm' },
    { key: 'docks', label: 'Loading dock bays', kind: 'number', min: 0, max: 14, step: 1, def: 6 },
    { key: 'bays', label: 'Structural bays', kind: 'number', min: 2, max: 10, step: 1, def: 4 },
    { key: 'hasCanopy', label: 'Canopy awning', kind: 'bool', def: true },
    { key: 'hasOffice', label: 'Attached office pod', kind: 'bool', def: true },
    { key: 'hasSilo', label: 'Side silos / dust collector', kind: 'bool', def: false },
    { key: 'hasPipeRack', label: 'Exterior pipe rack', kind: 'bool', def: false },
    { key: 'includeSubterranean', label: 'Subterranean foundation', kind: 'bool', def: false },
  ],
  requiredSockets: ['ground'],
  words: ['industrial', 'warehouse', 'factory', 'steel', 'mill', 'refinery', 'silo', 'port', 'rail', 'depot', 'logistics'],
  generate(p, ctx) {
    return generateIndustrial(p, ctx);
  },
};

function generateIndustrial(p: Record<string, number | string | boolean>, ctx: GenContext) {
  const arch = str(p, 'archetype', 'cross_dock_fulfillment') as IndustrialArchetype;
  const wallMat = matName(str(p, 'wall', 'corrugated_steel'));
  const roofMat = matName(str(p, 'roof', 'slag_dark'));
  const frameMat = matName(str(p, 'frame', 'metal_dark'));
  const tankMat = matName(str(p, 'tank', 'tank_white'));
  const concMat = 'b_industrial_concrete';
  const doorMat = 'b_dock_door';
  const glassMat = 'b_skylight_glass';
  const yellowMat = 'b_painted_steel_yellow';
  const redMat = 'b_painted_steel_red';
  const pipeMat = 'b_steam_pipe';
  const amberMat = 'b_hazard_amber';
  const rustMat = 'b_corten_rust';

  const W = num(p, 'w', 38);
  const D = num(p, 'd', 24);
  const H = num(p, 'h', 11);
  const stacks = Math.max(0, Math.round(num(p, 'stacks', 1)));
  const stackH = num(p, 'stackH', 34);
  const docks = Math.max(0, Math.round(num(p, 'docks', 6)));
  const bays = Math.max(2, Math.round(num(p, 'bays', 4)));
  const hasCanopy = bool(p, 'hasCanopy', true);
  const hasOffice = bool(p, 'hasOffice', true);
  const hasSilo = bool(p, 'hasSilo', false);
  const hasPipeRack = bool(p, 'hasPipeRack', false);
  const includeSubterranean = bool(p, 'includeSubterranean', false);

  const hw = W * 0.5;
  const hd = D * 0.5;
  const full = ctx.detail >= 0.85;
  const mid = ctx.detail >= 0.45;
  const seg = (n: number, min = 6) => ctx.seg(n, min);

  const pieces: Piece[] = [];
  const add = (name: string, mat: string, shell: Shell | null, opts: { minor?: boolean; asym?: boolean; group?: string } = {}) => {
    if (!shell) return;
    pieces.push(piece(name, mat, shell, { asym: opts.asym ?? true, minor: opts.minor, group: opts.group }));
  };

  /** Add grounded industrial concrete plinth extending safely below grade (`y = -1.6`). */
  const addFoundationPlinth = (fw = W + 0.5, fd = D + 0.5, lipH = 0.55) => {
    add('plinth', concMat, slab(0, -1.6, 0, fw, 1.6 + lipH, fd));
  };

  /** Add exterior structural steel pilasters along +/-Z or +/-X. */
  const addPilastersZ = (spanW: number, zFace: number, y0: number, y1: number, count: number, thick = 0.42) => {
    if (!mid) return;
    const n = Math.max(2, count);
    for (let i = 0; i <= n; i++) {
      const x = -spanW * 0.5 + (spanW * i) / n;
      add(`pil-z-${i}-${zFace > 0 ? 'p' : 'n'}`, frameMat, slab(x, y0, zFace, thick, y1 - y0, thick * 1.1), { minor: true });
    }
  };

  /** Add a row of recessed roll-up freight loading dock doors + canopies + yellow safety bollards on +Z (or -Z). */
  const addDockRow = (faceZ: number, dir: 1 | -1, spanW: number, count: number, raised = true, canopy = hasCanopy) => {
    if (count <= 0) return;
    const actualN = full ? count : Math.min(count, Math.max(2, Math.floor(count * 0.6)));
    const pitch = spanW / Math.max(1, actualN);
    const doorW = Math.min(3.5, Math.max(2.3, pitch * 0.58));
    const doorH = Math.min(4.0, Math.max(3.0, H * 0.42));
    const sillY = raised ? 1.05 : 0.05;
    if (raised) {
      add(`dock-apron-${dir}`, concMat, slab(0, -0.4, faceZ + dir * 1.1, spanW + 1.2, 1.45, 2.2));
    }
    for (let i = 0; i < actualN; i++) {
      const x = -spanW * 0.5 + (i + 0.5) * pitch;
      add(`dock-door-${dir}-${i}`, doorMat, slab(x, sillY, faceZ + dir * 0.14, doorW, doorH, 0.24));
      if (mid) {
        add(`dock-frame-${dir}-${i}`, frameMat, slab(x, sillY + doorH, faceZ + dir * 0.22, doorW + 0.42, 0.34, 0.38), { minor: true });
        if (i % 2 === 0 || full) {
          add(`dock-bump-l-${dir}-${i}`, yellowMat, cylY(x - doorW * 0.56, 0, faceZ + dir * 2.15, 0.11, 1.15, 0.11, 6), { minor: true });
          add(`dock-bump-r-${dir}-${i}`, yellowMat, cylY(x + doorW * 0.56, 0, faceZ + dir * 2.15, 0.11, 1.15, 0.11, 6), { minor: true });
        }
      }
    }
    if (canopy) {
      const cy = sillY + doorH + 0.72;
      add(`dock-canopy-${dir}`, frameMat, slab(0, cy, faceZ + dir * 1.65, spanW + 0.8, 0.24, 3.2));
      if (full) {
        const struts = Math.max(2, Math.floor(spanW / 8));
        for (let i = 0; i <= struts; i++) {
          const sx = -spanW * 0.48 + (spanW * 0.96 * i) / struts;
          add(`dock-strut-${dir}-${i}`, frameMat, beam([sx, cy, faceZ + dir * 2.85], [sx, cy + 1.55, faceZ + dir * 0.08], 0.12), { minor: true });
        }
      }
    }
  };

  /** Add rooftop RTU HVAC mechanical units + vents. */
  const addRoofUnits = (roofY: number, spanW: number, spanD: number, count: number) => {
    if (!mid || count <= 0) return;
    for (let i = 0; i < count; i++) {
      const rx = (ctx.rand() - 0.5) * spanW * 0.72;
      const rz = (ctx.rand() - 0.5) * spanD * 0.68;
      const uw = 2.0 + ctx.rand() * 2.6;
      const ud = 1.6 + ctx.rand() * 2.0;
      const uh = 1.0 + ctx.rand() * 1.0;
      add(`rtu-${i}`, pipeMat, slab(rx, roofY, rz, uw, uh, ud), { minor: true });
      if (full) add(`rtu-cap-${i}`, frameMat, slab(rx, roofY + uh, rz, uw * 0.75, 0.16, ud * 0.75), { minor: true });
    }
  };

  /** Add an articulated industrial smokestack with concrete footing, hazard red band & amber aviation beacon. */
  const addSmokestack = (sx: number, sz: number, rBot: number, height: number, mat = concMat, tag = 'stack') => {
    const sSeg = seg(14, 8);
    const rTop = Math.max(0.45, rBot * 0.64);
    add(`${tag}-base`, concMat, slab(sx, -1.6, sz, rBot * 2.6, 2.8, rBot * 2.6));
    add(`${tag}-shaft`, mat, cylY(sx, 1.0, sz, rBot, height - 1.0, rTop, sSeg));
    if (mid && height > 18) {
      add(`${tag}-band1`, redMat, cylY(sx, height * 0.80, sz, rBot + (rTop - rBot) * 0.80 + 0.06, height * 0.08, rBot + (rTop - rBot) * 0.88 + 0.06, sSeg), { minor: true });
      add(`${tag}-lip`, frameMat, cylY(sx, height - 0.35, sz, rTop + 0.25, 0.45, rTop + 0.25, sSeg), { minor: true });
      add(`${tag}-bcn`, amberMat, sphere(sx, height + 0.35, sz, Math.max(0.24, rTop * 0.28), 8), { minor: true });
    }
  };

  /** Add a side steel pipe rack running along X or Z. */
  const addSidePipeRack = (ox: number, oz: number, len: number, alongX: boolean) => {
    if (!mid) return;
    const hR = Math.min(6.4, H * 0.62);
    const posts = Math.max(2, Math.round(len / 9));
    for (let i = 0; i <= posts; i++) {
      const t = -len * 0.5 + (len * i) / posts;
      const px = alongX ? ox + t : ox;
      const pz = alongX ? oz : oz + t;
      add(`pr-p1-${i}`, frameMat, slab(px + (alongX ? 0 : -1.1), -0.6, pz + (alongX ? -1.1 : 0), 0.28, hR + 0.6, 0.28), { minor: true });
      add(`pr-p2-${i}`, frameMat, slab(px + (alongX ? 0 : 1.1), -0.6, pz + (alongX ? 1.1 : 0), 0.28, hR + 0.6, 0.28), { minor: true });
      add(`pr-bar-${i}`, frameMat, slab(px, hR, pz, alongX ? 0.30 : 2.6, 0.26, alongX ? 2.6 : 0.30), { minor: true });
    }
    for (let k = -1; k <= 1; k++) {
      const a: V3 = alongX ? [ox - len * 0.5, hR + 0.42, oz + k * 0.72] : [ox + k * 0.72, hR + 0.42, oz - len * 0.5];
      const b: V3 = alongX ? [ox + len * 0.5, hR + 0.42, oz + k * 0.72] : [ox + k * 0.72, hR + 0.42, oz + len * 0.5];
      add(`pr-pipe-${k}`, k === 0 ? yellowMat : pipeMat, beam(a, b, k === 0 ? 0.32 : 0.42), { minor: true });
    }
  };

  /** Optional front 2-story glass/steel office pod projecting subtly from main warehouse/plant. */
  const addFrontOfficePod = (ox: number, zFace: number, ow: number, od: number, oh: number) => {
    add('office-body', 'b_precast', slab(ox, -0.8, zFace + od * 0.5, ow, oh + 0.8, od));
    add('office-parapet', frameMat, slab(ox, oh, zFace + od * 0.5, ow + 0.4, 0.5, od + 0.4));
    const floors = Math.max(1, Math.round(oh / 3.5));
    for (let f = 0; f < floors; f++) {
      const wy = f * 3.4 + 1.0;
      add(`office-win-f-${f}`, glassMat, slab(ox, wy, zFace + od + 0.04, ow * 0.84, 1.55, 0.14));
      add(`office-win-l-${f}`, glassMat, slab(ox - ow * 0.5 - 0.04, wy, zFace + od * 0.52, 0.14, 1.55, od * 0.68), { minor: true });
      add(`office-win-r-${f}`, glassMat, slab(ox + ow * 0.5 + 0.04, wy, zFace + od * 0.52, 0.14, 1.55, od * 0.68), { minor: true });
    }
    if (mid) add('office-canopy', frameMat, slab(ox, 3.05, zFace + od + 1.05, ow * 0.46, 0.22, 2.2), { minor: true });
  };

  /** Optional steel cyclone dust collector or external silo pair. */
  const addSideSilo = (sx: number, sz: number, r: number, sh: number) => {
    const sSeg = seg(12, 8);
    add('side-silo-pad', concMat, slab(sx, -1.6, sz, r * 2.5, 2.1, r * 2.5));
    add('side-silo-body', tankMat, cylY(sx, 2.8, sz, r, sh - 2.8, r, sSeg));
    add('side-silo-cone', frameMat, cylY(sx, 1.2, sz, r * 0.25, 1.65, r, sSeg));
    add('side-silo-cap', tankMat, cylY(sx, sh, sz, r, r * 0.45, r * 0.22, sSeg));
    if (mid) {
      for (const lx of [-r * 0.72, r * 0.72]) for (const lz of [-r * 0.72, r * 0.72]) {
        add(`side-silo-leg-${lx > 0 ? 1 : 0}-${lz > 0 ? 1 : 0}`, frameMat, slab(sx + lx, 0, sz + lz, 0.28, 3.1, 0.28), { minor: true });
      }
    }
  };

  let peakY = H + 2;

  // =========================================================================
  // ARCHETYPE BUILDERS (14 distinct industrial / warehouse / port / rail forms)
  // =========================================================================

  if (arch === 'steel_blast_mill') {
    addFoundationPlinth(W + 1.0, D + 1.0, 0.65);
    const highD = D * 0.56;
    const lowD = D * 0.44;
    const highY = H * 1.32;
    add('mill-high', wallMat, slab(0, 0, -hd + highD * 0.5, W, highY, highD));
    add('mill-high-roof', roofMat, gable(0, highY, -hd + highD * 0.5, W + 0.8, highD + 0.8, Math.max(2.2, highD * 0.16), true));
    const monY = highY + Math.max(2.2, highD * 0.16) - 0.6;
    add('mill-monitor', wallMat, slab(0, monY, -hd + highD * 0.5, W * 0.90, 2.8, highD * 0.28));
    add('mill-mon-louvre', doorMat, slab(0, monY + 0.6, -hd + highD * 0.5, W * 0.91, 1.1, highD * 0.29 + 0.08));
    add('mill-mon-cap', roofMat, gable(0, monY + 2.8, -hd + highD * 0.5, W * 0.92, highD * 0.34, 1.05, true));
    // Lower charging / ladle aisle in front (+Z)
    add('mill-low', wallMat, slab(0, 0, hd - lowD * 0.5, W, H * 0.88, lowD));
    add('mill-low-roof', roofMat, gable(0, H * 0.88, hd - lowD * 0.5, W + 0.6, lowD + 0.6, Math.max(1.4, lowD * 0.14), true));
    // High clerestory glazing band along both bays
    add('mill-clere-f', glassMat, slab(0, H * 0.60, hd + 0.05, W * 0.94, 1.5, 0.16));
    add('mill-clere-b', glassMat, slab(0, highY * 0.72, -hd - 0.05, W * 0.94, 1.7, 0.16));
    addPilastersZ(W - 0.8, hd + 0.18, 0, H * 0.88, bays, 0.56);
    addPilastersZ(W - 0.8, -hd - 0.18, 0, highY, bays, 0.56);
    addDockRow(hd, 1, W * 0.78, Math.min(4, Math.max(2, Math.round(W / 12))), false, true);
    // Exterior blast-furnace stove / dust catcher cylinder + fume duct on -X/-Z
    const stoveR = Math.max(2.2, Math.min(4.2, D * 0.14));
    const stoveCount = Math.min(3, Math.max(1, stacks));
    for (let s = 0; s < stoveCount; s++) {
      const sx = -hw + 5.5 + s * (stoveR * 2.25);
      add(`stove-${s}`, rustMat, domedTank(sx, -0.4, -hd - stoveR * 1.15, stoveR, Math.min(stackH * 0.85, highY + 12), stoveR * 0.75, seg(14, 8)));
    }
    addSmokestack(hw - 4.5, -hd - 3.6, Math.max(1.4, D * 0.065), Math.max(stackH, highY + 14), concMat, 'bof-stack');
    if (mid) add('fume-duct', pipeMat, beam([hw - 4.5, Math.min(highY, 24), -hd - 3.6], [hw * 0.5, highY * 0.92, -hd + 2.0], 1.25), { minor: true });
    if (hasPipeRack) addSidePipeRack(hw + 2.4, 0, D * 0.82, false);
    peakY = Math.max(stackH, highY + 14);
  } else if (arch === 'sawtooth_factory') {
    addFoundationPlinth(W + 0.8, D + 0.8, 0.5);
    add('fac-body', wallMat, slab(0, 0, 0, W, H, D));
    add('fac-parapet', frameMat, slab(0, H - 0.1, 0, W + 0.5, 0.55, D + 0.5));
    const sawN = Math.max(2, Math.min(6, bays));
    const bd = D / sawN;
    const sawRise = Math.min(4.4, Math.max(2.4, bd * 0.42));
    for (let b = 0; b < sawN; b++) {
      const bz = -hd + (b + 0.5) * bd;
      add(`saw-${b}`, roofMat, sawtoothBay(0, H, bz, W - 0.5, bd - 0.15, sawRise));
      add(`saw-gl-${b}`, glassMat, slab(0, H + 0.25, bz + bd * 0.34, W - 1.2, sawRise * 0.78, 0.18));
    }
    addPilastersZ(W - 0.6, hd + 0.14, 0, H, Math.max(3, Math.round(W / 8)), 0.48);
    addPilastersZ(W - 0.6, -hd - 0.14, 0, H, Math.max(3, Math.round(W / 8)), 0.48);
    // Steel-sash horizontal industrial window strips
    const bands = Math.max(1, Math.min(3, Math.floor(H / 4.2)));
    for (let b = 0; b < bands; b++) {
      const wy = H * (0.48 + b * 0.18);
      if (wy + 1.4 > H) break;
      add(`fac-win-f-${b}`, glassMat, slab(0, wy, hd + 0.05, W * 0.92, 1.35, 0.14));
      add(`fac-win-b-${b}`, glassMat, slab(0, wy, -hd - 0.05, W * 0.92, 1.35, 0.14));
    }
    addDockRow(hd, 1, W * 0.72, Math.min(6, Math.max(2, docks)), true, hasCanopy);
    for (let s = 0; s < Math.min(2, stacks); s++) {
      addSmokestack(-hw + 4.2 + s * 4.4, -hd - 2.6, Math.max(1.0, Math.min(1.7, W * 0.04)), stackH, 'b_soot_brick', `chim-${s}`);
    }
    if (hasSilo) addSideSilo(hw + 3.4, -hd * 0.25, Math.min(2.6, D * 0.13), H + 5.5);
    if (hasPipeRack) addSidePipeRack(-hw - 2.2, 0, D * 0.76, false);
    peakY = Math.max(H + sawRise + 1, stackH);
  } else if (arch === 'refinery_process_unit') {
    addFoundationPlinth(W + 1.2, D + 1.2, 0.6);
    // Multi-level open steel structural rack frame + compressor shed
    const shedH = Math.min(9.5, H);
    add('ref-shed', wallMat, slab(-hw * 0.42, 0, -hd * 0.35, W * 0.44, shedH, D * 0.42));
    add('ref-shed-rf', roofMat, slab(-hw * 0.42, shedH, -hd * 0.35, W * 0.46, 0.4, D * 0.44));
    const frameW = W * 0.56;
    const frameD = D * 0.52;
    const frameH = Math.max(12, H * 1.45);
    const fx0 = hw * 0.18, fz0 = 0;
    const decks = full ? 3 : 2;
    for (const dx of [-frameW * 0.45, 0, frameW * 0.45]) for (const dz of [-frameD * 0.45, frameD * 0.45]) {
      add(`ref-col-${dx}-${dz}`, frameMat, slab(fx0 + dx, -0.4, fz0 + dz, 0.48, frameH + 0.4, 0.48));
    }
    for (let k = 1; k <= decks; k++) {
      const dy = (frameH * k) / (decks + 0.25);
      add(`ref-deck-${k}`, frameMat, slab(fx0, dy, fz0, frameW * 0.96, 0.34, frameD * 0.96));
      if (mid) add(`ref-rail-${k}`, yellowMat, slab(fx0, dy + 0.85, fz0 + frameD * 0.47, frameW * 0.96, 0.16, 0.12), { minor: true });
    }
    // Tall fractionating distillation columns with ring catwalk platforms
    const cols = Math.max(1, Math.min(4, stacks || 2));
    for (let c = 0; c < cols; c++) {
      const cr = Math.max(1.3, Math.min(2.8, Math.min(W, D) * (0.095 - c * 0.012)));
      const ch = stackH * (1.0 - c * 0.16);
      const cx = -hw * 0.38 + (cols > 1 ? (W * 0.68 * c) / (cols - 1) : hw * 0.35);
      const cz = hd * 0.22 - (c % 2) * D * 0.24;
      add(`dist-${c}`, c % 2 === 0 ? tankMat : pipeMat, domedTank(cx, 0.2, cz, cr, ch, cr * 0.65, seg(16, 8)));
      if (mid) {
        for (let y = 7; y < ch - 2; y += 7.5) {
          add(`dist-ring-${c}-${y}`, yellowMat, cylY(cx, y, cz, cr + 0.95, 0.24, cr + 0.95, seg(12, 8)), { minor: true });
        }
        add(`dist-bcn-${c}`, amberMat, sphere(cx, ch + cr * 0.65 + 0.35, cz, 0.28, 8), { minor: true });
      }
      if (c > 0 && mid) {
        add(`dist-ovh-${c}`, pipeMat, beam([cx, ch * 0.72, cz], [fx0, frameH * 0.82, fz0], 0.48), { minor: true });
      }
    }
    addSidePipeRack(0, hd - 2.6, W * 0.92, true);
    peakY = stackH + 3.0;
  } else if (arch === 'tank_farm_cluster') {
    addFoundationPlinth(W + 0.6, D + 0.6, 0.35);
    // Perimeter reinforced concrete containment bund wall
    const bt = 0.75, bh = 1.45;
    add('bund-n', concMat, slab(0, 0, hd, W + 0.4, bh, bt));
    add('bund-s', concMat, slab(0, 0, -hd, W + 0.4, bh, bt));
    add('bund-e', concMat, slab(hw, 0, 0, bt, bh, D));
    add('bund-w', concMat, slab(-hw, 0, 0, bt, bh, D));
    const isSphere = ctx.rand() < 0.34;
    if (isSphere) {
      const nSph = W > 32 ? 2 : 1;
      const sr = Math.min(7.8, Math.min(W / (nSph * 2.5), D * 0.34));
      for (let i = 0; i < nSph; i++) {
        const sx = nSph === 1 ? 0 : (i === 0 ? -hw * 0.44 : hw * 0.44);
        const yc = sr + 3.6;
        add(`horton-${i}`, tankMat, sphere(sx, yc, 0, sr, seg(16, 10)));
        const legs = full ? 8 : 6;
        for (let l = 0; l < legs; l++) {
          const a = (l / legs) * Math.PI * 2;
          const lx = sx + Math.cos(a) * sr * 0.84;
          const lz = Math.sin(a) * sr * 0.84;
          add(`h-leg-${i}-${l}`, frameMat, beam([lx, 0, lz], [lx, yc, lz], 0.38));
        }
        if (mid) add(`h-top-${i}`, yellowMat, cylY(sx, yc + sr - 0.15, 0, sr * 0.22, 0.35, sr * 0.22, 10), { minor: true });
      }
      peakY = sr * 2 + 4.5;
    } else {
      const cols = Math.max(1, Math.min(3, Math.floor(W / 14)));
      const rows = Math.max(1, Math.min(2, Math.floor(D / 14)));
      const cellW = (W - 3.5) / cols;
      const cellD = (D - 3.5) / rows;
      const tr = Math.max(3.4, Math.min(cellW, cellD) * 0.42);
      const th = Math.max(8, Math.min(22, H));
      for (let ix = 0; ix < cols; ix++) for (let iz = 0; iz < rows; iz++) {
        const tx = -W * 0.5 + 1.75 + (ix + 0.5) * cellW;
        const tz = -D * 0.5 + 1.75 + (iz + 0.5) * cellD;
        const domed = (ix + iz + Math.floor(ctx.rand() * 2)) % 2 === 0;
        add(`tk-${ix}-${iz}`, tankMat, domedTank(tx, 0.2, tz, tr, th, domed ? tr * 0.22 : 0, seg(18, 10)));
        if (mid) add(`tk-stair-${ix}-${iz}`, yellowMat, slab(tx + tr + 0.28, 0.2, tz, 0.55, th, 1.0), { minor: true });
      }
      peakY = th + tr * 0.24 + 0.5;
    }
    if (hasPipeRack) addSidePipeRack(0, -hd - 2.2, W * 0.85, true);
  } else if (arch === 'auto_assembly_plant') {
    addFoundationPlinth(W + 0.8, D + 0.8, 0.5);
    add('auto-hall', wallMat, slab(0, 0, -1.2, W, H, D - 2.4));
    add('auto-parapet', frameMat, slab(0, H, -1.2, W + 0.6, 0.9, D - 1.8));
    // Long continuous horizontal glazing band + vertical rhythm pilasters
    add('auto-clere-f', glassMat, slab(0, H * 0.66, hd - 2.36, W * 0.96, 1.65, 0.16));
    add('auto-clere-b', glassMat, slab(0, H * 0.66, -hd - 0.04, W * 0.96, 1.65, 0.16));
    addPilastersZ(W - 0.8, hd - 2.25, 0, H, bays, 0.48);
    // Projecting rooftop stamping penthouse
    add('auto-penth', 'b_corrugated_steel', slab(-hw * 0.18, H + 0.8, -hd * 0.2, W * 0.42, 4.2, D * 0.36));
    add('auto-penth-cap', frameMat, slab(-hw * 0.18, H + 5.0, -hd * 0.2, W * 0.44, 0.4, D * 0.38));
    addRoofUnits(H + 0.85, W * 0.86, D * 0.72, full ? 6 : 3);
    addDockRow(hd - 2.4, 1, W * 0.60, Math.min(8, Math.max(3, docks)), true, hasCanopy);
    if (hasOffice) addFrontOfficePod(hw * 0.58, hd - 2.4, Math.min(20, W * 0.34), Math.min(9, D * 0.32), Math.min(9.5, H * 0.82));
    for (let s = 0; s < Math.min(3, stacks); s++) {
      addSmokestack(-hw * 0.6 + s * 3.8, -hd + 3.2, 0.85, H + 11 + s * 2, pipeMat, `auto-vent-${s}`);
    }
    peakY = Math.max(H + 6, stacks > 0 ? H + 15 : H + 6);
  } else if (arch === 'grain_paper_mill') {
    addFoundationPlinth(W + 0.8, D + 0.8, 0.6);
    const cols = Math.max(2, Math.min(5, Math.floor(W / 6.2)));
    const rows = Math.max(1, Math.min(2, Math.floor(D / 6.5)));
    const sR = Math.max(2.4, Math.min(W / (cols * 2.02), D / (rows * 2.4)));
    const siloH = Math.max(18, H * 2.1);
    const totalW = (cols - 1) * sR * 1.96;
    const totalD = (rows - 1) * sR * 1.96;
    const sSeg = seg(12, 8);
    for (let ix = 0; ix < cols; ix++) for (let iz = 0; iz < rows; iz++) {
      const sx = -totalW * 0.5 + ix * sR * 1.96;
      const sz = -totalD * 0.5 + iz * sR * 1.96;
      add(`silo-${ix}-${iz}`, tankMat, cylY(sx, 0, sz, sR, siloH, sR, sSeg));
    }
    // Concrete headhouse gallery straddling silo crowns
    add('headhouse', concMat, slab(0, siloH, 0, totalW + sR * 1.8, 6.2, totalD + sR * 1.4));
    add('headhouse-top', concMat, slab(-totalW * 0.28, siloH + 6.2, 0, Math.max(6.4, sR * 2.6), 9.5, Math.max(6.2, sR * 2.3)));
    add('headhouse-cap', frameMat, slab(-totalW * 0.28, siloH + 15.7, 0, Math.max(6.8, sR * 2.8), 0.55, Math.max(6.6, sR * 2.5)));
    if (mid) add('headhouse-win', glassMat, slab(-totalW * 0.28, siloH + 11.8, Math.max(6.2, sR * 2.3) * 0.5 + 0.06, Math.max(5.0, sR * 2.0), 1.45, 0.14), { minor: true });
    // Covered rail unloading canopy along +Z apron
    add('grain-canopy', frameMat, slab(0, 6.2, hd + 1.8, W * 0.85, 0.36, 4.4));
    if (mid) {
      for (const px of [-W * 0.38, 0, W * 0.38]) add(`grain-col-${px}`, frameMat, slab(px, 0, hd + 3.6, 0.42, 6.2, 0.42), { minor: true });
    }
    peakY = siloH + 16.5;
  } else if (arch === 'power_turbine_hall') {
    addFoundationPlinth(W + 1.0, D + 1.0, 0.6);
    add('pwr-hall', wallMat, slab(-hw * 0.18, 0, 0, W * 0.62, H * 1.25, D * 0.82));
    add('pwr-roof', roofMat, slab(-hw * 0.18, H * 1.25, 0, W * 0.64, 0.6, D * 0.84));
    // Tall rhythmic industrial vertical glazing windows
    const winN = Math.max(3, Math.min(8, bays + 1));
    for (let i = 0; i < winN; i++) {
      const wx = -hw * 0.18 - W * 0.26 + ((W * 0.52) * i) / Math.max(1, winN - 1);
      add(`pwr-win-f-${i}`, glassMat, slab(wx, 2.8, D * 0.41 + 0.06, 1.8, H * 0.92, 0.16));
      add(`pwr-win-b-${i}`, glassMat, slab(wx, 2.8, -D * 0.41 - 0.06, 1.8, H * 0.92, 0.16));
    }
    // Cooling tower hyperbolic shell OR tall power-station twin stacks on +X side
    const ctX = hw * 0.46;
    const ctR = Math.max(4.6, Math.min(W * 0.22, D * 0.36));
    const ctH = Math.max(20, stackH * 0.92);
    const prof: V2[] = [[0, 0]];
    const ctRings = full ? 8 : 5;
    for (let i = 0; i <= ctRings; i++) {
      const t = i / ctRings;
      const r = ctR * (1 - 0.36 * Math.sin(t * Math.PI * 0.82) + 0.06 * t * t);
      prof.push([r, t * ctH]);
    }
    prof.push([ctR * 0.55, ctH]);
    add('cooling-tower', concMat, place(lathe(prof, seg(18, 10)), { t: [ctX, -0.4, 0] }));
    addSmokestack(-hw + 3.8, -D * 0.32, Math.max(1.5, D * 0.06), Math.max(stackH, H * 1.9 + 10), concMat, 'pwr-stack');
    if (stacks >= 2) addSmokestack(-hw + 8.6, -D * 0.32, Math.max(1.5, D * 0.06), Math.max(stackH, H * 1.9 + 10), concMat, 'pwr-stack-2');
    peakY = Math.max(ctH + 1, stackH + 1);
  } else if (arch === 'foundry_coke_works') {
    addFoundationPlinth(W + 1.0, D + 1.0, 0.6);
    const ovenH = Math.max(8.5, H * 0.88);
    add('coke-base', concMat, slab(0, 0, 0, W * 0.72, 1.8, D * 0.64));
    add('coke-brick', 'b_soot_brick', slab(0, 1.8, 0, W * 0.72, ovenH, D * 0.56));
    add('coke-deck', concMat, slab(0, 1.8 + ovenH, 0, W * 0.74, 0.65, D * 0.60));
    const doors = Math.max(4, Math.min(12, Math.floor((W * 0.68) / 3.4)));
    for (let i = 0; i < doors; i++) {
      const dx = -W * 0.32 + ((W * 0.64) * i) / Math.max(1, doors - 1);
      add(`coke-rib-f-${i}`, i % 2 === 0 ? frameMat : doorMat, slab(dx, 1.9, D * 0.28 + 0.14, 0.68, ovenH - 0.3, 0.36));
      add(`coke-rib-b-${i}`, i % 2 === 0 ? frameMat : doorMat, slab(dx, 1.9, -D * 0.28 - 0.14, 0.68, ovenH - 0.3, 0.36));
    }
    // Coal bunker tower (-X) & quench tower (+X)
    const bH = Math.max(22, H * 2.1);
    add('coal-tower', concMat, slab(-hw + 4.8, 0, 0, Math.min(11, W * 0.18), bH, Math.min(11, D * 0.55)));
    add('coal-cap', frameMat, slab(-hw + 4.8, bH, 0, Math.min(11.6, W * 0.19), 0.7, Math.min(11.6, D * 0.58)));
    add('quench-tower', concMat, slab(hw - 4.4, 0, D * 0.10, Math.min(9.5, W * 0.15), bH * 0.78, Math.min(9.5, D * 0.45)));
    add('quench-vent', rustMat, slab(hw - 4.4, bH * 0.78, D * 0.10, Math.min(7.0, W * 0.11), 5.2, Math.min(7.0, D * 0.34)));
    addSmokestack(-hw + 5.5, -hd + 3.2, Math.max(1.8, D * 0.08), Math.max(stackH, bH + 14), 'b_soot_brick', 'coke-stack');
    if (mid) add('gas-main', pipeMat, beam([-W * 0.34, 1.8 + ovenH + 2.6, D * 0.20], [W * 0.34, 1.8 + ovenH + 2.6, D * 0.20], 0.92), { minor: true });
    peakY = Math.max(stackH, bH + 14);
  } else if (arch === 'cross_dock_fulfillment') {
    addFoundationPlinth(W + 0.8, D + 0.8, 0.55);
    add('xd-body', wallMat, slab(0, 0, 0, W, H, D));
    add('xd-parapet', frameMat, slab(0, H, 0, W + 0.5, 0.72, D + 0.5));
    add('xd-band', frameMat, slab(0, H - 1.25, hd + 0.05, W + 0.25, 0.45, 0.16), { minor: true });
    add('xd-clere', glassMat, slab(0, H * 0.76, hd + 0.04, W * 0.88, 1.25, 0.14));
    addPilastersZ(W - 0.8, hd + 0.14, 0, H, bays, 0.44);
    addDockRow(hd, 1, W * (hasOffice ? 0.68 : 0.88), docks, true, hasCanopy);
    // Cross-dock rear loading doors (-Z)
    addDockRow(-hd, -1, W * 0.82, Math.max(2, Math.floor(docks * 0.7)), true, false);
    if (hasOffice) addFrontOfficePod(hw - Math.min(9.5, W * 0.18), hd, Math.min(16, W * 0.28), Math.min(7.5, D * 0.28), Math.min(8.0, H * 0.74));
    addRoofUnits(H + 0.65, W * 0.86, D * 0.74, full ? 5 : 3);
    peakY = H + 2.6;
  } else if (arch === 'cold_storage_hub') {
    addFoundationPlinth(W + 0.8, D + 0.8, 0.65);
    add('cs-body', wallMat, slab(0, 0, 0, W, H, D));
    add('cs-parapet', 'b_corrugated_blue', slab(0, H, 0, W + 0.4, 0.9, D + 0.4));
    // Heavy insulated refrigeration vestibule dock across front
    add('cs-vest', 'b_corrugated_cream', slab(0, 0, hd + 2.2, W * 0.86, Math.min(6.4, H * 0.56), 4.4));
    addDockRow(hd + 4.4, 1, W * 0.78, Math.max(3, Math.min(10, docks)), true, true);
    // Roof-mounted evaporative ammonia condenser banks
    const condN = full ? 4 : 2;
    for (let i = 0; i < condN; i++) {
      const cx = -W * 0.34 + (condN > 1 ? (W * 0.68 * i) / (condN - 1) : 0);
      add(`cs-cond-${i}`, 'b_tank_silver', slab(cx, H + 0.9, -D * 0.14, 4.4, 2.5, 3.2), { minor: true });
      add(`cs-fan-${i}`, frameMat, cylY(cx, H + 3.4, -D * 0.14, 1.05, 0.35, 1.05, 8), { minor: true });
    }
    if (hasOffice) addFrontOfficePod(-hw + Math.min(7.5, W * 0.18), hd, Math.min(12, W * 0.24), Math.min(5.2, D * 0.22), Math.min(7.2, H * 0.62));
    peakY = H + 4.0;
  } else if (arch === 'port_transit_shed') {
    addFoundationPlinth(W + 0.8, D + 0.8, 0.45);
    add('pt-body', wallMat, slab(0, 0, 0, W, H, D));
    const ridgeH = Math.max(2.0, D * 0.15);
    add('pt-roof', roofMat, gable(0, H, 0, W + 1.0, D + 1.4, ridgeH, true));
    add('pt-clere-f', glassMat, slab(0, H * 0.72, hd + 0.05, W * 0.90, 1.35, 0.14));
    add('pt-clere-b', glassMat, slab(0, H * 0.72, -hd - 0.05, W * 0.90, 1.35, 0.14));
    // Oversized marine sliding cargo doors on BOTH quay (+Z) and rail (-Z) elevations
    addDockRow(hd, 1, W * 0.86, Math.max(3, Math.min(8, docks)), false, true);
    addDockRow(-hd, -1, W * 0.84, Math.max(2, Math.min(6, Math.round(docks * 0.7))), false, true);
    if (mid) {
      const ventN = Math.max(2, Math.floor(W / 14));
      for (let i = 0; i < ventN; i++) {
        const vx = -W * 0.38 + (ventN > 1 ? (W * 0.76 * i) / (ventN - 1) : 0);
        add(`pt-vent-${i}`, pipeMat, cylY(vx, H + ridgeH - 0.2, 0, 0.65, 1.3, 0.45, 8), { minor: true });
      }
    }
    peakY = H + ridgeH + 1.2;
  } else if (arch === 'rail_roundhouse_depot') {
    addFoundationPlinth(W + 0.8, D + 0.8, 0.45);
    add('rr-body', wallMat, slab(0, 0, 0, W, H, D));
    add('rr-roof', roofMat, gable(0, H, 0, W + 0.6, D + 0.6, Math.max(2.0, D * 0.14), true));
    // Full-length raised locomotive clerestory skylight monitor
    const monY = H + Math.max(2.0, D * 0.14) - 0.5;
    add('rr-mon', frameMat, slab(0, monY, 0, W * 0.86, 2.6, Math.min(7.5, D * 0.32)));
    add('rr-mon-gl', glassMat, slab(0, monY + 0.5, 0, W * 0.87, 1.35, Math.min(7.65, D * 0.325) + 0.08));
    add('rr-mon-cap', roofMat, gable(0, monY + 2.6, 0, W * 0.88, Math.min(8.2, D * 0.36), 1.0, true));
    // Drive-through high locomotive stall portal doors on +Z and -Z
    const stalls = Math.max(2, Math.min(7, Math.floor(W / 6.8)));
    const pitch = W / stalls;
    for (let i = 0; i < stalls; i++) {
      const sx = -W * 0.5 + (i + 0.5) * pitch;
      const pW = Math.min(4.2, pitch * 0.62);
      const pH = Math.min(6.4, H * 0.66);
      add(`rr-door-f-${i}`, doorMat, slab(sx, 0, hd + 0.10, pW, pH, 0.24));
      add(`rr-door-b-${i}`, doorMat, slab(sx, 0, -hd - 0.10, pW, pH, 0.24));
      if (mid) add(`rr-hood-${i}`, frameMat, cylY(sx, H + Math.max(2.0, D * 0.14) + 0.4, hd * 0.32, 0.48, 2.6, 0.62, 8), { minor: true });
    }
    if (stacks > 0) addSmokestack(hw - 3.6, -hd - 2.4, 1.15, Math.max(24, stackH), 'b_soot_brick', 'rr-stack');
    peakY = Math.max(monY + 3.8, stacks > 0 ? stackH : monY + 3.8);
  } else if (arch === 'intermodal_rail_hub') {
    addFoundationPlinth(W + 0.6, D + 0.6, 0.5);
    const towerMode = W <= 16 && D <= 16;
    if (towerMode) {
      // Elevated Rail Yardmaster / Interlocking Switch Tower
      add('sw-shaft', wallMat, slab(0, 0, 0, W * 0.72, H, D * 0.72));
      add('sw-deck', concMat, slab(0, H, 0, W * 1.02, 0.55, D * 1.02));
      add('sw-cab', glassMat, slab(0, H + 0.55, 0, W * 0.90, 3.6, D * 0.90));
      add('sw-roof', roofMat, slab(0, H + 4.15, 0, W * 1.08, 0.55, D * 1.08));
      if (mid) {
        add('sw-mast', frameMat, beam([hw * 0.3, H + 4.7, -hd * 0.2], [hw * 0.3, H + 11.5, -hd * 0.2], 0.22), { minor: true });
        add('sw-bcn', amberMat, sphere(hw * 0.3, H + 11.75, -hd * 0.2, 0.25, 8), { minor: true });
      }
      peakY = H + 12.0;
    } else {
      // Intermodal gantry freight transfer bay / bulk rail tipple canopy
      const legH = Math.max(8.5, H);
      add('im-canopy-top', wallMat, slab(0, legH - 1.2, 0, W, 2.2, D));
      add('im-roof', roofMat, gable(0, legH + 1.0, 0, W + 0.6, D + 0.6, Math.max(1.8, D * 0.14), true));
      add('im-core', wallMat, slab(-hw * 0.45, 0, 0, W * 0.24, legH - 1.0, D * 0.88));
      const cols = Math.max(2, Math.min(6, bays));
      for (let i = 0; i <= cols; i++) {
        const x = -hw + 1.2 + ((W - 2.4) * i) / cols;
        add(`im-leg-f-${i}`, frameMat, slab(x, -0.4, hd - 1.1, 0.65, legH - 0.6, 0.65));
        add(`im-leg-b-${i}`, frameMat, slab(x, -0.4, -hd + 1.1, 0.65, legH - 0.6, 0.65));
      }
      if (mid) add('im-gantry-beam', yellowMat, slab(0, legH - 2.0, 0, W - 0.6, 0.9, 1.4), { minor: true });
      peakY = legH + Math.max(1.8, D * 0.14) + 1.5;
    }
  } else {
    // accessory_dock_yard: weighbridge, pump house, customs booth, maintenance garage, gatehouse
    addFoundationPlinth(W + 0.5, D + 0.5, 0.35);
    add('acc-body', wallMat, slab(0, 0, 0, W * 0.84, H, D * 0.84));
    add('acc-roof', roofMat, slab(0, H, 0, W * 0.92, 0.48, D * 0.92));
    add('acc-win', glassMat, slab(0, Math.max(1.2, H * 0.38), D * 0.42 + 0.05, W * 0.64, Math.min(1.8, H * 0.32), 0.14));
    if (docks > 0) addDockRow(D * 0.42, 1, W * 0.72, Math.min(4, docks), false, hasCanopy);
    else if (hasCanopy) {
      add('acc-canopy', frameMat, slab(hw * 0.45, Math.min(5.2, H * 0.82), 0, W * 0.65, 0.35, D * 1.1));
      add('acc-cp1', frameMat, slab(hw * 0.72, 0, D * 0.42, 0.32, Math.min(5.2, H * 0.82), 0.32));
      add('acc-cp2', frameMat, slab(hw * 0.72, 0, -D * 0.42, 0.32, Math.min(5.2, H * 0.82), 0.32));
    }
    if (hasSilo) addSideSilo(-hw * 0.65, -hd * 0.25, Math.min(2.2, D * 0.18), H + 4.5);
    if (hasPipeRack) addSidePipeRack(0, -hd * 0.55, W * 0.9, true);
    peakY = H + 1.5;
  }

  // Optional subterranean reinforced foundation slab (for X-Ray inspection mode!)
  if (includeSubterranean) {
    add('sub-mat', 'b_foundation', slab(0, -4.6, 0, W + 1.4, 3.0, D + 1.4), { group: 'subterranean' });
  }

  const sockets: Socket[] = [{ name: 'ground', kind: 'ground', pos: [0, 0, 0], up: [0, 1, 0], fwd: [0, 0, 1] }];
  const lo: V3 = [-hw - 2, -1.6, -hd - 2];
  const hi: V3 = [hw + 2, peakY, hd + 2];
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
