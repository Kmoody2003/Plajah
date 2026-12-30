// What grows and stands between the courses (region/landscape.json, tools/plan_landscape.py): the riverfront park's footpaths and basin promenades with their
// benches and lamps, the vineyard round Vintner's Vale and its estate, the gorse of Strait Point, its light and the keepers' cottages.
// The homes, drives, car parks and trees of the same plan go through the town's own systems (region.ts).
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Kit, mat, seeded } from './library/kit';
import { bench, promenadeLamp } from './library/civic';
import { propField, ribbon, type Place } from './propField';
import type { Lamp } from './nightLamps';

export interface LandscapeData {
  homes: Record<string, unknown>[]; drives: { kind: string; half: number; xz: number[][] }[]; lots: number[][]; trees: number[][];
  paths: { kind: string; w: number; xz: number[][] }[]; benches: number[][]; lamps: number[][]; vines: number[][]; gorse: number[][];
  farm: { kind: string; x: number; z: number; w: number; d: number; rot: number }[];
}
export interface LandscapeBuild { group: THREE.Group; fields: { group: THREE.Group; far: number; shadow: number }[]; decks: THREE.Mesh[]; lamps: Lamp[]; solids: { x: number; z: number; hw: number; hd: number; rot: number }[]; stats: Record<string, number> }

const STONE = 0xcdbf9f, TILE = 0xa85a3a, WHITE = 0xf1ece0, SHUTTER = 0x4f6b66, OAK = 0x5b4531, GLASS = 0x2b3f4a;

