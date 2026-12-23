// The land of Palmares: Zumbi's hills in the Serra da Barriga. One heightfield, laid out for the story.
//   South (low z): the hunting overlook and its deer meadow. The hunting trail he cut runs down through the palm forest,
//   crosses the river at a ford (a falls upstream), climbs between the fields and reaches the village's one gate.
//   The village stands on a plateau whose north side is cliff; the ridge watch post stands on a spur beside it.
// Everything here is baked once into grids, so plants, people and water all read the same ground the mesh draws.
import * as THREE from 'three/webgpu';
import { texture, positionWorld, normalWorld, vec2, vec3, vec4, mix, smoothstep, attribute, abs, float, normalMap, max, uniform } from 'three/tsl';
import { pbr } from '../core/materials';
import { tileTerrain } from '../ground';
import { collide } from '../core/collision';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;
const ss = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

export const MAP = { x0: -240, x1: 240, z0: 0, z1: 640, step: 1.25 };
const NX = (MAP.x1 - MAP.x0) / MAP.step, NZ = (MAP.z1 - MAP.z0) / MAP.step;

/** The places of the opening, in walking order. `yaw`: which way to face on arrival (0 looks north, toward the village). */
export interface Place { id: string; name: string; note: string; x: number; z: number; r: number; yaw: number }
export const PLACES: Place[] = [
  { id: 'overlook', name: 'The Hunting Overlook', note: 'Where he follows the deer before dawn', x: -30, z: 50, r: 17, yaw: 0.07 },
  { id: 'meadow', name: 'The Deer Meadow', note: 'Tall grass, and wind toward the hunter', x: -24, z: 98, r: 24, yaw: 0.2 },
  { id: 'trail', name: 'The Trail He Cut', note: 'His own path through the palms', x: 38, z: 160, r: 26, yaw: -0.7 },
  { id: 'ford', name: 'The River Ford', note: 'The water is shallow only here', x: -6, z: 239, r: 17, yaw: 0 },
  { id: 'falls', name: 'The Falls', note: 'Upstream of the ford', x: -58, z: 235, r: 17, yaw: -1.1 },
  { id: 'fields', name: 'The Fields', note: 'Maize, manioc and bananas', x: 27, z: 300, r: 30, yaw: -0.5 },
  { id: 'gate', name: 'The Gate', note: 'The only way in', x: 0, z: 392, r: 13, yaw: 0 },
  { id: 'yard', name: 'The Yard', note: 'The heart of the village', x: 5, z: 427.5, r: 17, yaw: -0.3 },
  { id: 'home', name: "Zumbi's House", note: 'Inês and Kieza are asleep inside', x: 20.5, z: 441.5, r: 8, yaw: 0.72 },
  { id: 'cliff', name: 'The Edge of the World', note: 'No wall is needed on this side', x: -6, z: 492, r: 15, yaw: 0 },
  { id: 'watch', name: 'The Ridge Watch', note: 'The post he left empty', x: 97, z: 380, r: 13, yaw: 2.7 },
];
export const VILLAGE = { x: 0, z: 446, rx: 57, rz: 46, y: 34 };
export const GATE = { x: 0, z: 401.2, w: 4.4 };
export const WATCH = { x: 100, z: 381 };
export const FALLS_X = -80;

