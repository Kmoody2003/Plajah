// The park at the end of the sunken freeway, in the hollow between Griswold Street and the retaining wall under the race circuit's hill (civil/hillWall.ts): a planted bed
// and four painted murals along the wall, a promenade with benches and lamps to see them from, lawns under street trees, and on the freeway's own axis a small plaza with a
// sunburst pavement round a stepped 1930s fountain. Purpose: it closes the view down the freeway, and gives the blocks round it their green (URBAN-LANDSCAPE-COUNCIL.md).
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CURB, GRASS, SLAB, curbMeshes, type CurbBuf } from '../cityCurbs';
import { leafClusterTex } from '../suburbanLandscape';
import { buildLeafyShrubGeo } from '../vegetation';
import { getMeadowWildflowerPbr } from '../botanicalTextures';
import type { HillWall } from './hillWall';

export interface HillParkOpts {
  wall: HillWall; ground: (x: number, z: number) => number;
  /** open ground: clear of streets and their sidewalks, buildings and the freeway's cut */
  free: (x: number, z: number) => boolean;
  /** 0 by day, 1 at night */
  night: () => number;
  /** the sidewalks' material (tsl/groundSurf.ts 'city') */
  walk: THREE.Material; stone: THREE.Material;
}
export interface HillPark { group: THREE.Group; trees: { x: number; y: number; z: number; h: number }[]; solids: { x: number; z: number; hw: number; hd: number; rot: number; y0: number; y1: number }[] }
const BED = 2.2, PROM = 6.4, SLAB_M = 1.83;

