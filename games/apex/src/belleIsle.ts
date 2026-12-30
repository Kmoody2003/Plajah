// Belle Isle: the island park in the strait, laid out as the real one is (OpenStreetMap, ODbL: region/belle_isle.json, its roads in district_roads.json).
// Its landmarks are built to their own designs, not copied from any model: the Scott Memorial Fountain on the western point, the Casino's verandas, the
// Aquarium and the Conservatory's glass dome side by side, the Peace Carillon, the Boat House, the marble Livingstone lighthouse at the eastern tip and
// the MacArthur Bridge's long run of arches. Everything else is what a park has: picnic shelters, comfort stations, courts, a beach.
import * as THREE from 'three';
import { Kit, mat, seeded } from './library/kit';
import { bench } from './library/civic';
import { propField, type Place } from './propField';
import type { ScenicRoad } from './scenicRoads';

export interface IsleData { buildings: { name: string | null; kind: string; x: number; z: number; w: number; d: number; rotY: number }[]; courts: { kind: string; sport: string | null; pts: number[][] }[]; beach: number[][][]; woods: number[][][] }
export interface IsleBuild { group: THREE.Group; solids: { x: number; z: number; hw: number; hd: number; rot: number; h: number }[]; trees: number[][]; counts: Record<string, number> }

const MARBLE = 0xe9e6de, LIMESTONE = 0xd9ceb4, BRICK = 0x7d5447, TILE = 0x9c5136, STUCCO = 0xefe6d2, COPPER = 0x6f9f8b, GLASS = 0x9fc3bd, SLATE = 0x4a4e52, TIMBER = 0x7c5c3e;

