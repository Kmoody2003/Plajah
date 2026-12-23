// The castle on its hill: a borogata keep of the 1590s after Matsumoto (begun 1590), its bailey on a dry-stone rim
// that follows the hilltop in straight runs and corners, a masugata gate (outer gate, walled court, great gate at a
// right angle), corner turrets standing on the wall's own corners, and the lord's hall in the yard.
// Evidence and measures: docs/era-clash-3d-castle-architecture.md. Every upper part stands on the one below it.
//
// Castle-local metres: the keep's centre is the origin, +z faces the town, y = 0 is the yard (world CASTLE_HILL.top).
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { collide } from './core/collision';
import { bakeArchitectureLight } from './core/architectureLight';
import { at, bx, dobei, gablet, irimoya, ishigaki, ishiOtoshi, kirizuma, koraimon, moved, rect, skirtRoof, walls, yagura, yaguramon, type Sink, type Surf } from './sengokuKit';

export const CASTLE_HILL = { x: 62, z: 400, top: 46, r: 62 };
/** The keep faces the town. */
export const KEEP_FACE = Math.PI + 0.25;
/** The hilltop's edge (local x, z): the top of the stone rim. */
export const RIM: [number, number][] = [[38, 40], [16, 40], [16, 46], [-38, 46], [-38, -14], [-34, -14], [-34, -38], [38, -38]];
/** The stone rim: how far below the yard it goes, and how far its foot stands out. */
export const RIM_DROP = 12, RIM_SPREAD = 4.4;
/** The keep's door (local), and where the outer gate stands on the front wall. */
export const KEEP_DOOR = { x: 0, z: 24.6 }, GATE = { x: -5.4, z: 45.4, w: 4.4 };

const COS = Math.cos(KEEP_FACE), SIN = Math.sin(KEEP_FACE);
export const toWorld = (lx: number, lz: number) => ({ x: CASTLE_HILL.x + lx * COS + lz * SIN, z: CASTLE_HILL.z - lx * SIN + lz * COS });
export const toLocal = (x: number, z: number): [number, number] => { const dx = x - CASTLE_HILL.x, dz = z - CASTLE_HILL.z; return [dx * COS - dz * SIN, dx * SIN + dz * COS]; };
/** Signed distance (m) from the hilltop's edge: negative inside. */
export function rimDistance(x: number, z: number) {
  const [px, pz] = toLocal(x, z); let d = Infinity, inside = false;
  for (let i = 0, j = RIM.length - 1; i < RIM.length; j = i++) {
    const [ax, az] = RIM[i], [bx0, bz] = RIM[j], ex = bx0 - ax, ez = bz - az, wx = px - ax, wz = pz - az;
    const t = Math.min(1, Math.max(0, (wx * ex + wz * ez) / (ex * ex + ez * ez))); d = Math.min(d, (wx - ex * t) ** 2 + (wz - ez * t) ** 2);
    if ((az > pz) !== (bz > pz) && px < (bx0 - ax) * (pz - az) / (bz - az) + ax) inside = !inside;
  }
  return inside ? -Math.sqrt(d) : Math.sqrt(d);
}

