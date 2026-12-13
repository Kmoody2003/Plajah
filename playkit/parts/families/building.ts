// Buildings: parametric facades on a rectangular footprint (docs/plajah-3d-asset-pipeline.md §3).
//
// Frame: footprint centred on the origin, standing on y = 0, the street front toward +Z. A building is read the way an
// architectural design sheet draws it — a base (storefronts / stone plinth / lobby), upper floors of bays with punched,
// paired, triple, tall or ribbon windows (or a curtain wall), string courses, a cornice and a parapet — so a sheet's
// front elevation turns into a recipe by counting floors and bays and reading the swatches (§3.3).
//
// Construction (every piece a closed shell, so the parts checks hold):
//   core box (inset by the wall depth) → cladding boxes around the openings (one tall pier per bay line, one spandrel
//   per bay per floor gap: their sides ARE the window reveals) → glass set back in each opening → frame ring, meeting
//   rail, sill, lintel → base → string courses → mitred cornice lofts → parapet + coping → roof + plant.
// LODs (the generator runs again at detail 1 / 0.5 / 0.25): 0.5 drops frames, rails, lintels, brackets and plant;
// 0.25 is the core box with glass panes laid on it and a box cornice. The baked facade impostor (playkit/parts/
// facadeImpostor.ts) takes over past that.
import { lathe, loft, piece, place, type Shell } from '../mesh';
import type { CollisionShape, GenContext, PartFamily, Piece, Socket, UvMap, V2, V3 } from '../types';
import { SIGN_ASPECT, signRect } from '../../materials/signage';
import { num, str } from './common';

const WALLS = ['brick_red', 'brick_buff', 'brick_brown', 'limestone', 'stucco', 'concrete', 'metal_panel', 'curtain'] as const;
const AWNINGS = ['green', 'red', 'navy', 'charcoal', 'tan', 'stripe_green'] as const;

/** Axis-aligned closed box between two corners (12 triangles). */
export function box(a: V3, b: V3): Shell {
  const [x0, y0, z0] = [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.min(a[2], b[2])];
  const [x1, y1, z1] = [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.max(a[2], b[2])];
  const ring = (y: number): V3[] => [[x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1]];
  return loft([ring(y0), ring(y1)]);
}

/** One side of the building: s runs along it (0 … len), t points out of the wall, y up. */
/**
 * k0 / k1: mitre factor at the face's start / end, tan(turn / 2) for the turn between this face and its neighbour
 * (1 at a square corner, ~0.41 at a chamfer, small on a rounded corner's segments). arc: a segment of a rounded corner.
 */
interface Face { o: V3; u: V3; n: V3; len: number; role: 'front' | 'side' | 'back'; windows: boolean; k0?: number; k1?: number; arc?: boolean }
const at = (f: Face, s: number, y: number, t: number): V3 => [f.o[0] + f.u[0] * s + f.n[0] * t, y, f.o[2] + f.u[2] * s + f.n[2] * t];
const axisFace = (f: Face) => Math.abs(f.u[0]) > 0.9999 || Math.abs(f.u[2]) > 0.9999;
/** A box in the face's frame: axis-aligned on square faces, oriented along a chamfer or a rounded corner's segment. */
function fbox(f: Face, s0: number, s1: number, y0: number, y1: number, t0: number, t1: number): Shell {
  if (axisFace(f)) return box(at(f, s0, y0, t0), at(f, s1, y1, t1));
  const ring = (y: number): V3[] => [at(f, s0, y, t0), at(f, s1, y, t0), at(f, s1, y, t1), at(f, s0, y, t1)];
  return loft([ring(Math.min(y0, y1)), ring(Math.max(y0, y1))]);
}
/** A profile (t, y) swept along the whole face with mitred ends (the end ring sits on the corner's bisector). */
function mitred(f: Face, prof: V2[], y0: number, mitreStart = true, mitreEnd = true): Shell {
  const k0 = f.k0 ?? 1, k1 = f.k1 ?? 1;
  const ring = (end: boolean) => prof.map(([t, y]) => at(f, end ? f.len + (mitreEnd ? t * k1 : 0) : -(mitreStart ? t * k0 : 0), y0 + y, t));
  return loft([ring(false), ring(true)]);
}

// ── footprint: a rectangle whose two street corners may be chamfered or rounded ─────────────────────────────────
/** Footprint corners (x, z), in face order: front (left → right), right corner, right side, back, left side, left corner. */
function footprint(hw: number, hd: number, cutL: number, cutR: number, round: boolean, segs: number): V2[] {
  const pts: V2[] = [[-hw + cutL, hd], [hw - cutR, hd]];
  const n = round ? segs : 1;
  if (cutR > 0) for (let i = 1; i <= n; i++) { const a = (i / n) * Math.PI / 2; pts.push(round ? [hw - cutR + cutR * Math.sin(a), hd - cutR + cutR * Math.cos(a)] : [hw, hd - cutR]); }
  pts.push([hw, -hd], [-hw, -hd]);
  if (cutL > 0) for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI / 2; pts.push(round ? [-hw + cutL - cutL * Math.cos(a), hd - cutL + cutL * Math.sin(a)] : [-hw, hd - cutL]); }
  else pts.push([-hw, hd]);
  // drop the duplicate the left corner adds when it is cut (its last point is the front's first)
  return pts.filter((q, i) => { const r = pts[(i + 1) % pts.length]; return Math.hypot(q[0] - r[0], q[1] - r[1]) > 1e-6; });
}
/** The faces of a convex footprint, with outward normals, roles and the mitre factors at each corner. */
function facesOf(poly: V2[], party: string, round: boolean): Face[] {
  const n = poly.length;
  const dirs = poly.map((a, i) => { const b = poly[(i + 1) % n]; const l = Math.hypot(b[0] - a[0], b[1] - a[1]); return [(b[0] - a[0]) / l, (b[1] - a[1]) / l, l]; });
  const kAt = (i: number) => { const a = dirs[(i - 1 + n) % n], b = dirs[i]; const c = Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1])); return Math.tan(Math.acos(c) / 2); };
  return poly.map((a, i) => {
    const [ux, uz, len] = dirs[i];
    const nrm: V3 = [-uz, 0, ux];
    const axis = Math.abs(ux) > 0.9999 || Math.abs(uz) > 0.9999;
    const role: Face['role'] = nrm[2] > 0.9 ? 'front' : nrm[2] < -0.9 ? 'back' : 'side';
    const windows = !axis ? len >= 2.4 || round : nrm[0] > 0.9 ? party !== 'right' && party !== 'both' : nrm[0] < -0.9 ? party !== 'left' && party !== 'both' : true;
    return { o: [a[0], 0, a[1]], u: [ux, 0, uz], n: nrm, len, role, windows, k0: kAt(i), k1: kAt((i + 1) % n), arc: !axis && round };
  });
}
/** A convex polygon moved in (d > 0) or out (d < 0) by d, each corner on its bisector. */
function insetPoly(poly: V2[], d: number): V2[] {
  const n = poly.length;
  // outward normal of each edge (the footprint runs front left → right, so outward is (-dz, dx))
  const nrm = poly.map((a, i) => { const b = poly[(i + 1) % n]; const l = Math.hypot(b[0] - a[0], b[1] - a[1]); return [-(b[1] - a[1]) / l, (b[0] - a[0]) / l]; });
  return poly.map((v, i) => {
    const a = nrm[(i - 1 + n) % n], b = nrm[i], k = d / (1 + a[0] * b[0] + a[1] * b[1]);
    return [v[0] - (a[0] + b[0]) * k, v[1] - (a[1] + b[1]) * k] as V2;
  });
}
const prism = (poly: V2[], y0: number, y1: number): Shell => loft([poly.map(([x, z]) => [x, y0, z] as V3), poly.map(([x, z]) => [x, y1, z] as V3)]);
/** A rectangular frame (window/door surround) as one closed ring: outer rect minus inner, depth t0..t1. */
function frameRing(f: Face, s0: number, s1: number, y0: number, y1: number, w: number, t0: number, t1: number): Shell[] {
  // four boxes that meet at the corners without overlapping (watertight each, 48 tris; cheap enough, and robust)
  return [
    fbox(f, s0, s1, y0, y0 + w, t0, t1), fbox(f, s0, s1, y1 - w, y1, t0, t1),
    fbox(f, s0, s0 + w, y0 + w, y1 - w, t0, t1), fbox(f, s1 - w, s1, y0 + w, y1 - w, t0, t1),
  ];
}