// ── paths ────────────────────────────────────────────────────────────────────────────────────────────
type P2 = [number, number];
interface Sample { x: number; z: number; s: number }
function curve(pts: P2[], step = 1.5): Sample[] {
  const c = new THREE.CatmullRomCurve3(pts.map(([x, z]) => new THREE.Vector3(x, 0, z)), false, 'centripetal');
  const n = Math.max(2, Math.round(c.getLength() / step)), out: Sample[] = []; let s = 0;
  c.getSpacedPoints(n).forEach((p, i, a) => { if (i) s += p.distanceTo(a[i - 1]); out.push({ x: p.x, z: p.z, s }); });
  return out;
}
/** The hunting trail: overlook → meadow → forest → ford → fields → gate → yard. He runs it home. */
export const TRAIL = curve([[-30, 48], [-24, 74], [-14, 100], [12, 122], [36, 142], [42, 168], [22, 194], [-6, 214], [-10, 236], [-6, 262], [6, 282], [32, 300], [42, 326], [30, 354], [6, 374], [0, 392], [0, 412], [0, 432]]);
export const WATCH_PATH = curve([[2, 390], [18, 384], [44, 388], [70, 390], [90, 383], [98, 380]]);
export const CLIFF_PATH = curve([[0, 432], [-10, 452], [-12, 474], [-6, 494]]);
export const FALLS_PATH = curve([[-10, 234], [-26, 236], [-44, 233], [-60, 236]]);
export const HOME_PATH = curve([[2, 432], [12, 440], [24, 446.5]]);
const RIVER = curve([[-262, 206], [-190, 214], [-130, 236], [-92, 247], [-70, 251], [-40, 250], [-6, 249], [44, 262], [100, 254], [160, 268], [262, 258]], 2);
/** Water level along the river: a quiet reach above the falls, the drop, then the ford and away east. */
export const riverLevel = (x: number) => (x < FALLS_X ? 19.2 - (x + 240) * 0.006 : lerp(9.0, 7.0, (x - FALLS_X) / 320));
const ford = (x: number) => Math.exp(-(((x + 7) / 10) ** 2));
const riverHalf = (x: number) => 6.2 + 1.6 * Math.sin(x * 0.043) + 3.6 * ford(x) + 4.5 * Math.exp(-(((x - FALLS_X - 11) / 9) ** 2));

function nearest(path: Sample[], x: number, z: number, max: number): { d: number; i: number } {
  let b = max * max, bi = -1;
  for (let i = 0; i < path.length; i++) { const dx = path[i].x - x, dz = path[i].z - z, d = dx * dx + dz * dz; if (d < b) { b = d; bi = i; } }
  if (bi < 0) return { d: max, i: -1 };
  // refine on the two segments beside the nearest sample
  for (const j of [bi - 1, bi]) {
    const a = path[j], c = path[j + 1]; if (!a || !c) continue;
    const ux = c.x - a.x, uz = c.z - a.z, t = Math.min(1, Math.max(0, ((x - a.x) * ux + (z - a.z) * uz) / (ux * ux + uz * uz)));
    b = Math.min(b, (a.x + ux * t - x) ** 2 + (a.z + uz * t - z) ** 2);
  }
  return { d: Math.sqrt(b), i: bi };
}

// ── noise ────────────────────────────────────────────────────────────────────────────────────────────
export function hash2(x: number, z: number) { let h = (Math.floor(x) * 374761393 + Math.floor(z) * 668265263) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
export function noise2(x: number, z: number) {
  const xi = Math.floor(x), zi = Math.floor(z), fx = x - xi, fz = z - zi, u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz);
  return lerp(lerp(hash2(xi, zi), hash2(xi + 1, zi), u), lerp(hash2(xi, zi + 1), hash2(xi + 1, zi + 1), u), v) * 2 - 1;
}
export const fbm = (x: number, z: number, o = 4) => { let a = 0, k = 0.5; for (let i = 0; i < o; i++) { a += noise2(x, z) * k; x = x * 2.03 + 17.1; z = z * 2.03 - 9.7; k *= 0.5; } return a; };