export function buildHillPark(o: HillParkOpts): HillPark {
  const group = new THREE.Group(); group.name = 'hill-park';
  const L = o.wall.line, n = L.length / 4, S: number[] = [0]; for (let i = 1; i < n; i++) S.push(S[i - 1] + Math.hypot(L[i * 4] - L[i * 4 - 4], L[i * 4 + 1] - L[i * 4 - 3]));
  const LEN = S[n - 1], trees: HillPark['trees'] = [], solids: HillPark['solids'] = [];
  const fr = (s: number): number[] => { let i = 0; while (i + 2 < n && S[i + 1] < s) i++; const f = Math.max(0, Math.min(1, (s - S[i]) / (S[i + 1] - S[i]))), v = [0, 1, 2, 3].map((k) => L[i * 4 + k] + (L[i * 4 + 4 + k] - L[i * 4 + k]) * f), l = Math.hypot(v[2], v[3]) || 1; return [v[0], v[1], v[2] / l, v[3] / l]; };
  const at = (s: number, d: number): [number, number] => { const [x, z, a, b] = fr(s); return [x + a * d, z + b * d]; }, gy = (s: number, d: number): number => { const [x, z] = at(s, d); return o.ground(x, z); };
  let seed = 41; const rnd = (): number => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

  // how deep the park is at each metre of the wall: out to the street's sidewalk
  const raw = Array.from({ length: Math.ceil(LEN) + 1 }, (_, s) => { let d = 2; while (d < 27 && o.free(...at(s, d + 0.5))) d += 0.5; return d; });
  const low = raw.map((_, i) => Math.min(...raw.slice(Math.max(0, i - 2), i + 3))), dep = low.map((_, i) => { let q = 0, w = 0; for (let k = -2; k <= 2; k++) { const v = low[i + k]; if (v !== undefined) { q += v; w++; } } return Math.min(q / w, raw[i]); });
  const D = (s: number): number => { const i = Math.max(0, Math.min(dep.length - 2, Math.floor(s))), f = Math.max(0, Math.min(1, s - i)); return dep[i] + (dep[i + 1] - dep[i]) * f; };
  const first = Math.max(2, raw.findIndex((d) => d >= PROM + 0.4)), last = Math.min(LEN - 2, raw.length - 1 - [...raw].reverse().findIndex((d) => d >= PROM + 0.4));
  if (last - first < 40) return { group, trees, solids };

  // ---- paving, kerbs and lawns, in the sidewalks' own material
  const B: CurbBuf = { pos: [], uv: [], g: [], dir: [], idx: [] };
  const put = (P: number[][], g: number[][], kind: number, s: number): void => { const [, , a, b] = fr(s), j = B.pos.length / 3; for (let k = 0; k < 4; k++) { B.pos.push(...P[k]); B.uv.push(g[k][0], g[k][1]); B.g.push(g[k][0], g[k][1], kind); B.dir.push(-b, a); } B.idx.push(j, j + 1, j + 2, j, j + 2, j + 3); };
  type F = (s: number) => number; const c = (v: number): F => () => v;
  /** a strip along the wall between two distances from it, laid on the ground */
  const strip = (s0: number, s1: number, d0: F, d1: F, up: number, kind: number, unit = 1, rows = 1): void => {
    const m = Math.max(1, Math.ceil((s1 - s0) / 1.5)), V = (s: number, r: number): number[] => { const d = d0(s) + (d1(s) - d0(s)) * r / rows, [x, z] = at(s, d); return [x, o.ground(x, z) + up, z, s / unit, d / unit]; };
    for (let i = 0; i < m; i++) { const a = s0 + (s1 - s0) * i / m, b = s0 + (s1 - s0) * (i + 1) / m; for (let r = 0; r < rows; r++) { const P = [V(a, r), V(b, r), V(b, r + 1), V(a, r + 1)]; put(P.map((p) => p.slice(0, 3)), P.map((p) => p.slice(3)), kind, (a + b) / 2); } }
  };
  /** a raised kerb along the wall: its top and both faces */
  const kerb = (s0: number, s1: number, d: F, w: number, h: number): void => {
    strip(s0, s1, (s) => d(s) - w / 2, (s) => d(s) + w / 2, h, CURB);
    const m = Math.max(1, Math.ceil((s1 - s0) / 1.5)); for (const e of [-w / 2, w / 2]) for (let i = 0; i < m; i++) { const a = s0 + (s1 - s0) * i / m, b = s0 + (s1 - s0) * (i + 1) / m, p = at(a, d(a) + e), q = at(b, d(b) + e), ya = o.ground(p[0], p[1]), yb = o.ground(q[0], q[1]); put([[p[0], ya - 0.1, p[1]], [q[0], yb - 0.1, q[1]], [q[0], yb + h, q[1]], [p[0], ya + h, p[1]]], [[a, 0], [b, 0], [b, h], [a, h]], CURB, (a + b) / 2); }
  };
  /** a kerb across, closing the end of a lawn or a bed */
  const cross = (s: number, d0: number, d1: number, w: number, h: number): void => { const m = Math.max(1, Math.ceil((d1 - d0) / 1.5)); for (let i = 0; i < m; i++) { const a = d0 + (d1 - d0) * i / m, b = d0 + (d1 - d0) * (i + 1) / m; const P = [at(s - w / 2, a), at(s + w / 2, a), at(s + w / 2, b), at(s - w / 2, b)], y = P.map((p) => o.ground(p[0], p[1])); put(P.map((p, k) => [p[0], y[k] + h, p[1]]), [[a, 0], [a, w], [b, w], [b, 0]], CURB, s); for (const [e, f] of [[0, 3], [1, 2]]) put([[P[e][0], y[e] - 0.1, P[e][1]], [P[f][0], y[f] - 0.1, P[f][1]], [P[f][0], y[f] + h, P[f][1]], [P[e][0], y[e] + h, P[e][1]]], [[a, 0], [b, 0], [b, h], [a, h]], CURB, s); } };
  // the plaza stands where the freeway's axis meets the wall
  const axis = [5524, 875.5]; let mid = 0, best = 1e9; for (let s = first; s <= last; s++) { const [x, z] = at(s, 14), d = Math.hypot(x - axis[0], z - axis[1] - 20); if (d < best) { best = d; mid = s; } }
  const HALF = 10.5, cd = Math.min(14.6, (PROM + D(mid)) / 2 + 0.4), R = Math.min(7.2, D(mid) - cd - 0.6);
  strip(first, last, c(BED + 0.3), c(PROM), 0.1, SLAB, SLAB_M, 3);
  strip(first, last, c(0.1), c(BED), 0.34, GRASS, 1, 2); kerb(first, last, c(BED + 0.14), 0.3, 0.46); cross(first, 0.1, BED + 0.3, 0.3, 0.46); cross(last, 0.1, BED + 0.3, 0.3, 0.46);
  strip(mid - HALF, mid + HALF, c(PROM), D, 0.1, SLAB, SLAB_M, 8);
  // lawns either side, a path through them every 26 m or so
  const lawns: [number, number][] = []; for (const [a, b] of [[first + 1, mid - HALF], [mid + HALF, last - 1]]) { const k = Math.max(1, Math.round((b - a) / 26)), w = (b - a) / k; for (let i = 0; i < k; i++) { const p = a + i * w + (i ? 1.4 : 0), q = a + (i + 1) * w - (i < k - 1 ? 1.4 : 0); lawns.push([p, q]); if (i) strip(p - 2.8, p, c(PROM), D, 0.1, SLAB, SLAB_M, 6); } }
  for (const [a, b] of lawns) {
    // only as far along as the park is deep enough for grass
    let p = a, q = b; while (p < q && D(p) < PROM + 2.5) p += 0.5; while (q > p && D(q) < PROM + 2.5) q -= 0.5; if (q - p < 5) continue;
    strip(p, q, c(PROM + 0.2), (s) => D(s) - 0.2, 0.17, GRASS, 1, 9); kerb(p, q, c(PROM + 0.12), 0.24, 0.24); kerb(p, q, (s) => D(s) - 0.12, 0.24, 0.24); cross(p, PROM, D(p), 0.24, 0.24); cross(q, PROM, D(q), 0.24, 0.24);
    for (let s = p + 4, i = 0; s < q - 3; s += 8.4, i++) for (const f of D(s) - PROM > 11 ? [0.27, 0.74] : [0.5]) { const S1 = s + (f > 0.5 ? 3.4 : 0); if (S1 > q - 2.5) continue; const d = PROM + (D(S1) - PROM) * f, [x, z] = at(S1, d); trees.push({ x, y: o.ground(x, z) + 0.12, z, h: 6.6 + rnd() * 2.6 }); }
  }
  for (const m of curbMeshes(new Map([['park', B]]), o.walk)) { m.name = 'hill-park-ground'; group.add(m); }

  // ---- the furniture: boxes and turned shapes, one mesh a material
  const parts = new Map<THREE.Material, THREE.BufferGeometry[]>(), M4 = new THREE.Matrix4(), one = new THREE.Vector3(1, 1, 1);
  const add = (m: THREE.Material, g: THREE.BufferGeometry, x: number, y: number, z: number, yaw = 0, pitch = 0): void => { const G = g.index ? g.toNonIndexed() : g; G.applyMatrix4(M4.compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, yaw, 0, 'YXZ')), one)); let a = parts.get(m); if (!a) parts.set(m, (a = [])); a.push(G); };
  const iron = new THREE.MeshStandardMaterial({ color: 0x1f3a33, roughness: 0.45, metalness: 0.55 }), wood = new THREE.MeshStandardMaterial({ color: 0x7d5534, roughness: 0.62 }), bronze = new THREE.MeshStandardMaterial({ color: 0x9a6a35, roughness: 0.36, metalness: 0.85 });
  const water = new THREE.MeshStandardMaterial({ color: 0x2f5c66, roughness: 0.06, metalness: 0.1 }), glass = new THREE.MeshStandardMaterial({ color: 0xf3ead2, roughness: 0.35, emissive: 0xffc979, emissiveIntensity: 0.1 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x4a4038, roughness: 0.55 }), buff = new THREE.MeshStandardMaterial({ color: 0xb79a6c, roughness: 0.6 }), rust = new THREE.MeshStandardMaterial({ color: 0x8a4a30, roughness: 0.6 });
  const cyl = (r0: number, r1: number, h: number, k = 8): THREE.BufferGeometry => { const g = new THREE.CylinderGeometry(r1, r0, h, k, 1); g.translate(0, h / 2, 0); return k <= 12 ? (() => { const q = g.toNonIndexed(); q.computeVertexNormals(); return q; })() : g; };
  /** a bench at s, d looking to the wall (or away from it), its seat 45 cm up */
  const bench = (x: number, y: number, z: number, yaw: number): void => {
    const cs = Math.cos(yaw), sn = Math.sin(yaw), P = (lx: number, lz: number): [number, number] => [x + lx * cs + lz * sn, z - lx * sn + lz * cs], put1 = (m: THREE.Material, w: number, h: number, t: number, lx: number, ly: number, lz: number, pitch = 0): void => { const [X, Z] = P(lx, lz); add(m, new THREE.BoxGeometry(w, h, t), X, y + ly, Z, yaw, pitch); };
    for (let k = 0; k < 5; k++) put1(wood, 1.86, 0.035, 0.078, 0, 0.45, 0.2 - k * 0.092); for (let k = 0; k < 4; k++) put1(wood, 1.86, 0.078, 0.03, 0, 0.56 + k * 0.095, -0.235 - k * 0.022, -0.2);
    for (const e of [-0.84, 0.84]) { put1(iron, 0.05, 0.43, 0.06, e, 0.215, 0.18); put1(iron, 0.05, 0.92, 0.06, e, 0.46, -0.25, -0.1); put1(iron, 0.05, 0.05, 0.5, e, 0.42, -0.02); put1(iron, 0.06, 0.04, 0.48, e, 0.66, -0.01); }
    solids.push({ x, z, hw: 0.95, hd: 0.32, rot: yaw, y0: y - 0.2, y1: y + 0.95 });
  };
  const lamp = (x: number, y: number, z: number): void => {
    add(iron, cyl(0.24, 0.2, 0.16), x, y, z); add(iron, cyl(0.17, 0.12, 0.5), x, y + 0.16, z); add(iron, cyl(0.07, 0.05, 2.7), x, y + 0.66, z); add(iron, cyl(0.1, 0.19, 0.18), x, y + 3.34, z);
    for (const [r0, r1, h, q] of [[0.15, 0.17, 0.34, 3.52], [0.12, 0.12, 0.2, 3.9], [0.085, 0.07, 0.16, 4.14]]) add(glass, cyl(r0, r1, h), x, y + q, z); for (const [r, q] of [[0.21, 3.86], [0.16, 4.1], [0.12, 4.3]]) add(bronze, cyl(r, r, 0.045), x, y + q, z); add(bronze, cyl(0.035, 0.005, 0.26, 6), x, y + 4.34, z);
    solids.push({ x, z, hw: 0.2, hd: 0.2, rot: 0, y0: y - 0.2, y1: y + 4 });
  };
  for (let s = first + 5, i = 0; s < last - 4; s += 6.2, i++) { if (Math.abs(s - mid) < 8) continue; const d = PROM - 0.42, [x, z, nx, nz] = fr(s), X = x + nx * d, Z = z + nz * d, y = o.ground(X, Z) + 0.1; if (i % 2) lamp(X, y, Z); else bench(X, y, Z, Math.atan2(-nx, -nz)); }

  // ---- the plaza
  if (R > 3.5) {
    const [x, z] = at(mid, cd); let y = -1e9; for (let k = 0; k < 24; k++) for (const r of [0, R * 0.5, R]) y = Math.max(y, o.ground(x + Math.cos(k / 24 * 6.283) * r, z + Math.sin(k / 24 * 6.283) * r)); y += 0.115;
    const wedge = (r0: number, r1: number, a0: number, a1: number, m: THREE.Material): void => { const g = new THREE.RingGeometry(r0, r1, Math.max(1, Math.round((a1 - a0) * 9)), 1, a0, a1 - a0); g.rotateX(-Math.PI / 2); add(m, g, x, y, z); }, T = Math.PI * 2;
    wedge(2.55, 2.95, 0, T, rust); for (let k = 0; k < 32; k++) wedge(2.95, R - 0.75 - (k % 2) * 0.7, k / 32 * T, (k + 1) / 32 * T, k % 2 ? buff : dark); for (let k = 1; k < 32; k += 2) wedge(R - 1.45, R - 0.75, k / 32 * T, (k + 1) / 32 * T, rust); wedge(R - 0.75, R - 0.4, 0, T, rust); wedge(R - 0.4, R, 0, T, dark);
    // the fountain: an eight-sided basin, three set-back tiers with water on each, fluted, under a bronze sunburst
    const ring = (r0: number, r1: number, h: number, y0: number, m: THREE.Material): void => { const g = new THREE.LatheGeometry([[r0, 0], [r1, 0], [r1, h], [r0, h], [r0, 0]].map((p) => new THREE.Vector2(p[0], p[1])), 8).toNonIndexed(); g.computeVertexNormals(); add(m, g, x, y + y0, z); };
    ring(2.15, 2.5, 0.5, 0, o.stone); ring(2.1, 2.56, 0.09, 0.48, o.stone); add(water, cyl(2.2, 2.2, 0.36), x, y, z);
    let h = 0.3; for (const [r, t] of [[1.15, 0.75], [0.78, 0.8], [0.46, 0.95]]) { add(o.stone, cyl(r, r * 0.94, t), x, y + h, z); for (let k = 0; k < 8; k++) { const a = (k + 0.5) / 8 * T; for (const e of [-0.11, 0.11]) add(o.stone, new THREE.BoxGeometry(0.07, t - 0.16, 0.08), x + Math.sin(a + e / r * 0.9) * r * 0.93, y + h + t / 2 - 0.05, z + Math.cos(a + e / r * 0.9) * r * 0.93, a); } h += t; ring(r * 0.72, r * 1.1, 0.1, h - 0.05, o.stone); add(water, cyl(r * 0.8, r * 0.8, 0.03), x, y + h, z); }
    const face = Math.atan2(fr(mid)[2], fr(mid)[3]); for (let k = 0; k < 9; k++) { const a = (k / 8 - 0.5) * 2.5, l = k % 2 ? 0.62 : 0.95, g = new THREE.BoxGeometry(0.05, l, 0.07); g.translate(0, l / 2 + 0.12, 0); g.rotateZ(-a); add(bronze, g, x, y + h + 0.05, z, face); } add(bronze, cyl(0.2, 0.2, 0.12, 16), x, y + h, z);
    solids.push({ x, z, hw: 2.3, hd: 2.3, rot: face, y0: y - 0.3, y1: y + 2.4 });
    for (const a of [0.25, 0.75, 1.25, 1.75]) { const A = face + a * Math.PI, q = R + 0.75, X = x + Math.sin(A) * q, Z = z + Math.cos(A) * q; if (o.free(X, Z)) bench(X, o.ground(X, Z) + 0.1, Z, A + Math.PI); }
  }
  for (const [m, gs] of parts) { for (const g of gs) for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k); const g = mergeGeometries(gs); if (!g) continue; const me = new THREE.Mesh(g, m); me.name = 'hill-park-furniture'; me.castShadow = m !== dark && m !== buff && m !== rust && m !== water; me.receiveShadow = true; if (m === glass) me.onBeforeRender = () => { glass.emissiveIntensity = 0.1 + 2.6 * o.night(); }; group.add(me); }

  // ---- the murals: painted on the wall between its piers, in a plain raised frame
  if (o.wall.murals.length) {
    const map = new THREE.TextureLoader().load('/games/apex/tex/street/murals.webp'); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
    const paint = new THREE.MeshStandardMaterial({ map, roughness: 0.82, metalness: 0, emissive: 0xffe2b8, emissiveMap: map, emissiveIntensity: 0 }), P: number[] = [], U: number[] = [], I: number[] = [], fg: number[] = [], fi: number[] = [];
    o.wall.murals.forEach((m, k) => {
      const N = 12, v0 = 1 - (k + 1) / 4, v1 = 1 - k / 4;                                   // the sheet holds four, whatever the wall has room for
      for (let i = 0; i <= N; i++) { const s = m.s0 + (m.s1 - m.s0) * i / N, p = at(s, 0.035), j = P.length / 3; P.push(p[0], m.y0, p[1], p[0], m.y1, p[1]); U.push(1 - i / N, v0 + 0.0006, 1 - i / N, v1 - 0.0006); if (i) I.push(j - 2, j - 1, j, j, j - 1, j + 1); }
      const bar = (a: number, b: number, y0: number, y1: number): void => { const N2 = Math.max(1, Math.ceil((b - a) / 1.5)); for (let i = 0; i < N2; i++) { const p = a + (b - a) * i / N2, q = a + (b - a) * (i + 1) / N2, V = [[p, 0, y0], [q, 0, y0], [q, 0, y1], [p, 0, y1], [p, 0.12, y0], [q, 0.12, y0], [q, 0.12, y1], [p, 0.12, y1]].map(([s, d, y]) => { const w = at(s, d); return [w[0], y, w[1]]; }); for (const f of [[4, 7, 6, 5], [7, 3, 2, 6], [0, 4, 5, 1], [0, 3, 7, 4], [1, 5, 6, 2]]) { const j = fg.length / 3; for (const e of f) fg.push(...V[e]); fi.push(j, j + 1, j + 2, j, j + 2, j + 3); } } };
      bar(m.s0 - 0.2, m.s1 + 0.2, m.y1, m.y1 + 0.2); bar(m.s0 - 0.2, m.s1 + 0.2, m.y0 - 0.2, m.y0); bar(m.s0 - 0.2, m.s0, m.y0, m.y1); bar(m.s1, m.s1 + 0.2, m.y0, m.y1);
    });
    const mk = (p: number[], idx: number[], m: THREE.Material, uv: number[] | null, name: string): void => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv ?? p.filter((_, i) => i % 3 < 2).map((v) => v / 4), 2)); g.setIndex(idx); g.computeVertexNormals(); const me = new THREE.Mesh(g, m); me.name = name; me.receiveShadow = true; group.add(me); if (m === paint) me.onBeforeRender = () => { paint.emissiveIntensity = 0.22 * o.night(); }; };
    paint.side = THREE.DoubleSide; mk(P, I, paint, U, 'hill-murals'); mk(fg, fi, o.stone, null, 'hill-mural-frames');
  }

  // ---- planting: shrubs and flowers in the bed under the murals, a hedge along the top of the wall, low planting at the lawns' street edge
  const shrub: number[][] = [], bloom: number[][] = [];
  for (let s = first + 0.8; s < last - 0.6; s += 0.72) { const y = gy(s, 1.1) + 0.3; const [x, z] = at(s + rnd() * 0.3, 0.62 + rnd() * 0.18); shrub.push([x, y, z, 0.95 + rnd() * 0.3, 0.72 + rnd() * 0.22]); const [u, w] = at(s, 1.5 + rnd() * 0.25); (rnd() < 0.62 ? bloom : shrub).push([u, y, w, 0.62 + rnd() * 0.2, 0.42 + rnd() * 0.12]); }
  for (let i = 1; i + 1 < n; i++) if (o.wall.top[i] - gy(S[i], 1.2) > 2) for (let k = 0; k < 3; k++) { const s = S[i] + k * (S[i + 1] - S[i]) / 3, [x, z] = at(s, -1.0 - rnd() * 0.5); shrub.push([x, o.wall.top[i] + 0.05, z, 1.2 + rnd() * 0.5, 0.9 + rnd() * 0.4]); }
  for (const [a, b] of lawns) for (let s = a + 1.2; s < b - 1; s += 0.95) if (D(s) > PROM + 5) { const [x, z] = at(s, D(s) - 0.85); (Math.floor(s / 6) % 2 ? shrub : bloom).push([x, o.ground(x, z) + 0.14, z, 0.8 + rnd() * 0.2, 0.5 + rnd() * 0.14]); }
  const core = new THREE.IcosahedronGeometry(0.44, 2); core.scale(1, 0.8, 1); core.translate(0, 0.4, 0);
  const inst = (g: THREE.BufferGeometry, m: THREE.Material, L2: number[][], name: string, tint: number): void => { if (!L2.length) return; const im = new THREE.InstancedMesh(g, m, L2.length), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), col = new THREE.Color(); L2.forEach((p, i) => { im.setMatrixAt(i, M4.compose(new THREE.Vector3(p[0], p[1], p[2]), q.setFromAxisAngle(up, (p[0] * 7.1 + p[2] * 3.3) % 6.283), new THREE.Vector3(p[3], p[4], p[3]))); const v = tint * (0.82 + ((p[0] * 13.7 + p[2] * 5.3) % 1 + 1) % 1 * 0.3); im.setColorAt(i, col.setRGB(v, v * 1.02, v * 0.94)); }); im.name = name; im.receiveShadow = true; im.computeBoundingSphere(); group.add(im); };
  const leafCore = leafClusterTex(12, ['#2c4a1e', '#365a25', '#24401a', '#3f6a2c'], 12); leafCore.wrapS = leafCore.wrapT = THREE.RepeatWrapping; const shell = buildLeafyShrubGeo();
  inst(core, new THREE.MeshStandardMaterial({ map: leafCore, color: 0x9fb48a, roughness: 0.82 }), shrub, 'hill-park-shrub-core', 1); inst(shell, new THREE.MeshStandardMaterial({ map: leafClusterTex(11, ['#3f6b2a', '#4d7d33', '#2f5522', '#5e8c3c', '#365f27', '#6f9a46'], 15), alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.6 }), shrub, 'hill-park-shrubs', 1);
  inst(shell, new THREE.MeshStandardMaterial({ map: getMeadowWildflowerPbr().map, alphaTest: 0.38, side: THREE.DoubleSide, roughness: 0.55 }), bloom, 'hill-park-flowers', 1);
  return { group, trees, solids };
}
