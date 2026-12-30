// The riverfront between the water and Riverwalk Drive (Kenne, 2026-12-25: "boardwalks, green spaces ... Detroit's riverfront mixed with some Mediterranean
// vibes"). From Detroit: one unbroken RiverWalk, a wide timber boardwalk at the rail with a stone walk behind it, lawns, a plaza with a pavilion at the end
// of every street that comes down to the river, and overlooks built out over the water. From the Mediterranean: warm stone terraces, pergolas grown over
// with vine and bougainvillea, cafes with parasols, cypresses, olives and clipped hedges.
// It is laid out from the street plan, not scattered: the foot of each street is a plaza; between two plazas the park runs through the same order, a lawn
// with its cross paths, a garden terrace, a cafe terrace, an overlook, so nowhere on the walk is more than a few minutes from shade, a seat or a coffee.
import * as THREE from 'three';
import { Kit, mat, seeded } from './library/kit';
import { bench, fountain, sculpture, flowerBed, palmTree, pontoon, yacht } from './library/civic';
import { propField, ribbon, type Place } from './propField';

export interface ShoreFrame { x: number; z: number; tx: number; tz: number; nx: number; nz: number }
export interface ParkOpts {
  /** the shore, north to south, each point with the way along the bank and the way inland */
  shore: ShoreFrame[]; from: number; to: number;
  /** where streets come down to the river: [x, z] */
  streetEnds: number[][];
  /** the inland edge: metres from the water to the drive's footway */
  depth: number;
  ground: (x: number, z: number) => number;
  /** nothing else is there: buildings, roads, venues, landmarks */
  free: (x: number, z: number, r: number) => boolean;
  water: (x: number, z: number) => boolean;
  /** old dock basins to moor boats in: [x, z, the way they run (as a turn about y), length, and for two pontoons side by side how far each lies from the middle] */
  basins?: [number, number, number, number, number?][];
  stone: THREE.Material; timber: THREE.Material; lawn: THREE.Material;
}
export interface ParkBuild { group: THREE.Group; counts: Record<string, number>; trees: number[][]; solids: { x: number; z: number; hw: number; hd: number; rot: number }[]; lamps: { x: number; y: number; z: number }[];
  /** where the riverwalk opens onto a deck over the water (riverWalk.ts builds them) */
  overlooks: number[][]; setNight(n: number): void }

const STONE = 0xd8c7a4, STUCCO = 0xf1e8d8, TILE = 0xb5603c, WOOD = 0x8a6844, IRON = 0x2a2d30, LEAF = 0x47602e, BLOOM = 0xc23b7a;