// ── the shape before paths and water ─────────────────────────────────────────────────────────────────────
const KEYS: P2[] = [[-60, 60], [0, 58], [36, 55], [62, 52], [100, 43], [150, 31], [195, 18.5], [228, 11.5], [250, 9.6], [276, 11.5], [312, 18], [350, 26], [384, 32.4], [400, 34], [490, 34.6], [506, 30], [522, 12], [545, 1], [600, -6], [700, -8]];
function profile(z: number) {
  let i = 0; while (i < KEYS.length - 2 && z > KEYS[i + 1][0]) i++;
  const p = (j: number) => KEYS[Math.min(KEYS.length - 1, Math.max(0, j))];
  const [x0, y0] = p(i), [x1, y1] = p(i + 1), slope = (a: P2, b: P2) => (b[1] - a[1]) / ((b[0] - a[0]) || 1);
  const h = x1 - x0, t = Math.min(1, Math.max(0, (z - x0) / h)), s = slope(p(i), p(i + 1)), sa = slope(p(i - 1), p(i)), sb = slope(p(i + 1), p(i + 2));
  const lim = (a: number, b: number) => (a * b <= 0 ? 0 : (2 * a * b) / (a + b));
  const m0 = i ? lim(sa, s) : s, m1 = lim(s, sb), t2 = t * t, t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * y0 + (t3 - 2 * t2 + t) * h * m0 + (-2 * t3 + 3 * t2) * y1 + (t3 - t2) * h * m1;
}
const villageR = (x: number, z: number) => Math.hypot((x - VILLAGE.x) / VILLAGE.rx, (z - VILLAGE.z) / VILLAGE.rz);
function shape(x: number, z: number) {
  // the plateau's cliff wanders, and the plateau narrows to the sides
  const zc = z + fbm(x * 0.022, 3.7, 3) * 16 * ss(470, 520, z);
  let h = profile(zc);
  const side = Math.abs(x);
  // outside the village shelf the hill falls away to the sides, then the valley's own walls rise
  h -= ss(66, 135, side) * 13 * ss(372, 410, z) * (1 - ss(500, 540, z));
  h += (ss(118, 236, side) * 34 + ss(160, 240, side) * 10) * (1 - ss(395, 520, z)) * (0.35 + 0.65 * ss(26, 90, Math.abs(z - 252)));
  // the shelf the upper river runs on, ending in the falls' cliff
  const up = 1 - ss(FALLS_X - 5, FALLS_X + 1.5 + fbm(z * 0.09, 1.2, 2) * 5, x);
  h = Math.max(h, lerp(h, 21.6 + fbm(x * 0.03, z * 0.03) * 3, up * (1 - ss(60, 100, Math.abs(z - 246)))));
  // the watch spur
  h += 13.5 * Math.exp(-(((x - WATCH.x) / 25) ** 2) - (((z - WATCH.z) / 20) ** 2));
  // the overlook's knoll and its lip
  h += 4.2 * Math.exp(-(((x + 30) / 20) ** 2) - (((z - 46) / 17) ** 2));
  const calm = Math.min(ss(1.0, 1.5, villageR(x, z)), ss(6, 24, Math.hypot(x + 30, z - 48)));
  return h + fbm(x * 0.017 + 5, z * 0.017) * 8.5 * calm + fbm(x * 0.08, z * 0.08, 3) * 1.1 * (0.15 + 0.85 * calm);
}

/** Planted ground: rows run along the slope. kind 1 maize, 2 manioc, 3 bananas. */
export const FIELDS: { x: number; z: number; rx: number; rz: number; kind: 1 | 2 | 3 }[] = [
  { x: 6, z: 326, rx: 20, rz: 17, kind: 1 }, { x: 72, z: 322, rx: 21, rz: 19, kind: 2 }, { x: -34, z: 352, rx: 23, rz: 14, kind: 2 }, { x: 62, z: 358, rx: 17, rz: 10, kind: 1 }, { x: -38, z: 318, rx: 15, rz: 12, kind: 3 },
];
const fieldAt = (x: number, z: number) => { for (const f of FIELDS) { const e = Math.max(Math.abs(x - f.x) / f.rx, Math.abs(z - f.z) / f.rz) + fbm(x * 0.06, z * 0.06, 2) * 0.12; if (e < 1) return f.kind; } return 0; };