/** the Scott Fountain: three marble basins one above another in a wide lower bowl, spouts round the rims, a jet at the crown (about 26 m across) */
export function scottFountain(): THREE.Group {
  const k = new Kit('scott-fountain'), m = mat(MARBLE, 0.55), w = mat(0x4f7f95, 0.05, 0.2), j = mat(0xe6f3f8, 0.1, 0, 0x54707c);
  k.cyl(0, -1.6, 0, 19.3, 1.62, mat(LIMESTONE, 0.9), 48);                                  // the podium's footing: the lawn falls away toward the river
  k.cyl(0, 0, 0, 19, 0.25, m, 48); k.cyl(0, 0.25, 0, 17.5, 0.25, m, 48); k.cyl(0, 0.5, 0, 13, 0.9, m, 48); k.cyl(0, 1.2, 0, 12.3, 0.25, w, 48);
  k.cyl(0, 0.5, 0, 7.4, 2.0, m, 32, 7.0); k.cyl(0, 2.4, 0, 6.4, 0.22, w, 32); k.cyl(0, 2.4, 0, 3.4, 2.2, m, 24, 2.6); k.cyl(0, 4.5, 0, 2.6, 0.7, m, 28, 4.4); k.cyl(0, 5.05, 0, 4.0, 0.2, w, 28);
  k.cyl(0, 5.2, 0, 1.2, 2.2, m, 16, 0.8); k.cyl(0, 7.3, 0, 1.0, 0.5, m, 20, 2.1); k.cyl(0, 7.7, 0, 0.14, 6.4, j, 8, 0.04);
  for (let i = 0; i < 16; i++) { const a = i * Math.PI / 8, s = Math.sin(a), c = Math.cos(a); k.beam([s * 4.3, 5.2, c * 4.3], [s * 6.0, 2.6, c * 6.0], 0.05, j); if (i % 2) k.beam([s * 12.2, 1.5, c * 12.2], [s * 8.6, 3.1, c * 8.6], 0.05, j); else { k.slab(s * 12.6, 1.4, c * 12.6, 0.9, 1.3, 1.6, m, a); k.sphere(s * 12.6, 3.0, c * 12.6, 0.45, m, 10); } }
  return k.g;
}
/** the Casino: a long two-storey hall ringed by arcaded verandas, corner towers with tiled caps, a central lantern (length along local x) */
function casino(L: number, D: number): THREE.Group {
  const k = new Kit('belle-isle-casino'), s = mat(STUCCO, 0.9), t = mat(TILE, 0.85), g = mat(0x2b3f4a, 0.12, 0.4), l = mat(LIMESTONE, 0.88);
  k.slab(0, 0, 0, L, 0.7, D, l); k.slab(0, 0.7, 0, L - 9, 8.2, D - 9, s); k.gable(0, 8.9, 0, L - 7, D - 7, 3.4, t);
  for (const y of [0.7, 4.8]) { k.slab(0, y + 3.7, 0, L, 0.4, D, l); for (const e of [-1, 1]) { for (let x = -L / 2 + 1; x <= L / 2 - 0.9; x += (L - 2) / 12) k.cyl(x, y, e * (D / 2 - 0.6), 0.24, 3.7, s, 10); for (let z = -D / 2 + 4; z < D / 2 - 2; z += 4) k.cyl(e * (L / 2 - 0.6), y, z, 0.24, 3.7, s, 10); k.slab(0, y + 0.95, e * (D / 2 - 0.6), L - 2, 0.1, 0.1, s); } for (let x = -L / 2 + 8; x < L / 2 - 6; x += 5) for (const e of [-1, 1]) k.slab(x, y + 0.4, e * (D / 2 - 4.45), 2.6, 2.6, 0.12, g); }
  for (const x of [-1, 1]) for (const z of [-1, 1]) { k.slab(x * (L / 2 - 3.5), 0.7, z * (D / 2 - 3.5), 6, 11.2, 6, s); k.cyl(x * (L / 2 - 3.5), 11.9, z * (D / 2 - 3.5), 4.7, 2.8, t, 4, 0.2).rotation.y = Math.PI / 4; k.slab(x * (L / 2 - 3.5), 9.4, z * (D / 2 - 0.45), 2.6, 1.8, 0.1, g); }
  k.slab(0, 11.4, 0, 6, 3, 6, s); k.cyl(0, 14.4, 0, 4.6, 2.6, t, 4, 0.2).rotation.y = Math.PI / 4; return k.g;
}
let glassMat: THREE.MeshStandardMaterial | null = null;
/** greenhouse glass: seen through, with a sky sheen */
function clearGlass(): THREE.MeshStandardMaterial { return glassMat ??= new THREE.MeshStandardMaterial({ color: GLASS, roughness: 0.08, metalness: 0.35, transparent: true, opacity: 0.34, depthWrite: false, side: THREE.DoubleSide }); }
/** the Conservatory: a great glass dome over the palm house and a lower glazed wing either side (length along local x) */
function conservatory(L: number): THREE.Group {
  const k = new Kit('whitcomb-conservatory'), g = clearGlass(), leaf = mat(0x35602f, 0.9), trunk = mat(0x6b5640, 0.9), r = mat(0xf0f0ea, 0.5, 0.3), b = mat(LIMESTONE, 0.88), W = L / 2 - 12;
  k.slab(0, 0, 0, L, 0.9, 15, b); for (const s of [-1, 1]) { const x = s * (12 + W / 2); k.slab(x, 0.9, 0, W, 4.4, 13, g); k.gable(x, 5.3, 0, W, 13.4, 3.6, g); for (let q = -W / 2; q <= W / 2 + .01; q += 2.4) { for (const e of [-1, 1]) { k.slab(x + q, 0.9, e * 6.55, 0.12, 4.4, 0.12, r); k.beam([x + q, 5.3, e * 6.7], [x + q, 8.95, 0], 0.06, r); } } k.slab(x, 5.2, 0, W + .2, 0.2, 13.4, r); }
  k.cyl(0, 0, 0, 13.2, 1.1, b, 16); k.cyl(0, 1.1, 0, 12.4, 9.5, g, 16); k.cyl(0, 10.4, 0, 12.8, 0.45, r, 16); k.dome(0, 10.8, 0, 12.2, 10, g); k.cyl(0, 20.4, 0, 1.7, 2.2, g, 12); k.dome(0, 22.6, 0, 1.9, 1.6, r);
  for (let i = 0; i < 16; i++) { const a = i * Math.PI / 8, s = Math.sin(a), c = Math.cos(a); k.slab(s * 12.4, 1.1, c * 12.4, 0.22, 9.4, 0.22, r, a); for (let q = 0; q < 5; q++) { const e0 = q * Math.PI / 10.4, e1 = (q + 1) * Math.PI / 10.4; k.beam([s * Math.cos(e0) * 12.3, 10.8 + Math.sin(e0) * 10.05, c * Math.cos(e0) * 12.3], [s * Math.cos(e1) * 12.3, 10.8 + Math.sin(e1) * 10.05, c * Math.cos(e1) * 12.3], 0.08, r); } }
  // what grows inside shows through the glass: tall palms under the dome, beds of ferns and tropicals down the wings
  const r2 = seeded(41); for (let i = 0; i < 9; i++) { const a = i * 2.4, d = i ? 3 + r2() * 5.5 : 0, h = 7 + r2() * 6 - d * 0.35, x = Math.sin(a) * d, z = Math.cos(a) * d; k.cyl(x, 0.9, z, 0.2, h, trunk, 6); k.dome(x, 0.5 + h, z, 1.7 + r2() * 0.7, 1.3, leaf); }
  for (const s of [-1, 1]) for (let x = 14; x < L / 2 - 2; x += 2.6) for (const e of [-3.4, 3.4]) k.dome(s * (x + r2()), 0.9, e, 1.2 + r2() * 0.8, 1.4 + r2() * 2.2, leaf);
  k.slab(0, 0.9, 13.4, 5, 4.4, 3.6, b); k.slab(0, 0.9, 15.25, 2.4, 3, 0.1, g); return k.g;
}
/** the Aquarium: a low brick hall with a carved stone gateway under a green copper roof (front +z) */
function aquarium(W: number, D: number): THREE.Group {
  const k = new Kit('belle-isle-aquarium'), b = mat(BRICK, 0.9), c = mat(COPPER, 0.6, 0.3), l = mat(LIMESTONE, 0.88);
  k.slab(0, 0, 0, W, 0.8, D, l); k.slab(0, 0.8, 0, W - 1.4, 5.4, D - 1.4, b); k.gable(0, 6.2, 0, W, D, 3.6, c, 0); 
  k.slab(0, 0, D / 2, 10, 9.4, 2.4, l); k.cyl(0, 0.8, D / 2 + 1.25, 2.6, 0.12, l, 24).rotation.x = 0; k.slab(0, 0.8, D / 2 + 1.24, 4.4, 4.6, 0.1, mat(0x20262a, 0.4)); k.cyl(0, 5.4, D / 2 + 1.2, 2.2, 0.1, mat(0x20262a, 0.4), 24).rotation.x = Math.PI / 2; k.gable(0, 9.4, D / 2, 10.6, 2.8, 2.4, l);
  for (let z = -D / 2 + 5; z < D / 2 - 4; z += 6) for (const e of [-1, 1]) k.slab(e * (W / 2 - 0.68), 2.2, z, 0.1, 2.8, 2.2, mat(0x2b3f4a, 0.12, 0.4)); return k.g;
}
function carillon(): THREE.Group {
  const k = new Kit('peace-carillon'), m = mat(MARBLE, 0.7), b = mat(0x6b5a34, 0.4, 0.7); k.slab(0, 0, 0, 12, 0.4, 12, m); k.slab(0, 0.4, 0, 9, 0.4, 9, m);
  k.slab(0, 0.8, 0, 5.6, 17, 5.6, m); for (const x of [-1, 1]) for (const z of [-1, 1]) k.slab(x * 2.6, 0.8, z * 2.6, 1.1, 23.6, 1.1, m);
  for (const y of [18.8, 21]) for (const e of [-1.4, 0, 1.4]) k.cyl(e, y, 0, 0.55, 0.9, b, 12, 0.25); k.slab(0, 24.2, 0, 6.6, 0.8, 6.6, m); k.slab(0, 25, 0, 4.8, 1.6, 4.8, m); k.slab(0, 26.6, 0, 3, 1.4, 3, m);
  k.slab(0, 0.8, 2.85, 1.8, 3.2, 0.1, mat(0x57452a, 0.5, 0.5)); for (const e of [-1.2, 0, 1.2]) k.slab(e, 6, 2.82, 0.5, 11, 0.06, mat(0xbdb8ab, 0.9)); return k.g;
}
/** the Livingstone lighthouse: a fluted marble shaft on a stepped base under a bronze lantern (the real one is 24 m) */
function lighthouse(): THREE.Group {
  const k = new Kit('livingstone-lighthouse'), m = mat(MARBLE, 0.6), b = mat(0x5d6f5c, 0.45, 0.6); k.cyl(0, 0, 0, 8, 0.4, m, 32); k.cyl(0, 0.4, 0, 5.4, 0.4, m, 32); k.cyl(0, 0.8, 0, 3.2, 1.6, m, 24); k.cyl(0, 2.4, 0, 1.9, 15.2, m, 16, 1.45);
  for (let i = 0; i < 16; i++) { const a = i * Math.PI / 8; k.beam([Math.sin(a) * 1.92, 2.6, Math.cos(a) * 1.92], [Math.sin(a) * 1.48, 17.4, Math.cos(a) * 1.48], 0.13, m); }
  k.cyl(0, 17.6, 0, 1.6, 0.8, m, 24, 2.4); k.cyl(0, 18.4, 0, 1.35, 2.9, mat(0xffe9b8, 0.2, 0, 0xffd98a), 12); k.cyl(0, 21.3, 0, 1.9, 1.5, b, 16, 0.2); k.cyl(0, 22.8, 0, 0.06, 1.4, b, 6); k.slab(0, 0.8, 3.1, 1.2, 2.4, 0.3, b); return k.g;
}
/** a boat house: long white stuccoed wings, a red tiled roof, a square watch tower */
function boatHouse(L: number, D: number): THREE.Group { const k = new Kit('boat-house'), s = mat(0xf1ede2, 0.9), t = mat(TILE, 0.85), g = mat(0x2b3f4a, 0.12, 0.4); k.slab(0, 0, 0, L, 8, D * 0.62, s); k.gable(0, 8, 0, L + 1, D * 0.62 + 1.4, 3, t); k.slab(-L * 0.22, 0, D * 0.3, 7, 16, 7, s); k.cyl(-L * 0.22, 16, D * 0.3, 5.6, 2.8, t, 4, 0.2).rotation.y = Math.PI / 4; for (let x = -L / 2 + 3; x < L / 2 - 1; x += 4) for (const y of [1, 4.8]) for (const e of [-1, 1]) k.slab(x, y, e * (D * 0.31 + 0.03), 1.7, 2.2, 0.1, g); k.slab(0, 3.9, D * 0.42, L * 0.9, 0.25, D * 0.22, mat(TIMBER, 0.85)); return k.g; }
/** the music shell: a stepped half dome over a stage, open to +z */
function shell(): THREE.Group { const k = new Kit('music-shell'), m = mat(0xefe9da, 0.85); k.slab(0, 0, 0, 22, 1.1, 14, mat(LIMESTONE, 0.88)); for (let i = 0; i < 4; i++) for (let q = 0; q < 12; q++) { const R = 10 - i * 1.5, a0 = q * Math.PI / 12, a1 = (q + 1) * Math.PI / 12, z = 4 - i * 3; const b = k.slab(Math.cos((a0 + a1) / 2) * R, 1.1 + Math.sin((a0 + a1) / 2) * R - 0.2, z, 0.5, R * 0.27, 3.1, m); b.rotation.z = (a0 + a1) / 2; } k.cyl(0, 1.1, -6.2, 5.6, 0.3, m, 24); k.slab(0, 1.1, -6.4, 11, 5.6, 0.4, m); return k.g; }
/** a picnic shelter: timber posts, a hipped shingle roof, tables under it */
function shelter(w: number, d: number): THREE.Group { const k = new Kit('picnic-shelter'), t = mat(TIMBER, 0.9), r = mat(SLATE, 0.92); k.slab(0, 0, 0, w, 0.15, d, mat(0xb9b4a8, 0.95)); const nx = Math.max(1, Math.round(w / 5)), nz = Math.max(1, Math.round(d / 5)); for (let i = 0; i <= nx; i++) for (let j = 0; j <= nz; j++) if (i % nx === 0 || j % nz === 0) k.slab(-w / 2 + 0.5 + i * (w - 1) / nx, 0.15, -d / 2 + 0.5 + j * (d - 1) / nz, 0.24, 2.9, 0.24, t); k.gable(0, 3.05, 0, w + 1.4, d + 1.4, Math.min(3.2, Math.min(w, d) * 0.22), r, 0); for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) { const x = -w / 2 + (i + 0.5) * w / nx, z = -d / 2 + (j + 0.5) * d / nz; k.slab(x, 0.85, z, 1.8, 0.07, 0.8, t); k.slab(x, 0.15, z, 0.2, 0.7, 0.5, t); for (const e of [-0.75, 0.75]) k.slab(x, 0.55, z + e, 1.8, 0.06, 0.28, t); } return k.g; }
/** a park building of brick or stucco under a pitched roof, windows along both sides, a door on the front (+z) */
function lodge(w: number, d: number, h: number, seed: number): THREE.Group { const r = seeded(seed), k = new Kit('park-lodge'), wall = mat([BRICK, STUCCO, LIMESTONE][Math.floor(r() * 3)], 0.9), rf = mat([SLATE, TILE][Math.floor(r() * 2)], 0.88), g = mat(0x2b3f4a, 0.12, 0.4), along = w >= d; k.slab(0, 0, 0, w + 0.4, 0.4, d + 0.4, mat(LIMESTONE, 0.9)); k.slab(0, 0.4, 0, w, h, d, wall); k.gable(0, h + 0.4, 0, along ? w + 1 : d + 1, along ? d + 1.2 : w + 1.2, Math.min(4, Math.min(w, d) * 0.28), rf, along ? 0 : Math.PI / 2); for (let y = 1.3; y < h - 0.8; y += 3.4) { for (let x = -w / 2 + 2; x < w / 2 - 1; x += 3.4) for (const e of [-1, 1]) k.slab(x, y, e * (d / 2 + 0.02), 1.3, 1.5, 0.08, g); for (let z = -d / 2 + 2; z < d / 2 - 1; z += 3.4) for (const e of [-1, 1]) k.slab(e * (w / 2 + 0.02), y, z, 0.08, 1.5, 1.3, g); } k.slab(0, 0.4, d / 2 + 0.06, 1.6, 2.4, 0.12, mat(0x3c4a3c, 0.7)); return k.g; }

