/**
 * wardrobe.ts — clothes and armour as real geometry, cut from parametric period patterns and fitted to the body by
 * offsetting from its field (docs/character-forge.md §3).
 *
 * First kit: Haru's tosei-gusoku (Momoyama "modern" armour, docs/era-clash-3d-era-accuracy.md: accurate, H), worn
 * over kosode and hakama:
 * - dō: rows of scalloped kozane plates on the torso's convex section, with kebiki silk lacing (odoshi), instanced;
 * - kusazuri: seven tassets, each a column of five lames on a spring chain;
 * - sode: the shoulder guards, seven lames each on a spring chain;
 * - kote (sleeves of cloth with iron splints and a hand plate), haidate (thigh apron of small plates), suneate
 *   (shin splints and knee guard);
 * - kabuto: a ribbed bowl, visor, turnbacks and a five-lame shikoro;
 * - cloth: kosode (with the sleeve hem on spring chains), hakama (ballooning legs gathered into the greaves, hem
 *   bulge on spring chains), obi, tabi and waraji.
 *
 * Rigid pieces carry one bone per vertex (plates never bend). Cloth is skinned from the body and fitted to it.
 * Every piece carries an era tag and the museum objects it is drawn from.
 */

import type { Vec3 } from '../engine';
import type { HumanAnatomy, HumanJoint } from './human';

// ---- Mesh building ------------------------------------------------------------------------------------------------

export class MeshBuilder {
  pos: number[] = []; nor: number[] = []; uv: number[] = []; idx: number[] = []; bone: string[] = [];
  /** Which piece each vertex belongs to (the wardrobe sets `tag` as it builds), so a piece can leave as its own asset. */
  tags: string[] = []; tag = '';
  get count() { return this.pos.length / 3; }
  vert(p: Vec3, n: Vec3, u: number, v: number, bone: string) {
    this.pos.push(p[0], p[1], p[2]); this.nor.push(n[0], n[1], n[2]); this.uv.push(u, v); this.bone.push(bone); this.tags.push(this.tag);
    return this.count - 1;
  }
  tri(a: number, b: number, c: number) { this.idx.push(a, b, c); }
  quad(a: number, b: number, c: number, d: number) { this.idx.push(a, b, c, a, c, d); }
  append(o: MeshBuilder) {
    const base = this.count;
    this.pos.push(...o.pos); this.nor.push(...o.nor); this.uv.push(...o.uv); this.bone.push(...o.bone);
    for (let k = 0; k < o.count; k++) this.tags.push(o.tags[k] || this.tag);
    for (const i of o.idx) this.idx.push(i + base);
  }
}

const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a: Vec3, k: number): Vec3 => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a: Vec3) => Math.hypot(a[0], a[1], a[2]);
const norm = (a: Vec3): Vec3 => mul(a, 1 / (len(a) || 1));
const lerp = (a: Vec3, b: Vec3, t: number): Vec3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const smooth01 = (t: number) => { const x = Math.max(0, Math.min(1, t)); return x * x * (3 - 2 * x); };

/** While a kit is being built, sheets turn to face away from this body (the field's gradient points out of it). */
let ORIENT: Field | null = null;
export function orientTo(field: Field | null) { ORIENT = field; }

/** A surface f(u, v) on a grid, normals from its partials, turned to face away from the body when one is set. */
export function sheet(mb: MeshBuilder, nu: number, nv: number, f: (u: number, v: number) => Vec3, bone: string | ((u: number, v: number) => string), uvSize: [number, number] = [1, 1], flip = false, orient = true): number & { flipped?: boolean } {
  const base = mb.count;
  const e = 1e-3;
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
    const u = i / nu, v = j / nv;
    const p = f(u, v);
    const du = sub(f(Math.min(1, u + e), v), f(Math.max(0, u - e), v));
    const dv = sub(f(u, Math.min(1, v + e)), f(u, Math.max(0, v - e)));
    let n = norm(cross(du, dv));
    if (flip) n = mul(n, -1);
    mb.vert(p, n, u * uvSize[0], v * uvSize[1], typeof bone === 'string' ? bone : bone(u, v));
  }
  if (ORIENT && orient && !flip) {
    let agree = 0;
    for (let v = base; v < mb.count; v += 3) {
      const g = ORIENT.grad(mb.pos[v * 3], mb.pos[v * 3 + 1], mb.pos[v * 3 + 2]);
      agree += Math.sign(g[0] * mb.nor[v * 3] + g[1] * mb.nor[v * 3 + 1] + g[2] * mb.nor[v * 3 + 2]);
    }
    if (agree < 0) { for (let v = base; v < mb.count; v++) for (let k = 0; k < 3; k++) mb.nor[v * 3 + k] *= -1; flip = true; }
  }
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
    const a = base + j * (nu + 1) + i, b = a + 1, c = a + nu + 2, d = a + nu + 1;
    if (flip) mb.quad(a, d, c, b); else mb.quad(a, b, c, d);
  }
  lastFlipped = flip;
  return base;
}
let lastFlipped = false;

/** A plate with thickness: front sheet, back sheet set in along the normal, and the four edges closed. */
export function plate(mb: MeshBuilder, nu: number, nv: number, f: (u: number, v: number) => Vec3, thick: number, bone: string, uvSize: [number, number] = [1, 1]) {
  const front = sheet(mb, nu, nv, f, bone, uvSize);
  const frontFlipped = lastFlipped;
  const nAt = (i: number, j: number): Vec3 => { const k = (front + j * (nu + 1) + i) * 3; return [mb.nor[k], mb.nor[k + 1], mb.nor[k + 2]]; };
  const pAt = (i: number, j: number): Vec3 => { const k = (front + j * (nu + 1) + i) * 3; return [mb.pos[k], mb.pos[k + 1], mb.pos[k + 2]]; };
  const back = sheet(mb, nu, nv, (u, v) => {
    const i = Math.round(u * nu), j = Math.round(v * nv);
    return sub(pAt(i, j), mul(nAt(i, j), thick));
  }, bone, uvSize, !frontFlipped, false);
  // edges: duplicate rim vertices with side normals
  const ring: [number, number][] = [];
  for (let i = 0; i <= nu; i++) ring.push([i, 0]);
  for (let j = 1; j <= nv; j++) ring.push([nu, j]);
  for (let i = nu - 1; i >= 0; i--) ring.push([i, nv]);
  for (let j = nv - 1; j >= 1; j--) ring.push([0, j]);
  const m = ring.length;
  const rimBase = mb.count;
  for (let r = 0; r < m; r++) {
    const [i, j] = ring[r];
    const [pi, pj] = ring[(r + m - 1) % m], [ni, nj] = ring[(r + 1) % m];
    const tangent = norm(sub(pAt(ni, nj), pAt(pi, pj)));
    const n = norm(cross(tangent, nAt(i, j)));
    const p = pAt(i, j);
    mb.vert(p, n, r / m, 0, bone);
    mb.vert(sub(p, mul(nAt(i, j), thick)), n, r / m, 1, bone);
  }
  for (let r = 0; r < m; r++) {
    const a = rimBase + r * 2, b = rimBase + ((r + 1) % m) * 2;
    mb.quad(a, a + 1, b + 1, b);
  }
  void back;
}

/** A tube along a polyline (cords, rims, straps' edges). */
export function tube(mb: MeshBuilder, pts: Vec3[], radius: number | ((t: number) => number), sides: number, bone: string | ((t: number) => string), flat = 1) {
  const base = mb.count;
  const n = pts.length;
  let ref: Vec3 = [0, 1, 0];
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    const dir = norm(sub(pts[Math.min(n - 1, i + 1)], pts[Math.max(0, i - 1)]));
    if (Math.abs(dot(dir, ref)) > 0.95) ref = [1, 0, 0];
    const x = norm(cross(dir, ref)), y = cross(x, dir);
    const r = typeof radius === 'number' ? radius : radius(t);
    for (let s = 0; s <= sides; s++) {
      const a = (s / sides) * Math.PI * 2;
      const nrm = add(mul(x, Math.cos(a)), mul(y, Math.sin(a) * flat));
      mb.vert(add(pts[i], add(mul(x, Math.cos(a) * r), mul(y, Math.sin(a) * r * flat))), norm(nrm), s / sides, t, typeof bone === 'string' ? bone : bone(t));
    }
  }
  for (let i = 0; i < n - 1; i++) for (let s = 0; s < sides; s++) {
    const a = base + i * (sides + 1) + s, b = a + 1, c = a + sides + 2, d = a + sides + 1;
    mb.quad(a, d, c, b);
  }
}

/** A unit box centred on the origin (instanced cords, rivets). */
export function unitBox(): MeshBuilder {
  const mb = new MeshBuilder();
  const faces: [Vec3, Vec3, Vec3][] = [[[1, 0, 0], [0, 1, 0], [0, 0, 1]], [[-1, 0, 0], [0, 1, 0], [0, 0, -1]], [[0, 1, 0], [0, 0, 1], [1, 0, 0]], [[0, -1, 0], [0, 0, -1], [1, 0, 0]], [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [-1, 0, 0], [0, 1, 0]]];
  for (const [n, u, v] of faces) {
    const c = mul(n, 0.5);
    const b = mb.count;
    for (const [su, sv] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) mb.vert(add(c, add(mul(u, su * 0.5), mul(v, sv * 0.5))), n, (su + 1) / 2, (sv + 1) / 2, '');
    mb.quad(b, b + 1, b + 2, b + 3);
  }
  return mb;
}

// ---- Fitting to the body's field ------------------------------------------------------------------------------------

export type Field = { d: (x: number, y: number, z: number) => number; grad: (x: number, y: number, z: number) => Vec3 };

/** Distance from an inside point to where the body ends along a direction. */
export function reach(field: Field, from: Vec3, dir: Vec3, max = 0.5): number {
  let t = 0;
  const step = 0.003;
  while (t < max) {
    const p = add(from, mul(dir, t));
    if (field.d(p[0], p[1], p[2]) > 0) return t;
    t += step;
  }
  return max;
}

/** A horizontal section of the trunk at height y: its centre and a convex radius per angle (θ = 0 is +x, π/2 is +z). */
export function trunkSection(field: Field, y: number, n = 72, ignoreArms = true) {
  const front = reach(field, [0, y, 0], [0, 0, 1]), back = reach(field, [0, y, 0], [0, 0, -1]);
  const cz = (front - back) / 2;
  const pts: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const dir: Vec3 = [Math.cos(a), 0, Math.sin(a)];
    let r = reach(field, [0, y, cz], dir, 0.4);
    if (ignoreArms) r = Math.min(r, 0.24);
    pts.push([Math.cos(a) * r, cz + Math.sin(a) * r]);
  }
  const hull = convexHull(pts);
  const radius = (a: number) => rayHull(hull, [0, cz], [Math.cos(a), Math.sin(a)]);
  return { cz, radius };
}

/**
 * A section of a limb in the plane spanned by e1, e2 around c: convex radius per angle (θ from e1 toward e2).
 * Loose garments hang from the hull, never from the dips between muscles; a march that starts outside the limb
 * (near the crotch, say) reads as no surface, and the hull bridges it.
 */
export function limbSection(field: Field, c: Vec3, e1: Vec3, e2: Vec3, n = 48, maxR = 0.2) {
  const pts: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const dir = add(mul(e1, Math.cos(a)), mul(e2, Math.sin(a)));
    const r = reach(field, c, dir, maxR);
    if (r > 0.004 && r < maxR - 0.001) pts.push([Math.cos(a) * r, Math.sin(a) * r]);
  }
  if (pts.length < 6) return () => 0.05;
  const hull = convexHull(pts);
  return (a: number) => rayHull(hull, [0, 0], [Math.cos(a), Math.sin(a)]);
}