export interface Land {
  group: THREE.Group;
  heightAt(x: number, z: number): number;
  /** Distance to the nearest path's middle (capped at 40). */
  pathAt(x: number, z: number): number;
  /** Distance to the river's edge: negative in the water (capped at 40). */
  riverAt(x: number, z: number): number;
  /** The water's surface here, or null on land. */
  waterAt(x: number, z: number): number | null;
  /** 0 open … 1 deep forest. */
  canopyAt(x: number, z: number): number;
  fieldAt(x: number, z: number): number;
  steepAt(x: number, z: number): number;
  villageR(x: number, z: number): number;
  meadowAt(x: number, z: number): number;
  river: Sample[]; riverHalf(x: number): number;
}
export const landWet = uniform(0.35);

export function buildLand(): Land {
  const cols = NX + 1, rows = NZ + 1, n = cols * rows;
  const H = new Float32Array(n), path = new Float32Array(n), riv = new Float32Array(n), can = new Float32Array(n), steep = new Float32Array(n);
  const paths: [Sample[], number][] = [[TRAIL, 1.5], [WATCH_PATH, 1.0], [CLIFF_PATH, 1.1], [FALLS_PATH, 0.9], [HOME_PATH, 1.0]];
  // each path's own smoothed ground, so it runs evenly over the hills
  const levels = paths.map(([p]) => {
    let y = p.map((s) => { const r = nearest(RIVER, s.x, s.z, 60), b = shape(s.x, s.z); return r.i < 0 ? b : lerp(Math.min(b, riverLevel(s.x) + 0.35), b, ss(riverHalf(s.x), riverHalf(s.x) + 13, r.d)); });
    for (let k = 0; k < 14; k++) y = y.map((v, i) => (i && i < y.length - 1 ? (y[i - 1] + v * 2 + y[i + 1]) / 4 : v));
    return y;
  });
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const x = MAP.x0 + i * MAP.step, z = MAP.z0 + j * MAP.step, k = j * cols + i;
    let h = shape(x, z), pd = 40;
    // the village shelf, level enough to live on
    const vr = villageR(x, z), vk = 1 - ss(0.86, 1.18, vr);
    if (z < 492) h = lerp(h, VILLAGE.y + (z - VILLAGE.z) * 0.006 + noise2(x * 0.11, z * 0.11) * 0.09, vk);
    paths.forEach(([p, w], pi) => {
      const q = nearest(p, x, z, 16); if (q.i < 0) return;
      pd = Math.min(pd, Math.max(0, q.d - (w - 1)));
      const y = levels[pi][q.i];
      h = lerp(y - 0.16 * (1 - ss(w * 0.4, w * 1.4, q.d)), h, ss(w * 0.9, w * 0.9 + 7.5, q.d));
    });
    const r = nearest(RIVER, x, z, 40); let edge = 40;
    if (r.i >= 0) {
      const half = riverHalf(x), lvl = riverLevel(x); edge = r.d - half;
      const wob = noise2(x * 0.35, z * 0.35) * 0.12, deep = lerp(1.7, 0.34, ford(x)) + (x > FALLS_X && x < FALLS_X + 22 ? 1.3 : 0);
      if (edge < 0) h = lvl + 0.12 - (deep + 0.12) * (1 - (r.d / half) ** 2.4) + wob * (1 - ford(x) * 0.6);
      else { const bank = lvl + 0.16 + edge * 0.1 + wob; h = lerp(bank, Math.max(h, lvl + 0.45), ss(0.5, 11, edge)); }
    }
    H[k] = h; path[k] = pd; riv[k] = edge;
  }
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const k = j * cols + i, a = H[j * cols + Math.max(0, i - 1)], b = H[j * cols + Math.min(cols - 1, i + 1)], c = H[Math.max(0, j - 1) * cols + i], d = H[Math.min(rows - 1, j + 1) * cols + i];
    steep[k] = Math.hypot(b - a, d - c) / (2 * MAP.step);
  }
  const meadow = (x: number, z: number) => { const t = ss(40, 160, z), cx = lerp(-28, -4, t); return (1 - ss(0.72, 1.06, Math.abs(x - cx + fbm(z * 0.05, 9, 2) * 8) / lerp(27, 15, t))) * (1 - ss(128, 158, z + fbm(x * 0.06, 4, 2) * 14)) * ss(18, 34, z); };
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const x = MAP.x0 + i * MAP.step, z = MAP.z0 + j * MAP.step, k = j * cols + i;
    let c = 0.78 + fbm(x * 0.03, z * 0.03, 3) * 0.7;
    c *= 1 - meadow(x, z);
    c *= ss(2.2, 6, path[k]) * ss(0.5, 5, riv[k]) * ss(1.12, 1.34, villageR(x, z)) * (fieldAt(x, z) ? 0 : 1);
    c *= 1 - 0.9 * (1 - ss(12, 22, Math.hypot(x - WATCH.x, z - WATCH.z)));
    // cleared slope below the gate, kept open so the wall can be watched
    c *= 1 - 0.93 * ss(284, 300, z) * (1 - ss(398, 412, z)) * (1 - ss(74, 104, Math.abs(x - 14)));
    // the pool below the falls stays open to the ford
    c *= 1 - 0.9 * (1 - ss(0, 9, Math.abs(z - 247) - 8)) * ss(-92, -80, x) * (1 - ss(6, 24, x));
    c *= 1 - ss(1.0, 1.7, steep[k]);
    can[k] = Math.min(1, Math.max(0, c));
  }
  const sample = (A: Float32Array, x: number, z: number) => {
    const u = Math.min(NX - 1e-3, Math.max(0, (x - MAP.x0) / MAP.step)), v = Math.min(NZ - 1e-3, Math.max(0, (z - MAP.z0) / MAP.step));
    const i = Math.floor(u), j = Math.floor(v), fx = u - i, fz = v - j, k = j * cols + i;
    // the same diagonal the plane mesh uses (its triangles are a-c-b and c-d-b), so feet and stems touch the drawn ground
    const a = A[k], b = A[k + 1], c = A[k + cols], d = A[k + cols + 1];
    return fx + fz <= 1 ? a + (b - a) * fx + (c - a) * fz : d + (c - d) * (1 - fx) + (b - d) * (1 - fz);
  };
  const heightAt = (x: number, z: number) => sample(H, x, z);

  // ── the mesh ──
  const g = new THREE.PlaneGeometry(MAP.x1 - MAP.x0, MAP.z1 - MAP.z0, NX, NZ);
  g.rotateX(-Math.PI / 2);
  const pos = g.attributes.position as THREE.BufferAttribute, sp = new Float32Array(n * 4), sp2 = new Float32Array(n * 2);
  for (let k = 0; k < n; k++) {
    const i = k % cols, j = (k - i) / cols, x = MAP.x0 + i * MAP.step, z = MAP.z0 + j * MAP.step;
    pos.setXYZ(k, x, H[k], z);
    const vr = villageR(x, z), f = fieldAt(x, z), nz = fbm(x * 0.09, z * 0.09, 3);
    const yard = (1 - ss(0.45, 0.98, vr + nz * 0.32)) * (z < 494 ? 1 : 0);
    const earth = Math.min(1, Math.max((1 - ss(0.7, 2.5, path[k] + nz * 1.1)) * ss(-1, 2, riv[k]), yard * 0.95, f ? (f === 3 ? 0.45 : 0.88) : 0, (1 - ss(5, 10, Math.hypot(x - WATCH.x, z - WATCH.z) + nz * 3)) * 0.8));
    const peb = (1 - ss(-0.2, 3.4, riv[k] + nz * 2.4)) * (riv[k] < 0 ? 1 : 0.92);
    const litter = ss(0.25, 0.75, can[k] + nz * 0.3);
    const e = earth * (1 - peb), l = litter * (1 - earth) * (1 - peb);
    sp.set([Math.max(0, 1 - e - l - peb), l, e, peb], k * 4);
    sp2.set([riv[k], can[k]], k * 2);
  }
  g.setAttribute('splat', new THREE.BufferAttribute(sp, 4)); g.setAttribute('ground', new THREE.BufferAttribute(sp2, 2));
  g.computeVertexNormals();
  const mesh = new THREE.Mesh(g, terrainMaterial()); mesh.receiveShadow = true; mesh.name = 'palmares-ground';
  collide(mesh);
  const group = new THREE.Group(); group.name = 'palmares-land'; group.add(mesh);
  tileTerrain(group, mesh);
  return {
    group, heightAt, pathAt: (x, z) => sample(path, x, z), riverAt: (x, z) => sample(riv, x, z), canopyAt: (x, z) => sample(can, x, z), steepAt: (x, z) => sample(steep, x, z),
    waterAt: (x, z) => (sample(riv, x, z) < 1.5 && riverLevel(x) > heightAt(x, z) ? riverLevel(x) : null),
    fieldAt, villageR, meadowAt: meadow, river: RIVER, riverHalf,
  };
}

