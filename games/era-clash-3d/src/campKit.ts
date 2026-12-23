// A raiders' camp of the 1590s, made the way a foraging band would make one: hemp cloth over cut poles, laced seams,
// pegs and guy ropes, a field curtain (jinmaku) strung between stakes. Cloth hangs from what holds it up.
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { noise, sheet } from './sengokuKit';
import { pebble, turn } from './outworksKit';

type V3 = THREE.Vector3;
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
/** A pole or rope from a to b, its grain up its length; UVs in metres. */
export function rod(a: V3, b: V3, r0: number, r1 = r0, n = 7, sag = 0) {
  const k = sag ? 7 : 1, pts = Array.from({ length: k + 1 }, (_, i) => a.clone().lerp(b, i / k).add(V(0, -sag * 4 * (i / k) * (1 - i / k), 0)));
  const gs = pts.slice(1).map((p, i) => {
    const d = p.clone().sub(pts[i]), l = d.length(), g = new THREE.CylinderGeometry(r0 + (r1 - r0) * (i + 1) / k, r0 + (r1 - r0) * i / k, l + (sag ? 0.01 : 0), n), uv = g.attributes.uv;
    for (let j = 0; j < uv.count; j++) uv.setXY(j, uv.getX(j) * r0 * 6.28 + a.x, uv.getY(j) * l + a.z);
    return g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), d.normalize())).translate(...pts[i].clone().add(p).multiplyScalar(0.5).toArray()).toNonIndexed();
  });
  return mergeGeometries(gs)!;
}
const lash = (x: number, y: number, z: number, r: number, h = 0.09) => turn(r, r, h, x, y - h / 2, z, 9);
/** A ground peg leaning away from the pull, and the guy rope to it. */
function guy(poles: THREE.BufferGeometry[], ropes: THREE.BufferGeometry[], from: V3, to: V3) {
  const away = to.clone().sub(from).setY(0).normalize();
  poles.push(rod(to.clone().addScaledVector(away, -0.05).setY(to.y - 0.16), to.clone().addScaledVector(away, 0.07).setY(to.y + 0.2), 0.022, 0.026, 6));
  ropes.push(rod(from, to.clone().addScaledVector(away, 0.045).setY(to.y + 0.13), 0.009, 0.009, 5, 0.03));
}
export interface TentParts { cloth: THREE.BufferGeometry; poles: THREE.BufferGeometry; ropes: THREE.BufferGeometry; r: number; h: number }
/** A ridge tent: two forked poles and a ridge, one great cloth over it sagging between, its hem pegged, a back wall
 *  laced shut and the front flaps tied open. */