/** a 6 m length of trellised vines: leafy wall over bare stems and end posts, lit from above and dark at the foot (along local x) */
function vineRow(leaf: THREE.Material): THREE.Group {
  const r = seeded(41), pos: number[] = [], uv: number[] = [], idx: number[] = [], N = 5, ring = [[-0.16, 0.62], [-0.34, 1.05], [-0.2, 1.62], [0.02, 1.84], [0.22, 1.6], [0.33, 1.02], [0.15, 0.62]];
  for (let i = 0; i <= N; i++) { const end = i === 0 || i === N, x = -3 + i * 6 / N; ring.forEach(([z, y], j) => { const k = end ? 0 : 1; pos.push(x + k * (r() - 0.5) * 0.3, y + k * (r() - 0.5) * 0.26, z * (1 + k * (r() - 0.5) * 0.7)); uv.push(x / 1.7, j * 0.34); }); }
  const w = ring.length; for (let i = 0; i < N; i++) for (let j = 0; j + 1 < w; j++) { const a = i * w + j, b = a + w; idx.push(a, a + 1, b, a + 1, b + 1, b); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
  const out = new THREE.Group(), k = new Kit('vine-row'), wood = mat(OAK, 0.95); out.add(new THREE.Mesh(g, leaf));
  k.slab(-2.9, 0, 0, 0.09, 1.95, 0.09, wood); for (const x of [-1.6, 0.1, 1.7]) k.slab(x, 0, 0, 0.06, 0.75, 0.06, wood); out.add(k.g); return out;
}
/** a gorse bush: a lumpy dark mound, its top in yellow flower */
function gorseBush(seed: number, leaf: THREE.Material, bloom: THREE.Material): THREE.Group {
  const r = seeded(seed), out = new THREE.Group();
  const lump = (n: number, y: number, s: number, m: THREE.Material): void => { const gs: THREE.BufferGeometry[] = []; for (let i = 0; i < n; i++) { const a = r() * 6.28, d = r() * 0.75, g = new THREE.IcosahedronGeometry(s * (0.75 + r() * 0.5), 0); g.scale(1, 0.72, 1); g.rotateY(r() * 3); g.translate(Math.cos(a) * d, y + (r() - 0.5) * 0.2, Math.sin(a) * d); gs.push(g); } out.add(new THREE.Mesh(mergeGeometries(gs)!, m)); };
  lump(3, 0.42, 0.72, leaf); lump(3, 0.92, 0.3, bloom); return out;
}
/** a stone farm building under a pantiled roof: walls, quoins, shuttered windows and a door on the front (+z) */
function farmhouse(kind: string, w: number, d: number): THREE.Group {
  const k = new Kit('estate-' + kind), s = mat(STONE, 0.95), t = mat(TILE, 0.88), q = mat(0xe2d8c0, 0.9), g = mat(GLASS, 0.12, 0.4), sh = mat(SHUTTER, 0.8), o = mat(OAK, 0.9), long = w >= d, L = Math.max(w, d), D = Math.min(w, d), y = kind === 'house' ? 7.2 : kind === 'cellar' ? 4 : 5.4, ry = long ? 0 : Math.PI / 2, P = new THREE.Group();
  k.slab(0, -0.6, 0, L + 0.4, 0.9, D + 0.4, q); k.slab(0, 0.3, 0, L, y, D, s); k.gable(0, y + 0.3, 0, D + 1.2, L + 1, D * 0.27, t, Math.PI / 2);
  for (const e of [-1, 1]) for (const f of [-1, 1]) k.slab(e * L / 2, 0.3, f * D / 2, 0.55, y, 0.55, q);
  const bays = Math.max(3, Math.round(L / 4.4));
  for (let i = 0; i < bays; i++) for (const f of [-1, 1]) {
    const x = (i - (bays - 1) / 2) * (L / bays), mid = i === (bays - 1) >> 1;
    if (kind === 'house' || kind === 'cellar') { for (let fl = 0; fl < (kind === 'house' ? 2 : 1); fl++) { if (mid && f > 0 && !fl) { k.slab(x, 0.3, f * D / 2, 1.8, 2.9, 0.24, q); k.slab(x, 0.3, f * (D / 2 + 0.06), 1.25, 2.5, 0.2, o); continue; }
      const wy = 1.3 + fl * 3.3; k.slab(x, wy - 0.12, f * D / 2, 1.5, 0.12, 0.3, q); k.slab(x, wy, f * (D / 2 + 0.02), 1.1, 1.7, 0.1, g); for (const e of [-1, 1]) k.slab(x + e * 0.86, wy, f * (D / 2 + 0.06), 0.56, 1.7, 0.09, sh); } }
    else if (i % 2 === 0) { k.slab(x, 0.3, f * D / 2, 3.4, 3.7, 0.24, q); k.slab(x, 0.3, f * (D / 2 + 0.06), 2.8, 3.3, 0.2, o); } else k.slab(x, 3.1, f * (D / 2 + 0.02), 1, 1, 0.1, g);
  }
  if (kind === 'house') { k.slab(-L * 0.3, y, 0, 1.1, D * 0.27 + 2.2, 0.9, q); k.slab(L * 0.32, y, 0, 1.1, D * 0.27 + 2.2, 0.9, q); k.slab(L / 2 - 2.6, 0, 0, 5.6, 10.6, 5.6, s); k.cyl(L / 2 - 2.6, 10.6, 0, 4.4, 2.4, t, 4, 0.1).rotation.y = Math.PI / 4; }
  k.g.rotation.y = ry; P.add(k.g); return P;
}
/** the light on Strait Point: a white tapering tower with one red band, a railed gallery, a glazed lantern */
function straitLight(): THREE.Group {
  const k = new Kit('strait-point-light'), w = mat(WHITE, 0.85), r = mat(0xa8322a, 0.8), i = mat(0x25282b, 0.5, 0.6), g = mat(0xffe9b8, 0.2, 0, 0xffd98a), s = mat(STONE, 0.95);
  k.cyl(0, -1.5, 0, 4.6, 2.3, s, 24); k.cyl(0, 0.8, 0, 3.1, 9.2, w, 24, 2.65); k.cyl(0, 10, 0, 2.65, 5, r, 24, 2.4); k.cyl(0, 15, 0, 2.4, 6.4, w, 24, 2.1); k.cyl(0, 21.4, 0, 3.1, 0.35, i, 24);
  for (let q = 0; q < 16; q++) { const a = q * Math.PI / 8; k.slab(Math.sin(a) * 2.95, 21.75, Math.cos(a) * 2.95, 0.06, 1.05, 0.06, i); } k.cyl(0, 22.75, 0, 3, 0.07, i, 24); k.cyl(0, 21.75, 0, 1.6, 0.8, w, 16); k.cyl(0, 22.5, 0, 1.45, 2.3, g, 12); k.cyl(0, 24.8, 0, 1.85, 1.5, r, 16, 0.25); k.cyl(0, 26.3, 0, 0.05, 1.5, i, 6);
  k.slab(0, 0.8, 3.0, 1.2, 2.3, 0.4, r); for (const y of [6.5, 12, 17.5]) k.slab(0, y, 2.72 - y * 0.025, 0.7, 1.2, 0.25, mat(GLASS, 0.12, 0.4)); return k.g;
}
/** a whitewashed keeper's cottage: slate roof, gable chimneys, a red door (front +z) */
function cottage(w: number, d: number): THREE.Group {
  const k = new Kit('keepers-cottage'), s = mat(WHITE, 0.92), t = mat(0x4a4e52, 0.92), g = mat(GLASS, 0.12, 0.4), r = mat(0xa8322a, 0.8); k.slab(0, -0.8, 0, w, 3.9, d, s); k.gable(0, 3.1, 0, d + 0.8, w + 0.5, 2.7, t, Math.PI / 2);
  for (const e of [-1, 1]) { k.slab(e * (w / 2 - 0.6), 3.4, 0, 0.9, 3.4, 1.1, s); for (const f of [-1, 1]) k.slab(e * w * 0.28, 1, f * d / 2, 1.1, 1.2, 0.12, g); } k.slab(0, 0, d / 2, 1, 2.1, 0.14, r); return k.g;
}

export function* buildLandscapeSteps(D: LandscapeData, o: { ground: (x: number, z: number) => number; leaf: THREE.Texture; pave: THREE.Material; board: THREE.Material; lean: boolean }): Generator<void, LandscapeBuild> {
  const group = new THREE.Group(); group.name = 'landscape'; const fields: LandscapeBuild['fields'] = [], decks: THREE.Mesh[] = [], solids: LandscapeBuild['solids'] = [], y = o.ground;
  // the paths: draped on the lawn, a hand's breadth proud of it, edges turned down into the grass
  for (const p of D.paths) {
    yield;
    const st = p.xz.map((q, i) => { const a = p.xz[Math.max(0, i - 1)], b = p.xz[Math.min(p.xz.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / l, nz = (b[0] - a[0]) / l, h = p.w / 2;
      return ([-h - 0.12, -h, 0, h, h + 0.12] as number[]).map((u, j): [number, number, number] => { const X = q[0] + nx * u, Z = q[1] + nz * u; return [X, y(X, Z) + (j === 0 || j === 4 ? -0.12 : 0.1), Z]; }); });
    const m = ribbon(st, p.kind === 'basin' ? o.board : o.pave, 3); if (m) { m.name = 'park-path'; group.add(m); decks.push(m); }
  }
  const at = (l: number[]): Place => [l[0], y(l[0], l[1]) + 0.02, l[1], l[2]];
  yield; const lampAt = D.lamps.map(at); group.add(propField('park-lamps', promenadeLamp(), lampAt), propField('park-benches', bench(), D.benches.map(at)));
  const leaf = new THREE.MeshStandardMaterial({ map: o.leaf, color: 0xdfe8b4, roughness: 0.85, side: THREE.DoubleSide }), dark = new THREE.MeshStandardMaterial({ map: o.leaf, color: 0x9fb08a, roughness: 0.9 }), bloom = new THREE.MeshStandardMaterial({ map: o.leaf, color: 0xffe23c, emissive: 0x3a2c00, roughness: 0.85 });
  yield; const V = D.vines.filter((_, i) => !o.lean || i % 2 === 0), vines = propField('vines', vineRow(leaf), V.map((v): Place => [v[0], y(v[0], v[1]) - 0.04, v[1], v[2], 1]), { cell: 160, shadow: false }); fields.push({ group: vines, far: o.lean ? 420 : 850, shadow: 0 });
  for (let k = 0; k < 3; k++) yield void fields.push({ group: propField('gorse-' + k, gorseBush(5 + k * 9, dark, bloom), D.gorse.filter((_, i) => i % 3 === k && (!o.lean || i % 2 === 0)).map((v, i): Place => [v[0], y(v[0], v[1]) - 0.15, v[1], i * 1.7, v[2]]), { cell: 220, shadow: false }), far: o.lean ? 260 : 520, shadow: 0 });
  for (const f of fields) group.add(f.group);
  for (const f of D.farm) {
    yield;
    const g = f.kind === 'light' ? straitLight() : f.kind === 'cottage' ? cottage(f.w, f.d) : farmhouse(f.kind, f.w, f.d); let lo = 1e9; const c = Math.cos(f.rot), s = Math.sin(f.rot);
    for (const u of [-1, 0, 1]) for (const v of [-1, 0, 1]) lo = Math.max(lo === 1e9 ? -1e9 : lo, y(f.x + c * u * f.w / 2 + s * v * f.d / 2, f.z - s * u * f.w / 2 + c * v * f.d / 2)); g.position.set(f.x, lo, f.z); g.rotation.y = f.rot; group.add(g); solids.push({ x: f.x, z: f.z, hw: f.w / 2, hd: f.d / 2, rot: f.rot });
  }
  return { group, fields, decks, solids, lamps: lampAt.map((l) => ({ x: l[0], y: l[1] + 4.8, z: l[2], r: 1, g: 0.8, b: 0.55, range: 14 })), stats: { paths: D.paths.length, benches: D.benches.length, lamps: D.lamps.length, vines: V.length, gorse: D.gorse.length, buildings: D.farm.length } };
}