const CORNICE: Record<string, V2[]> = {
  // (t out of the wall, y up from the cornice's foot); t < 0 rows sit inside the wall so the loft closes
  simple: [[-0.3, 0], [0.1, 0], [0.1, 0.1], [0.28, 0.24], [0.3, 0.36], [-0.3, 0.36]],
  classic: [[-0.3, 0], [0.06, 0], [0.06, 0.18], [0.14, 0.24], [0.2, 0.36], [0.52, 0.44], [0.55, 0.62], [0.6, 0.66], [0.6, 0.74], [-0.3, 0.74]],
  box: [[-0.3, 0], [0.18, 0], [0.18, 0.4], [-0.3, 0.4]],
};
const CORNICE_H: Record<string, number> = { simple: 0.36, classic: 0.74, bracketed: 0.74, box: 0.4, none: 0 };

export const BUILDING: PartFamily = {
  id: 'building', version: 1, label: 'Building', category: 'building', budget: 'building',
  // over 30 floors a building is a skyscraper: one per city block at most, so it gets the tower budget
  budgetFor: (p) => (Number(p.floors) > 30 ? 'tower' : 'building'),
  blurb: 'A city building on a rectangular footprint: brick, stone, stucco or curtain-wall facades, storefronts with awnings, punched or ribbon windows, string courses, cornice and parapet. Built to match an architectural design sheet.',
  words: ['building', 'facade', 'office block', 'apartment', 'storefront', 'shop', 'retail block', 'tower', 'loft', 'hotel', 'brownstone', 'mixed use'],
  requiredSockets: ['ground'],
  params: [
    { key: 'wall', label: 'Facade', kind: 'choice', options: [...WALLS], def: 'brick_red' },
    { key: 'trim', label: 'Trim', kind: 'choice', options: ['limestone', 'cast_stone', 'concrete', 'brick_brown', 'metal_dark'], def: 'cast_stone' },
    { key: 'width', label: 'Frontage', kind: 'number', min: 6, max: 80, step: 0.1, def: 24, unit: 'm' },
    { key: 'depth', label: 'Depth', kind: 'number', min: 6, max: 60, step: 0.1, def: 16, unit: 'm' },
    { key: 'floors', label: 'Floors', kind: 'number', min: 1, max: 80, step: 1, def: 4 },
    { key: 'floorH', label: 'Floor height', kind: 'number', min: 2.8, max: 5, step: 0.05, def: 3.4, unit: 'm' },
    { key: 'groundH', label: 'Ground floor height', kind: 'number', min: 3, max: 7, step: 0.05, def: 4.6, unit: 'm' },
    { key: 'bay', label: 'Bay width', kind: 'number', min: 1.6, max: 8, step: 0.05, def: 3.2, unit: 'm' },
    { key: 'window', label: 'Windows', kind: 'choice', options: ['single', 'paired', 'triple', 'tall', 'ribbon'], def: 'single' },
    { key: 'winW', label: 'Window width (share of bay)', kind: 'number', min: 0.2, max: 0.92, step: 0.01, def: 0.5 },
    { key: 'winH', label: 'Window height (share of floor)', kind: 'number', min: 0.3, max: 0.85, step: 0.01, def: 0.55 },
    { key: 'sash', label: 'Window frames', kind: 'choice', options: ['white', 'dark', 'alu'], def: 'white' },
    { key: 'panes', label: 'Panes across × down', kind: 'choice', options: ['1x1', '1x2', '2x2', '3x2', '3x3', '3x4'], def: '1x2' },
    { key: 'base', label: 'Ground floor', kind: 'choice', options: ['storefront', 'plinth', 'lobby'], def: 'storefront' },
    { key: 'shopBays', label: 'Bays per shop', kind: 'number', min: 1, max: 4, step: 1, def: 1 },
    { key: 'awning', label: 'Awnings', kind: 'choice', options: ['none', ...AWNINGS], def: 'green' },
    { key: 'cornice', label: 'Cornice', kind: 'choice', options: ['none', 'simple', 'classic', 'bracketed'], def: 'classic' },
    { key: 'bands', label: 'String courses', kind: 'choice', options: ['none', 'base', 'sills', 'floors'], def: 'base' },
    { key: 'lintels', label: 'Stone lintels', kind: 'bool', def: true },
    { key: 'piers', label: 'Pilasters', kind: 'bool', def: false },
    { key: 'parapet', label: 'Parapet', kind: 'number', min: 0, max: 2, step: 0.05, def: 0.6, unit: 'm' },
    { key: 'party', label: 'Party walls (no windows)', kind: 'choice', options: ['none', 'left', 'right', 'both'], def: 'none' },
    { key: 'balconies', label: 'Balconies', kind: 'choice', options: ['none', 'bays', 'continuous'], def: 'none' },
    { key: 'plant', label: 'Rooftop plant', kind: 'bool', def: true },
    { key: 'rooftop', label: 'Roofline', kind: 'choice', options: ['flat', 'water_tank', 'chimneys', 'penthouse'], def: 'flat' },
    { key: 'roof', label: 'Roof', kind: 'choice', options: ['flat', 'gable', 'gable_front', 'mansard'], def: 'flat' },
    { key: 'pitch', label: 'Roof pitch', kind: 'number', min: 20, max: 55, step: 1, def: 38, unit: '°' },
    { key: 'corner', label: 'Street corners', kind: 'choice', options: ['square', 'chamfer', 'round'], def: 'square' },
    { key: 'cornerSize', label: 'Corner cut / radius', kind: 'number', min: 1.5, max: 10, step: 0.1, def: 3.5, unit: 'm' },
    { key: 'cornerSide', label: 'Which corners', kind: 'choice', options: ['both', 'left', 'right'], def: 'both' },
  ],
  name: (p) => `${{ brick_red: 'Red brick', brick_buff: 'Buff brick', brick_brown: 'Brown brick', limestone: 'Limestone', stucco: 'Stucco', concrete: 'Concrete', metal_panel: 'Metal-clad', curtain: 'Glass' }[str(p, 'wall')] ?? 'Building'} ${str(p, 'base') === 'storefront' ? 'retail block' : 'building'}, ${num(p, 'floors')} floors`,
  generate: generateBuilding,
};