/** Red laterite earth, forest litter, green turf, river stones, and dark rock where it is steep. */
function terrainMaterial() {
  const G = pbr('forrest_ground_01'), L = pbr('leaves_forest_ground'), E = pbr('brown_mud_02'), P = pbr('dry_river_pebbles'), C = pbr('cliff_side');
  const m = new THREE.MeshStandardNodeMaterial({ metalness: 0 });
  const p: N = positionWorld, s: N = attribute('splat', 'vec4'), gr: N = attribute('ground', 'vec2');
  const uG = p.xz.mul(1 / 3.1), uL = p.xz.mul(1 / 2.3), uE = p.xz.mul(1 / 2.7), uP = p.xz.mul(1 / 2.2);
  const an: N = abs(normalWorld), uC: N = mix(vec2(p.x, p.y), vec2(p.z, p.y), smoothstep(0.42, 0.62, an.x.div(an.x.add(an.z).add(0.001)))).mul(1 / 7);
  const cliff: N = smoothstep(0.8, 0.62, normalWorld.y);
  const lum = (c: N) => c.dot(vec3(0.2126, 0.7152, 0.0722));
  const cg: N = texture(G.diff, uG).rgb, cl: N = texture(L.diff, uL).rgb, ce: N = texture(E.diff, uE).rgb, cp: N = texture(P.diff, uP).rgb, cc: N = texture(C.diff, uC).rgb;
  // each surface's own light and dark decides where it meets the next, as real ground does
  const hx: N = s.add((vec4(lum(cg).mul(1.5), lum(cl).mul(1.7), lum(ce).mul(1.6), lum(cp).mul(1.4)) as N).mul(0.5).mul(smoothstep(0, 0.08, s)));
  const top: N = max(max(hx.x, hx.y), max(hx.z, hx.w)).sub(0.22), b: N = max(hx.sub(top), vec4(0, 0, 0, 0)).mul(smoothstep(0, 0.05, s));
  const w: N = b.div(b.x.add(b.y).add(b.z).add(b.w).add(1e-4));
  const m1: N = texture(G.diff, p.xz.mul(1 / 47)).g.sub(0.3).mul(3).clamp(-1, 1), m2: N = texture(L.diff, p.xz.mul(1 / 19).add(vec2(3.1, 8.3))).g.sub(0.25).mul(3).clamp(-1, 1);
  const turf: N = cg.mul(vec3(0.62, 0.92, 0.36)).mul(m1.mul(0.22).add(0.95));
  const leaf: N = cl.mul(vec3(0.92, 0.72, 0.5)).mul(m2.mul(0.2).add(0.82));
  const red: N = mix(vec3(0.5, 0.215, 0.095), vec3(0.66, 0.34, 0.17), lum(ce).mul(2.2).add(m1.mul(0.35)).clamp(0, 1)).mul(lum(ce).mul(2.3).add(0.42));
  const stone: N = cp.mul(vec3(0.72, 0.69, 0.6));
  let col: N = turf.mul(w.x).add(leaf.mul(w.y)).add(red.mul(w.z)).add(stone.mul(w.w));
  const rock: N = cc.mul(vec3(0.62, 0.56, 0.48)).mul(m2.mul(0.25).add(0.9));
  const moss: N = smoothstep(0.35, 0.75, normalWorld.y).mul(m1.mul(0.5).add(0.5));
  col = mix(col, mix(rock, turf.mul(0.7), moss.mul(0.6)), cliff);
  // dampness: the river's margin, and the shaded forest floor after the night
  const wet: N = smoothstep(2.2, -0.4, gr.x);
  col = col.mul(float(1).sub(wet.mul(0.42))).mul(float(1).sub(gr.y.mul(landWet).mul(0.35)));
  m.colorNode = col;
  const nrm: N = texture(G.nor, uG).rgb.mul(w.x.add(w.y)).add(mix(vec3(0.5, 0.5, 1), texture(E.nor, uE).rgb, 0.5).mul(w.z)).add(texture(P.nor, uP).rgb.mul(w.w));
  m.normalNode = normalMap(mix(nrm, texture(C.nor, uC).rgb, cliff));
  m.roughnessNode = mix(float(0.93), float(0.36), wet.mul(0.9)).sub(gr.y.mul(landWet).mul(0.12));
  return m;
}