export function ridgeTent(seed: number): TentParts {
  const L = 3.5, W = 1.25, H = 1.9, cloth: THREE.BufferGeometry[] = [], poles: THREE.BufferGeometry[] = [], ropes: THREE.BufferGeometry[] = [], NI = 16, NJ = 10;
  const ridge = (z: number) => H - 0.07 * Math.cos(Math.PI * z / L) - 0.02;
  const wall = (s: number, z: number, t: number) => {   // t 0 ridge … 1 hem: the cloth bellies in, and is drawn out at each peg
    const peg = Math.abs(Math.sin(Math.PI * (z / L + 0.5) * 4)), belly = Math.sin(Math.PI * t) * 0.13 * Math.sin(Math.PI * (z / L + 0.5)), w = (noise(seed + s * 3 + Math.round(z * 4)) - 0.5) * 0.025;
    const wr = 0.012 * Math.sin(z * 11 + t * 9 + seed) * Math.sin(Math.PI * t);
    return V(s * (W * t - belly + w * t + wr - 0.05 * peg * t * t), ridge(z) * (1 - t) - belly * 0.4 + (0.03 + 0.09 * peg) * t * t, z * (1 + 0.03 * t));
  };
  for (const s of [-1, 1]) {
    cloth.push(sheet(NI, NJ, (i, j) => wall(s, (i / NI - 0.5) * L, j / NJ), (i, j) => [(i / NI) * L, j / NJ * 2.3], V(s, 0.6, 0)));
    for (let k = 0; k < 5; k++) { const z = (k / 4 - 0.5) * L, p = wall(s, z, 1); guy(poles, ropes, p, V(s * (W + 0.3), 0, z * 1.06)); }
  }
  // back: closed; front: two flaps rolled to the poles
  cloth.push(sheet(8, 8, (i, j) => { const t = j / 8, a = wall(-1, -L / 2, t), b = wall(1, -L / 2, t), u = i / 8; return a.lerp(b, u).add(V(0, 0, -0.05 * Math.sin(Math.PI * u) * Math.sin(Math.PI * t) + 0.02 * Math.sin(u * 19 + seed) * t)); }, (i, j) => [i / 8 * 2.4 * j / 8, j / 8 * 1.9], V(0, 0, -1)));
  for (const s of [-1, 1]) cloth.push(sheet(8, 9, (i, j) => { const t = j / 9, u = i / 8, e = wall(s, L / 2, t), inn = 0.62 * t * (1 - 0.35 * Math.sin(Math.PI * t)); return V(e.x - s * inn * u * W * 0.75, e.y, e.z + 0.16 * u * t + 0.05 * Math.sin(u * 15 + seed) * t * u); }, (i, j) => [i / 8 * 0.7, j / 9 * 1.9], V(0, 0, 1)));
  poles.push(rod(V(0, H - 0.01, -L / 2 - 0.28), V(0, H - 0.01, L / 2 + 0.28), 0.04, 0.034));
  for (const s of [-1, 1]) {
    const z = s * (L / 2 + 0.1);
    for (const x of [-1, 1]) poles.push(rod(V(x * 0.42, -0.12, z + s * 0.05), V(-x * 0.09, H + 0.22, z), 0.038, 0.028));   // crossed shear legs
    ropes.push(lash(0, H + 0.02, z, 0.075, 0.12)); guy(poles, ropes, V(0, H, s * (L / 2 + 0.24)), V(0.1 * s, 0, s * (L / 2 + 1.45)));
  }
  return { cloth: mergeGeometries(cloth)!, poles: mergeGeometries(poles)!, ropes: mergeGeometries(ropes)!, r: 1.9, h: H };
}
/** A pole tent: seven poles lashed at the head, cloth wound round them and sagging between, the smoke gap at the top,
 *  a doorway with its flap thrown back, stones along the hem. */
export function poleTent(seed: number): TentParts & { stones: THREE.BufferGeometry } {
  const R = 1.95, H = 2.55, N = 9, cloth: THREE.BufferGeometry[] = [], poles: THREE.BufferGeometry[] = [], ropes: THREE.BufferGeometry[] = [], stones: THREE.BufferGeometry[] = [];
  const NI = N * 6, NJ = 10, door = 0.36, full = Math.PI * 2 - door;   // the door faces +z
  const at = (a: number, t: number) => {
    const c = (a / (Math.PI * 2)) * N, between = Math.abs(Math.sin(Math.PI * c)), sag = between * 0.17 * Math.sin(Math.PI * Math.min(1, t * 0.95 + 0.04)), fold = 0.012 * Math.sin(a * 41 + t * 6 + seed) * t;
    const r = R * (0.075 + 0.925 * t) * 0.98 - sag + fold; return V(Math.sin(a) * r, H * (1 - t) - sag * 0.25 + 0.05 * between * t ** 6 + 0.02, Math.cos(a) * r);
  };
  cloth.push(sheetAny(NI, NJ, (i, j) => { const t = j / NJ, open = door * (0.25 + 0.75 * t); return at(open / 2 + (Math.PI * 2 - open) * i / NI, t); }, (i, j) => [i / NI * full * R * (0.3 + 0.7 * j / NJ), j / NJ * 3.2]));
  cloth.push(sheet(6, 8, (i, j) => { const t = 0.25 + 0.75 * j / 8, p = at(door * (0.25 + 0.75 * t) / 2 + 0.1 * i / 6 * 4 * t, t); return p.multiplyScalar(1.035 + 0.02 * Math.sin(i * 1.7 + seed)).setY(p.y); }, (i, j) => [i / 6 * 0.7, j / 8 * 2], V(0.4, 0.3, 1)));
  for (let k = 0; k < N; k++) {
    const a = (k / N) * Math.PI * 2 + (k === 0 ? 0.2 : 0), d = V(Math.sin(a), 0, Math.cos(a)), over = 0.32 + noise(k + seed) * 0.3, s = R * 0.985;
    poles.push(rod(V(d.x * s, -0.1, d.z * s), V(-d.x * 0.075 * over, H + over, -d.z * 0.075 * over), 0.036, 0.022));
    if (k) stones.push(pebble(0.1 + noise(k * 3 + seed) * 0.07, k + seed, 0.7).translate(d.x * (R + 0.09), 0.05, d.z * (R + 0.09)));
  }
  ropes.push(lash(0, H + 0.02, 0, 0.12, 0.13)); ropes.push(rod(V(0.36, 1.5, 0.75), V(1.0, 1.25, 1.1), 0.007, 0.007, 5, 0.02));
  return { cloth: mergeGeometries(cloth)!, poles: mergeGeometries(poles)!, ropes: mergeGeometries(ropes)!, stones: mergeGeometries(stones)!, r: 1.95, h: H };
}
/** A sheet that wraps right round (no single outward side): faces turned away from the axis. */
function sheetAny(ni: number, nj: number, P: (i: number, j: number) => V3, UV: (i: number, j: number) => [number, number]) {
  const g = sheet(ni, nj, P, UV, V(0, 1, 0)); return g;
}
/** The field curtain round the fire's windward side: cloth in five lengths looped along a rope between stakes, in folds,
 *  its foot free of the grass. Runs along x, w wide. */