/** a vine pergola: two rows of stone columns, timber beams and rafters, leaf and bloom over them (length along local x, open to +z) */
export function pergola(len = 15, d = 4.6): THREE.Group {
  const k = new Kit('riverfront-pergola'), st = mat(STONE, 0.88), wd = mat(WOOD, 0.85), leaf = mat(LEAF, 0.95), bloom = mat(BLOOM, 0.9), r = seeded(77);
  for (let x = -len / 2 + 0.4; x <= len / 2; x += (len - 0.8) / 4) for (const z of [-d / 2 + 0.3, d / 2 - 0.3]) { k.slab(x, 0, z, 0.62, 0.35, 0.62, st); k.cyl(x, 0.35, z, 0.22, 2.35, st, 10, 0.19); k.slab(x, 2.7, z, 0.5, 0.16, 0.5, st); }
  for (const z of [-d / 2 + 0.3, d / 2 - 0.3]) k.slab(0, 2.86, z, len + 0.8, 0.22, 0.16, wd);
  for (let x = -len / 2; x <= len / 2 + 0.01; x += 0.75) k.slab(x, 3.08, 0, 0.09, 0.16, d + 0.9, wd);
  for (let i = 0; i < 44; i++) { const s = 0.45 + r() * 0.5; k.sphere((r() - 0.5) * len, 3.3 + r() * 0.12, (r() - 0.5) * d, s, i % 4 === 0 ? bloom : leaf, 7).scale.set(1.3, 0.42, 1.2); }
  for (let i = 0; i < 4; i++) k.sphere(-len / 2 + 0.4 + i * (len - 0.8) / 3, 2.3 - r() * 0.5, d / 2 - 0.2, 0.42, bloom, 7).scale.set(0.8, 1.7, 0.6);
  return k.g;
}
/** a cafe: stuccoed walls, arched openings, a tiled roof, a striped awning over its counter (front +z) */
export function riverCafe(): THREE.Group {
  const k = new Kit('riverfront-cafe'), wall = mat(STUCCO, 0.9), st = mat(STONE, 0.88), tile = mat(TILE, 0.88), glass = mat(0x2b3f4a, 0.1, 0.4), wd = mat(WOOD, 0.85), aw = mat(0x2f6f77, 0.9), aw2 = mat(0xf3eee0, 0.9);
  k.slab(0, 0, 0, 13.4, 0.35, 8.4, st); k.slab(0, 0.35, -0.6, 12, 3.5, 6, wall); k.gable(0, 3.85, -0.6, 13, 7, 1.7, tile);
  for (const x of [-4, 0, 4]) { k.slab(x, 0.4, 2.43, 2.5, 2.3, 0.08, glass); k.slab(x, 2.7, 2.42, 2.7, 0.14, 0.14, st); for (const s of [-1.3, 1.3]) k.slab(x + s, 0.35, 2.45, 0.16, 2.5, 0.14, st); }
  for (let i = 0; i < 12; i++) { const m = k.box(-5.5 + i, 3.02, 3.35, 1, 0.05, 2.1, i % 2 ? aw : aw2); m.rotation.x = 0.2; }
  for (const x of [-5.4, 5.4]) { k.cyl(x, 0.35, 4.0, 0.05, 2.4, wd, 6); k.cyl(x, 0.35, 3.2, 0.4, 0.55, mat(0xa65a38, 0.9), 10, 0.5); k.sphere(x, 1.35, 3.2, 0.55, mat(LEAF, 0.95), 8); }
  return k.g;
}
/** a table, four chairs and a canvas parasol */
export function parasolTable(): THREE.Group {
  const k = new Kit('parasol-table'), ir = mat(IRON, 0.5, 0.6), wd = mat(WOOD, 0.85), cv = mat(0xf3eee0, 0.92);
  k.cyl(0, 0, 0, 0.3, 0.04, ir, 10); k.cyl(0, 0, 0, 0.03, 2.55, ir, 6); k.cyl(0, 0.7, 0, 0.55, 0.05, wd, 14); k.cyl(0, 2.2, 0, 1.55, 0.5, cv, 8, 0.05);
  for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + 0.6, x = Math.sin(a) * 0.95, z = Math.cos(a) * 0.95; k.slab(x, 0.42, z, 0.42, 0.05, 0.42, wd, a); k.slab(x * 1.2, 0.45, z * 1.2, 0.42, 0.45, 0.04, wd, a); for (const s of [-0.17, 0.17]) k.slab(x + s, 0, z + s, 0.04, 0.42, 0.04, ir); }
  return k.g;
}
export function cypress(): THREE.Group { const k = new Kit('cypress'), g = mat(0x2f4a2a, 0.97); k.cyl(0, 0, 0, 0.14, 0.9, mat(0x5b4632, 0.95), 6); const a = k.sphere(0, 3.1, 0, 0.8, g, 10); a.scale.set(1, 3.0, 1); const b = k.sphere(0.1, 5.9, 0, 0.45, g, 8); b.scale.set(1, 3.2, 1); return k.g; }
function hedge(): THREE.Group { const k = new Kit('box-hedge'); k.slab(0, 0, 0, 5, 0.8, 0.8, mat(0x3c5a2c, 0.98)); return k.g; }
/** a low lamp for the walks (front any way round) */
function walkLamp(face: THREE.Material): THREE.Group { const k = new Kit('riverwalk-lamp'), ir = mat(IRON, 0.5, 0.6); k.cyl(0, 0, 0, 0.14, 0.35, mat(STONE, 0.88), 8); k.cyl(0, 0.35, 0, 0.06, 3.6, ir, 8, 0.045); k.cyl(0, 4.2, 0, 0.3, 0.08, ir, 10); const m = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.13, 0.34, 10), face); m.position.y = 4.03; k.g.add(m); return k.g; }
/** the pavilion on a street-end plaza: a round open shelter on slender columns, a low tiled cone */
function pavilion(): THREE.Group { const k = new Kit('plaza-pavilion'), st = mat(STONE, 0.88); k.cyl(0, 0, 0, 5.6, 0.35, st, 28); for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4; k.cyl(Math.sin(a) * 4.5, 0.35, Math.cos(a) * 4.5, 0.2, 3.1, mat(STUCCO, 0.9), 10); } k.cyl(0, 3.45, 0, 5.2, 0.3, st, 28); k.cyl(0, 3.75, 0, 5.3, 1.7, mat(TILE, 0.88), 28, 0.25); k.cyl(0, 0.35, 0, 1.5, 0.45, mat(WOOD, 0.85), 16); return k.g; }