function generateBuilding(p: Record<string, number | string | boolean>, ctx: GenContext): { pieces: Piece[]; sockets: Socket[]; collision: CollisionShape[] } {
  const W = num(p, 'width'), D = num(p, 'depth'), floors = num(p, 'floors');
  const fh = num(p, 'floorH'), gh = num(p, 'groundH');
  const wallStyle = str(p, 'wall'), curtain = wallStyle === 'curtain';
  const wallMat = curtain ? 'b_spandrel' : `b_${wallStyle}`, trimMat = `b_${str(p, 'trim')}`;
  const frameMat = { white: 'b_sash_white', dark: 'b_sash_dark', alu: 'b_alu' }[str(p, 'sash')] ?? 'b_sash_white';
  const glassMat = 'b_glass', shopMat = 'b_shopfront', roofMat = 'b_roof';
  const detail = ctx.detail, full = detail >= 1, mid = detail >= 0.5;
  const pieces: Piece[] = [];
  const add = (name: string, mat: string, sh: Shell | Shell[], minor = false, asym = false, uvMap?: UvMap) => { for (const s of Array.isArray(sh) ? sh : [sh]) pieces.push(piece(name, mat, s, { minor, asym, uvMap })); };

  const corniceKind = str(p, 'cornice');
  const corH = CORNICE_H[corniceKind] ?? 0;
  const top = gh + (floors - 1) * fh;                   // top of the last floor = foot of the cornice
  const roofKind = str(p, 'roof'), flatRoof = roofKind !== 'gable' && roofKind !== 'gable_front' && roofKind !== 'mansard';
  const parapet = flatRoof ? num(p, 'parapet') : 0;   // a pitched or mansard roof sits on the cornice instead
  const H = top + corH + parapet;
  const depthWall = 0.34;                               // cladding thickness: core sits this far in
  const recess = curtain ? 0.06 : 0.2;                  // glass this far behind the wall face
  const party = str(p, 'party');

  // footprint and its faces, starting with the street front (+Z); the street corners may be chamfered or rounded
  // (a gabled roof needs a square plan, so it keeps square corners)
  const hw = W / 2, hd = D / 2;
  const cornerKind = str(p, 'corner'), round = cornerKind === 'round';
  const cut = cornerKind === 'square' || roofKind === 'gable' || roofKind === 'gable_front' ? 0 : Math.min(num(p, 'cornerSize'), W * 0.3, D * 0.45);
  const side = str(p, 'cornerSide');
  const poly = footprint(hw, hd, side !== 'right' ? cut : 0, side !== 'left' ? cut : 0, round, full ? 6 : mid ? 4 : 2);
  const faces = facesOf(poly, party, round);
  const roofArgs = { poly, W, D, eave: top + corH, wallMat, trimMat, glassMat, frameMat, detail, faces };

  // ── far LOD: one box and panes laid on it ──────────────────────────────────────────────
  if (!mid) {
    add('core', wallMat, prism(poly, 0, top + corH * 0.5));
    if (parapet > 0 || corH > 0) add('parapet', wallMat, prism(poly, top + corH * 0.5, H));
    for (const f of faces) {
      if (corH) add('cornice', trimMat, fbox(f, -0.2, f.len + 0.2, top, top + corH * 0.6, -0.1, 0.25));
      if (!f.windows) continue;
      if (f.arc) { for (const row of floorRows(p)) add('glass', glassMat, fbox(f, 0, f.len, row[0] + (row[1] - row[0]) * 0.18, row[0] + (row[1] - row[0]) * 0.82, -0.02, 0.03)); continue; }
      const ws = openings(f, p, ctx);
      // one pane per bay column per floor merged into a strip per floor: cheap and reads the same at range
      for (const row of floorRows(p)) {
        if (!ws.length) continue;
        add('glass', glassMat, fbox(f, ws[0][0], ws[ws.length - 1][1], row[0] + (row[1] - row[0]) * 0.18, row[0] + (row[1] - row[0]) * 0.82, -0.02, 0.03));
      }
      if ((f.role === 'front' || f.role === 'side') && f.len > 1.4) add('shop', glassMat, fbox(f, 0.6, f.len - 0.6, 0.6, gh - 0.9, -0.02, 0.03));
    }
    if (!flatRoof) return finishOut(pieces, W, D, Math.max(H, roof(p, ctx, add, roofArgs).top));
    add('roof', roofMat, prism(insetPoly(poly, 0.3), H - parapet - 0.01, H - parapet + 0.04));
    return finishOut(pieces, W, D, H);
  }

  // ── core ────────────────────────────────────────────────────────────────────────────
  const ci = depthWall;
  add('core', curtain ? 'b_spandrel' : wallMat, prism(insetPoly(poly, ci), 0, top));

  for (const f of faces) {
    const L = f.len;
    const ws = f.windows && !f.arc ? openings(f, p, ctx) : [];
    // ── upper floors ──
    if (f.arc) {
      arcFace(f, p, add, depthWall, recess, wallMat, trimMat, shopMat, glassMat);
    } else if (top - gh < 0.05) {
      // one storey: the base is the whole facade, nothing above it
    } else if (!f.windows) {
      add('wall', wallMat, fbox(f, 0, L, gh, top, -depthWall, 0));
    } else if (curtain) {
      curtainWall(f, ws, p, ctx, add, depthWall, recess);
    } else {
      punched(f, ws, p, ctx, add, depthWall, recess, frameMat, trimMat, wallMat);
    }
    // ── base ──
    if (!f.arc) base(f, p, ctx, add, ws, depthWall, wallMat, trimMat, shopMat, glassMat, frameMat);
    // ── cornice + parapet ──
    if (corH > 0) {
      const prof = corniceKind === 'bracketed' ? CORNICE.classic : (full ? CORNICE[corniceKind] : CORNICE.simple) ?? CORNICE.simple;
      add('cornice', trimMat, mitred(f, prof, top));
      if (corniceKind === 'bracketed' && full && !f.arc) {
        // console brackets under the corona, one per ~0.9 m
        const n = Math.max(2, Math.round(L / 0.9));
        for (let i = 0; i <= n; i++) {
          const s = 0.3 + (L - 0.6) * (i / n);
          add('bracket', trimMat, fbox(f, s - 0.07, s + 0.07, top - 0.34, top + 0.36, -0.02, 0.42), true);
        }
      }
    } else {
      add('wall-top', wallMat, fbox(f, 0, L, top, top + 0.02, -depthWall, 0));
    }
    if (parapet > 0) {
      add('parapet', wallMat, fbox(f, 0, L, top + corH, H - 0.08, -depthWall, 0));
      add('coping', trimMat, mitred(f, [[-depthWall - 0.04, 0], [0.05, 0], [0.05, 0.08], [-depthWall - 0.04, 0.08]], H - 0.08));
    }
  }
  // corner piers close the cladding where two faces meet at a square corner (their reveals would otherwise show the core)
  if (top - gh >= 0.05) for (const [x, z] of poly) {
    if (Math.abs(Math.abs(x) - hw) > 1e-6 || Math.abs(Math.abs(z) - hd) > 1e-6) continue;
    const sx = Math.sign(x), sz = Math.sign(z);
    add('corner', wallMat, box([x - sx * depthWall, gh, z - sz * depthWall], [x, top, z]));
  }
  if (!flatRoof) {
    const r = roof(p, ctx, add, roofArgs);
    const roofTop = rooftop(p, ctx, add, { W, D, top, corH, depthWall, wallMat, trimMat, glassMat, frameMat, full, roof: r });
    return finishOut(pieces, W, D, Math.max(H, r.top, roofTop));
  }
  // roof inside the parapet, and plant on it
  add('roof', roofMat, prism(insetPoly(poly, depthWall), top + corH - 0.02, top + corH + 0.05));
  if (full && num(p, 'floors') > 1 && p.plant) {
    const n = 1 + Math.floor(ctx.rand() * 3);
    for (let i = 0; i < n; i++) {
      const w = 1.4 + ctx.rand() * 2.2, d = 1.2 + ctx.rand() * 1.6, h = 0.9 + ctx.rand() * 1.4;
      const x = (ctx.rand() - 0.5) * Math.max(0, W - 2 * depthWall - w - 1), z = (ctx.rand() - 0.5) * Math.max(0, D - 2 * depthWall - d - 1);
      add('plant', 'b_alu', box([x - w / 2, top + corH + 0.05, z - d / 2], [x + w / 2, top + corH + 0.05 + h, z + d / 2]), true);
    }
    // stair bulkhead
    const bx = -hw + depthWall + 1 + ctx.rand() * Math.max(0.1, W - 2 * depthWall - 5), bz = -hd + depthWall + 0.8;
    add('bulkhead', wallMat, box([bx, top + corH + 0.05, bz], [bx + 3, top + corH + 2.6, bz + 2.4]), true);
  }
  const roofTop = rooftop(p, ctx, add, { W, D, top, corH, depthWall, wallMat, trimMat, glassMat, frameMat, full });
  return finishOut(pieces, W, D, Math.max(H, roofTop));
}