export function curtain(w: number, seed: number) {
  const n = Math.max(2, Math.round(w / 1.8)), H = 1.75, poles: THREE.BufferGeometry[] = [], ropes: THREE.BufferGeometry[] = [];
  const top = (x: number) => { const u = (x / w + 0.5) * n; return H - 0.075 * Math.abs(Math.sin(Math.PI * u)) ** 0.8; };
  const cloth = sheet(n * 16, 8, (i, j) => { const x = (i / (n * 16) - 0.5) * w, t = j / 8; return V(x, top(x) - 0.05 - t * 1.52 + 0.012 * Math.sin(x * 5 + seed) * t, (0.035 + 0.045 * t) * Math.sin(x * 8.6 + seed + 0.6 * Math.sin(x * 2.1)) + 0.07 * t * Math.sin(x * 1.3 + seed)); }, (i, j) => [i / (n * 16) * w * 1.08, 1 - j / 8], V(0, 0, 1));
  for (let k = 0; k <= n; k++) {
    const x = (k / n - 0.5) * w; poles.push(rod(V(x, -0.25, -0.03), V(x + (noise(k + seed) - 0.5) * 0.06, H + 0.3, -0.03), 0.03, 0.024)); ropes.push(lash(x, H, -0.03, 0.042, 0.06));
    if (k) ropes.push(rod(V((((k - 1) / n) - 0.5) * w, H, -0.03), V(x, H, -0.03), 0.009, 0.009, 5, 0.075));
  }
  for (let i = 0; i <= n * 6; i++) { const x = (i / (n * 6) - 0.5) * w * 0.995; ropes.push(new THREE.TorusGeometry(0.035, 0.008, 4, 8).rotateY(1.2).translate(x, top(x) - 0.03, -0.01).toNonIndexed()); }
  for (const s of [-1, 1]) guy(poles, ropes, V(s * w / 2, H, -0.03), V(s * (w / 2 + 1.1), 0, 0.1));
  return { cloth, poles: mergeGeometries(poles)!, ropes: mergeGeometries(ropes)! };
}
/** The torch rack: two pairs of crossed stakes and a bar, torches leaning on it. */
export function torchRack() {
  const poles: THREE.BufferGeometry[] = [], heads: THREE.BufferGeometry[] = [], ropes: THREE.BufferGeometry[] = [];
  for (const x of [-0.42, 0.42]) { for (const s of [-1, 1]) poles.push(rod(V(x, -0.12, s * 0.3), V(x, 1.08, -s * 0.07), 0.026, 0.021)); ropes.push(lash(x, 0.9, 0, 0.05, 0.08)); }
  poles.push(rod(V(-0.58, 0.955, 0), V(0.58, 0.955, 0), 0.024));
  for (let i = 0; i < 4; i++) { const x = -0.3 + i * 0.2, b = V(x + (noise(i) - 0.5) * 0.1, 0.0, 0.42), t = V(x, 1.03, 0.02), d = t.clone().sub(b).normalize(); poles.push(rod(b, t.clone().addScaledVector(d, 0.1), 0.017, 0.02, 6)); heads.push(rod(t.clone().addScaledVector(d, 0.05), t.clone().addScaledVector(d, 0.24), 0.04, 0.046, 8)); }
  return { poles: mergeGeometries(poles)!, ropes: mergeGeometries(ropes)!, heads: mergeGeometries(heads)! };
}
/** The fire: a ring of stones sunk in the ash, split logs leaning in, an iron pot hung from three poles. */
export function firePit(seed: number) {
  const stones: THREE.BufferGeometry[] = [], logs: THREE.BufferGeometry[] = [], poles: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 12; i++) { const a = i / 12 * 6.283, r = 0.13 + noise(i + seed) * 0.06; stones.push(pebble(r, i + seed * 3, 0.72).translate(Math.sin(a) * 0.74, 0.04, Math.cos(a) * 0.74)); }
  for (let i = 0; i < 7; i++) { const a = i / 7 * 6.283 + seed, o = 0.5 + noise(i * 2 + seed) * 0.12; logs.push(rod(V(Math.sin(a) * o, 0.03, Math.cos(a) * o), V(-Math.sin(a) * 0.07, 0.34, -Math.cos(a) * 0.07), 0.055, 0.045, 7)); }
  for (let k = 0; k < 3; k++) { const a = k / 3 * 6.283 + 0.4; poles.push(rod(V(Math.sin(a) * 0.98, -0.08, Math.cos(a) * 0.98), V(-Math.sin(a) * 0.05, 2.0, -Math.cos(a) * 0.05), 0.026, 0.02)); }
  const iron = [rod(V(0, 1.9, 0), V(0, 1.2, 0), 0.008, 0.008, 5), new THREE.LatheGeometry([[0, 0.72], [0.12, 0.73], [0.2, 0.8], [0.225, 0.92], [0.2, 1.02], [0.21, 1.05], [0.185, 1.05], [0.18, 0.9], [0, 0.8]].map(([r, y]) => new THREE.Vector2(r, y)), 18).toNonIndexed(), new THREE.TorusGeometry(0.19, 0.008, 5, 16, Math.PI).translate(0, 1.03, 0).toNonIndexed()];
  return { stones: mergeGeometries(stones)!, logs: mergeGeometries(logs)!, poles: mergeGeometries(poles)!, ropes: lash(0, 1.92, 0, 0.055, 0.09), iron: mergeGeometries(iron)! };
}
/** A nobori: a long narrow flag held along its top and one side by a crosspiece and the pole. */
export function nobori(seed: number) {
  const H = 3.9, cloth = sheet(6, 24, (i, j) => { const u = i / 6, t = j / 24; return V(0.05 + u * 0.46 - 0.03 * u * t, H - 0.15 - t * 2.3, 0.075 * u * Math.sin(t * 7.5 + seed) * (0.3 + t) + 0.02 * u * Math.sin(t * 19)); }, (i, j) => [i / 6, 1 - j / 24], V(0, 0, 1));
  const ropes = Array.from({ length: 9 }, (_, i) => lash(0.012, H - 0.2 - i * 0.28, 0, 0.034, 0.03));
  return { cloth, poles: mergeGeometries([rod(V(0, -0.35, 0), V(0, H, 0), 0.032, 0.022), rod(V(-0.05, H - 0.12, 0), V(0.54, H - 0.12, 0), 0.012)])!, ropes: mergeGeometries(ropes)! };
}
/** A straw rice bale (tawara) lying along z, its ends plugged with straw rounds, roped in five places. */
export function riceBale() {
  const L = 0.76, R = 0.21, straw = new THREE.LatheGeometry([[0, -L / 2 + 0.03], [0.12, -L / 2 + 0.01], [0.185, -L / 2], [R, -L / 2 + 0.05], [R * 1.02, -0.15], [R * 0.97, 0], [R * 1.02, 0.15], [R, L / 2 - 0.05], [0.185, L / 2], [0.12, L / 2 - 0.01], [0, L / 2 - 0.03]].map(([r, y]) => new THREE.Vector2(r, y)), 18).rotateX(Math.PI / 2).toNonIndexed();
  return { straw, rope: mergeGeometries([-0.3, -0.15, 0, 0.15, 0.3].map((z) => new THREE.TorusGeometry(R + 0.008, 0.011, 5, 20).translate(0, 0, z).toNonIndexed()))! };
}