/** Collects parts by surface, then makes one mesh a surface (solid, plain, and close-up relief with its own reach). */
export class Batch {
  private parts = { solid: new Map<Surf, THREE.BufferGeometry[]>(), plain: new Map<Surf, THREE.BufferGeometry[]>(), near: new Map<Surf, THREE.BufferGeometry[]>() };
  /** `foot(y, surf)`: how much a point at height y belongs to the splashed foot of its wall (1 … 0). */
  constructor(private foot: (y: number, surf: Surf, x: number, z: number) => number) {}
  readonly sink: Sink = (g, surf, o) => {
    const c = g.index ? g.toNonIndexed() : g;
    for (const k of Object.keys(c.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') c.deleteAttribute(k);
    c.clearGroups();
    const p = c.attributes.position, gr = new Float32Array(p.count);
    for (let i = 0; i < p.count; i++) gr[i] = Math.min(1, Math.max(0, this.foot(p.getY(i), surf, p.getX(i), p.getZ(i))));
    c.setAttribute('grime', new THREE.BufferAttribute(gr, 1));
    const map = this.parts[o?.near ? 'near' : o?.solid ? 'solid' : 'plain']; (map.get(surf) ?? map.set(surf, []).get(surf)!).push(c);
  };
  build(out: THREE.Group, mats: Record<Surf, THREE.Material>, o: { nearReach?: number; near?: boolean } = {}) {
    const detail = new THREE.Group();
    for (const [kind, map] of Object.entries(this.parts)) for (const [surf, list] of map) {
      if (kind === 'near' && o.near === false) continue;
      const g = mergeGeometries(list, false); if (!g) throw new Error(`castle: ${surf} parts do not merge`);
      const m = new THREE.Mesh(g, mats[surf]); m.name = `${kind}:${surf}`; m.receiveShadow = true; m.castShadow = kind !== 'near' && surf !== 'dark';
      out.add(kind === 'solid' ? collide(m) : m); if (kind === 'near') detail.add(m);
    }
    bakeArchitectureLight(detail.children.length ? [out, detail] : [out], Object.values(mats));
    if (detail.children.length) {   // drawn only within reach
      const lod = new THREE.LOD(); lod.name = 'relief';
      const b = new THREE.Box3().setFromObject(detail), c = b.getCenter(new THREE.Vector3()); lod.position.copy(c); detail.position.copy(c).negate();
      lod.addLevel(detail, 0); lod.addLevel(new THREE.Object3D(), (o.nearReach ?? 30) + b.getSize(new THREE.Vector3()).length() / 2, 0.05); out.add(lod);
    }
    return out;
  }
}

/** The keep: its base, five roofs over six floors, and the forebuilding with the door. */
export function keep(S: Sink) {
  const H = 13;
  ishigaki(S, rect(25.5, 21.8), H, -1.2, 5);
  // 1: over the lip on every side, stone-drops at the corners and mid-wall
  walls(S, 25.5, 21.8, H - 0.1, 17.4, { sama: true, shutters: true, solid: true, board: 0.55 });
  for (const s of [0, 1, 2, 3]) {
    const F = moved(S, at(0, 0, 0, s * Math.PI / 2)), L = (s % 2 ? 21.8 : 25.5) / 2, D = (s % 2 ? 25.5 : 21.8) / 2;
    for (const x of [-L + 1.25, L - 1.25]) ishiOtoshi(F, x, H, D, 2.1, 1.9);
  }
  let y = skirtRoof(S, 25.5, 21.8, 17.4, 1.55, 0.9);
  // 2: under the great hip-and-gable, whose gables show either side
  walls(S, 23.7, 20, y - 0.4, 22.4, { sama: true, shutters: true, board: 0.5 });
  irimoya(S, 23.7, 20, 22.4, 1.6, 4.6, { inset: 0.7 });
  // 3, 4, 5: the tower, rising through that roof
  walls(S, 18.2, 15.5, 22.6, 28.4, { sama: true, board: 0.68, shutters: true, windows: [3, 0, 3, 0] });   // (its sides look onto the great gables)
  y = skirtRoof(S, 18.2, 15.5, 28.4, 1.5, 2.3);
  for (const s of [0, 2]) gablet(moved(S, at(0, 0, 0, s * Math.PI / 2)), 0, 28.32, 8.55, 3.1, 2.3, 3.3, 'chidori');
  walls(S, 13.6, 10.9, y - 0.5, 33.4, { sama: true, board: 0.5 });
  y = skirtRoof(S, 13.6, 10.9, 33.4, 1.4, 1.8);
  for (const s of [0, 2]) gablet(moved(S, at(0, 0, 0, s * Math.PI / 2)), 0, 33.3, 6.3, 2.5, 1.15, 2.8, 'kara');
  walls(S, 10, 7.3, y - 0.5, 38.6, { board: 0.46, windows: [3, 2, 3, 2], win: [1.35, 1.15] });
  irimoya(S, 10, 7.3, 38.6, 1.6, 3.7, { shachi: 1, inset: 1.1 });
  // the forebuilding: a storey bearing on stone either side of the way in, its iron-bound leaves ajar on the dark
  const T = moved(S, at(KEEP_DOOR.x, 0, 19.3));
  yaguramon(T, 3, { H: 4.2, sw: 3.3, sd: 10.6, foot: 1.2, open: 0.95, storey: 2.7 });
  T(bx(3.9, 4.2, 0.1, 0, 2.1, 1.2), 'dark', { solid: true });
}

/** The bailey: the stone rim, walls, gates, turrets, and the buildings in the yard. */
export function bailey(S: Sink) {
  ishigaki(S, RIM, 0, -RIM_DROP, RIM_SPREAD, { cap: 3.2 });
  // turrets on the wall's corners
  yagura(moved(S, at(-33.45, 0, 42.35)), 9.1, 7.3, 2);
  yagura(moved(S, at(33.45, 0, 36.35)), 9.1, 7.3, 2);
  yagura(moved(S, at(33.45, 0, -34.35, Math.PI)), 9.1, 7.3, 2);
  yagura(moved(S, at(-29.45, 0, -33.45, Math.PI)), 9.1, 9.1, 3);
  // the long gallery (tamon-yagura) along the back, turret to turret
  { const a = -24.95, b = 28.95, T = moved(S, at((a + b) / 2, 0, -35.7, Math.PI)); walls(T, b - a, 4.5, -0.2, 2.9, { sama: true, board: 0.52, solid: true, win: [0.95, 0.75] }); kirizuma(T, b - a, 4.5, 2.9, 1.0, 1.7, { verge: 0.1, soffit: 'plaster' }); }
  // the plastered walls between (the outside is to the left of each run)
  const gl = GATE.x - GATE.w / 2 - 0.5, gr = GATE.x + GATE.w / 2 + 0.5;
  const runs: [number, number, number, number][] = [
    [-28.9, 45.5, -16.75, 45.5], [-11.85, 45.5, gl, 45.5], [gr, 45.5, 15.66, 45.5], [15.5, 45.34, 15.5, 39.66], [15.66, 39.5, 28.9, 39.5],
    [37.5, 32.7, 37.5, -30.7], [-33.5, -28.9, -33.5, -13.66], [-33.66, -13.5, -37.34, -13.5], [-37.5, -13.66, -37.5, 38.7],
  ];
  for (const [ax, az, bx0, bz] of runs) dobei(S, [ax, az], [bx0, bz], 0, 1);
  // the gate: an outer gate on the front, a walled court, and the great gate on its left, a right-angled turn under fire
  koraimon(moved(S, at(GATE.x, 0, GATE.z)), GATE.w, { h: 3.6 });
  dobei(S, [2, 45.2], [2, 33.66], 0, 1, { h: 2.5 }); dobei(S, [2.16, 33.5], [-11.9, 33.5], 0, 1, { h: 2.5 });
  yaguramon(moved(S, at(-14.3, 0, 39.6, Math.PI / 2)), 4.2, { H: 4.4, sw: 3.35, sd: 4.6, open: 1.5 });
  // the lord's hall (goten): on stones, boarded to the sill, posts showing, a veranda along the yard
  {
    const T = moved(S, at(28.6, 0, 1, -Math.PI / 2)), W = 24, D = 10.5, f = 0.75;
    T(bx(W + 0.6, 0.35, D + 0.6, 0, 0.1, 0), 'stone', { solid: true });
    T(bx(W, f, D, 0, f / 2, 0), 'dark');
    walls(T, W, D, f, f + 3.1, { board: 0.34, frame: true, solid: true, win: [1.5, 1.35], windows: [6, 2, 5, 2] });
    T(bx(W, 0.1, 1.5, 0, f - 0.05, D / 2 + 0.8), 'wood', { solid: true }); T(bx(W, 0.2, 0.12, 0, f - 0.16, D / 2 + 1.5), 'timber');
    for (let i = 0; i <= 8; i++) { const x = (i / 8 - 0.5) * (W - 0.2); T(bx(0.16, f + 2.75, 0.16, x, (f + 2.75) / 2, D / 2 + 1.45), 'timber', { solid: true }); T(bx(0.36, 0.16, 0.36, x, 0.06, D / 2 + 1.45), 'stone'); }
    T(bx(W + 0.4, 0.2, 0.16, 0, f + 2.78, D / 2 + 1.45), 'timber');
    T(bx(1.8, 0.36, 0.6, 0, 0.18, D / 2 + 1.95), 'stone', { solid: true });
    irimoya(T, W, D, f + 3.1, 2.0, 3.5, { soffit: 'timber', inset: 1.6 });
  }
  // the storehouse (kura): thick plaster to the ground, one door
  {
    const T = moved(S, at(-26, 0, -14, Math.PI / 2)), W = 7.3, D = 5.5;
    T(bx(W + 0.4, 0.5, D + 0.4, 0, 0.15, 0), 'stone', { solid: true });
    walls(T, W, D, 0.38, 4.3, { board: 0.36, solid: true, windows: [0, 1, 2, 1], win: [0.7, 0.7] }); kirizuma(T, W, D, 4.3, 0.8, 1.9, { verge: 0.5, soffit: 'plaster' });
    T(bx(2.1, 2.5, 0.14, 0, 1.62, D / 2 + 0.1), 'plaster'); T(bx(1.5, 2.1, 0.08, 0, 1.5, D / 2 + 0.2), 'timber'); T(bx(1.7, 0.36, 0.7, 0, 0.18, D / 2 + 0.55), 'stone', { solid: true });
  }
  // the well under its roof
  {
    const T = moved(S, at(20, 0, 27));
    for (const s of [-1, 1]) { T(bx(1.5, 0.8, 0.16, 0, 0.4, s * 0.67), 'stone', { solid: true }); T(bx(0.16, 0.8, 1.5, s * 0.67, 0.4, 0), 'stone', { solid: true }); }
    T(bx(1.2, 0.02, 1.2, 0, 0.45, 0), 'dark');
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) { T(bx(0.16, 2.6, 0.16, sx * 1.25, 1.3, sz * 1.05), 'timber', { solid: true }); T(bx(0.36, 0.14, 0.36, sx * 1.25, 0.06, sz * 1.05), 'stone'); }
    for (const s of [-1, 1]) T(bx(2.7, 0.16, 0.16, 0, 2.55, s * 1.05), 'timber'); T(bx(2.4, 0.16, 0.16, 0, 2.95, 0), 'timber');
    kirizuma(T, 2.5, 2.1, 2.6, 0.5, 0.95, { verge: 0.35, gable: null, rafters: false });
  }
}

/** World-axis boxes over the bailey: nothing grows or lies in the yard. */
export function yardFootprints(): THREE.Box3[] {
  const w = RIM.map(([x, z]) => toWorld(x, z)), z0 = Math.min(...w.map((p) => p.z)), z1 = Math.max(...w.map((p) => p.z)), out: THREE.Box3[] = [], N = 12;
  for (let i = 0; i < N; i++) {
    const a = z0 + (z1 - z0) * i / N, b = z0 + (z1 - z0) * (i + 1) / N, xs: number[] = [];
    for (let x = CASTLE_HILL.x - 70; x < CASTLE_HILL.x + 70; x += 1) if (rimDistance(x, (a + b) / 2) < 0.5) xs.push(x);
    if (xs.length) out.push(new THREE.Box3(new THREE.Vector3(xs[0], -50, a), new THREE.Vector3(xs[xs.length - 1], 300, b)));
  }
  return out;
}

/** Boxes over the buildings alone (no loose stones under them). */
export function buildingFootprints(): THREE.Box3[] {
  return ([[0, 0, 18, 16], [0, 20, 5, 5], [28.6, 1, 7.4, 12.6], [-26, -14, 3.2, 4], [-14.3, 39.6, 2.8, 6]] as const).flatMap(([x, z, hx, hz]) => {
    const out: THREE.Box3[] = [], nx = Math.ceil(hx / 4), nz = Math.ceil(hz / 4);   // small tiles follow the castle's turn
    for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) { const p = toWorld(x + ((i + 0.5) / nx * 2 - 1) * hx, z + ((j + 0.5) / nz * 2 - 1) * hz), a = hx / nx, b = hz / nz; out.push(new THREE.Box3(new THREE.Vector3(p.x - a, -50, p.z - b), new THREE.Vector3(p.x + a, 300, p.z + b))); }
    return out;
  });
}
/** Pines and a cherry in the yard (local x, z). */
const YARD_TREES: [number, number, number, boolean][] = [[-29, 14, 8, false], [-30, 27, 7, false], [30, 20, 7.5, false], [24, -27, 8.5, false], [-20, 31, 6, true]];