function convexHull(p: [number, number][]) {
  const pts = [...p].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const crossz = (o: number[], a: number[], b: number[]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: [number, number][] = [], upper: [number, number][] = [];
  for (const q of pts) { while (lower.length >= 2 && crossz(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop(); lower.push(q); }
  for (const q of pts.reverse()) { while (upper.length >= 2 && crossz(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop(); upper.push(q); }
  return lower.slice(0, -1).concat(upper.slice(0, -1));
}
function rayHull(hull: [number, number][], o: [number, number], d: [number, number]) {
  let best = 0;
  for (let i = 0; i < hull.length; i++) {
    const a = hull[i], b = hull[(i + 1) % hull.length];
    const ex = b[0] - a[0], ey = b[1] - a[1];
    const den = d[0] * ey - d[1] * ex;
    if (Math.abs(den) < 1e-9) continue;
    const t = ((a[0] - o[0]) * ey - (a[1] - o[1]) * ex) / den;
    const s = ((a[0] - o[0]) * d[1] - (a[1] - o[1]) * d[0]) / den;
    if (t > 0 && s >= -1e-6 && s <= 1 + 1e-6) best = Math.max(best, t);
  }
  return best;
}

// ---- The kit --------------------------------------------------------------------------------------------------------

export interface SpringChainOut { bones: string[]; stiffness: number; drag: number; gravity: number; radius: number; maxAngle?: number }

/**
 * A garment simulated as cloth (playkit/character/clothSim.ts): a coarse particle grid sampled from the same surface
 * the garment's mesh was built from, row-major, row 0 at v = 0. The game binds the mesh to it triangle by triangle.
 */
export interface ClothSimOut {
  name: string;
  /** The cloth material whose primitive this grid drives. */
  material: string;
  cols: number;
  rows: number;
  /** Columns wrap round (a tube: a trouser leg, a sleeve). */
  wrapU: boolean;
  /** Rest positions, flat xyz, metres. */
  points: number[];
  /** Per particle: 1 = held to the body where the garment is tied, 0 = free. */
  pin: number[];
  /** Per particle: how far it may swing from where the body puts it, metres. */
  maxDist: number[];
  /** Pull back toward the body's pose, 1/s (fabric memory of its cut). */
  drive: number;
  /** Stretch and bend compliance (XPBD, m/N): 0 = rigid. */
  stretch: number;
  bend: number;
  /** Velocity damping, 1/s, and the particle radius for collision, metres. */
  damping: number;
  radius: number;
}

function clothGrid(name: string, material: string, cols: number, rows: number, f: (u: number, v: number) => Vec3, rowSpec: (v: number) => { pin: number; maxDist: number }, opts: Partial<ClothSimOut> = {}): ClothSimOut {
  const points: number[] = [], pin: number[] = [], maxDist: number[] = [];
  for (let j = 0; j < rows; j++) {
    const v = j / (rows - 1), r = rowSpec(v);
    for (let i = 0; i < cols; i++) {
      const p = f(i / cols, v);
      points.push(+p[0].toFixed(5), +p[1].toFixed(5), +p[2].toFixed(5));
      pin.push(+r.pin.toFixed(3)); maxDist.push(+r.maxDist.toFixed(4));
    }
  }
  return { name, material, cols, rows, wrapU: true, points, pin, maxDist, drive: 2.5, stretch: 2e-6, bend: 4e-4, damping: 1.2, radius: 0.008, ...opts };
}
export interface ExtraBone { name: string; parent: string; at: Vec3 }

export interface WardrobePiece {
  id: string;
  label: string;
  era: string;
  /** Museum evidence (services/museum, docs/era-clash-3d-era-accuracy.md). */
  refs: string[];
}

export interface Wardrobe {
  /** Rigid plates, by material; every vertex bound to exactly one bone. */
  armour: Map<string, MeshBuilder>;
  /** Cloth surfaces to be skinned from the body, by material. Vertices already tagged with chain bones keep them. */
  cloth: Map<string, MeshBuilder>;
  /** Instanced silk lacing on the dō rows: per bone, a unit cord's instance transforms (rest world space). */
  lacing: { bone: string; t: number[]; r: number[]; s: number[] }[];
  /** The kabuto, kept apart so the game can show or hide it. */
  kabuto: Map<string, MeshBuilder>;
  hair: MeshBuilder;
  bones: ExtraBone[];
  springs: SpringChainOut[];
  /** Cloth vertices in these ranges get chain weights: [material, vertex index] → chain bone weights. */
  clothChains: Map<string, Map<number, [string, number][]>>;
  /** Garments the game simulates as cloth. */
  clothSims: ClothSimOut[];
  sockets: { name: string; bone: string; at: Vec3; x: Vec3; y: Vec3 }[];
  pieces: WardrobePiece[];
}

const ERA = 'Momoyama (late 16th c.)';
const REF_TOSEI = ['紺糸威南蛮胴具足, Azuchi-Momoyama, Japan Search', 'Tachidō tosei-gusoku, Momoyama–Edo, Wikimedia Commons'];

/**
 * The armour's shape as numbers a fit can move (scripts/eraclash3d/forgeArmourFit.ts searches them against the art; the
 * fitted values live in scripts/eraclash3d/data/haru_armour_fit.json).
 */
export interface ArmourFit {
  /** Dō: the bottom and top of the laced rows, and the stand-off from the body. */
  doBottom: number; doTop: number; doClear: number;
  /** Kusazuri: height of each lame, how much each lame flares out past the one above, stand-off from the dō. */
  kusaLameH: number; kusaFlare: number; kusaClear: number;
  /** How many tassets hang round the waist (the flat-lay shows six). */
  kusaCount: number;
  /** Sode: where the top lame hangs (x out, y up, z), its outward lean (degrees), lame height, width, collision radius. */
  sodeX: number; sodeY: number; sodeZ: number; sodeOut: number; sodeLameH: number; sodeW: number; sodeR: number;
  /** Hakama: how full it blouses to the side and to the front and back (metres off the leg at its fullest). */
  hakLat: number; hakFB: number;
  /** The scabbard in the obi: degrees below level, and degrees out from straight back. */
  sayaDown: number; sayaOut: number;
  /** Where the scabbard passes through the obi: metres up from the sash's middle, radians round the waist from the hip. */
  sayaLift: number; sayaAround: number;
  /** Hakama: how much of the fullness the inner side of each leg keeps away (1: none there, the legs part; 0: as full as outside). */
  hakInner: number;
  /** Eri (the kosode collar): its centre height at the back of the neck, its band height, how far it stands off the neck. */
  eriY: number; eriH: number; eriOut: number;
  /** Watagami: how high the shoulder straps ride over the body (padding and all), how wide they run out from the neck, how far the kohire turn up. */
  wataRise: number; wataW: number; kohire: number;
  /** Suneate: how far the splints stand off the shin (over the kyahan wrap). Hakama: the height it is gathered at, into the greaves. */
  greave: number; hakGather: number;
  /** Kosode sleeves: fullness under the sode, and how much more they billow toward the hem. */
  sleeveTop: number; sleeveFull: number;
  /** Tamoto (a lady's long kosode sleeves): the cuff's radius at the wrist, and how far the sleeve's bag hangs behind the forearm. */
  tamotoW: number; tamotoBack: number;
  /** Uwa-obi: the sash's centre height, its band height, its stand-off from the dō. */
  obiY: number; obiH: number; obiOut: number;
  /** The dō's kebiki lacing: each cord's width and how far it stands off the plate (the art's lacing reads flat). */
  odoshiW: number; odoshiT: number;
}
export const ARMOUR_FIT_DEFAULT: ArmourFit = {
  doBottom: 1.035, doTop: 1.36, doClear: 0.03,
  kusaLameH: 0.058, kusaFlare: 0.008, kusaClear: 0.012, kusaCount: 6,
  sodeX: 0.215, sodeY: 1.5, sodeZ: -0.005, sodeOut: 14, sodeLameH: 0.046, sodeW: 0.24, sodeR: 0.025,
  hakLat: 0.108, hakFB: 0.13,
  // measured on the turnaround: hilt up and forward at the left hip, the scabbard 44° down and 28° out behind him
  sayaDown: 44, sayaOut: 28,
  sayaLift: 0, sayaAround: 0,
  hakInner: 0.92,
  eriY: 1.505, eriH: 0.036, eriOut: 0.011,
  wataRise: 0.025, wataW: 0.1, kohire: 0.035,
  greave: 0.042, hakGather: 0.47,
  sleeveTop: 0, sleeveFull: 0.03,
  tamotoW: 0.13, tamotoBack: 0.1,
  obiY: 1.02, obiH: 0.06, obiOut: 0.012,
  odoshiW: 0.0075, odoshiT: 0.0022,
};

// ---- The piece library --------------------------------------------------------------------------------------------
/**
 * Every piece the wardrobe can build, in build order, with the fit parameters it reads. A character's kit is a list of
 * these (a preset, or the spec's own list): pieces left out are never built, rigged or simulated, and the fit searches
 * only the parameters of the pieces worn. `body` pieces are cut from the body's own skin (they inherit its weights and
 * correctives); the rest are built over its field.
 */
/** What a piece hides of the body (the build drops the skin under it): the torso, whole arms, upper arms, thighs, shins. */
export type Covers = 'torso' | 'arms' | 'upperArms' | 'thighs' | 'shins';
export const PIECES: Record<string, { params: (keyof ArmourFit)[]; body?: boolean; covers?: Covers[]; note: string }> = {
  do: { params: ['doBottom', 'doTop', 'doClear', 'odoshiW', 'odoshiT'], note: 'cuirass of laced kozane rows' },
  watagami: { params: ['wataRise', 'wataW', 'kohire'], note: 'shoulder straps with kohire flaps (wants do)' },
  kusazuri: { params: ['kusaLameH', 'kusaFlare', 'kusaClear', 'kusaCount'], note: 'tassets on spring chains (hang from do)' },
  sode: { params: ['sodeX', 'sodeY', 'sodeZ', 'sodeOut', 'sodeLameH', 'sodeW', 'sodeR'], note: 'shoulder guards on spring chains' },
  kote: { params: [], note: 'armoured sleeves: splints and hand plate (the cloth under them is cut from the body)' },
  haidate: { params: [], note: 'thigh apron of small plates' },
  suneate: { params: ['greave'], note: 'greaves over the kyahan wrap (cut from the body)' },
  hakama: { params: ['hakLat', 'hakFB', 'hakInner', 'hakGather'], note: 'ballooning trousers, cloth' },
  eri: { params: ['eriY', 'eriH', 'eriOut'], note: 'the kosode collar' },
  kosode: { params: ['sleeveTop', 'sleeveFull'], note: 'the robe: torso cut from the body, sleeves as cloth' },
  tamoto: { params: ['tamotoW', 'tamotoBack'], note: "a lady's long kosode sleeves: past the elbow to the wrist, wide at the cuff, the bag hanging behind the forearm; wear with kosode" },
  obi: { params: ['obiY', 'obiH', 'obiOut'], note: 'sash, holds the swords' },
  hachimaki: { params: [], note: 'headband' },
  waraji: { params: [], note: 'straw sandals' },
  tabi: { params: [], body: true, note: 'split-toe socks (cut from the body)' },
  katana: { params: ['sayaDown', 'sayaOut', 'sayaLift', 'sayaAround'], note: 'katana in hand, saya in the obi (wants obi)' },
  kabuto: { params: [], note: 'helmet (hidden unless the game asks)' },
  chonmage: { params: [], note: 'topknot (Haru): the hair gathered at the crown and folded forward' },
  // ---- scholar-adventurer (Lexicon's Scribe): a fantasy traveller's leathers ----
  jerkin: { params: [], note: 'leather jerkin over the torso, its skirt split front and sides to the knee (cloth)' },
  shirt: { params: [], body: true, note: 'linen shirt sleeves (cut from the body)' },
  trousers: { params: [], body: true, note: 'dark wool trousers (cut from the body)' },
  boots: { params: [], body: true, note: 'tall buckled boots to below the knee, the cuff turned down (cut from the body)' },
  gloves: { params: [], body: true, note: 'leather gloves (cut from the body)' },
  belt: { params: [], note: 'belt and navy sash at the waist, buckle, two pouches' },
  bracers: { params: [], note: 'leather bracers with cream straps over the forearms' },
  pauldrons: { params: [], note: 'two-lame leather shoulder guards' },
  cloak: { params: [], note: 'hooded scholar cloak from the shoulders to the calves, open in front (cloth)' },
  backpack: { params: [], note: 'leather satchel-pack on the back, two shoulder straps' },
  compass: { params: [], note: 'brass cipher-compass on a chain at the belt' },
  quillStaff: { params: [], note: 'the quill-staff in the right hand (its mesh is built by the Forge build)' },
  // village kits (Lexicon's villagers, Kenne's design sheets + turnarounds): built from the body's joints, any height
  gown: { params: [], note: 'long gown: fitted bodice to the neck, the skirt to the ankle (cloth)' },
  kosodeLong: { params: [], note: "a woman's kosode below the obi, to the ankle, wrapped left over right (cloth); wear with kosode, eri, obi" },
  overrobe: { params: [], note: 'open over-robe from the shoulders to mid-calf, bell sleeves, embroidered borders (cloth)' },
  capelet: { params: [], note: 'hooded shoulder capelet closed at the throat with a brooch, the hood down (cloth)' },
  wideSash: { params: [], note: 'wide woven sash wrapped at the waist, its two ends hanging in front' },
  beltPouch: { params: [], note: 'narrow belt low on the hips with a leather pouch on the right' },
  keys: { params: [], note: 'two iron keys on a ring at the belt' },
  tome: { params: [], note: 'a leather-bound chronicle with brass corners hanging at the left hip' },
  spectacles: { params: [], note: 'round wire-rimmed spectacles' },
  // ---- warrior kits (Era Clash: the warrior-monk, the knight, the sea raiders) ----
  sengyi: { params: [], covers: ['torso', 'arms'], note: "monk's cross-collared robe with wide sleeves, split at the sides to the calf (cloth)" },
  kasaya: { params: [], note: 'patched mantle over the left shoulder to the right hip (cloth)' },
  mala: { params: [], note: '108 prayer beads to the belly, a silk tassel' },
  legWraps: { params: [], body: true, note: 'cloth wrapped round the shins (cut from the body)' },
  clothShoes: { params: [], body: true, note: 'black cloth shoes (cut from the body)' },
  staffBack: { params: [], note: 'a waxwood staff slung across the back' },
  gorget: { params: [], note: 'three steel lames round the neck' },
  breastplate: { params: [], covers: ['torso'], note: 'breastplate, plackart, backplate and fauld (steel)' },
  spaulders: { params: [], covers: ['upperArms'], note: 'five-lame steel shoulder defences' },
  armHarness: { params: [], covers: ['upperArms'], note: 'rerebraces, couters, vambraces (steel)' },
  gauntlets: { params: [], body: true, note: 'hourglass gauntlets (cut from the body, with steel cuffs)' },
  legHarness: { params: [], covers: ['thighs', 'shins'], note: 'cuisses, poleyns, greaves (steel)' },
  sabatons: { params: [], body: true, note: 'laminated steel over the feet (cut from the body)' },
  tabard: { params: [], covers: ['torso'], note: 'heraldic tabard over the harness, skirts to mid-thigh (cloth)' },
  brigandine: { params: [], covers: ['torso'], note: 'leather over riveted plates, hips to collar' },
  mailShirt: { params: [], body: true, note: 'mail sleeves to the elbow (cut from the body) and a mail skirt to mid-thigh' },
  furMantle: { params: [], note: 'heavy pelt round the shoulders and down the upper back (cloth)' },
  quiltedSkirt: { params: [], note: 'padded panels from the waist to the knee (cloth)' },
  roundShield: { params: [], note: 'round shield on the back: planks, boss, rim, guige strap' },
  headcloth: { params: [], note: 'cotton cloth bound round the brow, knotted behind' },
  axe: { params: [], note: 'bearded axe in the right hand (its mesh is built by the Forge build)' },
  longsword: { params: [], note: 'longsword in the right hand (its mesh is built by the Forge build)' },
};
/** Kits as piece lists. A spec names one ("kit": "tosei-gusoku") or composes its own ({ preset, pieces, add, without }). */
export const KIT_PRESETS: Record<string, string[]> = {
  'tosei-gusoku': ['do', 'watagami', 'kusazuri', 'sode', 'kote', 'suneate', 'hakama', 'eri', 'kosode', 'obi', 'hachimaki', 'waraji', 'tabi', 'katana', 'kabuto', 'chonmage'],
  // the same man out of armour: a ronin's kosode, hakama and sash, his sword in it
  'kosode-hakama': ['hakama', 'eri', 'kosode', 'obi', 'hachimaki', 'waraji', 'tabi', 'katana', 'chonmage'],
  // Lexicon's Scribe (Word gaem turnaround): leathers over linen, the navy hooded cloak, pack, compass and quill-staff
  'scholar-adventurer': ['jerkin', 'shirt', 'trousers', 'boots', 'gloves', 'belt', 'bracers', 'pauldrons', 'cloak', 'backpack', 'compass', 'quillStaff'],
  // Lexicon's Elder Mira (town matriarch & chronicler): plum gown, blue over-robe, purple hooded capelet, woven sash
  'elder-chronicler': ['gown', 'overrobe', 'capelet', 'wideSash', 'beltPouch', 'keys', 'tome', 'spectacles', 'boots'],
  // Era Clash's Chen: a Ming warrior-monk (sengbing) in robe, kasaya and mala, his staff on his back
  'shaolin-monk': ['sengyi', 'kasaya', 'mala', 'trousers', 'legWraps', 'clothShoes', 'staffBack'],
  // Era Clash's Roland: a full white harness of c. 1450 under his house's tabard, a cloak and the longsword
  'plate-harness': ['gorget', 'breastplate', 'spaulders', 'armHarness', 'gauntlets', 'legHarness', 'sabatons', 'tabard', 'cloak', 'shirt', 'trousers', 'longsword'],
  // the raider concept sheet's Heavy Sea Raider: brigandine over mail, wrapped legs, axe and round shield
  'sea-raider': ['brigandine', 'mailShirt', 'trousers', 'legWraps', 'boots', 'belt', 'bracers', 'axe', 'roundShield'],
  // its Invader Chieftain: the raider's harness under a fur mantle, quilted skirts, shoulder guards
  'raider-chieftain': ['brigandine', 'mailShirt', 'trousers', 'legWraps', 'boots', 'belt', 'bracers', 'pauldrons', 'furMantle', 'quiltedSkirt', 'axe', 'roundShield'],
  // a wako swordsman: a kosode and trousers, leg wraps and straw sandals, a headcloth, the katana
  'wako-ronin': ['kosode', 'eri', 'obi', 'trousers', 'legWraps', 'waraji', 'headcloth', 'katana'],
  // a lord's daughter at home, Sengoku (Lady Sayo): an ankle-length kosode, its collars, a wide obi, tabi and sandals
  'sengoku-lady': ['kosode', 'tamoto', 'kosodeLong', 'eri', 'obi', 'tabi', 'waraji'],
};
export type KitSpec = string | { preset?: string; pieces?: string[]; add?: string[]; without?: string[] };
/** A kit spec resolved to its pieces, in build order. */
export function kitPieces(kit: KitSpec): string[] {
  const k = typeof kit === 'string' ? { preset: kit } : kit;
  if (k.preset && !KIT_PRESETS[k.preset]) throw new Error(`unknown kit preset ${k.preset} (have ${Object.keys(KIT_PRESETS).join(', ')})`);
  const want = new Set([...(k.pieces ?? KIT_PRESETS[k.preset ?? ''] ?? []), ...(k.add ?? [])]);
  for (const x of k.without ?? []) want.delete(x);
  for (const x of want) if (!PIECES[x]) throw new Error(`unknown piece ${x} (have ${Object.keys(PIECES).join(', ')})`);
  if (process.env.FORGE_HAIDATE === '1') want.add('haidate');
  return Object.keys(PIECES).filter((p) => want.has(p));
}
/** The search's step, minimum and maximum for each fit parameter (forgeArmourFit.ts). */
export const FIT_STEPS: Partial<Record<keyof ArmourFit, [number, number, number]>> = {
  doBottom: [0.02, 0.95, 1.1], doTop: [0.02, 1.3, 1.42], doClear: [0.01, 0.015, 0.06],
  kusaLameH: [0.006, 0.04, 0.08], kusaFlare: [0.004, 0, 0.025], kusaClear: [0.006, 0, 0.04],
  sodeX: [0.02, 0.17, 0.3], sodeY: [0.02, 1.42, 1.54], sodeZ: [0.02, -0.06, 0.05], sodeOut: [6, -5, 35],
  sodeLameH: [0.005, 0.03, 0.06], sodeW: [0.03, 0.16, 0.32], sodeR: [0.008, 0.01, 0.05],
  hakLat: [0.015, 0.04, 0.16], hakFB: [0.015, 0.05, 0.18], hakInner: [0.15, 0, 1], sayaDown: [4, 20, 65], sayaOut: [5, 0, 50], sayaLift: [0.012, -0.06, 0.06], sayaAround: [0.06, -0.45, 0.45],
  eriY: [0.015, 1.48, 1.6], eriH: [0.012, 0.025, 0.09], eriOut: [0.006, 0.004, 0.04],
  wataRise: [0.01, 0, 0.07], wataW: [0.02, 0.06, 0.16], kohire: [0.015, 0, 0.08],
  greave: [0.008, 0.015, 0.06], hakGather: [0.02, 0.38, 0.56],
  sleeveTop: [0.012, 0, 0.06], sleeveFull: [0.012, 0, 0.08],
  tamotoW: [0.012, 0.07, 0.2], tamotoBack: [0.015, 0, 0.22],
  obiY: [0.015, 0.95, 1.16], obiH: [0.012, 0.035, 0.16], obiOut: [0.008, 0, 0.04],
};
/** The fit parameters that are heights above the sole. Their defaults and search ranges were measured on Haru (1.74 m)
 * and scale with the figure's height (kH = height / 1.74): on the 1.52 m Sayo the collar search ran 1.48-1.6 m, above her
 * chin. A stored fit is absolute metres and is never rescaled. */
export const FIT_HEIGHTS: (keyof ArmourFit)[] = ['doBottom', 'doTop', 'sodeY', 'eriY', 'obiY', 'hakGather'];
/** The defaults for a figure kH times Haru's height. */
export const fitDefaultsFor = (kH: number): ArmourFit => {
  const f = { ...ARMOUR_FIT_DEFAULT };
  for (const k of FIT_HEIGHTS) (f[k] as number) *= kH;
  return f;
};
/** A search range for a figure kH times Haru's height (the step stays). */
export const fitStepFor = (k: keyof ArmourFit, kH: number): [number, number, number] => {
  const [st, lo, hi] = FIT_STEPS[k]!;
  return FIT_HEIGHTS.includes(k) ? [st, lo * kH, hi * kH] : [st, lo, hi];
};
/** The fit parameters a kit's pieces read (the tasset count is the art's, never searched). */
export const fitParamsOf = (pieces: string[]) => pieces.flatMap((p) => PIECES[p].params).filter((k) => k !== 'kusaCount' && FIT_STEPS[k]);

/** Build a kit: the pieces named, fitted to this body. */
export function buildKit(anatomy: HumanAnatomy, field: Field, pieces: string[], fitIn: Partial<ArmourFit> = {}): Wardrobe {
  const fit: ArmourFit = { ...fitDefaultsFor(anatomy.tune.height / 1.74), ...fitIn };
  orientTo(field);
  try { return kitOf(anatomy, field, fit, new Set(pieces)); } finally { orientTo(null); }
}
/** Haru's tosei-gusoku (the first kit; for callers that predate the piece library). */
export const buildHaruKit = (anatomy: HumanAnatomy, field: Field, fitIn: Partial<ArmourFit> = {}) => buildKit(anatomy, field, KIT_PRESETS['tosei-gusoku'], fitIn);

function kitOf(anatomy: HumanAnatomy, field: Field, fit: ArmourFit, wanted: Set<string>): Wardrobe {
  const J = (n: HumanJoint) => anatomy.byName[n].at;
  const w: Wardrobe = {
    armour: new Map(), cloth: new Map(), lacing: [], kabuto: new Map(), hair: new MeshBuilder(),
    bones: [], springs: [], clothChains: new Map(), clothSims: [], sockets: [], pieces: [],
  };
  let current = '';
  // a piece not worn builds into a sink (its section still runs: later pieces read the measures it takes); whatever it
  // adds to the rig (bones, springs, cloth, sockets) is dropped at the end
  const on = () => current === '' || wanted.has(current);
  const sink = () => { const m = new MeshBuilder(); m.tag = current; return m; };
  const A = (mat: string) => { if (!on()) return sink(); let m = w.armour.get(mat); if (!m) { m = new MeshBuilder(); w.armour.set(mat, m); } m.tag = current; return m; };
  const Cl = (mat: string) => { if (!on()) return sink(); let m = w.cloth.get(mat); if (!m) { m = new MeshBuilder(); w.cloth.set(mat, m); } m.tag = current; return m; };
  const K = (mat: string) => { if (!on()) return sink(); let m = w.kabuto.get(mat); if (!m) { m = new MeshBuilder(); w.kabuto.set(mat, m); } m.tag = current; return m; };
  const owner = new Map<object, string>();
  for (const arr of [w.bones, w.springs, w.clothSims, w.sockets] as object[][]) {
    const push = arr.push.bind(arr);
    arr.push = (...items: object[]) => { for (const it of items) owner.set(it, current); return push(...items); };
  }
  const piece = (id: string, label: string, refs = REF_TOSEI) => { current = id; if (wanted.has(id)) w.pieces.push({ id, label, era: ERA, refs }); };
  const cord = new Map<string, { t: number[]; r: number[]; s: number[] }>();
  /** One lacing stitch: centre, along (the cord's run), out (the plate normal), width and length. */
  const stitch = (bone: string, c: Vec3, along: Vec3, out: Vec3, width: number, length: number, thick = 0.0022) => {
    if (!on()) return;
    let l = cord.get(bone); if (!l) { l = { t: [], r: [], s: [] }; cord.set(bone, l); }
    const y = norm(along), z = norm(sub(out, mul(y, dot(out, y)))), x = cross(y, z);
    l.t.push(c[0], c[1], c[2]);
    l.r.push(...quatFromBasis(x, y, z));
    l.s.push(width, length, thick);
  };
  /** Lacing on a skinned/rigid chain plate goes into the armour mesh itself (instancing can't follow a chain). */
  const stitchMesh = (mat: string, bone: string, c: Vec3, along: Vec3, out: Vec3, width: number, length: number, thick = 0.0022) => {
    const y = norm(along), z = norm(sub(out, mul(y, dot(out, y)))), x = cross(y, z);
    const box = unitBox();
    const mb = A(mat);
    const base = mb.count;
    for (let i = 0; i < box.count; i++) {
      const p: Vec3 = [box.pos[i * 3] * width, box.pos[i * 3 + 1] * length, box.pos[i * 3 + 2] * thick];
      const n: Vec3 = [box.nor[i * 3], box.nor[i * 3 + 1], box.nor[i * 3 + 2]];
      mb.vert(add(c, add(add(mul(x, p[0]), mul(y, p[1])), mul(z, p[2]))), norm(add(add(mul(x, n[0]), mul(y, n[1])), mul(z, n[2]))), box.uv[i * 2], box.uv[i * 2 + 1], bone);
    }
    for (const i of box.idx) mb.idx.push(i + base);
  };

  // ---- Dō: seven rows of kozane plates, laced kebiki ----------------------------------------------------------------
  piece('do', 'Dō (cuirass): seven rows of lacquered kozane, kon-ito kebiki odoshi');
  const doRows = 7, yBottom = fit.doBottom, yTop = fit.doTop, rowH = (yTop - yBottom) / doRows;
  // a dō is one rigid shell, hung from the watagami and tied tight at the waist: the spine bends and turns inside it, the
  // rows never shear apart (one bone per row group opened gaps between the rows at every twist)
  const rowBone = (_i: number): HumanJoint => 'Spine1';
  const sections = new Map<number, ReturnType<typeof trunkSection>>();
  const sec = (y: number) => { const k = Math.round(y * 200); let s = sections.get(k); if (!s) { s = trunkSection(field, k / 200); sections.set(k, s); } return s; };
  const doClear = fit.doClear;
  for (let i = 0; i < doRows; i++) {
    const y0 = yBottom + i * rowH - 0.008, y1 = yBottom + (i + 1) * rowH + 0.006;
    const bone = rowBone(i);
    // upper rows sit over lower ones (each row is laced to hang over the one below)
    const out = doClear + (i % 2) * 0.004;
    const s0 = sec(y0), s1 = sec(y1);
    const cols = 64;
    const ringAt = (u: number, v: number): Vec3 => {
      const a = u * Math.PI * 2;
      const y = y0 + (y1 - y0) * v;
      const s = v < 0.5 ? s0 : s1;
      // scalloped kozane tops: a small rounded tooth per scale
      const tooth = v > 0.97 ? 0.004 * Math.abs(Math.sin(u * cols * Math.PI)) : 0;
      const r = s.radius(a) + out + (1 - v) * 0.004;
      return [Math.cos(a) * r, y + tooth, s.cz + Math.sin(a) * r];
    };
    plate(A('lacquer'), cols * 2, 2, ringAt, 0.004, bone, [3, 0.05]);
    // gold edge on the top row (the munaita's lower rim) and the waist
    // (the top row's rim at armpit height ringed the arms too: a gold line straight across the chest; the munaita has its own)
    if (i === 0) {
      const pts: Vec3[] = [];
      for (let k = 0; k <= 64; k++) { const p = ringAt(k / 64, i === 0 ? 0 : 1); pts.push(p); }
      tube(A('gold'), pts, 0.0035, 4, bone);
    }
    // kebiki lacing: one stitch per scale pair down the visible face of the row
    for (let c = 0; c < cols; c++) {
      const u = (c + 0.5) / cols;
      const top = ringAt(u, 0.92), bot = ringAt(u, 0.12);
      const a = u * Math.PI * 2;
      const outN: Vec3 = [Math.cos(a), 0, Math.sin(a)];
      stitch(bone, add(lerp(top, bot, 0.5), mul(outN, 0.0015 + fit.odoshiT)), sub(top, bot), outN, fit.odoshiW, len(sub(top, bot)), fit.odoshiT);
    }
  }
  // munaita (chest plate) and oshitsuke-ita (back plate): solid lacquered plates over the top row, gold-rimmed
  for (const side of [1, -1]) {
    const bone: HumanJoint = 'Spine1';
    const y0 = yTop - 0.004, y1 = yTop + (side > 0 ? 0.065 : 0.085); // the chest plate, the back plate a little higher
    const half = side > 0 ? 0.105 : 0.12;
    const f = (u: number, v: number): Vec3 => {
      const a = Math.PI / 2 * side + (u - 0.5) * (half * 2 / 0.16);
      const y = y0 + (y1 - y0) * v;
      const s = sec(Math.min(y, 1.4));
      const r = s.radius(a) + doClear + 0.004 - v * 0.012;
      const cutaway = v > 0.6 ? Math.abs(u - 0.5) * 0.02 : 0; // the plate's top curves down at its ends
      return [Math.cos(a) * r, y - cutaway, s.cz + Math.sin(a) * r];
    };
    plate(A('lacquer'), 24, 6, side > 0 ? f : (u, v) => f(1 - u, v), 0.004, bone, [0.3, 0.1]);
    const rim: Vec3[] = [];
    for (let k = 0; k <= 24; k++) rim.push(f(k / 24, 1));
    tube(A('gold'), rim, 0.004, 6, bone);
  }
  // watagami: the shoulder straps from the back plate over the shoulders to the chest plate. On a tosei-gusoku they
  // are wide lacquered plates on padding, riding high against the collar, with a kohire (a small upturned flap) at
  // each outer end: the shoulder line the art draws rising to the neck.
  piece('watagami', 'Watagami (shoulder straps): lacquered plates over the shoulders, kohire flaps at their outer ends');
  for (const sx of [1, -1]) {
    // the body's top at (x, z): marched down from above the shoulder (below the jaw, so the head is never met)
    const topAt = (x: number, z: number) => { for (let y = 1.56; y > 1.3; y -= 0.0025) if (field.d(x, y, z) < 0) return y; return 1.3; };
    const xIn = 0.07, xOut = 0.07 + fit.wataW;
    const f = (u: number, v: number): Vec3 => {
      const z = -0.12 + u * 0.22;                     // back → front
      const x = sx * (xIn + (xOut - xIn) * v);        // neck side → shoulder
      // over the trapezius at the padding's height, rounding down over the front and back (where they meet the plates)
      const ends = Math.sin(u * Math.PI) ** 0.35;
      return [x, topAt(x, z) + 0.012 + fit.wataRise * ends * (1 - 0.5 * v), z];
    };
    plate(A('lacquer'), 14, 4, f, 0.005, 'Spine2', [0.3, 0.08]);
    const rim: Vec3[] = []; for (let k = 0; k <= 14; k++) rim.push(f(k / 14, 0)); tube(A('gold'), rim, 0.003, 4, 'Spine2');
    const rimO: Vec3[] = []; for (let k = 0; k <= 14; k++) rimO.push(f(k / 14, 1)); tube(A('gold'), rimO, 0.003, 4, 'Spine2');
    // kohire: front and back of the outer end, turned up and out
    for (const u0 of [0.28, 0.72]) {
      const base = f(u0, 1);
      const g = (a: number, b: number): Vec3 => {
        const lift = fit.kohire * b;
        return [base[0] + sx * (0.012 + 0.03 * b), base[1] - 0.01 + lift, base[2] + (a - 0.5) * 0.07 * (1 - 0.35 * b)];
      };
      plate(A('lacquer'), 6, 3, g, 0.004, 'Spine2', [0.1, 0.05]);
      const edge: Vec3[] = []; for (let k = 0; k <= 6; k++) edge.push(g(k / 6, 1)); tube(A('gold'), edge, 0.003, 4, 'Spine2');
    }
  }
  for (const [b, l] of cord) w.lacing.push({ bone: b, ...l });

  // ---- Kusazuri: seven tassets on spring chains -----------------------------------------------------------------------
  piece('kusazuri', 'Kusazuri (tassets): seven columns of five lames, laced, on spring chains');
  const tassets = Math.round(fit.kusaCount), lames = 5, lameH = fit.kusaLameH, kTop = yBottom + 0.004;
  const kBottom = kTop - lames * (lameH - 0.008) - 0.008;
  const hipSec = sec(0.93), waistSec = sec(kTop);
  for (let i = 0; i < tassets; i++) {
    const a0 = Math.PI / 2 + (i / tassets) * Math.PI * 2;
    const span = (Math.PI * 2) / tassets * 1.06; // a little overlap
    const chain: string[] = [];
    for (let j = 0; j < lames; j++) {
      const name = `Kusazuri${i}_${j}`;
      const yTopJ = kTop - j * (lameH - 0.008);
      const r = Math.max(waistSec.radius(a0), hipSec.radius(a0)) + doClear + fit.kusaClear + j * fit.kusaFlare;
      const at: Vec3 = [Math.cos(a0) * r, yTopJ, waistSec.cz + Math.sin(a0) * r];
      w.bones.push({ name, parent: j ? `Kusazuri${i}_${j - 1}` : 'Spine', at });
      chain.push(name);
      const f = (u: number, v: number): Vec3 => {
        const a = a0 + (u - 0.5) * span * (1 + j * 0.03);
        const rr = Math.max(waistSec.radius(a), hipSec.radius(a)) + doClear + fit.kusaClear + j * fit.kusaFlare + (1 - v) * 0.006;
        const tooth = v > 0.97 ? 0.0035 * Math.abs(Math.sin(u * 14 * Math.PI)) : 0;
        return [Math.cos(a) * rr, yTopJ - lameH + v * lameH + tooth, waistSec.cz + Math.sin(a) * rr];
      };
      plate(A('lacquer'), 28, 2, f, 0.004, name, [0.16, 0.06]);
      // lacing: vertical cords from the lame above, and a hishi-nui cross stitch on the last lame
      for (let c = 0; c < 6; c++) {
        const u = (c + 0.5) / 6;
        const top = f(u, 0.95), bot = f(u, 0.15);
        const n = norm(sub(f(u, 0.5), [0, f(u, 0.5)[1], waistSec.cz]));
        stitchMesh('silk', name, add(lerp(top, bot, 0.5), mul(n, 0.003)), sub(top, bot), n, 0.008, len(sub(top, bot)));
        if (j === lames - 1) {
          const c0 = add(f(u, 0.35), mul(n, 0.0035));
          const across = norm(sub(f(Math.min(1, u + 0.05), 0.35), f(Math.max(0, u - 0.05), 0.35)));
          const up = norm(sub(top, bot));
          stitchMesh('silkRed', name, c0, add(across, up), n, 0.005, 0.02);
          stitchMesh('silkRed', name, c0, sub(across, up), n, 0.005, 0.02);
        }
      }
      if (j === lames - 1) {
        const pts: Vec3[] = [];
        for (let k = 0; k <= 12; k++) pts.push(f(k / 12, 0));
        tube(A('gold'), pts, 0.0035, 4, name);
      }
    }
    // (a collision radius as thick as the hakama on the thigh: a lifted knee pushes the tasset out over the cloth)
    w.springs.push({ bones: chain, stiffness: 22, drag: 0.18, gravity: 9.8, radius: 0.05, maxAngle: 22 });
  }

  // ---- Sode: shoulder guards on spring chains ------------------------------------------------------------------------
  piece('sode', 'Sode (shoulder guards): seven lames, laced, hung from the watagami on spring chains');
  for (const s of ['Left', 'Right'] as const) {
    const sx = s === 'Left' ? 1 : -1;
    // a real sode is hung from the watagami and tied at its foot to the upper arm (sode-tsuke-no-o): it lies on the outside
    // of the arm along the arm's own line and follows it. Hung from the collarbone in a fixed direction (before 12-20) it
    // stood off the arm like a board whenever the arm dropped from the kit's fitting pose.
    const sh = J(`${s}Arm` as HumanJoint), el = J(`${s}ForeArm` as HumanJoint);
    const hang = norm(sub(el, sh));
    const fwd: Vec3 = [0, 0, 1];
    const outN = norm(cross(sx > 0 ? fwd : mul(fwd, -1), hang)); // perpendicular to the arm, away from the body
    const armR = reach(field, lerp(sh, el, 0.3), outN, 0.12);
    // its top at the shoulder's crown, a hand above the arm joint, standing on the deltoid
    const root: Vec3 = add(add(sh, mul(outN, armR + 0.012)), add(mul(hang, -0.05), [0, 0, fit.sodeZ]));
    const chain: string[] = [];
    const n = 7, h = fit.sodeLameH, width = fit.sodeW;
    for (let j = 0; j < n; j++) {
      const name = `Sode${s[0]}_${j}`;
      const at = add(add(root, mul(hang, j * (h - 0.006))), mul(outN, j * 0.004));
      w.bones.push({ name, parent: j ? `Sode${s[0]}_${j - 1}` : `${s}Arm`, at });
      chain.push(name);
      const f = (u: number, v: number): Vec3 => {
        // across the guard (front to back) with a gentle curve round the arm
        const zz = (u - 0.5) * width * (1 + j * 0.02);
        const bow = (1 - (2 * u - 1) ** 2) * 0.022;
        const tooth = v > 0.97 ? 0.003 * Math.abs(Math.sin(u * 18 * Math.PI)) : 0;
        const p = add(add(at, mul(hang, (1 - v) * h - tooth)), mul(outN, bow + (1 - v) * 0.005));
        return [p[0], p[1], p[2] + zz * sx];
      };
      plate(A('lacquer'), 24, 2, f, 0.004, name, [0.24, 0.05]);
      for (let c = 0; c < 8; c++) {
        const u = (c + 0.5) / 8;
        const top = f(u, 0.95), bot = f(u, 0.12);
        stitchMesh('silk', name, add(lerp(top, bot, 0.5), mul(outN, 0.003)), sub(top, bot), outN, 0.008, len(sub(top, bot)));
        if (j === n - 1) {
          const c0 = add(f(u, 0.35), mul(outN, 0.0035));
          const up = norm(sub(top, bot));
          stitchMesh('silkRed', name, c0, add([0, 0, 1], up), outN, 0.005, 0.02);
          stitchMesh('silkRed', name, c0, sub([0, 0, 1], up), outN, 0.005, 0.02);
        }
      }
      if (j === n - 1) { const pts: Vec3[] = []; for (let k = 0; k <= 12; k++) pts.push(f(k / 12, 0)); tube(A('gold'), pts, 0.0035, 4, name); }
      if (j === 0) { const pts: Vec3[] = []; for (let k = 0; k <= 12; k++) pts.push(f(k / 12, 1)); tube(A('gold'), pts, 0.004, 4, name); }
    }
    w.springs.push({ bones: chain, stiffness: 18, drag: 0.18, gravity: 9.8, radius: fit.sodeR, maxAngle: 26 });
  }

  // ---- Kote: cloth sleeve with iron splints and a hand plate ------------------------------------------------------
  piece('kote', 'Kote (armoured sleeves): navy cloth over mail, iron splints on the forearm, tekko hand plate');
  for (const s of ['Left', 'Right'] as const) {
    const fore = J(`${s}ForeArm` as HumanJoint), hand = J(`${s}Hand` as HumanJoint);
    const axis = norm(sub(hand, fore));
    const side = norm(cross(axis, [0, 0, 1]));
    const up = norm(cross(side, axis));
    // tsutsu-gote: five rounded splints round the outside of the forearm, elbow to wrist, nearly touching (mail shows
    // only in the seams), each domed across its width with a gold rim at both ends; a navy cord binds them at the wrist
    // and a round hiji-gane cop sits over the elbow, as the turnaround and the material sheet draw them
    const NS = 5, span = 0.42, gap = 0.035;
    const dirAt = (a: number): Vec3 => norm(add(mul(up, Math.cos(a)), mul(side, Math.sin(a))));
    const radiusAt = (t: number, a: number) => reach(field, lerp(fore, hand, t), dirAt(a), 0.08);
    for (let k = 0; k < NS; k++) {
      const a0 = (k - (NS - 1) / 2) * (span + gap);
      const f = (u: number, v: number): Vec3 => {
        const t = 0.06 + u * 0.82, a = a0 + (v - 0.5) * span;
        const dome = (1 - (2 * v - 1) ** 2) * 0.0045;
        return add(lerp(fore, hand, t), mul(dirAt(a), radiusAt(t, a) + 0.012 + dome));
      };
      plate(A('lacquer'), 12, 5, f, 0.0035, `${s}ForeArm`, [0.22, 0.03]);
      for (const u of [0, 1]) { const rim: Vec3[] = []; for (let q = 0; q <= 5; q++) rim.push(f(u, q / 5)); tube(A('gold'), rim, 0.0022, 4, `${s}ForeArm`); }
    }
    // the wrist cord: two turns round the splints just above the hand
    for (const t of [0.8, 0.84]) {
      const ring: Vec3[] = [];
      for (let q = 0; q <= 24; q++) { const a = (q / 24) * Math.PI * 2; ring.push(add(lerp(fore, hand, t), mul(dirAt(a), radiusAt(t, a) + 0.019))); }
      tube(A('silk'), ring, 0.0035, 5, `${s}ForeArm`);
    }
    // hiji-gane: the elbow cop, a shallow dome on the point of the elbow
    {
      const back = dirAt(Math.PI * 0.1), elbow = add(fore, mul(back, radiusAt(0.02, Math.PI * 0.1) + 0.01));
      const e1 = norm(cross(back, axis)), e2 = norm(cross(e1, back));
      const f = (u: number, v: number): Vec3 => {
        const a = u * Math.PI * 2, r = v * 0.034;
        return add(add(elbow, add(mul(e1, Math.cos(a) * r), mul(e2, Math.sin(a) * r * 1.2))), mul(back, (1 - v * v) * 0.012));
      };
      plate(A('lacquer'), 16, 4, f, 0.003, `${s}ForeArm`, [0.07, 0.07]);
      const rim: Vec3[] = []; for (let q = 0; q <= 16; q++) rim.push(f(q / 16, 1)); tube(A('gold'), rim, 0.0025, 4, `${s}ForeArm`);
    }
    // tekko: the hand plate over the back of the hand
    const knuck = anatomy.byName[`${s}Hand` as HumanJoint].tip;
    const handAxis = norm(sub(knuck, hand));
    const back = mul(anatomy.grip[s].palm, -1);
    const across = norm(cross(handAxis, back));
    const f = (u: number, v: number): Vec3 => {
      const c = lerp(hand, knuck, 0.05 + u * 0.75);
      const off = (v - 0.5) * 0.07;
      const bulge = 0.016 + (1 - (2 * v - 1) ** 2) * 0.006;
      return add(add(c, mul(across, off)), mul(back, bulge));
    };
    plate(A('lacquerBlack'), 8, 6, f, 0.0025, `${s}Hand`, [0.1, 0.07]);
    const rim: Vec3[] = []; for (let k = 0; k <= 8; k++) rim.push(f(1, k / 8)); tube(A('gold'), rim, 0.0025, 5, `${s}Hand`);
  }

  // ---- Haidate: the thigh apron of small plates ---------------------------------------------------------------------
  // Haru's art shows none: below the kusazuri it is the hakama itself (FORGE_HAIDATE=1 puts it back)
  piece('haidate', 'Haidate (thigh guard): apron of small lacquered plates over the hakama, tied at the waist');
  for (const s of ['Left', 'Right'] as const) {
    const sx = s === 'Left' ? 1 : -1;
    const hip = J(`${s}UpLeg` as HumanJoint), knee = J(`${s}Leg` as HumanJoint);
    for (let row = 0; row < 6; row++) for (let col = 0; col < 5; col++) {
      const t0 = 0.12 + row * 0.11, t1 = t0 + 0.105;
      const ang0 = -0.95 + col * 0.38, ang1 = ang0 + 0.36;
      const f = (u: number, v: number): Vec3 => {
        const t = t1 + (t0 - t1) * v;
        const c = lerp(hip, knee, t);
        const a = ang0 + (ang1 - ang0) * u;
        const dir: Vec3 = norm([Math.sin(a) * sx, 0, Math.cos(a)]);
        const r = reach(field, c, dir, 0.2) + 0.055 + (1 - v) * 0.004;
        return add(c, mul(dir, r));
      };
      plate(A('lacquer'), 3, 2, f, 0.003, `${s}UpLeg`, [0.05, 0.05]);
    }
  }

  // ---- Suneate: shin splints and the knee guard ------------------------------------------------------------------
  piece('suneate', 'Suneate (greaves): iron splints joined over mail, with a tateage knee guard');
  // standoff of the splints from the shin: over thickly wrapped kyahan, as bulky as the turnaround draws them
  const GREAVE = fit.greave;
  for (const s of ['Left', 'Right'] as const) {
    const sx = s === 'Left' ? 1 : -1;
    const knee = J(`${s}Leg` as HumanJoint), ankle = J(`${s}Foot` as HumanJoint);
    for (let k = -2; k <= 2; k++) {
      const a0 = k * 0.42;
      const f = (u: number, v: number): Vec3 => {
        const t = 0.12 + (1 - v) * 0.72;
        const c = lerp(knee, ankle, t);
        const a = a0 + (u - 0.5) * 0.36;
        const dir: Vec3 = norm([Math.sin(a) * sx, 0, Math.cos(a)]);
        return add(c, mul(dir, reach(field, c, dir, 0.15) + GREAVE));
      };
      plate(A(k % 2 ? 'lacquer' : 'lacquerBlack'), 3, 8, f, 0.003, `${s}Leg`, [0.04, 0.3]); // red and black bands, as the art
    }
    // tateage: the knee plate, laced to the top of the splints and lying on the kneecap. Its standoff is the shin's own
    // (measured a hand under the knee): at the knee the rays caught the hakama's blousing and stood it out as a flap
    const shinR = reach(field, lerp(knee, ankle, 0.18), norm([0, 0, 1]), 0.15);
    const f = (u: number, v: number): Vec3 => {
      const c = lerp(knee, ankle, -0.04 + (1 - v) * 0.16);
      const a = (u - 0.5) * 1.6;
      const dir: Vec3 = norm([Math.sin(a) * sx, 0.1, Math.cos(a)]);
      return add(c, mul(dir, Math.min(reach(field, c, dir, 0.15), shinR * 1.15) + GREAVE + 0.009));
    };
    plate(A('lacquer'), 10, 4, f, 0.004, `${s}Leg`, [0.12, 0.08]);
    const rim: Vec3[] = []; for (let k = 0; k <= 10; k++) rim.push(f(k / 10, 1)); tube(A('gold'), rim, 0.003, 5, `${s}Leg`);
    // the ties above the ankle: red cord wrapped twice
    for (const yy of [0.2, 0.62]) {
      const c = lerp(knee, ankle, 0.12 + yy * 0.72);
      const pts: Vec3[] = [];
      // a ray that misses the shin (round the back, between the legs) comes back at its 15 cm limit and the cord ballooned
      // out past the other leg: hold every point to the splints' own radius at this height (the front, where they sit),
      // and never past 9 cm from the shin's axis (under the knee the rays also catch the hakama's blousing)
      const front = [-0.6, -0.3, 0, 0.3, 0.6].map((a) => reach(field, c, norm([Math.sin(a) * sx, 0, Math.cos(a)]), 0.15)).sort((p, q) => p - q)[2];
      for (let k = 0; k <= 24; k++) { const a = (k / 24) * Math.PI * 2; const dir: Vec3 = [Math.sin(a), 0, Math.cos(a)]; pts.push(add(c, mul(dir, Math.min(Math.min(reach(field, c, dir, 0.15), front * 1.1) + GREAVE + 0.005, 0.09)))); }
      tube(A('silkRed'), pts, 0.003, 5, `${s}Leg`);
    }
  }

  // ---- Cloth -----------------------------------------------------------------------------------------------------
  piece('hakama', 'Hakama: pleated trousers, ballooning to the knee and gathered into the greaves', ['Tachidō tosei-gusoku, Momoyama–Edo, Wikimedia Commons']);
  for (const s of ['Left', 'Right'] as const) {
    const sx = s === 'Left' ? 1 : -1;
    const hip = J(`${s}UpLeg` as HumanJoint), knee = J(`${s}Leg` as HumanJoint), ankle = J(`${s}Foot` as HumanJoint);
    // gathered just under the knee into the greaves' top, as the turnaround has it (fitted with forgeSilhouette.ts)
    const yTopH = 1.0, yGather = fit.hakGather;
    // the leg's centre line at a height
    const centre = (y: number): Vec3 => {
      if (y >= knee[1]) return lerp(knee, hip, (y - knee[1]) / (hip[1] - knee[1]));
      return lerp(ankle, knee, (y - ankle[1]) / (knee[1] - ankle[1]));
    };
    const mb = Cl('hakama');
    const nu = 40, nv = 28;
    /**
     * How far the cloth stands off the leg: bloused over the gather (fullest a hand above it), easing to the thigh, a
     * little flare under the dō. Fuller front and back than to the side (the art's profile is the widest view).
     */
    const balloon = (y: number, a: number) => {
      const t = (y - yGather) / (yTopH - yGather);
      const rise = t < 0.1 ? Math.sin((t / 0.1) * Math.PI / 2) ** 0.5 : 1 - 0.62 * smooth01((t - 0.1) / 0.75);
      const amp = fit.hakLat * Math.sin(a) ** 2 + fit.hakFB * Math.cos(a) ** 2;
      // (the gather itself stands off the bulky greaves' top: the knee plate tucks up under the blouse)
      return 0.012 + 0.03 * (1 - smooth01(t / 0.3)) + amp * rise + (t > 0.85 ? (t - 0.85) * 0.12 : 0);
    };
    const rings = new Map<number, (a: number) => number>();
    const ringAt = (v: number) => {
      const k = Math.round(v * nv);
      let r = rings.get(k);
      if (!r) {
        const y = yGather + (yTopH - yGather) * (k / nv);
        // e1 = forward, e2 = outward: θ = u·2π runs front → outside → back → inside
        const sec = limbSection(field, centre(y), [0, 0, 1], [sx, 0, 0], 48, 0.2);
        r = (a: number) => Math.max(sec(a), 0.045);
        rings.set(k, r);
      }
      return r;
    };
    const f = (u: number, v: number): Vec3 => {
      const y = yGather + (yTopH - yGather) * v;
      const c = centre(y);
      const a = u * Math.PI * 2;
      const dir: Vec3 = [Math.sin(a) * sx, 0, Math.cos(a)];
      // inner side of the leg stays closer (the crotch), pleats in front
      // (almost no fullness on the inner side: the legs part below the tassets, as the art's front view shows)
      const inner = Math.min(1, Math.max(0, -Math.sin(a)) * 1.25) * fit.hakInner;
      const pleat = Math.cos(a) > 0.2 ? 0.004 * Math.sin(u * 5 * Math.PI * 2) : 0;
      // under the tassets the cloth is gathered in close to the thigh (it moves with the thigh, and a full hakama there
      // swung out through them with every step) and never past their inner face; from their hem down it blouses freely
      const under = smooth01((y - (kBottom - 0.06)) / 0.08);
      const r = ringAt(v)(a) + balloon(y, a) * (1 - inner) * (1 - 0.75 * under) + 0.008 + pleat;
      const p = add(c, mul(dir, r));
      if (under > 0) {
        const ab = Math.atan2(p[2] - waistSec.cz, p[0]);
        const lim = Math.max(waistSec.radius(ab), hipSec.radius(ab)) + doClear + 0.004;
        const rb = Math.hypot(p[0], p[2] - waistSec.cz);
        if (rb > lim) { const k = 1 - (1 - lim / rb) * under; p[0] *= k; p[2] = waistSec.cz + (p[2] - waistSec.cz) * k; }
      }
      return p;
    };
    sheet(mb, nu, nv, f, `${s}UpLeg`, [1.2, 0.8]);
    // the leg as cloth: tied under the dō at the top, gathered into the greaves at the bottom, the balloon between free
    // to swing (most at the knee and below, where the leg moves most inside it)
    w.clothSims.push(clothGrid(`hakama${s[0]}`, 'hakama', 18, 12, f, (v) => {
      const y = yGather + (yTopH - yGather) * v;
      const tied = v < 0.03 || v > 0.94 ? 1 : 0;
      // under the tassets it may only shift a little (they hang over it: a free swing there pushed it out through them)
      const underK = 1 - 0.85 * smooth01((y - (kBottom - 0.07)) / 0.06);
      return { pin: tied, maxDist: tied ? 0 : 0.075 * Math.sin(Math.PI * Math.min(1, (y - yGather) / (0.95 - yGather))) ** 0.5 * underK };
    }, { drive: 3, damping: 1.4, radius: 0.012 }));
  }
  // ---- Eri: the kosode's collar, high round the neck and crossing in a V under the chin (left over right) ----------
  piece('eri', 'Eri: the kosode collar, standing round the back of the neck and crossing left over right at the chest');
  {
    const smooth = (t: number) => { const x = Math.max(0, Math.min(1, t)); return x * x * (3 - 2 * x); };
    for (const lapel of [1, -1]) { // +1 the wearer's left, on top; -1 the right, under it
      const end = Math.PI + 0.32;
      const f = (u: number, v: number): Vec3 => {
        const phi = u * end;                       // round from the back of the neck
        const a = -Math.PI / 2 + lapel * phi;      // a = π/2 is the front
        // high at the back, a little lower at the sides, then down the chest to the V
        const yc = phi <= Math.PI / 2 ? fit.eriY - 0.03 * smooth(phi / (Math.PI / 2)) : fit.eriY - 0.03 - ((phi - Math.PI / 2) / (Math.PI / 2)) * (fit.eriY - 1.42 * anatomy.tune.height / 1.74); // the V's foot, on the breastbone
        const y = yc + (v - 0.5) * fit.eriH;
        const sc = sec(y);
        const r = sc.radius(a) + fit.eriOut + (lapel > 0 ? 0.004 : 0) + (1 - v) * 0.003;
        return [Math.cos(a) * r, y, sc.cz + Math.sin(a) * r];
      };
      sheet(Cl('kosode'), 40, 4, f, 'Spine2', [0.6, 0.04]);
    }
  }

  piece('kosode', 'Kosode: the inner robe, its sleeves tied short over the kote, sleeve hems on spring chains', ['Kosode, Momoyama period, the Met']);
  // a lady's tamoto (Sayo): the sleeve runs on past the elbow to the wrist, opening into a wide cuff whose bag hangs behind
  // the forearm; the samurai's kosode stops above the elbow, tied short over the kote
  const longSleeve = wanted.has('tamoto');
  if (longSleeve) piece('tamoto', "Tamoto: a lady's long kosode sleeves, wide at the wrist, the bag hanging behind the forearm", ['Kosode, Momoyama period, the Met']);
  for (const s of ['Left', 'Right'] as const) {
    const sh = J(`${s}Arm` as HumanJoint), el = J(`${s}ForeArm` as HumanJoint), wr = J(`${s}Hand` as HumanJoint);
    const axis = norm(sub(el, sh));
    const ref: Vec3 = Math.abs(axis[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
    const e1 = norm(cross(axis, ref)), e2 = cross(e1, axis);
    // t runs shoulder (0) to elbow (1); past 1 the tamoto follows the forearm to just short of the wrist (t 1.92)
    const t0 = -0.08, t1 = longSleeve ? 1.92 : 0.62;
    const along = (t: number): Vec3 => (t <= 1 ? lerp(sh, el, t) : lerp(el, wr, t - 1));
    const mb = Cl('kosode');
    const nu = 40, nv = longSleeve ? 30 : 18;
    const secs = new Map<number, (a: number) => number>();
    const sleeveSec = (j: number) => {
      let r = secs.get(j);
      if (!r) {
        const t = t0 + (t1 - t0) * (j / nv);
        const sec = limbSection(field, longSleeve ? along(Math.min(1, Math.max(0.02, t))) : lerp(sh, el, Math.max(0.02, t)), e1, e2, 40, 0.12);
        r = (a: number) => Math.max(sec(a), 0.035);
        secs.set(j, r);
      }
      return r;
    };
    const f = (u: number, v: number): Vec3 => {
      const t = t0 + (t1 - t0) * v;
      const c = longSleeve ? along(Math.max(0, t)) : lerp(sh, el, t);
      const a = u * Math.PI * 2;
      const dir = norm(add(mul(e1, Math.cos(a)), mul(e2, Math.sin(a))));
      // roomy, fuller toward the hem, and the hem hangs lower under the arm
      const sec = sleeveSec(Math.round(v * nv));
      // (sleeveFull: how much the sleeve billows past that; sleeveTop: how full it is already under the sode)
      let r = sec(a) + 0.016 + fit.sleeveTop * (1 - v) + fit.sleeveFull * smooth01((t - 0.1) / 0.5) + Math.max(0, Math.sin(a)) * 0.012 * v;
      if (longSleeve) {
        // the tamoto widens from the elbow to its cuff radius at the wrist, and its bag hangs behind the forearm, deepest
        // at the cuff (dir's -z share: the back side of the sleeve)
        const open = smooth01((t - 0.55) / 1.25);
        // the cuff's extra width hangs DOWN (world -y) and behind, as cloth does: widening it evenly round the arm
        // made the sleeves stand out sideways like wings in the A-pose
        const hang = 0.55 + 0.95 * Math.max(0, -dir[1]);   // some width all round, the bag mostly below the arm
        r = Math.max(r, r + (fit.tamotoW - 0.05) * open * hang);
        r += fit.tamotoBack * open * Math.max(0, -dir[2]) ** 1.5 * (0.4 + 0.6 * Math.max(0, -dir[1]));
      }
      return add(c, mul(dir, r));
    };
    sheet(mb, nu, nv, f, `${s}Arm`, [0.6, 0.4]);
    // the sleeve as cloth: sewn to the body at the shoulder, the rest hanging and swinging, most at the hem
    w.clothSims.push(clothGrid(`sleeve${s[0]}`, 'kosode', 14, 8, f, (v) => ({
      pin: v < 0.16 ? 1 : 0,
      maxDist: v < 0.16 ? 0 : 0.085 * Math.min(1, (v - 0.16) / 0.84) ** 0.8,
    }), { drive: 2, damping: 1.1, radius: 0.01 }));
  }
  piece('obi', 'Uwa-obi: the outer sash over the dō, holding the swords');
  {
    const mb = Cl('obi');
    const y0 = fit.obiY - fit.obiH / 2, y1 = fit.obiY + fit.obiH / 2;
    sheet(mb, 72, 3, (u, v) => {
      const a = u * Math.PI * 2;
      const y = y0 + (y1 - y0) * v;
      const s = sec(y);
      const r = s.radius(a) + doClear + fit.obiOut;
      return [Math.cos(a) * r, y, s.cz + Math.sin(a) * r];
    }, 'Spine', [2, 0.1]);
    // the knot at the front left, with two hanging ends
    const knot: Vec3 = [0.07, fit.obiY, sec(fit.obiY).cz + sec(fit.obiY).radius(Math.PI / 2 - 0.4) + 0.05];
    tube(mb, [add(knot, [-0.02, 0, 0]), add(knot, [0.02, 0, 0.004])], 0.022, 10, 'Spine', 0.6);
    for (const [dx, l] of [[0.0, 0.16], [0.03, 0.12]] as const) {
      const pts: Vec3[] = [];
      for (let k = 0; k <= 8; k++) pts.push(add(knot, [dx + k * 0.002, -k * (l / 8), 0.008 + k * 0.001]));
      tube(mb, pts, 0.016, 6, 'Hips', 0.25);
    }
  }

  // ---- Hachimaki: the navy headband of the turnaround and the flat-lay, tied at the back with two tails --------------
  piece('hachimaki', 'Hachimaki: navy cotton headband, knotted at the back, two short tails');
  {
    const browY = anatomy.face[9][1];
    const front = anatomy.face[10];
    // tied behind the hairline as the turnaround draws it: over the scalp in front (under the hair, never across the
    // forehead), sloping down past the temples to the back of the head above the ears
    const c: Vec3 = [0, browY + 0.07, front[2] - 0.1];
    const ringAt = (a: number, lift: number): Vec3 => {
      const y = c[1] + 0.03 * Math.cos(a);
      const o: Vec3 = [0, y, c[2]];
      const dir: Vec3 = [Math.sin(a), 0, Math.cos(a)];
      return add(o, mul(dir, reach(field, o, dir, 0.2) + lift));
    };
    // a twisted cotton cord, round (a flat ribbon read as a painted stripe), sunk a little into the hair
    const loop: Vec3[] = [];
    for (let k = 0; k <= 64; k++) loop.push(ringAt((k / 64) * Math.PI * 2, 0.003));
    tube(A('kosode'), loop, 0.0045, 8, 'Head');
    const knot = ringAt(Math.PI, 0.016);
    tube(A('kosode'), [add(knot, [-0.015, 0, 0]), add(knot, [0.015, 0, 0])], 0.012, 8, 'Head', 0.7);
    for (const sx of [1, -1]) {
      const pts: Vec3[] = [];
      for (let k = 0; k <= 6; k++) pts.push(add(knot, [sx * (0.01 + k * 0.006), -k * 0.011, -0.004 - k * 0.002]));
      tube(A('kosode'), pts, (t) => 0.007 * (1 - t * 0.3), 5, 'Head', 0.3);
    }
  }

  // ---- Waraji: straw sandals under the feet, navy cords from the toe post round the ankle ----------------------------
  piece('waraji', 'Waraji: woven straw sandals, tied with navy cord');
  for (const s of ['Left', 'Right'] as const) {
    const foot = J(`${s}Foot` as HumanJoint), toe = J(`${s}ToeBase` as HumanJoint);
    const tip = anatomy.byName[`${s}ToeBase` as HumanJoint].tip;
    const x = (foot[0] + toe[0]) / 2, z0 = foot[2] - 0.075, z1 = tip[2] + 0.02, zt = toe[2] - 0.01;
    for (const [za, zb, bone] of [[z0, zt, `${s}Foot`], [zt, z1, `${s}ToeBase`]] as const) {
      plate(A('straw'), 6, 8, (u, v) => {
        const z = za + (zb - za) * v;
        const t = (z - z0) / (z1 - z0);
        const half = 0.044 * Math.sqrt(Math.max(0.15, Math.sin(Math.PI * Math.min(1, 0.12 + t * 0.95))));
        return [x + (u - 0.5) * 2 * half, 0.012, z];
      }, 0.011, bone, [0.1, 0.25]);
    }
    // the cords: from the toe post up over the instep to loops either side of the heel, and round the ankle
    const post: Vec3 = [x + (s === 'Left' ? -0.012 : 0.012), 0.022, z1 - 0.06];
    for (const side of [1, -1]) {
      const loop: Vec3 = [x + side * 0.046, 0.03, foot[2] - 0.02];
      tube(A('silk'), [post, [x + side * 0.03, 0.055, (post[2] + loop[2]) / 2], loop], 0.0045, 5, `${s}Foot`);
    }
    const ring: Vec3[] = [];
    for (let k = 0; k <= 16; k++) { const a = (k / 16) * Math.PI * 2; ring.push([foot[0] + Math.cos(a) * 0.045, foot[1] + 0.005, foot[2] + Math.sin(a) * 0.045]); }
    tube(A('silk'), ring, 0.004, 5, `${s}Foot`);
  }

  // ---- Weapons: katana in the right hand, its saya and the wakizashi in the obi ------------------------------------
  piece('katana', 'Katana (uchigatana), worn edge-up through the obi', ['Momoyama uchigatana koshirae, the Met']);
  const R = anatomy.grip.Right;
  const handAlong = norm(sub(anatomy.byName.RightHand.tip, anatomy.byName.RightHand.at));
  // the edge faces the way the fingers point, so a cut leads with the edge
  const edgeR = norm(sub(handAlong, mul(R.axis, dot(handAlong, R.axis))));
  w.sockets.push({ name: 'socket_hand_R', bone: 'RightHand', at: R.at, x: edgeR, y: R.axis });
  const L = anatomy.grip.Left, alongL = norm(sub(anatomy.byName.LeftHand.tip, anatomy.byName.LeftHand.at));
  w.sockets.push({ name: 'socket_hand_L', bone: 'LeftHand', at: L.at, x: norm(sub(alongL, mul(L.axis, dot(alongL, L.axis)))), y: L.axis });
  const s1 = sec(1.02);
  // the swords pass through the obi: at its fitted height (it was a fixed 1.0 m while the sash moved to fit the art)
  const obiFront = (a: number): Vec3 => [Math.cos(a) * (s1.radius(a) + doClear + 0.03), fit.obiY ?? 1.0, s1.cz + Math.sin(a) * (s1.radius(a) + doClear + 0.03)];
  const dn = (fit.sayaDown * Math.PI) / 180, ou = (fit.sayaOut * Math.PI) / 180;
  const sayaDir = norm([Math.cos(dn) * Math.sin(ou), -Math.sin(dn), -Math.cos(dn) * Math.cos(ou)]);
  // worn edge-up: the edge faces the sky
  const upEdge = (y: Vec3) => norm(sub([0, 1, 0], mul(y, dot([0, 1, 0], y))));
  const lift: Vec3 = [0, fit.sayaLift ?? 0, 0], round = fit.sayaAround ?? 0;
  w.sockets.push({ name: 'socket_obi_katana', bone: 'Hips', at: add(obiFront(Math.PI / 2 - 0.55 + round), lift), x: upEdge(mul(sayaDir, -1)), y: mul(sayaDir, -1) });
  w.sockets.push({ name: 'socket_obi_wakizashi', bone: 'Hips', at: add(add(obiFront(Math.PI / 2 - 0.25 + round), [0, 0.03, -0.01]), lift), x: upEdge(mul(sayaDir, -1)), y: mul(sayaDir, -1) });

  // ---- Kabuto (optional; Haru's art shows him bareheaded) -------------------------------------------------------------
  piece('kabuto', 'Kabuto: 62-plate suji-bachi bowl, mabizashi visor, fukigaeshi turnbacks, five-lame shikoro');
  {
    const head = J('Head');
    // fitted to this head (before 12-20 it was the Forge samurai's: centre 1.655 m, 11.8 cm, wherever the head was):
    // the crown marched down from above, the cranium's widest reach 7 cm under it, a finger of padding inside the bowl
    let crown = head[1] + 0.12;
    for (let y = head[1] + 0.4; y > head[1]; y -= 0.002) if (field.d(0, y, head[2]) < 0) { crown = y; break; }
    const ring = (y: number) => Math.max(...[0, 1, 2, 3, 4, 5, 6, 7].map((k) => reach(field, [0, y, head[2]], [Math.cos(k * Math.PI / 4), 0, Math.sin(k * Math.PI / 4)], 0.2)));
    const R0 = Math.min(0.15, Math.max(0.095, ring(crown - 0.07) + 0.012));
    // +0.025: the brim sits on the brow above the eyebrows (12-20: at -0.012 it covered the daimyo's eyes)
  const c: Vec3 = [0, crown + 0.012 - R0 * 0.95 + 0.013, head[2] - 0.005];
    // bowl with raised ridges (suji)
    sheet(K('iron'), 124, 16, (u, v) => {
      const a = u * Math.PI * 2, el = (1 - v) * Math.PI / 2 * 0.92;
      const rib = 0.0018 * Math.max(0, Math.cos(u * 62 * Math.PI * 2)) ** 6;
      const r = R0 + rib;
      return [c[0] + Math.cos(a) * Math.cos(el) * r, c[1] + 0.012 + Math.sin(el) * r * 0.95, c[2] + Math.sin(a) * Math.cos(el) * r];
    }, 'Head', [4, 1]);
    // tehen: the gilt rosette at the crown
    tube(K('gold'), [add(c, [0, 0.122, 0]), add(c, [0, 0.13, 0])], 0.014, 12, 'Head');
    // mabizashi: the visor
    sheet(K('lacquerBlack'), 24, 3, (u, v) => {
      const a = Math.PI / 2 + (u - 0.5) * 1.7;
      const r = R0 + 0.004 + v * 0.045;
      return [Math.cos(a) * r, c[1] + 0.02 - v * 0.012, c[2] + Math.sin(a) * r];
    }, 'Head', [0.3, 0.05]);
    // shikoro: five lames flaring down the back and sides
    for (let j = 0; j < 5; j++) {
      const y = c[1] + 0.005 - j * 0.032;
      const f = (u: number, v: number): Vec3 => {
        const a = Math.PI / 2 + 0.75 + u * (Math.PI * 2 - 1.5);
        const r = R0 + 0.008 + j * 0.016 + (1 - v) * 0.01;
        return [Math.cos(a) * r, y - (1 - v) * 0.036, c[2] - 0.01 + Math.sin(a) * r];
      };
      plate(K('lacquer'), 48, 2, f, 0.003, 'Head', [0.6, 0.04]);
      const rim: Vec3[] = []; for (let k = 0; k <= 48; k++) rim.push(f(k / 48, 0)); tube(K(j === 4 ? 'gold' : 'silk'), rim, 0.0028, 5, 'Head');
    }
    // fukigaeshi: the turnbacks folding out at the front of the top lame
    for (const sx of [1, -1]) {
      sheet(K('lacquer'), 6, 6, (u, v) => {
        const a = Math.PI / 2 + sx * (0.75 + u * 0.12);
        const r = R0 + 0.012 + u * 0.03;
        return [Math.cos(a) * r + sx * u * 0.02, c[1] + 0.005 - v * 0.065, c[2] + Math.sin(a) * r];
      }, 'Head', [0.06, 0.06]);
    }
    void head;
  }

  // ==== Scholar-adventurer (Lexicon's Scribe; Word gaem/Nov 24 turnaround and design sheet) =========================
  // A fantasy traveller's kit, not a period one: leather jerkin with a split skirt, belt over a navy sash, bracers,
  // shoulder guards, a hooded cloak, a pack and a brass compass. Shirt sleeves, trousers, boots and gloves are cut from
  // the body by the Forge build (PIECES[..].body). Sizes read off the sheet against a 1.78 m figure.
  const REF_SCRIBE = ['The Scribe — character turnaround and design sheet (Kenne, Lexicon art, 2026-11-24)'];
  const ERA_FANTASY = 'Fantasy (Lexicon)';
  const pieceF = (id: string, label: string) => { current = id; if (wanted.has(id)) w.pieces.push({ id, label, era: ERA_FANTASY, refs: REF_SCRIBE }); };
  const trunkBone = (y: number): HumanJoint => (y < 1.08 ? 'Hips' : y < 1.22 ? 'Spine' : y < 1.36 ? 'Spine1' : 'Spine2');

  pieceF('jerkin', 'Leather jerkin: fitted over the chest, belted, its skirt split at the front and sides to the knee');
  {
    // the torso shell from the hips up to the base of the neck (the art's jerkin closes high, a narrow shirt collar above)
    const yLo = 0.98, yHi = 1.47;
    sheet(Cl('jerkin'), 64, 14, (u, v) => {
      const a = u * Math.PI * 2, y = yLo + (yHi - yLo) * v, sc = sec(y);
      const r = sc.radius(a) + 0.014 + (v > 0.92 ? (v - 0.92) * 0.12 : 0);
      return [Math.cos(a) * r, y, sc.cz + Math.sin(a) * r];
    }, (u, v) => trunkBone(yLo + (yHi - yLo) * v), [2, 0.6]);
    // the skirt: four panels (front left/right, back left/right) parted at the front and the sides, flaring a little
    const hem = 0.5, top = 1.0;
    const panels: [number, number][] = [[Math.PI / 2 + 0.06, Math.PI - 0.1], [0.1, Math.PI / 2 - 0.06], [Math.PI + 0.1, 1.5 * Math.PI - 0.02], [1.5 * Math.PI + 0.02, 2 * Math.PI - 0.1]];
    panels.forEach(([a0, a1], i) => {
      const f = (u: number, v: number): Vec3 => {
        const a = a0 + (a1 - a0) * u, y = top - (top - hem) * v;
        const sc = sec(Math.max(0.9, y));
        // follows the hips, then hangs straight past the thighs with a slight flare toward the hem
        const r = sc.radius(a) + 0.018 + 0.04 * smooth01(v * 1.4) + 0.015 * v * v;
        return [Math.cos(a) * r, y, sc.cz + Math.sin(a) * r];
      };
      sheet(Cl('jerkin'), 14, 10, f, 'Hips', [0.5, 0.5]);
      const sim = clothGrid(`jerkinSkirt${i}`, 'jerkin', 8, 7, f, (v) => ({ pin: v < 0.12 ? 1 : 0, maxDist: v < 0.12 ? 0 : 0.06 * v }), { drive: 3, damping: 1.4, radius: 0.012 });
      sim.wrapU = false;
      w.clothSims.push(sim);
    });
  }

  pieceF('belt', 'Belt over a navy sash: brass buckle, two leather pouches on the hips');
  {
    const yb = 1.04;
    // the sash under the belt (navy, wider), then the belt
    sheet(Cl('sash'), 72, 3, (u, v) => { const a = u * Math.PI * 2, y = yb + 0.03 + v * 0.06, sc = sec(y); const r = sc.radius(a) + 0.02; return [Math.cos(a) * r, y, sc.cz + Math.sin(a) * r]; }, 'Spine', [2, 0.1]);
    sheet(Cl('belt'), 72, 3, (u, v) => { const a = u * Math.PI * 2, y = yb - 0.022 + v * 0.045, sc = sec(y); const r = sc.radius(a) + 0.026; return [Math.cos(a) * r, y, sc.cz + Math.sin(a) * r]; }, 'Hips', [3, 0.1]);
    const sb = sec(yb), front = sb.cz + sb.radius(Math.PI / 2) + 0.03;
    plate(A('brass'), 2, 2, (u, v) => [-0.03 + u * 0.06, yb - 0.025 + v * 0.05, front + 0.004], 0.006, 'Hips');
    for (const sx of [1, -1]) {
      const a = Math.PI / 2 - sx * 0.95, r = sb.radius(a) + 0.04;
      const c: Vec3 = [Math.cos(a) * r, yb - 0.08, sb.cz + Math.sin(a) * r];
      const out = norm([Math.cos(a), 0, Math.sin(a)]), side = norm(cross([0, 1, 0], out));
      // a pouch: a box with a rounded flap
      plate(A('pack'), 3, 3, (u, v) => add(add(c, mul(side, (u - 0.5) * 0.1)), [0, (v - 0.5) * 0.1, 0]), 0.045, 'Hips');
      plate(A('pack'), 3, 2, (u, v) => add(add(add(c, mul(side, (u - 0.5) * 0.105)), [0, 0.03 + v * 0.025, 0]), mul(out, 0.006 + v * 0.004)), 0.006, 'Hips');
    }
  }

  pieceF('bracers', 'Leather bracers over the forearms, cream straps');
  for (const sd of ['Left', 'Right'] as const) {
    const el = J(`${sd}ForeArm` as HumanJoint), wr = J(`${sd}Hand` as HumanJoint);
    const axis = norm(sub(wr, el)), ref: Vec3 = Math.abs(axis[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
    const e1 = norm(cross(axis, ref)), e2 = cross(e1, axis);
    const t0 = 0.3, t1 = 0.95;
    const secs = new Map<number, (a: number) => number>();
    const f = (u: number, v: number): Vec3 => {
      const t = t0 + (t1 - t0) * v, c = lerp(el, wr, t), a = u * Math.PI * 2;
      const k = Math.round(v * 6);
      let sc = secs.get(k);
      if (!sc) { const raw = limbSection(field, lerp(el, wr, t0 + (t1 - t0) * (k / 6)), e1, e2, 32, 0.08); sc = (x: number) => Math.max(raw(x), 0.025); secs.set(k, sc); }
      return add(c, mul(norm(add(mul(e1, Math.cos(a)), mul(e2, Math.sin(a)))), sc(a) + 0.007 + 0.006 * v));
    };
    plate(A('jerkin'), 24, 6, f, 0.004, `${sd}ForeArm`, [1, 0.5]);
    for (const tv of [0.25, 0.55, 0.85]) {
      const ring: Vec3[] = [];
      const c = lerp(el, wr, t0 + (t1 - t0) * tv);
      for (let k = 0; k <= 24; k++) { const p = f(k / 24, tv); ring.push(add(p, mul(norm(sub(p, c)), 0.003))); }
      tube(A('linen'), ring, 0.006, 4, `${sd}ForeArm`, 0.35);
    }
  }

  pieceF('pauldrons', 'Two-lame leather shoulder guards');
  for (const sd of ['Left', 'Right'] as const) {
    const sh = J(`${sd}Arm` as HumanJoint), sx = sd === 'Left' ? 1 : -1;
    for (let lame = 0; lame < 2; lame++) {
      plate(A('jerkin'), 10, 4, (u, v) => {
        // a curved plate over the shoulder cap, the lower lame lapping the upper
        const a = (u - 0.5) * 2.4, drop = lame * 0.045 + v * 0.06;
        const R = 0.075 + lame * 0.006;
        return [sh[0] + sx * (0.02 + Math.cos(a) * 0.02 + drop * 0.25), sh[1] + 0.06 - drop, sh[2] + Math.sin(a) * R];
      }, 0.005, `${sd}Arm`, [0.4, 0.3]);
    }
  }

  pieceF('cloak', 'Hooded scholar cloak: navy wool with a rune-embroidered border, from the shoulders to the calves');
  {
    // a cape over the shoulders and back, open in front: from the collar line at the neck down to mid-calf. The angle
    // runs round from the wearer's front left to front right behind the back (θ: 0 = +x, π/2 = front)
    const yTop = 1.47, yHem = 0.3;
    // open wide in front: in profile the art's cloak hangs behind the arm, its front edges at the shoulders' line
    const aFrom = Math.PI / 2 + 0.95, aTo = Math.PI / 2 + 2 * Math.PI - 0.95;
    const f = (u: number, v: number): Vec3 => {
      const a = aFrom + (aTo - aFrom) * u, y = yTop - (yTop - yHem) * v;
      const sc = sec(Math.max(0.95, Math.min(1.45, y)));
      // over the shoulders (wide at the top: it rests on the pauldrons), then hanging clear of the pack and the skirt
      const shoulder = 0.03 * (1 - smooth01(v * 4)) * Math.abs(Math.cos(a));
      const back = Math.max(0, -Math.sin(a)) * (0.11 * smooth01(v * 3)); // clears the pack
      // flaring toward the hem, as the art falls: out to the sides and back, never forward
      const r = sc.radius(a) + 0.03 + shoulder + back + (0.05 * v + 0.12 * v * v) * (1 - 0.8 * Math.max(0, Math.sin(a)));
      return [Math.cos(a) * r, y, sc.cz + Math.sin(a) * r];
    };
    sheet(Cl('cloak'), 48, 24, f, (u, v) => (v < 0.2 ? 'Spine2' : 'Spine1'), [2.4, 1.4]);
    const sim = clothGrid('cloak', 'cloak', 20, 14, f, (v) => ({ pin: v < 0.08 ? 1 : 0, maxDist: v < 0.08 ? 0 : 0.18 * Math.min(1, v * 1.4) }), { drive: 1.6, damping: 1.0, radius: 0.016, bend: 6e-4 });
    sim.wrapU = false;
    w.clothSims.push(sim);
    // the hood, down: a soft roll of cloth round the back of the neck
    const ring: Vec3[] = [];
    for (let k = 0; k <= 24; k++) {
      const a = aFrom + (aTo - aFrom) * (k / 24), sc = sec(1.46);
      const r = sc.radius(a) + 0.04 + 0.015 * Math.max(0, -Math.sin(a));
      ring.push([Math.cos(a) * r, 1.48 + 0.02 * Math.max(0, -Math.sin(a)), sc.cz + Math.sin(a) * r]);
    }
    tube(Cl('cloak'), ring, (t) => 0.014 + 0.012 * Math.sin(Math.PI * t), 10, 'Spine2', 0.6);
    // the clasp at the wearer's left collarbone
    const cl = sec(1.44), ca = Math.PI / 2 + 0.6, cr = cl.radius(ca) + 0.05;
    plate(A('brass'), 3, 3, (u, v) => [Math.cos(ca) * cr + (u - 0.5) * 0.04, 1.44 + (v - 0.5) * 0.04, cl.cz + Math.sin(ca) * cr + 0.008], 0.006, 'Spine2');
  }

  pieceF('backpack', 'Leather pack on the back: two buckled straps over the flap, shoulder straps');
  {
    const sc = sec(1.3), back = sc.cz - sc.radius(-Math.PI / 2) - 0.035;
    const W2 = 0.15, H2 = 0.17, D = 0.11, yc = 1.27;
    plate(A('pack'), 6, 6, (u, v) => [(u - 0.5) * 2 * W2, yc + (v - 0.5) * 2 * H2, back - D], D, 'Spine2', [0.6, 0.6]);
    plate(A('pack'), 6, 4, (u, v) => [(u - 0.5) * 2 * (W2 + 0.006), yc + H2 + 0.004 - v * H2 * 1.3, back - D - 0.008 - 0.004 * Math.sin(Math.PI * u)], 0.005, 'Spine2');
    for (const sx of [-1, 1]) {
      plate(A('belt'), 1, 6, (u, v) => [sx * 0.07 + (u - 0.5) * 0.03, yc + H2 - v * H2 * 1.6, back - D - 0.016], 0.004, 'Spine2');
      plate(A('brass'), 1, 1, (u, v) => [sx * 0.07 + (u - 0.5) * 0.035, yc - H2 * 0.35 + (v - 0.5) * 0.03, back - D - 0.021], 0.004, 'Spine2');
      // shoulder strap: over the shoulder from the pack's top to under the arm
      const sh = J(sx > 0 ? 'LeftShoulder' : 'RightShoulder');
      const pts: Vec3[] = [[sx * 0.09, yc + H2, back - 0.02], [sx * 0.11, sh[1] + 0.07, sh[2] - 0.05], [sx * 0.13, sh[1] + 0.04, sh[2] + 0.07], [sx * 0.14, yc + 0.02, sc.cz + sc.radius(Math.PI / 2 - sx * 0.6) + 0.03]];
      tube(A('belt'), pts, 0.012, 4, 'Spine2', 0.3);
    }
  }

  pieceF('compass', 'Brass cipher-compass on a chain at the belt');
  {
    const sb = sec(1.0), a = Math.PI / 2 - 0.55, r = sb.radius(a) + 0.05;
    const c: Vec3 = [Math.cos(a) * r, 0.9, sb.cz + Math.sin(a) * r];
    const out = norm([Math.cos(a), 0, Math.sin(a)]);
    const right = norm(cross([0, 1, 0], out));
    const disc = (rad: number, depth: number, mat: string) => plate(A(mat), 16, 2, (u, v) => {
      const t = u * Math.PI * 2, rr = rad * v;
      return add(add(c, add(mul(right, Math.cos(t) * rr), [0, Math.sin(t) * rr, 0])), mul(out, depth));
    }, 0.012, 'Hips');
    disc(0.042, 0.012, 'brass');
    disc(0.03, 0.019, 'glass');
    const chain: Vec3[] = [add(c, [0, 0.045, 0.01]), add(c, [-0.02, 0.09, 0.012]), [c[0] - 0.05, 1.02, c[2] - 0.01]];
    tube(A('brass'), chain, 0.0025, 4, 'Hips');
  }

  pieceF('quillStaff', 'The quill-staff: brass-wound shaft, a feather blade of light (built by the Forge build in the right hand)');

  // ==== Village kits (Lexicon's villagers; Kenne's design sheets and their turnarounds) ============================
  // Heights come from the body's own joints (kH = height / 1.74), so the same pieces dress a tall guard or a small
  // elder. θ runs round the body: 0 = +x (the wearer's left), π/2 = front.
  const REF_VILLAGE = ['Lexicon villager design sheets and turnarounds (Kenne, Word gaem/Nov 24 - 22_56, 2026-11-25)'];
  const pieceV = (id: string, label: string) => { current = id; if (wanted.has(id)) w.pieces.push({ id, label, era: ERA_FANTASY, refs: REF_VILLAGE }); };
  const kH = anatomy.tune.height / 1.74;
  const hipY = J('Hips')[1], waistY = J('Spine')[1] - 0.015 * kH, neckY = J('Neck')[1], shY = J('LeftArm')[1];
  const ankleY = J('LeftFoot')[1] + 0.035 * kH, kneeY = J('LeftLeg')[1];
  const trunkR = (a: number, y: number) => { const sc = sec(Math.max(0.95 * kH, Math.min(1.45 * kH, y))); return { r: sc.radius(a), cz: sc.cz }; };
  // the gown's skirt: from the waist, out over the hips, then falling with a gentle flare to the ankle
  const skirtTop = waistY + 0.01 * kH;
  const gownR = (a: number, y: number) => {
    const v = Math.max(0, Math.min(1, (skirtTop - y) / (skirtTop - ankleY)));
    const t = trunkR(a, Math.max(y, hipY - 0.04 * kH));
    return { r: t.r + 0.018 + (0.04 * smooth01(v * 2.2) + 0.012 * v * v) * kH, cz: t.cz, v };
  };
  const ringAt = (y: number, f: (a: number) => number, cz: (a: number) => number, a0 = 0, a1 = Math.PI * 2, n = 48): Vec3[] => {
    const out: Vec3[] = [];
    for (let k = 0; k <= n; k++) { const a = a0 + (a1 - a0) * (k / n); const r = f(a); out.push([Math.cos(a) * r, y, cz(a) + Math.sin(a) * r]); }
    return out;
  };

  pieceV('gown', 'Long gown: a fitted bodice to the neck, the skirt to the ankle');
  {
    const yHi = neckY - 0.01 * kH;
    sheet(Cl('gown'), 64, 14, (u, v) => {
      const a = u * Math.PI * 2, y = skirtTop + (yHi - skirtTop) * v, t = trunkR(a, y);
      const r = t.r + 0.01 + (v > 0.9 ? (v - 0.9) * 0.1 : 0);
      return [Math.cos(a) * r, y, t.cz + Math.sin(a) * r];
    }, (u, v) => trunkBone((skirtTop + (yHi - skirtTop) * v) / kH), [2, 0.6]);
    const f = (u: number, v: number): Vec3 => {
      const a = u * Math.PI * 2, y = skirtTop - (skirtTop - ankleY) * v, g = gownR(a, y);
      return [Math.cos(a) * g.r, y, g.cz + Math.sin(a) * g.r];
    };
    sheet(Cl('gown'), 72, 22, f, 'Hips', [2.6, 1.2]);
    w.clothSims.push(clothGrid('gown', 'gown', 28, 14, f, (v) => ({ pin: v < 0.07 ? 1 : 0, maxDist: v < 0.07 ? 0 : 0.14 * v * kH }), { drive: 2, damping: 1.2, radius: 0.02 }));
    // the embroidered hem
    tube(Cl('trim'), ringAt(ankleY + 0.02 * kH, (a) => gownR(a, ankleY + 0.02 * kH).r + 0.004, (a) => gownR(a, ankleY).cz, 0, Math.PI * 2, 72), 0.008, 4, 'Hips', 0.4);
  }

  // ---- A woman's kosode to the ankle (Lady Sayo, Era Clash): the kosode's own sleeves and collar dress the top; this
  //      is its long body below the obi. Kosode of the 1570s hang nearly straight, wrapped left over right, with no
  //      gown's flare: the hem a little narrower than the hips, the front panel's edge running down the wearer's right.
  piece('kosodeLong', "Kosode to the ankle: a woman's robe below the obi, wrapped left over right, hanging straight", ['Kosode, Momoyama period, the Met']);
  {
    const top = waistY + 0.01 * kH;
    const kosodeR = (a: number, y: number) => {
      const v = Math.max(0, Math.min(1, (top - y) / (top - ankleY)));
      const t = trunkR(a, Math.max(y, hipY - 0.04 * kH));
      // eased over the hips, then falling straight and drawing in a touch toward the hem, as a wrapped robe does
      return { r: t.r + 0.016 + (0.022 * smooth01(v * 2.5) - 0.008 * v * v) * kH, cz: t.cz };
    };
    const f = (u: number, v: number): Vec3 => {
      const a = u * Math.PI * 2, y = top - (top - ankleY) * v, g = kosodeR(a, y);
      return [Math.cos(a) * g.r, y, g.cz + Math.sin(a) * g.r];
    };
    sheet(Cl('kosode'), 72, 22, f, 'Hips', [2.6, 1.2]);
    // wrapped cloth swings less than a gown's skirt: pinned at the obi, held close round the legs
    w.clothSims.push(clothGrid('kosodeLong', 'kosode', 28, 14, f, (v) => ({ pin: v < 0.07 ? 1 : 0, maxDist: v < 0.07 ? 0 : 0.09 * v * kH }), { drive: 2, damping: 1.4, radius: 0.02 }));
    // the outer panel's edge (left over right: it runs down the wearer's right front) and the hem, a fold of the same cloth
    const aEdge = Math.PI / 2 - 0.32;
    const edge: Vec3[] = [];
    for (let k = 0; k <= 12; k++) { const y = top - (top - ankleY) * (k / 12), g = kosodeR(aEdge, y); edge.push([Math.cos(aEdge) * (g.r + 0.003), y, g.cz + Math.sin(aEdge) * (g.r + 0.003)]); }
    tube(Cl('kosode'), edge, 0.004, 4, 'Hips', 0.4);
    tube(Cl('kosode'), ringAt(ankleY + 0.012 * kH, (a) => kosodeR(a, ankleY + 0.012 * kH).r + 0.003, (a) => kosodeR(a, ankleY).cz, 0, Math.PI * 2, 72), 0.006, 4, 'Hips', 0.4);
  }

  pieceV('overrobe', 'Open over-robe: from the shoulders to mid-calf, open down the front, bell sleeves, embroidered borders');
  {
    const yTop = neckY - 0.03 * kH, yHem = kneeY - 0.2 * kH, gap = 0.42;
    const aFrom = Math.PI / 2 + gap, aTo = Math.PI / 2 + 2 * Math.PI - gap;
    const robeR = (a: number, y: number) => {
      const t = trunkR(a, y), shoulder = 0.025 * (1 - smooth01((yTop - y) / (0.12 * kH))) * Math.abs(Math.cos(a));
      const below = y < skirtTop ? gownR(a, y).r + 0.016 : 0;
      // wool over wool: it stands off the body, and below the chest it falls in an A-line, widest at the sides and behind
      const fall = Math.max(0, Math.min(1, (yTop - 0.18 * kH - y) / (yTop - 0.18 * kH - yHem)));
      const flare = (0.035 + (0.13 * Math.abs(Math.cos(a)) + 0.07 * Math.max(0, -Math.sin(a)) + 0.03) * smooth01(fall * 1.3)) * kH;
      return { r: Math.max(t.r + 0.024 + shoulder + flare, below + flare * 0.5), cz: t.cz };
    };
    const f = (u: number, v: number): Vec3 => {
      const a = aFrom + (aTo - aFrom) * u, y = yTop - (yTop - yHem) * v, R = robeR(a, y);
      return [Math.cos(a) * R.r, y, R.cz + Math.sin(a) * R.r];
    };
    sheet(Cl('robe'), 60, 26, f, (u, v) => { const y = yTop - (yTop - yHem) * v; return y < hipY ? 'Hips' : trunkBone(y / kH); }, [2.4, 1.4]);
    const sim = clothGrid('overrobe', 'robe', 22, 14, f, (v) => { const y = yTop - (yTop - yHem) * v; const pinned = y > skirtTop; return { pin: pinned ? 1 : 0, maxDist: pinned ? 0 : 0.12 * v * kH }; }, { drive: 2, damping: 1.2, radius: 0.02 });
    sim.wrapU = false;
    w.clothSims.push(sim);
    // borders: down both front edges and round the hem
    for (const u of [0.002, 0.998]) { const edge: Vec3[] = []; for (let k = 0; k <= 26; k++) edge.push(f(u, k / 26)); tube(Cl('trim'), edge, 0.012, 4, (t) => (yTop - (yTop - yHem) * t < hipY ? 'Hips' : 'Spine1'), 0.35); }
    const hem: Vec3[] = []; for (let k = 0; k <= 60; k++) hem.push(f(k / 60, 0.985));
    tube(Cl('trim'), hem, 0.014, 4, 'Hips', 0.35);
    // bell sleeves over each arm, the cuff with an embroidered band
    for (const sd of ['Left', 'Right'] as const) {
      const sh = J(`${sd}Arm` as HumanJoint), el = J(`${sd}ForeArm` as HumanJoint), wr = J(`${sd}Hand` as HumanJoint);
      const along = (t: number): Vec3 => (t < 0.5 ? lerp(sh, el, t * 2) : lerp(el, wr, (t - 0.5) * 2 * 0.86));
      const dir = (t: number): Vec3 => norm(t < 0.5 ? sub(el, sh) : sub(wr, el));
      const rad = (t: number) => (0.066 - 0.006 * Math.min(1, t * 2) + 0.05 * smooth01((t - 0.5) / 0.5)) * kH;
      const sf = (u: number, v: number): Vec3 => {
        const c = along(v), d = dir(v), ref: Vec3 = Math.abs(d[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
        const e1 = norm(cross(d, ref)), e2 = cross(e1, d), a = u * Math.PI * 2;
        // the bell hangs: its lower side drops further than its upper
        const sag = 0.025 * kH * smooth01((v - 0.6) / 0.4) * Math.max(0, -Math.sin(a));
        return add(add(c, mul(norm(add(mul(e1, Math.cos(a)), mul(e2, Math.sin(a)))), rad(v))), [0, -sag, 0]);
      };
      sheet(Cl('robe'), 28, 14, sf, (u, v) => (v < 0.5 ? `${sd}Arm` : `${sd}ForeArm`), [0.8, 0.8]);
      const cuff: Vec3[] = []; for (let k = 0; k <= 28; k++) cuff.push(sf(k / 28, 0.995));
      tube(Cl('trim'), cuff, 0.016, 4, `${sd}ForeArm`, 0.35);
    }
  }

  pieceV('capelet', 'Hooded shoulder capelet: over the shoulders to the upper arm, pointed at the back, a brooch at the throat');
  {
    const yTop = neckY + 0.012 * kH, drop = 0.2 * kH;
    const f = (u: number, v: number): Vec3 => {
      const a = Math.PI / 2 + u * Math.PI * 2, backness = Math.max(0, -Math.sin(a)), sideness = Math.abs(Math.cos(a));
      const y = yTop - (drop + 0.12 * kH * sideness + 0.18 * kH * backness * backness) * v;
      const t = trunkR(a, Math.max(y, shY - 0.1 * kH));
      // over the shoulder caps, then down the tops of the arms: the A-pose carries the arm out ~0.9 m per metre it drops
      const overArm = sideness ** 1.2 * Math.max(0, (shY + 0.03 * kH - y) * 0.95 + 0.035 * kH);
      const r = t.r + 0.035 * kH + overArm + 0.025 * kH * v;
      return [Math.cos(a) * r, y, t.cz + Math.sin(a) * r];
    };
    sheet(Cl('capelet'), 56, 12, f, 'Spine2', [2, 0.6]);
    const hem: Vec3[] = []; for (let k = 0; k <= 56; k++) hem.push(f(k / 56, 0.99));
    tube(Cl('trim'), hem, 0.01, 4, 'Spine2', 0.35);
    // the hood, down: a soft fold of cloth behind the neck
    tube(Cl('capelet'), ringAt(yTop + 0.045 * kH, (a) => trunkR(a, neckY - 0.02 * kH).r + 0.06 + 0.05 * Math.max(0, -Math.sin(a)), (a) => trunkR(a, neckY).cz, Math.PI / 2 + 0.9, Math.PI / 2 + 2 * Math.PI - 0.9, 24), (t) => (0.025 + 0.05 * Math.sin(Math.PI * t)) * kH, 12, 'Spine2', 0.75);
    // the brooch at the throat
    const t = trunkR(Math.PI / 2, neckY - 0.03 * kH), c: Vec3 = [0, neckY - 0.035 * kH, t.cz + t.r + 0.045];
    plate(A('brass'), 10, 2, (u, v) => [c[0] + Math.cos(u * Math.PI * 2) * 0.022 * v * kH, c[1] + Math.sin(u * Math.PI * 2) * 0.022 * v * kH, c[2]], 0.006, 'Spine2');
  }

  pieceV('wideSash', 'Wide woven sash wrapped at the waist, its two ends hanging in front with fringes');
  {
    const y0 = waistY - 0.045 * kH, y1 = waistY + 0.05 * kH;
    const sr = (a: number, y: number) => Math.max(trunkR(a, y).r + 0.05, y < skirtTop ? gownR(a, y).r + 0.03 : 0);
    sheet(Cl('sash'), 72, 4, (u, v) => { const a = u * Math.PI * 2, y = y0 + (y1 - y0) * v, t = trunkR(a, y); const r = sr(a, y); return [Math.cos(a) * r, y, t.cz + Math.sin(a) * r]; }, 'Spine', [2, 0.15]);
    // the knot's two ends: hanging just right of centre to the knee
    for (const [da, len] of [[0.18, 0.42], [0.32, 0.36]] as [number, number][]) {
      const a = Math.PI / 2 + da, t = trunkR(a, waistY);
      const r0 = sr(a, waistY) + 0.008;
      const top: Vec3 = [Math.cos(a) * r0, waistY, t.cz + Math.sin(a) * r0];
      const out = norm([Math.cos(a), 0, Math.sin(a)]), right = norm(cross([0, 1, 0], out));
      const endF = (u: number, v: number): Vec3 => {
        const y = waistY - len * kH * v;
        const push = Math.max(0, (y < skirtTop ? gownR(a, y).r + 0.03 : 0) - r0);
        return add(add(add(top, mul(right, (u - 0.5) * 0.075 * kH)), [0, -len * kH * v, 0]), mul(out, push));
      };
      plate(A('sash'), 3, 10, endF, 0.004, 'Hips', [0.3, 0.8]);
      for (let k = 0; k < 6; k++) { const p0 = endF(k / 5, 1); tube(A('trim'), [p0, add(p0, [0, -0.04 * kH, 0.002])], 0.0025, 3, 'Hips'); }
    }
  }

  pieceV('beltPouch', 'Narrow leather belt low on the hips with a tooled pouch on the right');
  {
    const yb = hipY - 0.03 * kH;
    const br = (a: number) => (yb < skirtTop ? gownR(a, yb).r : trunkR(a, yb).r) + 0.03;
    sheet(Cl('belt'), 72, 2, (u, v) => { const a = u * Math.PI * 2, y = yb - 0.012 * kH + v * 0.024 * kH; const r = br(a); return [Math.cos(a) * r, y, trunkR(a, yb).cz + Math.sin(a) * r]; }, 'Hips', [3, 0.1]);
    const a = Math.PI / 2 + 0.9, r = br(a) + 0.035, cz = trunkR(a, yb).cz;
    const c: Vec3 = [Math.cos(a) * r, yb - 0.08 * kH, cz + Math.sin(a) * r];
    const out = norm([Math.cos(a), 0, Math.sin(a)]), side = norm(cross([0, 1, 0], out));
    plate(A('pack'), 3, 3, (u, v) => add(add(c, mul(side, (u - 0.5) * 0.11 * kH)), [0, (v - 0.5) * 0.1 * kH, 0]), 0.04, 'Hips');
    plate(A('pack'), 3, 2, (u, v) => add(add(add(c, mul(side, (u - 0.5) * 0.115 * kH)), [0, (0.02 + v * 0.03) * kH, 0]), mul(out, 0.022 + v * 0.004)), 0.006, 'Hips');
  }

  pieceV('keys', 'Two iron keys on a ring at the belt');
  {
    const yb = hipY - 0.04 * kH, a = Math.PI / 2 + 0.5;
    const r = (yb < skirtTop ? gownR(a, yb).r : trunkR(a, yb).r) + 0.045, cz = trunkR(a, yb).cz;
    const ring: Vec3 = [Math.cos(a) * r, yb, cz + Math.sin(a) * r];
    const side = norm(cross([0, 1, 0], [Math.cos(a), 0, Math.sin(a)]));
    const loop: Vec3[] = []; for (let k = 0; k <= 16; k++) { const t = (k / 16) * Math.PI * 2; loop.push(add(ring, add(mul(side, Math.cos(t) * 0.018), [0, Math.sin(t) * 0.018, 0]))); }
    tube(A('iron'), loop, 0.003, 4, 'Hips');
    for (const [dx, len] of [[-0.01, 0.1], [0.012, 0.085]] as [number, number][]) {
      const top = add(ring, add(mul(side, dx), [0, -0.018, 0]));
      const bow: Vec3[] = []; for (let k = 0; k <= 12; k++) { const t = (k / 12) * Math.PI * 2; bow.push(add(top, add(mul(side, Math.cos(t) * 0.011), [0, -0.012 + Math.sin(t) * 0.011, 0]))); }
      tube(A('iron'), bow, 0.0028, 4, 'Hips');
      const bottom = add(top, [0, -len * kH, 0]);
      tube(A('iron'), [add(top, [0, -0.024, 0]), bottom], 0.0035, 5, 'Hips');
      plate(A('iron'), 1, 1, (u, v) => add(add(bottom, mul(side, u * 0.02)), [0, v * 0.022, 0]), 0.004, 'Hips');
    }
  }

  pieceV('tome', 'A leather-bound chronicle with brass corners hanging at the left hip');
  {
    const yb = hipY - 0.06 * kH, a = Math.PI / 2 - 0.95;
    const r = (yb < skirtTop ? gownR(a, yb).r : trunkR(a, yb).r) + 0.045, cz = trunkR(a, yb).cz;
    const c: Vec3 = [Math.cos(a) * r, yb - 0.04 * kH, cz + Math.sin(a) * r];
    const out = norm([Math.cos(a), 0, Math.sin(a)]), side = norm(cross([0, 1, 0], out));
    const Wb = 0.075 * kH, Hb = 0.105 * kH, D = 0.05 * kH;
    plate(A('pack'), 3, 3, (u, v) => add(add(add(c, mul(side, (u - 0.5) * 2 * Wb)), [0, (v - 0.5) * 2 * Hb, 0]), mul(out, D * 0.5)), D, 'Hips');
    plate(A('parchment'), 2, 2, (u, v) => add(add(add(c, mul(side, Wb + 0.002)), [0, (v - 0.5) * 2 * (Hb - 0.008), 0]), mul(out, D * (0.15 + 0.7 * u))), 0.002, 'Hips');
    for (const su of [-1, 1]) for (const sv of [-1, 1]) {
      const k = add(add(add(c, mul(side, su * (Wb - 0.012))), [0, sv * (Hb - 0.012), 0]), mul(out, D + 0.002));
      plate(A('brass'), 1, 1, (u, v) => add(add(k, mul(side, (u - 0.5) * 0.026)), [0, (v - 0.5) * 0.026, 0]), 0.003, 'Hips');
    }
    tube(A('belt'), [add(c, [0, Hb, 0]), add(c, [0, Hb + 0.05 * kH, -0.01])], 0.006, 4, 'Hips', 0.4);
  }

  pieceV('spectacles', 'Round wire-rimmed spectacles');
  {
    const eyes = (['Left', 'Right'] as const).map((sd) => J(`${sd}Eye` as HumanJoint));
    const lens = eyes.map((e) => add(e, [0, 0.002 * kH, 0.03 * kH] as Vec3));
    const R = 0.017 * kH;
    for (const [i, c] of lens.entries()) {
      const rim: Vec3[] = []; for (let k = 0; k <= 24; k++) { const t = (k / 24) * Math.PI * 2; rim.push(add(c, [Math.cos(t) * R, Math.sin(t) * R, 0])); }
      tube(A('brass'), rim, 0.0014, 4, 'Head');
      const sx = i === 0 ? 1 : -1, outer = add(c, [sx * R, 0.003, 0]);
      tube(A('brass'), [outer, add(outer, [sx * 0.012, 0, -0.02]), [sx * 0.072 * kH, c[1] + 0.004, c[2] - 0.09 * kH]], 0.0013, 4, 'Head');
    }
    const mid = lerp(lens[0], lens[1], 0.5);
    tube(A('brass'), [add(lens[0], [-R, 0.004, 0]), add(mid, [0, 0.008, 0.004]), add(lens[1], [R, 0.004, 0])], 0.0014, 4, 'Head');
  }

  // ==== Warrior kits (Era Clash's cast: a Ming warrior-monk, a European knight, the wakō sea raiders) ================
  // Built from the body's joints and field like the village kits (kH scales every height), so a short monk or a tall
  // chieftain wears the same pieces. Plates are rigid (one bone each); cloth is skinned from the body.
  const ERA_MING = 'Ming China, 16th century';
  const ERA_PLATE = 'Western Europe, c. 1400–1450 (white harness)';
  const ERA_RAIDER = 'East China Sea, 1550s (wakō raiders and their allies)';
  const REF_MONK = ['Shaolin warrior-monks (sengbing) of the Jiajing wakō campaigns, 1553–1555; Ming kasaya and zhiduo robes, Palace Museum Beijing'];
  const REF_PLATE = ['Italian armour c. 1450 (the Met 29.150.3 Avant harness; Churburg S13); surcoats and tabards after the Beauchamp Pageant'];
  const REF_RAIDER = ['Era Clash raider concept sheet (Nov 11 pack: Invader Chieftain, Heavy Sea Raider); Ming accounts of wakō dress (Chouhai tubian, 1562)'];
  const pieceW = (id: string, label: string, era: string, refs: string[]) => { current = id; if (wanted.has(id)) w.pieces.push({ id, label, era, refs }); };
  const spineBone = (y: number): HumanJoint => trunkBone(y / kH);
  /** A shell round a limb from joint a to joint b (t0..t1 along it), `off(v)` off the skin; `arc` limits it to
   *  [from, to] radians round the limb, 0 = toward `front`. Sections are measured on the body and blended. */
  const limbShell = (mb: MeshBuilder, a: Vec3, b: Vec3, t0: number, t1: number, off: (v: number) => number, bone: string, thick: number, front: Vec3 = [0, 0, 1], arc: [number, number] = [-Math.PI, Math.PI], nu = 24, nv = 6) => {
    const axis = norm(sub(b, a));
    const e1 = norm(sub(front, mul(axis, dot(front, axis)))), e2 = cross(axis, e1);
    const K = 6, secs: ((x: number) => number)[] = [];
    for (let k = 0; k <= K; k++) { const raw = limbSection(field, lerp(a, b, t0 + (t1 - t0) * (k / K)), e1, e2, 32, 0.14); secs.push((x: number) => Math.max(raw(x), 0.028 * kH)); }
    const f = (u: number, v: number): Vec3 => {
      const t = t0 + (t1 - t0) * v, c = lerp(a, b, t), ang = arc[0] + (arc[1] - arc[0]) * u;
      const kf = v * K, k0 = Math.min(K - 1, Math.floor(kf)), s = secs[k0](ang) * (1 - (kf - k0)) + secs[k0 + 1](ang) * (kf - k0);
      return add(c, mul(norm(add(mul(e1, Math.cos(ang)), mul(e2, Math.sin(ang)))), s + off(v)));
    };
    if (thick > 0) plate(mb, nu, nv, f, thick, bone, [1, 0.5]); else sheet(mb, nu, nv, f, bone, [1, 0.5]);
    return f;
  };
  const ball = (mb: MeshBuilder, c: Vec3, r: number, bone: string, sides = 6) =>
    tube(mb, [add(c, [0, -r, 0]), add(c, [0, -r * 0.6, 0]), c, add(c, [0, r * 0.6, 0]), add(c, [0, r, 0])], (t) => r * Math.max(0.12, Math.sin(Math.PI * t)), sides, bone);
  /** A dome-headed rivet on a surface point (c) facing out (n). */
  const rivet = (mb: MeshBuilder, c: Vec3, n: Vec3, r: number, bone: string) => tube(mb, [c, add(c, mul(n, r * 0.55)), add(c, mul(n, r * 0.8))], (t) => r * Math.sqrt(Math.max(0.05, 1 - t * t)), 5, bone);
  /** A ring of the trunk at height y, `out` off the skin (θ from a0 to a1). */
  const trunkRing = (y: number, out: (a: number) => number, a0 = 0, a1 = Math.PI * 2, n = 48) => ringAt(y, (a) => trunkR(a, y).r + out(a), (a) => trunkR(a, y).cz, a0, a1, n);
  /** A closed shell round the trunk from y0 up to y1, `out(a, v)` off the skin (rigid on `bone` when it has thickness). */
  const trunkShell = (mb: MeshBuilder, y0: number, y1: number, out: (a: number, v: number) => number, thick: number, nu = 64, nv = 12, bone?: string) => {
    const f = (u: number, v: number): Vec3 => { const a = u * Math.PI * 2, y = y0 + (y1 - y0) * v, t = trunkR(a, y), r = t.r + out(a, v); return [Math.cos(a) * r, y, t.cz + Math.sin(a) * r]; };
    if (thick > 0) plate(mb, nu, nv, f, thick, bone ?? spineBone((y0 + y1) / 2), [2, 0.6]);
    else sheet(mb, nu, nv, f, bone ?? ((u: number, v: number) => spineBone(y0 + (y1 - y0) * v)), [2, 0.6]);
    return f;
  };
  /** Skirt panels from yTop to a hem, one per θ range, flaring by `flare(a, v)`; cloth, each on its own sim. */
  const skirt = (mat: string, name: string, yTop: number, yHem: number, panels: [number, number][], flare: (a: number, v: number) => number, swing = 0.08) => {
    panels.forEach(([a0, a1], i) => {
      const f = (u: number, v: number): Vec3 => {
        const a = a0 + (a1 - a0) * u, y = yTop - (yTop - yHem) * v, t = trunkR(a, Math.max(hipY - 0.05 * kH, y));
        const legs = y < hipY - 0.05 * kH ? 0.03 * kH * smooth01((hipY - y) / (0.3 * kH)) : 0;
        const r = t.r + 0.02 + legs + flare(a, v);
        return [Math.cos(a) * r, y, t.cz + Math.sin(a) * r];
      };
      sheet(Cl(mat), 14, 12, f, 'Hips', [0.6, 0.8]);
      const sim = clothGrid(`${name}${i}`, mat, 8, 8, f, (v) => ({ pin: v < 0.1 ? 1 : 0, maxDist: v < 0.1 ? 0 : swing * v * kH }), { drive: 2.5, damping: 1.3, radius: 0.014 });
      sim.wrapU = false;
      w.clothSims.push(sim);
    });
  };
  const SIDES = (gap: number): [number, number][] => [[gap, Math.PI - gap], [Math.PI + gap, 2 * Math.PI - gap]]; // front, back
  const FOUR = (gap: number): [number, number][] => [[Math.PI / 2 + gap, Math.PI - gap], [gap, Math.PI / 2 - gap], [Math.PI + gap, 1.5 * Math.PI - gap], [1.5 * Math.PI + gap, 2 * Math.PI - gap]];
  /** Bell sleeves over both arms (cloth), radius growing from r0 at the shoulder to r1 at the cuff; returns each cuff ring. */
  const sleeves = (mat: string, r0: number, r1: number, reach = 0.86) => (['Left', 'Right'] as const).map((sd) => {
    const sh = J(`${sd}Arm` as HumanJoint), el = J(`${sd}ForeArm` as HumanJoint), wr = J(`${sd}Hand` as HumanJoint);
    const along = (t: number): Vec3 => (t < 0.5 ? lerp(sh, el, t * 2) : lerp(el, wr, (t - 0.5) * 2 * reach));
    const dir = (t: number): Vec3 => norm(t < 0.5 ? sub(el, sh) : sub(wr, el));
    const sf = (u: number, v: number): Vec3 => {
      const c = along(v), d = dir(v), ref: Vec3 = Math.abs(d[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
      const e1 = norm(cross(d, ref)), e2 = cross(e1, d), a = u * Math.PI * 2;
      const sag = 0.03 * kH * smooth01((v - 0.5) / 0.5) * Math.max(0, -Math.sin(a));
      return add(add(c, mul(norm(add(mul(e1, Math.cos(a)), mul(e2, Math.sin(a)))), (r0 + (r1 - r0) * smooth01(v)) * kH)), [0, -sag, 0]);
    };
    sheet(Cl(mat), 28, 14, sf, (u, v) => (v < 0.5 ? `${sd}Arm` : `${sd}ForeArm`), [0.8, 0.8]);
    const cuff: Vec3[] = []; for (let k = 0; k <= 28; k++) cuff.push(sf(k / 28, 0.995));
    return { sd, cuff };
  });

  // ---- The warrior-monk ------------------------------------------------------------------------------------------
  pieceW('sengyi', 'Sengyi: the monk\'s cross-collared robe (jiaoling), right over left, wide sleeves, split at the sides to the calf', ERA_MING, REF_MONK);
  {
    const yHi = neckY - 0.012 * kH, yHem = kneeY - 0.12 * kH;
    trunkShell(Cl('monkRobe'), waistY, yHi, (a, v) => 0.012 + (v > 0.9 ? (v - 0.9) * 0.12 : 0) + 0.012 * Math.max(0, Math.sin(a)) * (1 - v), 0);
    skirt('monkRobe', 'sengyiSkirt', waistY + 0.01 * kH, yHem, SIDES(0.1), (a, v) => (0.012 + 0.045 * v * v) * kH, 0.1);
    // practice sleeves: wide, turned back at mid-forearm
    for (const { sd, cuff } of sleeves('monkRobe', 0.064, 0.088, 0.55)) tube(Cl('monkTrim'), cuff, 0.012, 4, `${sd}ForeArm`, 0.35);
    // the crossed collar: a broad band from the side of the neck down the front, the right panel over the left to the waist
    for (const sx of [1, -1]) {
      const band: Vec3[] = [];
      for (let k = 0; k <= 20; k++) {
        const t = k / 20, y = yHi + 0.01 * kH - t * (yHi - waistY - 0.02 * kH);
        const a = Math.PI / 2 + sx * (1.15 - 1.55 * smooth01(t * 1.25));
        const tr = trunkR(a, y), lift = 0.024 + (sx < 0 ? 0.004 : 0);
        band.push([Math.cos(a) * (tr.r + lift), y, tr.cz + Math.sin(a) * (tr.r + lift)]);
      }
      tube(Cl('monkTrim'), band, 0.018 * kH, 4, (t) => spineBone(yHi - t * (yHi - waistY)), 0.25);
    }
    tube(Cl('monkTrim'), trunkRing(yHi + 0.012 * kH, (a) => 0.022 + 0.01 * Math.max(0, -Math.sin(a)), Math.PI / 2 + 1.15, Math.PI / 2 + 2 * Math.PI - 1.15, 20), 0.018 * kH, 4, 'Spine2', 0.3);
  }

  pieceW('kasaya', 'Kasaya: the patched mantle worn over the left shoulder, across the chest and back to the right hip', ERA_MING, REF_MONK);
  {
    // a band round the trunk on a tilted ring: highest over the left shoulder (θ = 0), lowest at the right hip (θ = π)
    const half = 0.09 * kH, yMid = (shY + hipY) / 2 - 0.02 * kH, tilt = shY - 0.01 * kH - half - yMid;
    const f = (u: number, v: number): Vec3 => {
      const a = u * Math.PI * 2, yc = yMid + tilt * Math.cos(a), y = yc + (v - 0.5) * 2 * half;
      const tr = trunkR(a, y), r = tr.r + 0.026 + 0.008 * Math.sin(Math.PI * v);
      return [Math.cos(a) * r, y, tr.cz + Math.sin(a) * r];
    };
    sheet(Cl('kasaya'), 64, 6, f, (u) => spineBone(Math.min(yMid + tilt * Math.cos(u * Math.PI * 2), shY)), [3, 0.3]);
    // where it hangs at the right hip: a fall of cloth on its own sim
    const hang = (u: number, v: number): Vec3 => {
      const a = Math.PI + (u - 0.5) * 0.9, tr = trunkR(a, hipY), y = yMid - tilt - half * 0.6 - v * 0.24 * kH;
      const r = tr.r + 0.04 + 0.02 * v;
      return [Math.cos(a) * r, y, tr.cz + Math.sin(a) * r];
    };
    sheet(Cl('kasaya'), 8, 6, hang, 'Hips', [0.6, 0.5]);
    const sim = clothGrid('kasayaFall', 'kasaya', 6, 6, hang, (v) => ({ pin: v < 0.15 ? 1 : 0, maxDist: v < 0.15 ? 0 : 0.08 * v }), { drive: 2.5, damping: 1.3, radius: 0.014 });
    sim.wrapU = false;
    w.clothSims.push(sim);
    // the ring that fastens it at the left breast
    const c = f(0.08, 0.3), n = norm([c[0], 0, c[2] - trunkR(0.5, c[1]).cz]);
    const side = norm(cross([0, 1, 0], n));
    const loop: Vec3[] = []; for (let k = 0; k <= 16; k++) { const t = (k / 16) * Math.PI * 2; loop.push(add(add(c, mul(n, 0.012)), add(mul(side, Math.cos(t) * 0.024 * kH), [0, Math.sin(t) * 0.024 * kH, 0]))); }
    tube(A('brass'), loop, 0.004, 5, 'Spine2');
  }

  pieceW('mala', 'Mala: 108 wooden prayer beads round the neck, hanging to the belly, a silk tassel', ERA_MING, REF_MONK);
  {
    const lowY = waistY + 0.06 * kH, topY = neckY - 0.015 * kH, N = 54;
    const pt = (s: number): Vec3 => {
      // s round the loop: 0 behind the neck, 0.5 the lowest bead in front
      const a = -Math.PI / 2 + s * Math.PI * 2, front = Math.max(0, Math.sin(a));
      const y = topY - (topY - lowY) * Math.pow(Math.max(0, 1 - Math.abs(s - 0.5) * 2), 0.7) * (0.25 + 0.75 * front);
      const tr = trunkR(a, Math.max(y, waistY)), r = tr.r + 0.045 + 0.015 * front;
      return [Math.cos(a) * r, y, tr.cz + Math.sin(a) * r];
    };
    for (let k = 0; k < N; k++) { const p = pt(k / N); ball(A('beads'), p, 0.0125 * kH, spineBone(Math.max(p[1], waistY))); }
    const low = pt(0.5);
    ball(A('beads'), add(low, [0, -0.03 * kH, 0.004]), 0.018 * kH, 'Spine');
    tube(A('silkRed'), [add(low, [0, -0.045 * kH, 0.004]), add(low, [0, -0.11 * kH, 0.008])], (t) => 0.004 + 0.012 * t, 6, 'Spine');
  }

  pieceW('legWraps', 'Leg wraps: cloth bound round the shins from the ankle to under the knee, over the trousers', ERA_MING, REF_MONK);
  pieceW('clothShoes', 'Cloth shoes: black cotton uppers on layered soles', ERA_MING, REF_MONK);

  pieceW('staffBack', 'Gun: the waxwood staff, slung across the back by a cord', ERA_MING, REF_MONK);
  {
    const sc = sec(1.32 * kH), back = sc.cz - sc.radius(-Math.PI / 2) - 0.055;
    const a: Vec3 = [-0.5 * kH, 0.92 * kH, back + 0.01], b: Vec3 = [0.55 * kH, 1.72 * kH, back - 0.05];
    tube(A('staffWood'), [a, b], (t) => 0.016 - 0.003 * t, 10, 'Spine2');
    for (const t of [0.3, 0.62]) {
      const c = lerp(a, b, t), loop: Vec3[] = [];
      for (let k = 0; k <= 10; k++) { const q = (k / 10) * Math.PI * 2; loop.push(add(c, [Math.cos(q) * 0.012, Math.sin(q) * 0.019, Math.sin(q) * 0.012 + 0.002])); }
      tube(A('rope'), loop, 0.004, 4, 'Spine2');
    }
    // the cord over the left shoulder and round under the right arm that carries it
    const sh = J('LeftShoulder'), f0 = sec(1.25 * kH);
    tube(A('rope'), [lerp(a, b, 0.62), [sh[0] + 0.02, sh[1] + 0.06 * kH, sh[2] - 0.06], [sh[0] - 0.02, sh[1] + 0.04 * kH, sh[2] + 0.08], [-0.08 * kH, 1.15 * kH, f0.cz + f0.radius(Math.PI / 2) + 0.05], lerp(a, b, 0.3)], 0.005, 4, 'Spine2', 0.6);
  }

  // ---- The knight's harness ---------------------------------------------------------------------------------------
  pieceW('gorget', 'Gorget: three lames round the neck and over the collarbones', ERA_PLATE, REF_PLATE);
  for (let lame = 0; lame < 3; lame++) {
    const y0 = neckY - (0.07 - lame * 0.03) * kH, y1 = y0 + 0.038 * kH;
    trunkShell(A('steel'), y0, y1, (a, v) => 0.012 + (2 - lame) * 0.012 + 0.012 * (1 - v), 0.0025, 48, 3, lame === 2 ? 'Neck' : 'Spine2');
  }

  pieceW('breastplate', 'Breastplate with a plackart, backplate, and a fauld of three hooped lames', ERA_PLATE, REF_PLATE);
  {
    const yHi = neckY - 0.06 * kH, yMid = (waistY + shY) / 2 - 0.02 * kH;
    // the breast: a medial ridge down the front, flaring at the bottom edge; the plackart lapped over it from the waist
    const ridge = (a: number) => 0.016 * Math.exp(-((a - Math.PI / 2) ** 2) / 0.12);
    trunkShell(A('steel'), yMid - 0.04 * kH, yHi, (a, v) => 0.036 + ridge(a) + 0.01 * (1 - v) * (1 - v), 0.003, 64, 12, 'Spine2');
    trunkShell(A('steel'), waistY - 0.03 * kH, yMid + 0.02 * kH, (a, v) => 0.044 + ridge(a) * 0.8 + 0.012 * (1 - v), 0.003, 64, 6, 'Spine');
    tube(A('steel'), trunkRing(yHi, (a) => 0.036 + ridge(a) + 0.003, 0, Math.PI * 2, 48), 0.005, 5, 'Spine2');
    for (let lame = 0; lame < 3; lame++) {
      const y1 = waistY - (0.02 + lame * 0.045) * kH, y0 = y1 - 0.055 * kH;
      trunkShell(A('steel'), y0, y1, (a, v) => 0.05 + lame * 0.01 + 0.01 * (1 - v) + (lame + 1) * 0.004 * Math.abs(Math.cos(a)), 0.0025, 56, 3, 'Hips');
    }
    // rivets along the plackart's lower edge
    for (let k = 0; k < 7; k++) { const a = Math.PI / 2 + (k - 3) * 0.32, y = waistY - 0.012 * kH, t = trunkR(a, y); rivet(A('steel'), [Math.cos(a) * (t.r + 0.05), y, t.cz + Math.sin(a) * (t.r + 0.05)], [Math.cos(a), 0, Math.sin(a)], 0.006, 'Hips'); }
  }

  pieceW('spaulders', 'Spaulders: five lames each, cupping the shoulder and down the upper arm', ERA_PLATE, REF_PLATE);
  for (const sd of ['Left', 'Right'] as const) {
    const sh = J(`${sd}Arm` as HumanJoint), el = J(`${sd}ForeArm` as HumanJoint), sx = sd === 'Left' ? 1 : -1;
    // the cop over the shoulder, then lames down the arm, each lapping the one below
    limbShell(A('steel'), add(sh, [-sx * 0.05 * kH, 0.03 * kH, 0]), el, 0.0, 0.22, (v) => 0.028 + 0.012 * Math.sin(Math.PI * v), `${sd}Arm`, 0.0028, [0, 1, 0], [-1.9, 1.9], 20, 5);
    for (let lame = 0; lame < 4; lame++) {
      const t0 = 0.12 + lame * 0.085;
      limbShell(A('steel'), sh, el, t0, t0 + 0.11, () => 0.024 + (3 - lame) * 0.004, `${sd}Arm`, 0.0024, [0, 0, 1], [-Math.PI * 0.95, Math.PI * 0.95], 20, 2);
    }
  }

  pieceW('armHarness', 'Arm harness: rerebraces, couters with fan plates, closed vambraces', ERA_PLATE, REF_PLATE);
  for (const sd of ['Left', 'Right'] as const) {
    const sh = J(`${sd}Arm` as HumanJoint), el = J(`${sd}ForeArm` as HumanJoint), wr = J(`${sd}Hand` as HumanJoint);
    limbShell(A('steel'), sh, el, 0.5, 0.86, () => 0.016, `${sd}Arm`, 0.0025, [0, 0, 1], [-Math.PI, Math.PI], 20, 4);
    // the couter: a cup over the point of the elbow (behind)
    const fa = norm(sub(wr, el)), back = norm(sub([0, 0, -1], mul(fa, dot([0, 0, -1], fa))));
    limbShell(A('steel'), lerp(sh, el, 0.85), lerp(el, wr, 0.18), 0, 1, (v) => 0.02 + 0.018 * Math.sin(Math.PI * v), `${sd}ForeArm`, 0.0025, back, [-1.5, 1.5], 14, 5);
    limbShell(A('steel'), el, wr, 0.14, 0.9, (v) => 0.014 + 0.006 * v, `${sd}ForeArm`, 0.0025, [0, 0, 1], [-Math.PI, Math.PI], 20, 5);
  }

  pieceW('gauntlets', 'Hourglass gauntlets: steel over the back of the hand and fingers, flared cuffs', ERA_PLATE, REF_PLATE);
  for (const sd of ['Left', 'Right'] as const) {
    const el = J(`${sd}ForeArm` as HumanJoint), wr = J(`${sd}Hand` as HumanJoint);
    limbShell(A('steel'), el, wr, 0.84, 1.02, (v) => 0.02 + 0.012 * v, `${sd}Hand`, 0.0022, [0, 0, 1], [-Math.PI, Math.PI], 18, 2);
  }

  pieceW('legHarness', 'Leg harness: cuisses, poleyns with side wings, closed greaves', ERA_PLATE, REF_PLATE);
  for (const sd of ['Left', 'Right'] as const) {
    const hip = J(`${sd}UpLeg` as HumanJoint), knee = J(`${sd}Leg` as HumanJoint), ank = J(`${sd}Foot` as HumanJoint), sx = sd === 'Left' ? 1 : -1;
    // the cuisse over the front and outside of the thigh, open behind and inside
    const cArc: [number, number] = sx > 0 ? [-1.2, 1.7] : [-1.7, 1.2];
    limbShell(A('steel'), hip, knee, 0.16, 0.88, (v) => 0.016 + 0.004 * v, `${sd}UpLeg`, 0.003, [0, 0, 1], cArc, 20, 6);
    // the poleyn's cup over the knee, and its wing on the outside
    limbShell(A('steel'), lerp(hip, knee, 0.86), lerp(knee, ank, 0.14), 0, 1, (v) => 0.022 + 0.02 * Math.sin(Math.PI * v), `${sd}Leg`, 0.003, [0, 0, 1], [-1.3, 1.3], 16, 6);
    plate(A('steel'), 4, 4, (u, v) => { const c = lerp(knee, hip, 0.02); return [c[0] + sx * (0.065 * kH + 0.012 * Math.sin(Math.PI * v)), c[1] + (v - 0.5) * 0.11 * kH, c[2] + (u - 0.55) * 0.09 * kH]; }, 0.0025, `${sd}Leg`);
    limbShell(A('steel'), knee, ank, 0.12, 0.95, (v) => 0.012 + 0.008 * Math.sin(Math.PI * v * 0.8), `${sd}Leg`, 0.003, [0, 0, 1], [-Math.PI, Math.PI], 22, 7);
  }

  pieceW('sabatons', 'Sabatons: laminated steel over the feet (cut from the body)', ERA_PLATE, REF_PLATE);

  pieceW('tabard', 'Tabard: the arms of the house front and back, over the breastplate, its skirts to mid-thigh', ERA_PLATE, REF_PLATE);
  {
    const yHi = shY - 0.015 * kH, yHem = (hipY + kneeY) / 2 - 0.02 * kH;
    // a body standing off the plate, and a skirt split at the sides
    // it stands clear of the plate under it: the breast's ridge above, the fauld's flaring lames at the waist
    trunkShell(Cl('tabard'), waistY - 0.04 * kH, yHi, (a, v) => 0.06 + 0.019 * Math.exp(-((a - Math.PI / 2) ** 2) / 0.12) + 0.022 * (1 - v) * (1 - v), 0);
    skirt('tabard', 'tabardSkirt', waistY - 0.04 * kH, yHem, SIDES(0.22), (a, v) => (0.068 + 0.05 * v * v) * kH, 0.1);
    tube(Cl('trim'), trunkRing(waistY - 0.035 * kH, () => 0.084, 0, Math.PI * 2, 56), 0.011 * kH, 4, 'Hips', 0.45);
  }

  // ---- Raiders: brigandine, mail, fur, the round shield ---------------------------------------------------------
  pieceW('brigandine', 'Brigandine: leather over riveted iron plates, from the hips to the collar', ERA_RAIDER, REF_RAIDER);
  {
    const y0 = hipY - 0.03 * kH, y1 = neckY - 0.045 * kH;
    trunkShell(Cl('brigandine'), y0, y1, (a, v) => 0.03 + 0.006 * Math.sin(Math.PI * v) + (v > 0.92 ? (v - 0.92) * 0.15 : 0), 0, 64, 14);
    // rivets: staggered rows round the body, none under the arms
    for (let row = 0; row < 11; row++) {
      const y = y0 + 0.035 * kH + row * ((y1 - y0 - 0.06 * kH) / 10);
      const n = 28;
      for (let k = 0; k < n; k++) {
        const a = ((k + (row % 2) * 0.5) / n) * Math.PI * 2;
        if (y > shY - 0.12 * kH && Math.abs(Math.cos(a)) > 0.8) continue;
        const t = trunkR(a, y), rr = t.r + 0.034 + 0.006 * Math.sin(Math.PI * ((y - y0) / (y1 - y0)));
        rivet(A('iron'), [Math.cos(a) * rr, y, t.cz + Math.sin(a) * rr], [Math.cos(a), 0, Math.sin(a)], 0.0055, spineBone(y));
      }
    }
    tube(Cl('brigandine'), trunkRing(y1, () => 0.04, 0, Math.PI * 2, 48), 0.012 * kH, 6, 'Spine2', 0.7);
  }

  pieceW('mailShirt', 'Mail shirt: sleeves to the elbow (cut from the body) and a mail skirt to mid-thigh', ERA_RAIDER, REF_RAIDER);
  {
    const yHem = (hipY + kneeY) / 2 + 0.02 * kH;
    trunkShell(Cl('mail'), yHem, hipY + 0.02 * kH, (a, v) => 0.026 + 0.035 * (1 - v) + 0.01 * Math.abs(Math.cos(a)), 0, 64, 6, 'Hips');
  }

  pieceW('furMantle', 'Fur mantle: a heavy pelt round the shoulders and down the upper back', ERA_RAIDER, REF_RAIDER);
  {
    const yTop = neckY + 0.005 * kH;
    const f = (u: number, v: number): Vec3 => {
      const a = Math.PI / 2 + 0.75 + u * (2 * Math.PI - 1.5), back = Math.max(0, -Math.sin(a)), side = Math.abs(Math.cos(a));
      const y = yTop - (0.13 * kH + 0.08 * kH * side + 0.2 * kH * back) * v;
      const t = trunkR(a, Math.max(y, shY - 0.1 * kH));
      const overArm = side ** 1.2 * Math.max(0, (shY + 0.03 * kH - y) * 0.9 + 0.04 * kH);
      const r = t.r + 0.06 * kH + overArm + 0.02 * v;
      return [Math.cos(a) * r, y, t.cz + Math.sin(a) * r];
    };
    sheet(Cl('fur'), 48, 10, f, 'Spine2', [2, 0.5]);
    // the pelt's thick edge round the neck, and its ragged lower edge
    const roll: Vec3[] = []; for (let k = 0; k <= 40; k++) roll.push(add(f(k / 40, 0), [0, 0.01 * kH, 0]));
    tube(Cl('fur'), roll, (t) => (0.035 + 0.025 * Math.sin(Math.PI * t)) * kH, 10, 'Spine2', 0.8);
    const hem: Vec3[] = []; for (let k = 0; k <= 48; k++) hem.push(add(f(k / 48, 1), [0, -0.006 * Math.sin(k * 1.7), 0]));
    tube(Cl('fur'), hem, 0.018 * kH, 6, 'Spine2', 0.6);
  }

  pieceW('quiltedSkirt', 'Quilted skirts: padded panels from under the brigandine to the knee, split front and sides', ERA_RAIDER, REF_RAIDER);
  skirt('quilt', 'quiltSkirt', hipY - 0.01 * kH, kneeY - 0.02 * kH, FOUR(0.06), (a, v) => (0.03 + 0.03 * v) * kH, 0.07);

  pieceW('roundShield', 'Round shield: planks faced with hide, an iron boss and rim, slung on the back', ERA_RAIDER, REF_RAIDER);
  {
    const sc = sec(1.28 * kH), back = sc.cz - sc.radius(-Math.PI / 2) - 0.07, R = 0.4 * kH, c: Vec3 = [0, 1.22 * kH, back];
    // dished a little: the centre stands proud
    plate(A('shieldWood'), 24, 6, (u, v) => { const t = u * Math.PI * 2, r = R * v; return [c[0] + Math.cos(t) * r, c[1] + Math.sin(t) * r, c[2] - 0.025 * (1 - v * v)]; }, 0.012, 'Spine2', [1, 1]);
    const rim: Vec3[] = []; for (let k = 0; k <= 48; k++) { const t = (k / 48) * Math.PI * 2; rim.push([c[0] + Math.cos(t) * R, c[1] + Math.sin(t) * R, c[2] - 0.004]); }
    tube(A('iron'), rim, 0.008, 5, 'Spine2', 0.6);
    tube(A('iron'), [add(c, [0, 0, -0.025]), add(c, [0, 0, -0.06]), add(c, [0, 0, -0.08])], (t) => 0.085 * kH * Math.sqrt(Math.max(0.04, 1 - t * t)), 12, 'Spine2');
    for (let k = 0; k < 8; k++) { const t = (k / 8) * Math.PI * 2; rivet(A('iron'), [c[0] + Math.cos(t) * R * 0.92, c[1] + Math.sin(t) * R * 0.92, c[2] - 0.016], [0, 0, -1], 0.006, 'Spine2'); }
    // the guige strap over the right shoulder
    const sh = J('RightShoulder'), s1 = sec(1.0 * kH);
    tube(A('belt'), [add(c, [-0.18 * kH, 0.3 * kH, 0.03]), [sh[0] - 0.02, sh[1] + 0.06 * kH, sh[2] - 0.05], [sh[0] + 0.02, sh[1] + 0.04 * kH, sh[2] + 0.08], [0.12 * kH, 1.0 * kH, s1.cz + s1.radius(Math.PI / 2) + 0.05]], 0.011, 4, 'Spine2', 0.3);
  }

  pieceW('headcloth', 'Headcloth: a cotton cloth bound round the brow, knotted behind', ERA_RAIDER, REF_RAIDER);
  {
    const head = J('Head'), brow = anatomy.face[9];
    const c: Vec3 = [0, brow[1] + 0.035 * kH, head[2] - 0.005];
    const rx = 0.088 * kH, rz = 0.105 * kH;
    const band = (lift: number, dy: number): Vec3[] => { const out: Vec3[] = []; for (let k = 0; k <= 40; k++) { const t = (k / 40) * Math.PI * 2; out.push([c[0] + Math.sin(t) * (rx + lift), c[1] + (dy + 0.012 * Math.cos(t)) * kH, c[2] + Math.cos(t) * (rz + lift)]); } return out; };
    for (const [dy, lift] of [[-0.012, 0.004], [0.006, 0.006], [0.022, 0.003]] as [number, number][]) tube(A('headcloth'), band(lift, dy), 0.011 * kH, 6, 'Head', 0.7);
    const knot: Vec3 = [0, c[1], c[2] - rz - 0.012];
    ball(A('headcloth'), knot, 0.02 * kH, 'Head');
    for (const sx of [1, -1]) tube(A('headcloth'), [knot, add(knot, [sx * 0.03 * kH, -0.05 * kH, -0.02]), add(knot, [sx * 0.045 * kH, -0.1 * kH, -0.015])], (t) => (0.016 - 0.006 * t) * kH, 5, 'Head', 0.35);
  }

  pieceW('axe', 'Bearded axe: an iron head on an ash haft, in the right hand', ERA_RAIDER, REF_RAIDER);
  pieceW('longsword', 'Longsword: a hand-and-a-half blade with a straight cross and a wheel pommel, in the right hand', ERA_PLATE, REF_PLATE);

  // ---- Hair: the chonmage topknot (a piece now, so a character without it has none) ----------------------------------
  current = 'chonmage';
  if (on()) {
    const head = J('Head');
    void head;
    const hb = w.hair;
    // topknot: gathered at the crown, folded forward over the top as in the art
    const base: Vec3 = [0, 1.738, -0.045];
    const pts: Vec3[] = [base, add(base, [0, 0.022, 0.004]), add(base, [0, 0.04, 0.015]), add(base, [0, 0.05, 0.035]), add(base, [0, 0.046, 0.056])];
    tube(hb, pts, (t) => 0.012 * (1 - t * 0.35), 10, 'Head');
    tube(hb, [add(base, [0, 0.012, 0]), add(base, [0, 0.02, 0.002])], 0.0135, 10, 'Head');
  }
  current = '';
  // what pieces not worn added to the rig goes (hands keep their grip sockets: any character can be handed a weapon)
  const keep = (it: object) => { const o = owner.get(it) ?? ''; return o === '' || wanted.has(o) || /^socket_hand/.test((it as { name?: string }).name ?? ''); };
  for (const arr of [w.bones, w.springs, w.clothSims, w.sockets] as object[][]) { const k = arr.filter(keep); arr.length = 0; Array.prototype.push.apply(arr, k); }
  return w;
}

/** Quaternion [x, y, z, w] from an orthonormal basis (columns x, y, z). */
export function quatFromBasis(x: Vec3, y: Vec3, z: Vec3): [number, number, number, number] {
  const m00 = x[0], m01 = y[0], m02 = z[0], m10 = x[1], m11 = y[1], m12 = z[1], m20 = x[2], m21 = y[2], m22 = z[2];
  const tr = m00 + m11 + m22;
  let qx, qy, qz, qw;
  if (tr > 0) { const s = Math.sqrt(tr + 1) * 2; qw = 0.25 * s; qx = (m21 - m12) / s; qy = (m02 - m20) / s; qz = (m10 - m01) / s; }
  else if (m00 > m11 && m00 > m22) { const s = Math.sqrt(1 + m00 - m11 - m22) * 2; qw = (m21 - m12) / s; qx = 0.25 * s; qy = (m01 + m10) / s; qz = (m02 + m20) / s; }
  else if (m11 > m22) { const s = Math.sqrt(1 + m11 - m00 - m22) * 2; qw = (m02 - m20) / s; qx = (m01 + m10) / s; qy = 0.25 * s; qz = (m12 + m21) / s; }
  else { const s = Math.sqrt(1 + m22 - m00 - m11) * 2; qw = (m10 - m01) / s; qx = (m02 + m20) / s; qy = (m12 + m21) / s; qz = 0.25 * s; }
  return [qx, qy, qz, qw];
}