export function* buildRiverfrontParkSteps(o: ParkOpts): Generator<void, ParkBuild> {
  const group = new THREE.Group(); group.name = 'riverfront-park';
  const counts: Record<string, number> = {}, n = (k: string, c = 1): void => { counts[k] = (counts[k] ?? 0) + c; }, trees: number[][] = [], solids: ParkBuild['solids'] = [], lamps: ParkBuild['lamps'] = [], overlooks: number[][] = [];
  const S = o.shore.filter((f) => f.z >= o.from - 120 && f.z <= o.to + 120); if (S.length < 3) return { group, counts, trees, solids, lamps, overlooks, setNight: () => undefined };
  const cum = [0]; for (let i = 1; i < S.length; i++) cum.push(cum[i - 1] + Math.hypot(S[i].x - S[i - 1].x, S[i].z - S[i - 1].z));
  const L = cum[cum.length - 1];
  const at = (s: number): ShoreFrame => { let i = 1; while (i < S.length - 1 && cum[i] < s) i++; const t = Math.max(0, Math.min(1, (s - cum[i - 1]) / (cum[i] - cum[i - 1] || 1))), A = S[i - 1], B = S[i], m = (a: number, b: number): number => a + (b - a) * t; const nl = Math.hypot(m(A.nx, B.nx), m(A.nz, B.nz)) || 1, tl = Math.hypot(m(A.tx, B.tx), m(A.tz, B.tz)) || 1; return { x: m(A.x, B.x), z: m(A.z, B.z), nx: m(A.nx, B.nx) / nl, nz: m(A.nz, B.nz) / nl, tx: m(A.tx, B.tx) / tl, tz: m(A.tz, B.tz) / tl }; };
  /** the point s metres along the bank and d metres in from the water */
  const pt = (s: number, d: number): [number, number] => { const f = at(s); return [f.x + f.nx * d, f.z + f.nz * d]; };
  const ang = (s: number): number => { const f = at(s); return Math.atan2(-f.nx, -f.nz); };          // a piece turned so its front faces the river
  const sets: Record<string, Place[]> = {}, put = (k: string, s: number, d: number, turn = 0, sc = 1, lift = 0): boolean => { const [x, z] = pt(s, d); if (o.water(x, z)) return false; (sets[k] ??= []).push([x, o.ground(x, z) + lift, z, ang(s) + turn, sc]); n(k); return true; };
  /** a paved or planted patch from s0 to s1 along the bank and d0 to d1 in from it, laid on the ground */
  const patch = (s0: number, s1: number, d0: number, d1: number, m: THREE.Material, lift: number, tile: number, name: string): void => {
    const st: [number, number, number][][] = [], k = Math.max(1, Math.ceil((s1 - s0) / 5)), w = Math.max(1, Math.ceil((d1 - d0) / 5));
    for (let i = 0; i <= k; i++) { const s = s0 + (s1 - s0) * i / k, row: [number, number, number][] = []; for (let j = 0; j <= w; j++) { const [x, z] = pt(s, d0 + (d1 - d0) * j / w); row.push([x, o.ground(x, z) + lift, z]); } st.push(row); }
    const r = ribbon(st, m, tile); if (r) { r.name = name; group.add(r); }
  };
  const clear = (s0: number, s1: number, d0: number, d1: number): boolean => { for (let s = s0; s <= s1 + 0.1; s += Math.max(4, (s1 - s0) / 5)) for (let d = d0; d <= d1 + 0.1; d += Math.max(4, (d1 - d0) / 3)) { const [x, z] = pt(s, d); if (o.water(x, z) || !o.free(x, z, 1)) return false; } return true; };
  const D0 = 17, D1 = o.depth;                                                    // the park lies between the stone walk and the drive's footway

  // the plazas: where a street comes down to the river
  const ends: number[] = [];
  for (const [x, z] of o.streetEnds) { let bs = 0, bd = 1e9; for (let s = 0; s <= L; s += 5) { const f = at(s), d = Math.hypot(f.x - x, f.z - z); if (d < bd) { bd = d; bs = s; } } if (bd < 90 && !ends.some((e) => Math.abs(e - bs) < 60)) ends.push(bs); }
  ends.sort((a, b) => a - b);
  for (const s of ends) {
    yield;
    if (!clear(s - 14, s + 14, D0, D1)) continue;
    patch(s - 19, s + 19, D0 - 1, D1 + 1, o.stone, 0.1, 6, 'plaza');
    if (ends.indexOf(s) % 2) { put('pavilion', s, 29); solids.push({ x: pt(s, 29)[0], z: pt(s, 29)[1], hw: 1.4, hd: 1.4, rot: 0 }); } else { put('fountain', s, 29); solids.push({ x: pt(s, 29)[0], z: pt(s, 29)[1], hw: 4, hd: 4, rot: 0 }); }
    for (const e of [-1, 1]) { for (const d of [20, 26, 32, 38]) if (d < D1) put('palm', s + e * 16.5, d, d); put('bench', s + e * 11, 21, 0); put('bench', s + e * 11, 35, Math.PI); put('hedge', s + e * 13, D1 - 1.5, 0); }
    n('plaza');
  }
  // the overlooks: timber decks out over the water between the plazas, and the runs of park between them
  const stops = [Math.max(0, cum[S.findIndex((f) => f.z >= o.from)] ?? 0), ...ends, Math.min(L, L - 60)].sort((a, b) => a - b);
  const kinds = ['lawn', 'garden', 'lawn', 'cafe', 'lawn', 'overlook'] as const; let phase = 0;
  for (let q = 0; q + 1 < stops.length; q++) {
    const a = stops[q] + 24, b = stops[q + 1] - 24; if (b - a < 24) continue;
    const m = Math.max(1, Math.round((b - a) / 44)), step = (b - a) / m;
    for (let i = 0; i < m; i++) {
      yield;
      const s0 = a + i * step + 2, s1 = a + (i + 1) * step - 2, mid = (s0 + s1) / 2, kind = kinds[phase++ % kinds.length];
      if (!clear(s0, s1, D0, D1)) continue;
      // a cross path from the drive's footway to the riverwalk between every two rooms of the park
      patch(s1, s1 + 4, D0 - 1, D1 + 1, o.stone, 0.1, 6, 'park-path');
      put('lamp', s1 + 2 - 2.6, D0 + 1.5); { const [x, z] = pt(s1 - 0.6, D0 + 1.5); lamps.push({ x, y: o.ground(x, z) + 4, z }); }
      if (kind === 'lawn' || kind === 'overlook') {
        patch(s0, s1, D0, D1, o.lawn, 0.06, 5, 'park-lawn'); n('lawn');
        for (const e of [s0 + 1.6, s1 - 1.6]) for (const d of [D0 + 4, D0 + 11, D1 - 4]) put('cypress', e, d, d, 0.85 + (d % 3) * 0.1);
        for (const e of [-0.22, 0.22]) { const [x, z] = pt(mid + e * step, D1 - 6); trees.push([x, z, 0, (Math.abs(x) * 0.37) % 1, 0.62]); }
        put('bench', mid - 5, D0 + 2); put('bench', mid + 5, D0 + 2);
        if (kind === 'overlook') {
          // 11 m out from the rail on piles, a bench either side and the river on three of them
          if (o.water(...pt(mid, -9))) { overlooks.push(pt(mid, 0)); n('overlook'); }
        }
      } else if (kind === 'garden') {
        patch(s0, s1, D0, D1, o.stone, 0.09, 6, 'garden-terrace'); n('garden');
        put('pergola', mid, D1 - 5); 
        for (const e of [-1, 1]) { put('bed', mid + e * 11, D0 + 4, 0); put('bed2', mid + e * 11, D0 + 11, 0); put('hedge', mid + e * 5, D0 + 1.2); put('cypress', mid + e * (step / 2 - 4), D1 - 3); const [x, z] = pt(mid + e * 15, D1 - 7); trees.push([x, z, 0, 0.4, 0.42]); }
        put(phase % 4 ? 'sculpture' : 'fountain2', mid, D0 + 8); for (const e of [-4, 0, 4]) put('bench', mid + e, D1 - 5.6);
      } else {
        patch(s0, s1, D0, D1, o.stone, 0.09, 6, 'cafe-terrace'); n('cafe terrace');
        if (put('cafe', mid, D1 - 6)) { const [x, z] = pt(mid, D1 - 6.6), y = o.ground(x, z); solids.push({ x, z, hw: 6, hd: 3, rot: ang(mid) }); void y; }
        for (const e of [-13, -8.5, -4, 0.5, 5, 9.5, 14]) for (const d of [D0 + 3, D0 + 7.5]) put('table', mid + e, d, e);
        for (const e of [-1, 1]) { put('hedge', mid + e * 8, D0 + 0.6); put('hedge', mid + e * 13.5, D0 + 0.6); put('palm', mid + e * 11, D1 - 4, e); }
      }
    }
  }
  // the two old freight basins, marinas now: a pontoon down the middle of each with small boats either side (nothing with a tall mast: the Drive's bridges are low)
  yield;
  for (const [bx0, bz0, turn, len, across = 0] of (o.basins ?? []).flatMap(([x, z, t, l, w]) => (w ? [[x, z, t, l, -w], [x, z, t, l, w]] : [[x, z, t, l, 0]]) as [number, number, number, number, number][])) {
    const bx = bx0 + Math.cos(turn) * across, bz = bz0 - Math.sin(turn) * across;
    const s = Math.sin(turn), c = Math.cos(turn); let a = -len / 2, b = len / 2; const wet = (d: number): boolean => [-16, 0, 16].every((e) => o.water(bx + s * d + c * e, bz + c * d - s * e));
    while (a < b && !wet(a)) a += 4; while (b > a && !wet(b)) b -= 4; if (b - a < 40) continue;
    const L2 = b - a, m = (a + b) / 2, g = pontoon(L2, 9); g.position.set(bx + s * m, 0.35, bz + c * m); g.rotation.y = turn; group.add(g); n('basin marina');
    for (let d = a + 9, i = 0; d < b - 6; d += 12, i++) for (const e of [-1, 1]) { if ((i * 3 + (e > 0 ? 1 : 0)) % 5 === 0) continue; (sets['boat' + ((i + (e > 0 ? 1 : 0)) % 3)] ??= []).push([bx + s * d + c * e * 6.5, 0, bz + c * d - s * e * 6.5, turn + e * Math.PI / 2, 1]); n('boat'); }
  }
  const face = new THREE.MeshBasicMaterial({ color: 0x8a8372 });
  const pieces: Record<string, () => THREE.Object3D> = { bench, pavilion, fountain: () => fountain(4.4), fountain2: () => fountain(2.8), palm: () => palmTree(5, 9), hedge, lamp: () => walkLamp(face), cypress, pergola: () => pergola(), cafe: riverCafe, table: parasolTable, bed: () => flowerBed(3, 7, 2.4), bed2: () => flowerBed(8, 7, 2.4), sculpture: () => sculpture(2), boat0: () => yacht(3, 9.5), boat1: () => yacht(8, 11), boat2: () => yacht(12, 8.5) };
  for (const [k, list] of Object.entries(sets)) { yield; group.add(propField('riverfront-' + k, pieces[k](), list)); }
  return { group, counts, trees, solids, lamps, overlooks, setNight: (k) => { face.color.setRGB(0.54 + k * 2.2, 0.51 + k * 1.6, 0.45 + k * 0.9); } };
}