export function* buildBelleIsleSteps(d: IsleData, o: { ground: (x: number, z: number) => number; water: (x: number, z: number) => boolean; bridge?: ScenicRoad; road: (x: number, z: number, pad: number) => boolean; mats: { sand: THREE.Material; court: THREE.Material } }): Generator<void, IsleBuild> {
  const group = new THREE.Group(); group.name = 'belle-isle'; const solids: IsleBuild['solids'] = [], counts: Record<string, number> = {}, trees: number[][] = [], n = (k: string): void => { counts[k] = (counts[k] ?? 0) + 1; };
  // does any part of a building stand on a carriageway (or a race course between its barriers)?
  const onRoad = (x: number, z: number, ry: number, w: number, dd: number): boolean => {
    const c = Math.cos(ry), s = Math.sin(ry), nu = Math.max(2, Math.ceil(w / 2.5)), nv = Math.max(2, Math.ceil(dd / 2.5));
    for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) { const u = (i / nu - 0.5) * w, v = (j / nv - 0.5) * dd; if (o.road(x + c * u + s * v, z - s * u + c * v, 0.8)) return true; }
    return false;
  };
  const put = (g: THREE.Object3D, x: number, z: number, ry: number, w: number, dd: number, h: number, kind: string): void => {
    // the map's small huts (two ticket booths by Sunset Drive) stood in the road as the game draws it: such a building steps back off it, or stays out
    if (onRoad(x, z, ry, w, dd)) {
      let to: [number, number] | null = null;
      for (let r = 2; r <= 26 && !to; r += 2) for (let k = 0; k < 16 && !to; k++) { const a = k * Math.PI / 8, X = x + Math.cos(a) * r, Z = z + Math.sin(a) * r; if (!o.water(X, Z) && !onRoad(X, Z, ry, w, dd) && !solids.some((q) => Math.hypot(q.x - X, q.z - Z) < Math.hypot(q.hw, q.hd) + Math.hypot(w, dd) / 2)) to = [X, Z]; }
      n(to ? 'moved off a road' : 'left out: on a road'); if (!to) return; x = to[0]; z = to[1];
    }
    let lo = 1e9; const c = Math.cos(ry), s = Math.sin(ry); for (const u of [-1, 0, 1]) for (const v of [-1, 0, 1]) lo = Math.min(lo, o.ground(x + c * u * w / 2 + s * v * dd / 2, z - s * u * w / 2 + c * v * dd / 2));
    g.position.set(x, Math.max(lo, o.ground(x, z) - 0.5) + 0.02, z); g.rotation.y = ry; group.add(g); solids.push({ x, z, hw: w / 2, hd: dd / 2, rot: ry, h }); n(kind);
  };
  for (const [i, b] of d.buildings.entries()) {
    yield;
    const N = b.name ?? ''; if (o.water(b.x, b.z) && !/Boat|Harbor|Coast/.test(N)) continue;
    if (N === 'fountain') { if (b.w > 10) put(scottFountain(), b.x, b.z, 0, 27, 27, 9, 'fountain'); continue; }
    if (/Casino/.test(N)) put(casino(b.d, b.w), b.x, b.z, b.rotY + Math.PI / 2, b.d, b.w, 14, 'casino');
    else if (/Conservatory/.test(N)) put(conservatory(76), b.x - 32, b.z, 0, 76, 26, 22, 'conservatory');
    else if (/Aquarium/.test(N)) put(aquarium(24, 62), b.x + 10, b.z, b.rotY, 24, 62, 10, 'aquarium');
    else if (/Carillon/.test(N)) put(carillon(), b.x, b.z, b.rotY, 6, 6, 27, 'carillon');
    else if (/Lighthouse/.test(N)) put(lighthouse(), b.x, b.z, b.rotY, 6, 6, 23, 'lighthouse');
    else if (/Shell/.test(N)) put(shell(), b.x, b.z, b.rotY, 22, 14, 11, 'music shell');
    else if (/Coast Guard|Harbor Master/.test(N) || (b.kind === 'yes' && !N && Math.abs(b.x + 5655) < 4)) put(boatHouse(Math.max(b.w, b.d), Math.min(b.w, b.d)), b.x, b.z, b.rotY + (b.w >= b.d ? 0 : Math.PI / 2), Math.max(b.w, b.d), Math.min(b.w, b.d), 12, 'boat house');
    else if (/greenhouse/.test(b.kind)) { for (let q = -2; q <= 2; q++) { const k = new Kit('greenhouse'), g = mat(GLASS, 0.12, 0.25); k.slab(0, 0, 0, 9, 2.6, 58, g); k.gable(0, 2.6, 0, 58, 9.4, 2.4, g, Math.PI / 2); put(k.g, b.x + q * 12.4, b.z, b.rotY, 9, 58, 5, 'greenhouse'); } }
    else if (/Truck Court/.test(N)) continue;
    else if (b.kind === 'roof' || /Shelter/.test(N)) put(shelter(b.w, b.d), b.x, b.z, b.rotY, b.w, b.d, 5, 'shelter');
    else if (/Stables/.test(N)) { for (const [u, v, w, l] of [[0, -28, 80, 14], [-33, 6, 14, 52], [33, 6, 14, 52]]) { const c = Math.cos(b.rotY), s = Math.sin(b.rotY); put(lodge(w, l, 5.4, 11), b.x + c * u + s * v, b.z - s * u + c * v, b.rotY, w, l, 8, 'stables'); } }
    else put(lodge(b.w, b.d, b.w * b.d > 700 ? 7.4 : b.w * b.d > 260 ? 4.6 : 3.1, i + 3), b.x, b.z, b.rotY, b.w, b.d, 8, 'park building');
  }
  // the courts, pitches and the beach: thin coloured ground
  const COL: Record<string, number> = { tennis: 0x3f6f52, racquet: 0x7a8a8f, basketball: 0x8a4b3a, beachvolleyball: 0xd9c493, american_handball: 0x8b8f92 };
  const flat = (pts: number[][], m: THREE.Material, lift: number, name: string): void => {
    const v = pts.map((p) => new THREE.Vector2(p[0], p[1])); if (v.length > 1 && v[0].distanceTo(v[v.length - 1]) < 0.1) v.pop(); if (v.length < 3) return;
    const g = new THREE.BufferGeometry(), ix: number[] = []; for (const t of THREE.ShapeUtils.triangulateShape(v, [])) { const [p, q, r] = t.map((i) => v[i]), dn = (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x) > 0; ix.push(t[0], dn ? t[2] : t[1], dn ? t[1] : t[2]); }
    g.setAttribute('position', new THREE.Float32BufferAttribute(v.flatMap((p) => [p.x, o.ground(p.x, p.y) + lift, p.y]), 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(v.flatMap((p) => [p.x / 5, p.y / 5]), 2)); g.setIndex(ix); g.computeVertexNormals(); const q = new THREE.Mesh(g, m); q.receiveShadow = true; q.name = name; group.add(q); n(name);
  };
  for (const c of d.courts) if (c.kind === 'pitch' && c.sport && COL[c.sport]) flat(c.pts, c.sport === 'beachvolleyball' ? o.mats.sand : mat(COL[c.sport], 0.9), 0.09, 'court');
  for (const b of d.beach) flat(b, o.mats.sand, 0.12, 'beach');
  // the promenade round the fountain's basin and the seats that face it
  const f = d.buildings.find((b) => b.name === 'fountain' && b.w > 10);
  if (f) { const seats: Place[] = []; for (let i = 0; i < 20; i++) { const a = i * Math.PI / 10; seats.push([f.x + Math.sin(a) * 23, o.ground(f.x + Math.sin(a) * 23, f.z + Math.cos(a) * 23), f.z + Math.cos(a) * 23, a + Math.PI]); } group.add(propField('fountain-benches', bench(), seats.filter((q) => !o.road(q[0], q[2], 1)))); }
  // the park's woods: an even canopy over the real woodland outlines (jittered 11 m grid)
  const inside = (p: number[][], x: number, z: number): boolean => { let q = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > z) !== (p[j][1] > z) && x < (p[j][0] - p[i][0]) * (z - p[i][1]) / (p[j][1] - p[i][1]) + p[i][0]) q = !q; return q; };
  const r = seeded(1883);
  for (const w of d.woods) { yield; const xs = w.map((p) => p[0]), zs = w.map((p) => p[1]); for (let x = Math.min(...xs); x < Math.max(...xs); x += 11) for (let z = Math.min(...zs); z < Math.max(...zs); z += 11) { const X = x + r() * 7, Z = z + r() * 7; if (inside(w, X, Z) && !o.water(X, Z) && !o.road(X, Z, 5) && !solids.some((s) => Math.hypot(s.x - X, s.z - Z) < Math.max(s.hw, s.hd) + 5)) trees.push([X, Z, 0, r(), 0.75 + r() * 0.45]); } }
  // the MacArthur Bridge: spandrel walls over nineteen segmental arches, a balustrade and lamps, under the road's own deck
  if (o.bridge) {
    const B = o.bridge, cum = [0]; for (let i = 1; i < B.xz.length; i++) cum.push(cum[i - 1] + Math.hypot(B.xz[i][0] - B.xz[i - 1][0], B.xz[i][1] - B.xz[i - 1][1]));
    const at = (s: number): { x: number; z: number; y: number; nx: number; nz: number } => { let i = 1; while (i < cum.length - 1 && cum[i] < s) i++; const t = (s - cum[i - 1]) / (cum[i] - cum[i - 1] || 1), a = B.xz[i - 1], b = B.xz[i], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return { x: a[0] + (b[0] - a[0]) * t, z: a[1] + (b[1] - a[1]) * t, y: B.y[i - 1] + (B.y[i] - B.y[i - 1]) * t, nx: -(b[1] - a[1]) / l, nz: (b[0] - a[0]) / l }; };
    let s0 = 0, s1 = cum[cum.length - 1]; while (s0 < s1 && !o.water(at(s0).x, at(s0).z)) s0 += 3; while (s1 > s0 && !o.water(at(s1).x, at(s1).z)) s1 -= 3;
    const st = mat(0xcfc6b0, 0.88), pos: number[] = [], uv: number[] = [], quad = (a: number[], b: number[], c: number[], e: number[]): void => { pos.push(...a, ...b, ...c, ...b, ...e, ...c); uv.push(0, 0, 1, 0, 0, 1, 1, 0, 1, 1, 0, 1); };
    const N = 19, span = (s1 - s0) / N, W = B.half + 1.5;
    if (span > 10) { for (let k = 0; k < N; k++) for (let q = 0; q < 14; q++) {
      const under = (t: number): number => { const u = Math.max(0, Math.min(1, (t * span - 1.6) / (span - 3.2))); return u <= 0 || u >= 1 ? -6 : 0.6 + Math.sin(Math.PI * u) ** 0.55 * Math.max(1, at(s0 + (k + t) * span).y - 2.4); };
      const t0 = q / 14, t1 = (q + 1) / 14, A = at(s0 + (k + t0) * span), C = at(s0 + (k + t1) * span), u0 = under(t0), u1 = under(t1), P = (F: typeof A, e: number, y: number): number[] => [F.x + F.nx * e * W, y, F.z + F.nz * e * W];
      for (const e of [-1, 1]) { quad(P(A, e, u0), P(C, e, u1), P(A, e, A.y + 0.05), P(C, e, C.y + 0.05)); quad(P(A, e, A.y + 0.05), P(C, e, C.y + 0.05), P(A, e, A.y + 1.15), P(C, e, C.y + 1.15)); quad(P(A, e, A.y + 1.15), P(C, e, C.y + 1.15), P(A, e * 0.965, A.y + 1.15), P(C, e * 0.965, C.y + 1.15)); quad(P(A, e * 0.965, A.y + 1.15), P(C, e * 0.965, C.y + 1.15), P(A, e * 0.965, A.y + 0.1), P(C, e * 0.965, C.y + 0.1)); }
      quad(P(A, -1, u0), P(C, -1, u1), P(A, 1, u0), P(C, 1, u1));
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.computeVertexNormals(); const mm = (st as THREE.MeshStandardMaterial).clone(); mm.side = THREE.DoubleSide; const m = new THREE.Mesh(g, mm); m.name = 'macarthur-bridge'; m.castShadow = m.receiveShadow = true; group.add(m); n('bridge'); }
  }
  return { group, solids, trees, counts };
}