/** The country beyond the playable hills: rolling forest to the horizon and blue ranges behind it. */
export function buildFarLand(land: Land) {
  const rings = 84, segs = 420, pos: number[] = [], idx: number[] = [], cx = 0, cz = 320;
  const far = (x: number, z: number) => {
    const d = Math.hypot(x - cx, z - cz), north = ss(-0.25, 0.7, (z - cz) / (d || 1));
    const hills = Math.max(0, fbm(x * 0.0011 + 3, z * 0.0011, 3) * 0.75 + 0.5) ** 1.5;
    const near = lerp(52, -9, north) + fbm(x * 0.012, z * 0.012, 4) * lerp(34, 16, north);
    const range = ss(900, 3600, d) * (90 + 420 * hills) + ss(260, 1100, d) * hills * lerp(120, 46, north);
    return near + range - ss(500, 2400, d) * lerp(30, 0, north);
  };
  for (let j = 0; j <= rings; j++) for (let i = 0; i < segs; i++) {
    const a = (i / segs) * Math.PI * 2, sx = Math.sin(a), sz = Math.cos(a);
    // the first ring follows the map's rectangle, a little inside it and under its edge
    const box = Math.min(236 / Math.max(1e-6, Math.abs(sx)), 316 / Math.max(1e-6, Math.abs(sz))), t = j / rings, r = box + (6200 - box) * t ** 2.6;
    const x = cx + sx * r, z = cz + sz * r;
    const edge = land.heightAt(x, z), k = ss(0, 90, r - box);
    pos.push(x, j === 0 ? edge - 2.5 : lerp(edge - 0.4, far(x, z) + 9, k), z);
  }
  for (let j = 0; j < rings; j++) for (let i = 0; i < segs; i++) { const a = j * segs + i, b = j * segs + ((i + 1) % segs), c = a + segs, d = b + segs; idx.push(a, c, b, b, c, d); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 1, metalness: 0 });
  const T = pbr('leaves_forest_ground').diff, p: N = positionWorld;
  const crown: N = texture(T, p.xz.mul(1 / 90)).g, patch: N = texture(T, p.xz.mul(1 / 610)).g;
  m.colorNode = mix(vec3(0.028, 0.062, 0.024), vec3(0.1, 0.165, 0.055), smoothstep(0.12, 0.5, crown.mul(0.75).add(patch.mul(0.45))));
  const mesh = new THREE.Mesh(g, m); mesh.name = 'palmares-far'; mesh.receiveShadow = false; mesh.frustumCulled = false;
  return mesh;
}