export interface CastleBuild { /** The keep alone (flowTwins.ts copies it by name). */ keep: THREE.Group; bailey: THREE.Group; yard: THREE.Box3[]; buildings: THREE.Box3[]; trees: { x: number; z: number; h: number; blossom: boolean }[] }
export function buildCastle(mats: Record<Surf, THREE.Material>, o: { near?: boolean } = {}): CastleBuild {
  // the foot of things: the yard for the walls, the hill's skirt for the rim, the lip of the base for the keep's stone
  const footY = (y: number, surf: Surf, x: number, z: number) => {
    if (y < -0.3) return (surf === 'stone' || surf === 'quoin') ? 1 - (y + RIM_DROP - 1) / 5 : 0;
    const g = 1 - y / (surf === 'stone' || surf === 'quoin' ? 2.6 : 1.3); void x; void z; return y < 0.06 && surf === 'stone' ? 0.25 : g;
  };
  const make = (name: string, fn: (S: Sink) => void) => {
    const b = new Batch(footY); fn(b.sink); const g = new THREE.Group(); g.name = name;
    b.build(g, mats, o); g.position.set(CASTLE_HILL.x, CASTLE_HILL.top, CASTLE_HILL.z); g.rotation.y = KEEP_FACE; return g;
  };
  return { keep: make('castle', keep), bailey: make('castleBailey', bailey), yard: yardFootprints(), buildings: buildingFootprints(),
    trees: YARD_TREES.map(([x, z, h, blossom]) => ({ ...toWorld(x, z), h, blossom })) };
}