/**
 * The roofline that makes a skyline read as a city: a timber water tank on a steel stand (the Ironport / Detroit
 * look), brick chimney stacks with caps, or a set-back penthouse storey. Returns the highest point built.
 */
function rooftop(p: Record<string, number | string | boolean>, ctx: GenContext, add: (name: string, mat: string, sh: Shell | Shell[], minor?: boolean, asym?: boolean) => void,
  g: { W: number; D: number; top: number; corH: number; depthWall: number; wallMat: string; trimMat: string; glassMat: string; frameMat: string; full: boolean; roof?: RoofOut }): number {
  const kind = str(p, 'rooftop'), r0 = g.roof;
  // a gabled roof only takes chimneys (rising through it near the ridge); a mansard's flat top takes any of them
  if (r0?.ridge && kind !== 'chimneys') return 0;
  const y0 = r0 ? r0.flatY + 0.01 : g.top + g.corH + 0.05;
  const iw = g.W / 2 - g.depthWall - 0.6 - (r0?.inset ?? 0), id = g.D / 2 - g.depthWall - 0.6 - (r0?.inset ?? 0);
  if (kind === 'water_tank' && iw > 2.5 && id > 2.5) {
    const r = Math.min(2.4, iw * 0.4, id * 0.4), x = (ctx.rand() - 0.5) * (iw - r) * 1.2, z = -(id - r) * (0.3 + ctx.rand() * 0.5);
    const legH = 3.2, tankH = r * 2.1, segs = g.full ? 20 : 10;
    for (const [lx, lz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const ox = x + lx * r * 0.72, oz = z + lz * r * 0.72;
      add('tank-leg', 'b_metal_dark', box([ox - 0.12, y0, oz - 0.12], [ox + 0.12, y0 + legH, oz + 0.12]), true, true);
    }
    add('tank-deck', 'b_metal_dark', box([x - r * 0.95, y0 + legH - 0.18, z - r * 0.95], [x + r * 0.95, y0 + legH, z + r * 0.95]), true, true);
    // staves slightly bellied, iron hoops proud of them, a conical cap with a finial
    const prof: V2[] = [[0, 0], [r * 0.96, 0], [r, tankH * 0.5], [r * 0.96, tankH], [0, tankH]];
    add('tank', 'b_tank_wood', place(lathe(prof, segs), { t: [x, y0 + legH, z] }), true, true);
    if (g.full) for (const h of [0.18, 0.45, 0.72]) add('tank-hoop', 'b_metal_dark', place(lathe([[0, 0], [r + 0.04, 0], [r + 0.04, 0.08], [0, 0.08]], segs), { t: [x, y0 + legH + tankH * h, z] }), true, true);
    add('tank-cap', 'b_metal_dark', place(lathe([[0, 0], [r * 1.06, 0], [0.08, r * 0.75], [0, r * 0.8]], segs), { t: [x, y0 + legH + tankH, z] }), true, true);
    return y0 + legH + tankH + r * 0.8;
  }
  if (kind === 'chimneys') {
    const n = 2 + Math.floor(ctx.rand() * 3);
    let hi = y0;
    for (let i = 0; i < n; i++) {
      const w = 0.7 + ctx.rand() * 0.5, d = 0.6 + ctx.rand() * 0.4, h = 1.6 + ctx.rand() * 1.6 + (r0?.rise ?? 0);
      let x = (ctx.rand() < 0.5 ? -1 : 1) * (iw - w) * (0.4 + ctx.rand() * 0.6), z = (ctx.rand() - 0.5) * (id - d) * 1.8;
      if (r0?.ridge === 'x') z *= 0.15;          // near the ridge, where a stack clears the slates
      if (r0?.ridge === 'z') { x = z * (iw / Math.max(1, id)); z = (ctx.rand() - 0.5) * (id - d) * 1.8; x *= 0.15; }
      add('chimney', g.wallMat === 'b_spandrel' ? 'b_brick_brown' : g.wallMat, box([x - w / 2, y0 - 0.6, z - d / 2], [x + w / 2, y0 + h, z + d / 2]), true, true);
      add('chimney-cap', g.trimMat, box([x - w / 2 - 0.08, y0 + h, z - d / 2 - 0.08], [x + w / 2 + 0.08, y0 + h + 0.14, z + d / 2 + 0.08]), true, true);
      hi = Math.max(hi, y0 + h + 0.14);
    }
    return hi;
  }
  if (kind === 'penthouse' && iw > 4 && id > 4) {
    // one storey set back ~3 m from the street, glazed to the front, with its own coping
    const set = Math.min(3, id * 0.35), pw = iw * 0.8, ph = 3.3, zf = id - set, zb = -id + 0.4;
    add('penthouse', g.wallMat === 'b_spandrel' ? 'b_metal_panel' : g.wallMat, box([-pw, y0, zb], [pw, y0 + ph, zf - 0.12]));
    add('penthouse-glass', g.glassMat, box([-pw + 0.3, y0 + 0.4, zf - 0.16], [pw - 0.3, y0 + ph - 0.4, zf]));
    const n = Math.max(2, Math.round((pw * 2) / 1.6));
    if (g.full) for (let i = 0; i <= n; i++) { const xx = -pw + 0.3 + (2 * pw - 0.6) * (i / n); add('penthouse-mullion', g.frameMat, box([xx - 0.04, y0 + 0.4, zf - 0.05], [xx + 0.04, y0 + ph - 0.4, zf + 0.04]), true); }
    add('penthouse-coping', g.trimMat, box([-pw - 0.15, y0 + ph, zb - 0.15], [pw + 0.15, y0 + ph + 0.2, zf + 0.15]));
    return y0 + ph + 0.2;
  }
  return 0;
}

interface RoofOut { top: number; flatY: number; inset: number; rise: number; ridge?: 'x' | 'z' }

/**
 * Pitched and mansard roofs, on the cornice. gable: ridge along the frontage, slopes to the street and the back,
 * gable-end walls on the sides, dormers on the street slope. gable_front: ridge running back from the street, so the
 * gable (with an attic window) faces it, as on narrow warehouses and shophouses. mansard: a steep slate slope ~one
 * storey high to a flat top, a dormer over every window column, a curb at the break: the Second Empire roof.
 */
function roof(p: Record<string, number | string | boolean>, ctx: GenContext, add: Add,
  g: { poly: V2[]; W: number; D: number; eave: number; wallMat: string; trimMat: string; glassMat: string; frameMat: string; detail: number; faces: Face[] }): RoofOut {
  const kind = str(p, 'roof'), y0 = g.eave, mid = g.detail >= 0.5, full = g.detail >= 1, fh = num(p, 'floorH');
  if (kind === 'mansard') {
    const m = Math.min(1.1, g.W * 0.1, g.D * 0.1), mh = Math.min(fh * 0.95, 3.4);
    const lower = insetPoly(g.poly, -0.08), upper = insetPoly(g.poly, m);
    add('mansard', 'b_slate', loft([lower.map(([x, z]) => [x, y0, z] as V3), upper.map(([x, z]) => [x, y0 + mh, z] as V3)]));
    add('roof', 'b_roof', prism(insetPoly(g.poly, m + 0.05), y0 + mh - 0.02, y0 + mh + 0.05));
    if (mid) add('curb', g.trimMat, loft([insetPoly(g.poly, m - 0.12).map(([x, z]) => [x, y0 + mh - 0.1, z] as V3), insetPoly(g.poly, m - 0.12).map(([x, z]) => [x, y0 + mh + 0.12, z] as V3)]));
    if (mid) for (const f of g.faces) {
      if (!f.windows || f.arc || f.len < 2.4) continue;
      const tf = -m * 0.25, yb = y0 + mh * 0.18, yt = y0 + mh * 0.8;
      for (const [s0, s1] of openings(f, p, ctx)) {
        if (s1 - s0 < 0.5) continue;
        add('dormer', g.trimMat, fbox(f, s0 - 0.1, s1 + 0.1, yb, yt, -m - 0.4, tf));
        add('dormer-glass', g.glassMat, fbox(f, s0 + 0.06, s1 - 0.06, yb + 0.15, yt - 0.12, tf, tf + 0.02));
        if (full) add('dormer-frame', g.frameMat, frameRing(f, s0 + 0.06, s1 - 0.06, yb + 0.15, yt - 0.12, 0.06, tf, tf + 0.06), true);
        add('dormer-hood', g.trimMat, fbox(f, s0 - 0.2, s1 + 0.2, yt, yt + 0.14, -m - 0.4, tf + 0.12), true);
      }
    }
    return { top: y0 + mh + 0.12, flatY: y0 + mh + 0.05, inset: m, rise: 0 };
  }
  // gables: a = along the ridge, b = across it; P maps (a, y, b) into the building's frame
  const front = kind === 'gable_front';
  const P = (a: number, y: number, b: number): V3 => front ? [b, y, a] : [a, y, b];
  const A = front ? g.D / 2 : g.W / 2, S = front ? g.W / 2 : g.D / 2;
  const tanp = Math.tan((num(p, 'pitch') * Math.PI) / 180);
  const rise = Math.min(S * tanp, 8), R = y0 + rise, o = 0.35, th = 0.16, ye = y0 - o * (rise / S);
  // the attic: a triangular prism of wall, its ends flush with the gable walls
  const tri = (a: number): V3[] => [P(a, y0, -S), P(a, y0, S), P(a, R - 0.05, 0)];
  add('gable', g.wallMat, loft([tri(-A), tri(A)]));
  // the two slopes, overhanging the walls, and a ridge cap
  for (const sg of [-1, 1]) {
    const q = (dy: number): V3[] => [P(-A - o, ye + dy, sg * (S + o)), P(A + o, ye + dy, sg * (S + o)), P(A + o, R + dy, 0), P(-A - o, R + dy, 0)];
    add('roof-slope', 'b_slate', loft([q(0), q(th)]));
  }
  if (mid) add('ridge', 'b_metal_dark', box(P(-A - o, R + th - 0.06, -0.14), P(A + o, R + th + 0.1, 0.14)));
  // barge boards along the rakes at the gable ends
  if (full) for (const ea of [-A - o, A + o]) for (const sg of [-1, 1]) {
    const e0 = ea + (ea < 0 ? 0 : -0.06);
    const q = (a: number): V3[] => [P(a, ye - 0.22, sg * (S + o)), P(a, ye + th, sg * (S + o)), P(a, R + th, 0), P(a, R - 0.22, 0)];
    add('barge', g.trimMat, loft([q(e0), q(e0 + 0.06)]), true);
  }
  if (front && mid && rise > 2.2) {
    // attic window in the street gable
    const wy0 = y0 + rise * 0.22, wy1 = wy0 + Math.min(1.5, rise * 0.42), ww = Math.min(1.4, S * 0.4);
    add('attic-surround', g.trimMat, box([-ww / 2 - 0.12, wy0 - 0.12, A - 0.02], [ww / 2 + 0.12, wy1 + 0.12, A + 0.05]));
    add('attic-glass', g.glassMat, box([-ww / 2, wy0, A + 0.05], [ww / 2, wy1, A + 0.07]));
  }
  if (!front && mid && rise > 2.6) {
    // dormers on the street slope, one over every other window column of the front
    const f = g.faces.find((x) => x.role === 'front');
    const ws = f ? openings(f, p, ctx) : [];
    const dh = Math.min(1.9, rise * 0.5);
    ws.forEach(([s0, s1], i) => {
      if (i % 2 || ws.length < 2) return;
      const c = -A + (s0 + s1) / 2, w = Math.max(0.9, Math.min(1.6, s1 - s0 + 0.3)), bf = S - 0.7;
      const yb = y0 + 0.7 * (rise / S) - 0.1, yt = yb + dh;
      const bb = Math.max(0.3, S - (yt + 0.3 - y0) / (rise / S));
      add('dormer', g.wallMat, box(P(c - w / 2, yb - 0.3, bb), P(c + w / 2, yt, bf)));
      add('dormer-glass', g.glassMat, box(P(c - w / 2 + 0.16, yb + 0.15, bf), P(c + w / 2 - 0.16, yt - 0.15, bf + 0.02)));
      const cap = (b: number): V3[] => [P(c - w / 2 - 0.12, yt, b), P(c + w / 2 + 0.12, yt, b), P(c, yt + w * 0.42, b)];
      add('dormer-roof', 'b_slate', loft([cap(bb), cap(bf + 0.12)]));
    });
  }
  return { top: R + th + 0.1, flatY: R, inset: 0, rise, ridge: front ? 'z' : 'x' };
}

/** One segment of a rounded corner: ribbon glass per floor between spandrel bands, and curved shop glass below. */
function arcFace(f: Face, p: Record<string, number | string | boolean>, add: Add, dw: number, recess: number, wallMat: string, trimMat: string, shopMat: string, glassMat: string) {
  const L = f.len, gh = num(p, 'groundH'), fh = num(p, 'floorH'), curtain = str(p, 'wall') === 'curtain';
  const e0 = -(f.k0 ?? 1) * (recess + 0.02), e1 = L + (f.k1 ?? 1) * (recess + 0.02);
  const wh = fh * Math.min(0.7, Math.max(0.45, num(p, 'winH'))), sillY = (fh - wh) * 0.42;
  for (const [y0, y1] of floorRows(p)) {
    const a = curtain ? y0 + Math.min(0.9, fh * 0.26) : y0 + sillY, b = curtain ? y1 : a + wh;
    add('spandrel', wallMat, fbox(f, 0, L, y0, a, -dw, 0));
    add('glass', 'b_glass', fbox(f, e0, e1, a, b, -recess - 0.02, -recess));
    if (y1 - b > 1e-3) add('spandrel', wallMat, fbox(f, 0, L, b, y1, -dw, 0));
  }
  const bandsBase = str(p, 'bands') !== 'none', corniceY = gh - (bandsBase ? 0.32 : 0);
  if (bandsBase) add('base-cornice', trimMat, mitred(f, [[-dw, 0], [0.1, 0], [0.1, 0.1], [0.18, 0.2], [0.18, 0.32], [-dw, 0.32]], corniceY));
  const shop = str(p, 'base') === 'storefront', fb = corniceY - 0.75;
  add('fascia', shop ? shopMat : trimMat, fbox(f, 0, L, fb, corniceY, -dw, 0.02));
  add('bulkhead', shop ? shopMat : trimMat, fbox(f, 0, L, 0, 0.55, -dw, -0.24));
  add('shop-glass', glassMat, fbox(f, -(f.k0 ?? 1) * 0.32, L + (f.k1 ?? 1) * 0.32, 0.55, fb, -0.32, -0.3));
  add('shop-back', shop ? 'b_shop_interior' : 'b_shopfront', fbox(f, 0, L, 0.55, fb, -dw, -0.32));
  add('plinth', trimMat, fbox(f, -0.02, L + 0.02, 0, 0.12, -dw, 0.07));
}

function finishOut(pieces: Piece[], W: number, D: number, H: number) {
  const sockets: Socket[] = [{ name: 'ground', kind: 'ground', pos: [0, 0, 0], up: [0, 1, 0], fwd: [0, 0, 1] }];
  // one box around everything that is built (balconies, cornices and awnings reach past the walls)
  const lo = [-W / 2, 0, -D / 2], hi = [W / 2, H, D / 2];
  for (const pc of pieces) for (let i = 0; i < pc.positions.length; i += 3) for (let k = 0; k < 3; k++) {
    const v = pc.positions[i + k];
    if (v < lo[k]) lo[k] = v;
    if (v > hi[k]) hi[k] = v;
  }
  const collision: CollisionShape[] = [{ type: 'box', center: [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2], half: [(hi[0] - lo[0]) / 2 + 0.02, (hi[1] - lo[1]) / 2 + 0.02, (hi[2] - lo[2]) / 2 + 0.02] }];
  return { pieces, sockets, collision };
}

/** Rows of the upper floors: [floor bottom, floor top]. */
function floorRows(p: Record<string, number | string | boolean>): [number, number][] {
  const gh = num(p, 'groundH'), fh = num(p, 'floorH'), n = num(p, 'floors');
  return Array.from({ length: Math.max(0, n - 1) }, (_, i) => [gh + i * fh, gh + (i + 1) * fh] as [number, number]);
}

/**
 * Window openings along a face (s0, s1), shared by every upper floor so piers run up the whole facade.
 * End piers are at least 0.6 m so corners read solid, as on the sheets.
 */
function openings(f: Face, p: Record<string, number | string | boolean>, _ctx: GenContext): [number, number][] {
  const L = f.len, bayT = num(p, 'bay'), kind = str(p, 'window');
  const end = Math.max(0.6, bayT * 0.35);
  const n = Math.max(1, Math.round((L - 2 * end) / bayT));
  const bay = (L - 2 * end) / n;
  const out: [number, number][] = [];
  const winW = num(p, 'winW');
  for (let i = 0; i < n; i++) {
    const c = end + bay * (i + 0.5);
    if (kind === 'ribbon' || str(p, 'wall') === 'curtain') { out.push([end + bay * i + (i ? 0.06 : 0), end + bay * (i + 1) - (i < n - 1 ? 0.06 : 0)]); continue; }
    if (kind === 'paired') {
      const w = bay * winW * 0.5, gap = Math.max(0.18, bay * 0.08);
      out.push([c - gap / 2 - w, c - gap / 2], [c + gap / 2, c + gap / 2 + w]);
      continue;
    }
    const w = bay * (kind === 'triple' ? Math.max(winW, 0.7) : winW);
    out.push([c - w / 2, c + w / 2]);
  }
  return out;
}

type Add = (name: string, mat: string, sh: Shell | Shell[], minor?: boolean, asym?: boolean, uvMap?: UvMap) => void;

/** Punched openings in masonry/stucco: tall piers per gap, spandrels per floor gap, glass, frames, sills, lintels. */
function punched(f: Face, ws: [number, number][], p: Record<string, number | string | boolean>, ctx: GenContext, add: Add, dw: number, recess: number, frameMat: string, trimMat: string, wallMat: string) {
  const L = f.len, gh = num(p, 'groundH'), fh = num(p, 'floorH');
  const rows = floorRows(p);
  if (!rows.length) return;
  const kind = str(p, 'window');
  const wh = fh * (kind === 'tall' ? Math.max(num(p, 'winH'), 0.7) : num(p, 'winH'));
  const sillY = (fh - wh) * (kind === 'tall' ? 0.35 : 0.42);   // a little more wall above the window than below, as drawn
  const topY = rows[rows.length - 1][1];
  const full = ctx.detail >= 1;
  // piers: between consecutive openings, and the two ends, full height of the upper floors
  const edges = [0, ...ws.flat(), L];
  for (let i = 0; i < edges.length; i += 2) {
    const s0 = edges[i], s1 = edges[i + 1];
    if (s1 - s0 > 1e-3) add('pier', wallMat, fbox(f, s0, s1, gh, topY, -dw, 0));
    // pilasters stand proud of every other pier
    if (p.piers && full && i > 0 && i < edges.length - 2 && s1 - s0 > 0.3) add('pilaster', wallMat, fbox(f, s0 + 0.05, s1 - 0.05, gh, topY, 0, 0.1), true);
  }
  // spandrels: each opening column, between one window's head and the next one's sill
  for (const [s0, s1] of ws) {
    let y = gh;
    for (const [y0] of rows) {
      const wy0 = y0 + sillY, wy1 = wy0 + wh;
      add('spandrel', wallMat, fbox(f, s0, s1, y, wy0, -dw, 0));
      y = wy1;
      // the window itself
      add('glass', 'b_glass', fbox(f, s0, s1, wy0, wy1, -recess - 0.02, -recess));
      if (full) {
        const fw = Math.min(0.08, (s1 - s0) * 0.12);
        add('frame', frameMat, frameRing(f, s0, s1, wy0, wy1, fw, -recess - 0.01, -recess + 0.07));
        const [ax, dn] = str(p, 'panes').split('x').map(Number);
        // meeting rails / mullions / muntins
        for (let k = 1; k < ax; k++) { const s = s0 + ((s1 - s0) * k) / ax; add('mullion', frameMat, fbox(f, s - fw * 0.4, s + fw * 0.4, wy0 + fw, wy1 - fw, -recess - 0.005, -recess + 0.05)); }
        for (let k = 1; k < dn; k++) { const yy = wy0 + ((wy1 - wy0) * k) / dn; add('rail', frameMat, fbox(f, s0 + fw, s1 - fw, yy - fw * 0.4, yy + fw * 0.4, -recess - 0.005, -recess + 0.05)); }
        if (p.lintels) add('lintel', trimMat, fbox(f, s0 - 0.12, s1 + 0.12, wy1, wy1 + Math.min(0.3, fh * 0.08), -0.02, 0.03), true);
      }
      add('sill', trimMat, fbox(f, s0 - 0.06, s1 + 0.06, wy0 - 0.07, wy0, -recess, 0.06));
    }
    add('spandrel', wallMat, fbox(f, s0, s1, y, topY, -dw, 0));
  }
  // balconies: a slab at each upper floor line, a railing panel with a cap rail, returns at the ends
  const balc = str(p, 'balconies');
  if (balc !== 'none' && f.role !== 'side') {
    const out = 1.4, spans: [number, number][] = balc === 'continuous' ? [[0.25, L - 0.25]] : ws.map(([a, b]) => [a - 0.35, b + 0.35] as [number, number]);
    for (const [y0] of rows) for (const [a, b] of spans) {
      add('balcony', 'b_concrete', fbox(f, a, b, y0 - 0.2, y0, 0, out));
      add('railing', 'b_metal_dark', fbox(f, a, b, y0, y0 + 1.0, out - 0.05, out - 0.02));
      if (ctx.detail >= 1) {
        add('cap-rail', 'b_metal_dark', fbox(f, a, b, y0 + 1.0, y0 + 1.06, out - 0.07, out));
        for (const s of [a, b - 0.03]) add('railing', 'b_metal_dark', fbox(f, s, s + 0.03, y0, y0 + 1.0, 0, out - 0.05), true);
      }
    }
  }
  // string courses
  const bands = str(p, 'bands');
  if (bands === 'floors' || bands === 'sills') {
    for (const [y0] of rows.slice(1)) {
      const yb = bands === 'sills' ? y0 + sillY - 0.12 : y0 - 0.08;
      add('band', trimMat, fbox(f, -0.04, L + 0.04, yb, yb + 0.14, 0, 0.05), !full);
    }
  }
}

/** Curtain wall: vision glass per floor, spandrel bands at the slabs, mullions per bay, corner columns. */
function curtainWall(f: Face, ws: [number, number][], p: Record<string, number | string | boolean>, ctx: GenContext, add: Add, dw: number, recess: number) {
  const L = f.len, gh = num(p, 'groundH'), fh = num(p, 'floorH');
  const rows = floorRows(p);
  if (!rows.length) return;
  const topY = rows[rows.length - 1][1];
  const full = ctx.detail >= 1;
  for (const [y0, y1] of rows) {
    const sp = Math.min(0.9, fh * 0.26);
    add('spandrel', 'b_spandrel', fbox(f, 0, L, y0, y0 + sp, -dw, -0.02));
    add('glass', 'b_glass', fbox(f, 0.35, L - 0.35, y0 + sp, y1, -recess - 0.02, -recess));
    add('backer', 'b_spandrel', fbox(f, 0.35, L - 0.35, y0 + sp, y1, -dw, -recess - 0.02));
  }
  add('slab-top', 'b_spandrel', fbox(f, 0, L, topY - 0.02, topY, -dw, -0.02));
  // mullions every bay, half bays at full detail
  const edges = ws.length ? [ws[0][0], ...ws.map((w) => w[1])] : [];
  const step = full ? 2 : 1;
  for (let i = 0; i < edges.length; i++) {
    add('mullion', 'b_alu', fbox(f, edges[i] - 0.04, edges[i] + 0.04, gh, topY, -recess, 0.12));
    if (step === 2 && i < edges.length - 1) { const m = (edges[i] + edges[i + 1]) / 2; add('mullion', 'b_alu', fbox(f, m - 0.025, m + 0.025, gh, topY, -recess, 0.06), true); }
  }
  for (const [y0] of rows) add('transom', 'b_alu', fbox(f, 0.3, L - 0.3, y0 - 0.03, y0 + 0.03, -recess, 0.08));
  // corner columns
  add('column', 'b_spandrel', fbox(f, 0, 0.35, gh, topY, -dw, 0));
  add('column', 'b_spandrel', fbox(f, L - 0.35, L, gh, topY, -dw, 0));
}

/** Ground floor: storefronts with bulkheads, sign band and awnings; a stone plinth with windows; or an office lobby. */
function base(f: Face, p: Record<string, number | string | boolean>, ctx: GenContext, add: Add, ws: [number, number][], dw: number, wallMat: string, trimMat: string, shopMat: string, glassMat: string, frameMat: string) {
  const L = f.len, gh = num(p, 'groundH'), kind = str(p, 'base'), full = ctx.detail >= 1;
  const bandsBase = str(p, 'bands') !== 'none';
  const corniceY = gh - (bandsBase ? 0.32 : 0);
  if (bandsBase) add('base-cornice', trimMat, mitred(f, [[-dw, 0], [0.1, 0], [0.1, 0.1], [0.18, 0.2], [0.18, 0.32], [-dw, 0.32]], corniceY));
  const shopfront = kind === 'storefront' && f.windows && f.role !== 'back';
  if (!shopfront) {
    // solid base: stone (plinth) or the wall material, with the upper floors' window columns carried down
    const mat = kind === 'plinth' || kind === 'lobby' ? trimMat : wallMat;
    const sill = 0.9, head = Math.min(corniceY - 0.5, sill + (gh - 1.4));
    const cols = f.windows ? ws : [];
    const edges = [0, ...cols.flat(), L];
    for (let i = 0; i < edges.length; i += 2) if (edges[i + 1] - edges[i] > 1e-3) add('base-pier', mat, fbox(f, edges[i], edges[i + 1], 0, corniceY, -dw, 0));
    const lobby = kind === 'lobby' && f.role === 'front';
    const mid = Math.floor(cols.length / 2);
    cols.forEach(([s0, s1], i) => {
      if (lobby && Math.abs(i - mid) <= (cols.length > 4 ? 1 : 0)) {
        // entrance: full-height glass doors with a surround and a canopy
        add('base-spandrel', mat, fbox(f, s0, s1, head + 0.6, corniceY, -dw, 0));
        add('door-glass', glassMat, fbox(f, s0, s1, 0, head + 0.6, -0.42, -0.4));
        add('door-back', 'b_shopfront', fbox(f, s0, s1, 0, head + 0.6, -dw - 0.2, -0.42));
        if (full) add('door-frame', 'b_shopfront', frameRing(f, s0, s1, 0, head + 0.6, 0.09, -0.42, -0.3));
        if (i === mid) add('canopy', 'b_shopfront', fbox(f, s0 - 0.6, s1 + 0.6, head + 0.65, head + 0.85, 0, 1.6));
        return;
      }
      add('base-spandrel', mat, fbox(f, s0, s1, 0, sill, -dw, 0));
      add('base-spandrel', mat, fbox(f, s0, s1, head, corniceY, -dw, 0));
      add('glass', glassMat, fbox(f, s0, s1, sill, head, -0.22, -0.2));
      if (full) add('frame', frameMat, frameRing(f, s0, s1, sill, head, 0.07, -0.21, -0.13));
      add('sill', trimMat, fbox(f, s0 - 0.06, s1 + 0.06, sill - 0.07, sill, -0.2, 0.06));
    });
    if (!f.windows) add('base-wall', mat, fbox(f, 0, L, 0, corniceY, -dw, 0));
    return;
  }
  // storefronts: shops of `shopBays` window columns, piers at the shop lines carry the upper floors down
  const per = Math.max(1, num(p, 'shopBays'));
  const cols = ws.length ? ws : [[0.6, L - 0.6] as [number, number]];
  const shops: [number, number][] = [];
  // pier lines sit midway between window columns
  const lines = [0, ...cols.slice(0, -1).map((c, i) => (c[1] + cols[i + 1][0]) / 2), L];
  for (let i = 0; i < cols.length; i += per) shops.push([lines[i], lines[Math.min(cols.length, i + per)]]);
  const pierW = 0.55, bulk = 0.55, fascia = 0.75, setback = 0.3;
  const signTop = corniceY, signBot = signTop - fascia, glassTop = signBot - 0.12;
  const awning = str(p, 'awning');
  shops.forEach(([a, b], si) => {
    const s0 = a + (si === 0 ? 0.6 : pierW / 2), s1 = b - (si === shops.length - 1 ? 0.6 : pierW / 2);
    add('shop-pier', trimMat, fbox(f, a + (si === 0 ? 0 : -pierW / 2), s0, 0, signTop, -dw, 0.05));
    if (si === shops.length - 1) add('shop-pier', trimMat, fbox(f, s1, b, 0, signTop, -dw, 0.05));
    add('fascia', shopMat, fbox(f, s0, s1, signBot, signTop, -dw, 0.02));
    add('bulkhead', shopMat, fbox(f, s0, s1, 0, bulk, -dw, -setback + 0.06));
    add('shop-glass', glassMat, fbox(f, s0, s1, bulk, glassTop, -setback - 0.02, -setback));
    add('shop-back', 'b_shop_interior', fbox(f, s0, s1, bulk, signBot, -dw, -setback - 0.02));
    // the shop's sign: a painted board on the fascia, its name from the signage atlas (a different shop each time)
    if (ctx.detail >= 0.5 && s1 - s0 > 1.6) {
      const bh = fascia * 0.78, bw = Math.min(s1 - s0 - 0.3, bh * SIGN_ASPECT), c = (s0 + s1) / 2;
      const yb = signBot + (fascia - bh) / 2, x0 = c - bw / 2;
      const uvMap = { o: at(f, x0, yb, 0.07), u: [f.u[0] * bw, 0, f.u[2] * bw] as V3, v: [0, bh, 0] as V3, rect: signRect(Math.floor(ctx.rand() * 4096)) };
      add('sign', 'b_sign', fbox(f, x0, x0 + bw, yb, yb + bh, 0.02, 0.07), true, true, uvMap);
    }
    add('transom-head', shopMat, fbox(f, s0, s1, glassTop, signBot, -dw, -setback + 0.05));
    if (ctx.detail >= 0.5) {
      // frame, transom bar, and a door at one end (alternating) with its own frame
      add('shop-frame', shopMat, frameRing(f, s0, s1, bulk, glassTop, 0.07, -setback - 0.01, -setback + 0.06));
      const tY = glassTop - 0.55;
      add('transom', shopMat, fbox(f, s0 + 0.07, s1 - 0.07, tY - 0.035, tY + 0.035, -setback - 0.01, -setback + 0.05));
      const dw2 = Math.min(1.1, (s1 - s0) * 0.32), left = si % 2 === 0;
      const d0 = left ? s0 + 0.07 : s1 - 0.07 - dw2, d1 = d0 + dw2;
      add('door', shopMat, fbox(f, d0, d1, 0, tY - 0.04, -setback - 0.05, -setback + 0.02));
      add('door-glass', glassMat, fbox(f, d0 + 0.12, d1 - 0.12, 1.0, tY - 0.16, -setback - 0.075, -setback - 0.05));
      if (ctx.detail >= 1) for (let k = 1; k < 3; k++) { const s = s0 + ((d0 > s0 + 0.1 ? d0 : s1) - s0) * (k / 3); if (Math.abs(s - d0) > 0.2 && Math.abs(s - d1) > 0.2) add('shop-mullion', shopMat, fbox(f, s - 0.03, s + 0.03, bulk, tY, -setback - 0.01, -setback + 0.04), true); }
    }
    // awning: sloped canvas over the glass plus a front valance
    if (awning !== 'none') {
      const out = Math.min(1.5, 0.9 + (s1 - s0) * 0.05), drop = 0.75, yTop = signBot - 0.05, th = 0.03;
      const mat = `b_canvas_${awning}`;
      const prof: V2[] = [[0, yTop], [out, yTop - drop], [out, yTop - drop - th], [0, yTop - th]];
      add('awning', mat, loft([prof.map(([t, y]) => at(f, s0 + 0.05, y, t)), prof.map(([t, y]) => at(f, s1 - 0.05, y, t))]));
      add('valance', mat, fbox(f, s0 + 0.05, s1 - 0.05, yTop - drop - 0.26, yTop - drop, out - th, out));
      if (ctx.detail >= 0.5) for (const s of [s0 + 0.05, s1 - 0.08]) add('awning-side', mat, loft([[[0, yTop - th], [out, yTop - drop - th], [out, yTop - drop - 0.2], [0, yTop - 0.35]].map(([t, y]) => at(f, s, y, t)), [[0, yTop - th], [out, yTop - drop - th], [out, yTop - drop - 0.2], [0, yTop - 0.35]].map(([t, y]) => at(f, s + 0.03, y, t))]), true);
    }
  });
  // plinth strip under it all
  add('plinth', trimMat, fbox(f, -0.02, L + 0.02, 0, 0.12, -dw, 0.07));
}
