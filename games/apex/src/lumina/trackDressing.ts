// A permanent race track's own furniture (the three circuits round Lumina: courseCards.ts TRACK_COURSES), placed from the line itself the way a circuit
// designer does it: painted kerbs inside every apex and outside every exit, gravel on the outside of the corners cars arrive at fast, tyre stacks in
// front of the wall there, 150/100/50 boards before each braking zone, a marshal post in sight of the next at every corner, and stands only where there
// is something to watch (the start straight and the hardest braking zones) and the ground is level enough to build one.
import * as THREE from 'three';
import type { LuminaCourse } from './courses';
import { Kit, mat } from '../library/kit';
import { grandstand, marshalPost } from '../library/steelworks';
import { propField, type Place } from '../propField';

export interface TrackDressing { group: THREE.Group; decks: THREE.Mesh[]; solids: { x: number; z: number; hw: number; hd: number; rot: number }[]; counts: Record<string, number> }

/** a corner of the line: from where the turn starts to where it ends (point indices, `b` may run past n), its apex, its way (1: turns right on the map) and radius */
export interface Turn { a: number; b: number; apex: number; way: 1 | -1; R: number; arrive: number }

/** signed curvature (1/m) at every point, over ~18 m either side */
export function curvature(P: number[][]): number[] {
  const n = P.length, raw = P.map((_, i) => {
    const a = P[(i - 3 + n) % n], b = P[i], c = P[(i + 3) % n], h0 = Math.atan2(b[1] - a[1], b[0] - a[0]), h1 = Math.atan2(c[1] - b[1], c[0] - b[0]);
    return Math.atan2(Math.sin(h1 - h0), Math.cos(h1 - h0)) / ((Math.hypot(b[0] - a[0], b[1] - a[1]) + Math.hypot(c[0] - b[0], c[1] - b[1])) / 2 || 1);
  });
  return raw.map((_, i) => (raw[(i - 1 + n) % n] + raw[i] * 2 + raw[(i + 1) % n]) / 4);
}

export function turnsOf(c: Pick<LuminaCourse, 'xz'>): Turn[] {
  const P = c.xz, n = P.length, k = curvature(P), lim = 1 / 260, out: Turn[] = [], step = (i: number): number => Math.hypot(P[(i + 1) % n][0] - P[i % n][0], P[(i + 1) % n][1] - P[i % n][1]);
  let i0 = 0; while (i0 < n && Math.abs(k[i0]) > lim) i0++;                       // begin on a straight
  for (let q = 0; q < n;) {
    const i = (i0 + q) % n; if (Math.abs(k[i]) <= lim) { q++; continue; }
    const w = Math.sign(k[i]) as 1 | -1; let e = q, apex = i, ang = 0;
    while (e < n && k[(i0 + e) % n] * w > lim) { const j = (i0 + e) % n; if (Math.abs(k[j]) > Math.abs(k[apex])) apex = j; ang += Math.abs(k[j]) * step(j); e++; }
    if (ang > 0.3) out.push({ a: i, b: i + (e - q), apex: apex >= i ? apex : apex + n, way: w, R: 1 / Math.abs(k[apex]), arrive: 0 });
    q = e;
  }
  // the speed a car arrives with: from the last corner's own speed, gaining on the straight between (~5 m/s2, to 75 m/s)
  const v = (R: number): number => Math.min(75, Math.sqrt(14 * R));
  out.forEach((t, j) => { const p = out[(j - 1 + out.length) % out.length]; let s = 0; for (let i = p.b % n; i !== t.a % n; i = (i + 1) % n) s += step(i); t.arrive = Math.min(75, Math.sqrt(v(p.R) ** 2 + 2 * 5 * s)) - v(t.R); });
  return out;
}

function tyreStack(): THREE.Group { const k = new Kit('tyre-stack'), rub = mat(0x17181a, 0.95), belt = mat(0xd8d8d4, 0.8), red = mat(0xb3261e, 0.8); for (let i = 0; i < 4; i++) k.cyl(-0.99 + i * 0.66, 0, 0, 0.33, 1.0, rub, 10); k.slab(0, 0.28, 0.33, 1.32, 0.42, 0.03, belt).position.x = -0.66; k.slab(0.66, 0.28, 0.33, 1.32, 0.42, 0.03, red); return k.g; }
function gantry(half: number): THREE.Group {
  const k = new Kit('start-gantry'), st = mat(0x2b3036, 0.5, 0.6), w = half * 2 + 5;
  for (const s of [-1, 1]) { for (const e of [-0.45, 0.45]) k.cyl(s * w / 2, 0, e, 0.12, 7.2, st, 8); for (let y = 0.8; y < 7; y += 1.2) k.slab(s * w / 2, y, 0, 0.08, 0.08, 0.9, st); }
  for (const y of [5.9, 7.2]) for (const e of [-0.45, 0.45]) k.slab(0, y, e, w + 0.3, 0.12, 0.12, st);
  for (let x = -w / 2; x <= w / 2; x += 1.6) for (const e of [-0.45, 0.45]) k.slab(x, 5.9, e, 0.07, 1.3, 0.07, st);
  k.slab(0, 5.4, -0.55, 4.2, 0.62, 0.2, mat(0x101214, 0.6)); for (let i = 0; i < 5; i++) k.cyl(-1.6 + i * 0.8, 5.52, -0.72, 0.2, 0.36, mat(0x5a0f0c, 0.4), 12);
  return k.g;
}
/** a braking board: a white panel with its distance in black bars' place (canvas-lettered) */
function board(m: number): THREE.Group {
  const k = new Kit('brake-board-' + m), st = mat(0x9aa0a4, 0.5, 0.6); for (const s of [-0.45, 0.45]) k.cyl(s, 0, 0, 0.04, 1.0, st, 6);
  if (typeof document !== 'undefined') {
    const c = document.createElement('canvas'); c.width = 128; c.height = 96; const g = c.getContext('2d')!; g.fillStyle = '#f6f6f2'; g.fillRect(0, 0, 128, 96); g.fillStyle = '#111'; g.font = 'bold 66px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(m), 64, 51);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    const p = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 0.95), new THREE.MeshStandardMaterial({ map: t, roughness: 0.7 })); p.position.set(0, 1.45, 0.05); k.g.add(p);
  }
  k.slab(0, 0.96, 0, 1.36, 1.0, 0.06, mat(0xe8e8e4, 0.8)); return k.g;
}

export function dressTrack(c: LuminaCourse, o: { ground: (x: number, z: number) => number; gravel: THREE.Material; asphalt: THREE.Material; free: (x: number, z: number, r: number) => boolean; pit?: (x: number, z: number) => boolean }): TrackDressing {
  const group = new THREE.Group(); group.name = 'track-dressing-' + c.id;
  const P = c.xz, n = P.length, H = c.half, counts: Record<string, number> = {}, solids: TrackDressing['solids'] = [], decks: THREE.Mesh[] = [], add = (k: string, m = 1): void => { counts[k] = (counts[k] ?? 0) + m; };
  const turns = turnsOf(c), W = (i: number): number => ((i % n) + n) % n;
  const fr = (i: number): { x: number; z: number; y: number; tx: number; tz: number; nx: number; nz: number } => { const a = P[W(i - 1)], b = P[W(i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, tx = (b[0] - a[0]) / l, tz = (b[1] - a[1]) / l; return { x: P[W(i)][0], z: P[W(i)][1], y: c.ys[W(i)] + 0.18, tx, tz, nx: -tz, nz: tx }; };
  const shut = (x: number, z: number): boolean => c.gates.some((g) => Math.hypot(g[0] - x, g[1] - z) < g[2] + 3) || !!o.pit?.(x, z);
  // ---- kerbs: red and white blocks, 1.2 m wide, a 6 cm rise to the outside with a chamfer back to the ground
  const pos: number[] = [], col: number[] = [], RED = [0.62, 0.05, 0.04], WHITE = [0.86, 0.86, 0.83];
  const kerb = (i0: number, i1: number, side: number): void => {
    let blk = 0;
    for (let i = i0; i < i1; i++) {
      const A = fr(i), B = fr(i + 1), L = Math.hypot(B.x - A.x, B.z - A.z), m = Math.max(1, Math.round(L / 1.5));
      for (let q = 0; q < m; q++) {
        const at = (t: number, d: number, h: number): number[] => { const x = A.x + (B.x - A.x) * t, z = A.z + (B.z - A.z) * t, nx = A.nx + (B.nx - A.nx) * t, nz = A.nz + (B.nz - A.nz) * t; return [x + nx * side * d, A.y + (B.y - A.y) * t + h, z + nz * side * d]; };
        const t0 = q / m, t1 = (q + 1) / m, C = blk++ % 2 ? WHITE : RED, prof: [number, number][] = [[H - 0.02, 0.012], [H + 0.95, 0.07], [H + 1.2, -0.06]];
        for (let e = 0; e < 2; e++) {
          const a = at(t0, ...prof[e]), b = at(t0, ...prof[e + 1]), d = at(t1, ...prof[e]), f = at(t1, ...prof[e + 1]);
          for (const v of side > 0 ? [a, b, d, b, f, d] : [a, d, b, b, d, f]) { pos.push(...v); col.push(...C); }
        }
      }
    }
    add('kerbs');
  };
  // ---- ribbons on the ground (gravel beds, paved run-off)
  const lay = (i0: number, i1: number, side: number, d0: number, d1: number, lift: number, m: THREE.Material, name: string): void => {
    const ps: number[] = [], uv: number[] = [], ix: number[] = []; let s = 0, bare = true; const K = 3;
    for (let i = i0; i <= i1; i++) {
      const F = fr(i); if (i > i0) s += Math.hypot(F.x - P[W(i - 1)][0], F.z - P[W(i - 1)][1]);
      const e = Math.min(1, Math.min(i - i0, i1 - i) / 4); let far = d0 + (d1 - d0) * (0.25 + 0.75 * e);
      for (let d = d0; d < far; d += 1) if (Math.abs(o.ground(F.x + F.nx * side * d, F.z + F.nz * side * d) - F.y) > 1.5) { far = Math.max(d0 + 0.02, d); break; }        // a bed is level ground: it stops at a hillside, and there is none under a viaduct
      for (let j = 0; j <= K; j++) { const d = d0 + (far - d0) * j / K, x = F.x + F.nx * side * d, z = F.z + F.nz * side * d; ps.push(x, Math.max(o.ground(x, z) + lift, j === 0 ? F.y - 0.1 : -1e9), z); uv.push(d / 3, s / 3); }
      const was = bare; bare = far < d0 + 0.5;                                                                                                          // no bed at this place: nothing joins it (the two edges hung a sliver from the deck to the ground)
      if (i > i0 && !bare && !was) for (let j = 0; j < K; j++) { const b = (i - i0) * (K + 1) + j, a = b - K - 1; if (side > 0) ix.push(a, a + 1, b, a + 1, b + 1, b); else ix.push(a, b, a + 1, a + 1, b, b + 1); }
    }
    if (!ix.length) return;
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(ps, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(ix); g.computeVertexNormals();
    const nn = g.getAttribute('normal'); let up = 0; for (let i = 0; i < nn.count; i++) up += nn.getY(i);
    if (up < 0) { for (let i = 0; i < ix.length; i += 3) { const t = ix[i + 1]; ix[i + 1] = ix[i + 2]; ix[i + 2] = t; } g.setIndex(ix); g.computeVertexNormals(); }
    const q = new THREE.Mesh(g, m); q.name = name; q.receiveShadow = true; group.add(q); decks.push(q); add(name);
  };
  const stacks: Place[] = [], posts: Place[] = [], boards: Record<number, Place[]> = { 150: [], 100: [], 50: [] };
  const back = (i: number, m: number): number => { let s = 0; while (s < m) { const a = P[W(i)], b = P[W(i - 1)]; s += Math.hypot(a[0] - b[0], a[1] - b[1]); i--; } return i; };
  for (const t of turns) {
    const len = t.b - t.a, inside = t.way, outside = -t.way as 1 | -1, near = (d: number): number => Math.max(2, Math.round(len * d));
    kerb(t.apex - near(0.28), t.apex + near(0.28), inside);
    kerb(t.b - near(0.22), t.b + 4, outside); if (t.arrive > 8) kerb(t.a - 4, t.a + near(0.12), outside);
    // where cars arrive fast: gravel to 1.2 m short of the wall, tyres in front of it
    const face = c.face[W(t.apex)];
    if (t.arrive > 14 && face - H > 3) {
      lay(t.a - 1, t.b + 5, outside, H + 1.2, H + 2.6, 0.05, o.asphalt, 'runoff');
      if (face - H > 5) lay(t.a, t.b + 4, outside, H + 2.6, face - 1.3, 0.05, o.gravel, 'gravel');
      let acc = 0;
      for (let i = t.a + near(0.1); i < t.b + 2; i++) { const F = fr(i), G = fr(i + 1), L = Math.hypot(G.x - F.x, G.z - F.z); for (let s = acc; s < L; s += 2.66) { const x = F.x + F.tx * s + F.nx * outside * (face - 0.05), z = F.z + F.tz * s + F.nz * outside * (face - 0.05); if (!shut(x, z) && Math.abs(o.ground(x, z) - F.y) < 2) stacks.push([x, Math.max(o.ground(x, z), F.y - 1.2), z, Math.atan2(-F.nx * outside, -F.nz * outside)]); } acc = (acc + Math.ceil((L - acc) / 2.66) * 2.66) - L; }
    }
    if (t.arrive > 16) for (const m of [150, 100, 50]) { const i = back(t.a, m), F = fr(i), d = H + 2.2, x = F.x + F.nx * outside * d, z = F.z + F.nz * outside * d; if (!shut(x, z)) boards[m].push([x, o.ground(x, z), z, Math.atan2(-F.tx, -F.tz)]); }
    { const F = fr(t.a - 2), d = c.face[W(t.a - 2)] + 3.4, x = F.x + F.nx * outside * d, z = F.z + F.nz * outside * d; if (Math.abs(o.ground(x, z) - F.y) < 3 && !shut(x, z) && o.free(x, z, 2)) { posts.push([x, o.ground(x, z), z, Math.atan2(-F.nx * outside, -F.nz * outside)]); solids.push({ x, z, hw: 1.6, hd: 1.3, rot: Math.atan2(-F.nx * outside, -F.nz * outside) }); } }
  }
  { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.computeVertexNormals(); const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75 })); m.name = 'track-kerbs'; m.receiveShadow = true; group.add(m); decks.push(m); }
  group.add(propField('tyre-stacks', tyreStack(), stacks), propField('marshal-posts', marshalPost(), posts)); for (const m of [150, 100, 50]) group.add(propField('board-' + m, board(m), boards[m]));
  add('tyres', stacks.length); add('posts', posts.length); add('boards', boards[100].length * 3);
  // ---- the gantry over the start line
  { const F = fr(0), g = gantry(Math.min(H + 2, c.face[0] - 2.5)); g.position.set(F.x, F.y - 0.2, F.z); g.rotation.y = Math.atan2(F.tx, F.tz); group.add(g); }
  // ---- the stands: along the start straight, then at the hardest braking zones, where the ground allows
  const seat = (i: number, side: number, len: number, rows: number, seed: number): boolean => {
    const F = fr(i), depth = rows * 0.85, d = c.face[W(i)] + 5 + depth / 2, x = F.x + F.nx * side * d, z = F.z + F.nz * side * d; let lo = 1e9, hi = -1e9;
    for (const u of [-len / 2, 0, len / 2]) for (const v of [-depth / 2, depth / 2]) { const qx = x + F.tx * u + F.nx * side * v, qz = z + F.tz * u + F.nz * side * v; const g = o.ground(qx, qz); lo = Math.min(lo, g); hi = Math.max(hi, g); if (shut(qx, qz) || !o.free(qx, qz, 2)) return false; }
    for (const p of P) if (Math.hypot(p[0] - x, p[1] - z) < Math.min(c.face[0], 12) + depth / 2) return false;
    if (hi - lo > 3 || Math.abs(lo - F.y) > 4 || solids.some((s) => Math.hypot(s.x - x, s.z - z) < s.hw + len / 2 + 2 && s.hw > 3)) return false;
    const g = grandstand(seed, len, rows), ry = Math.atan2(-F.nx * side, -F.nz * side); g.position.set(x, lo, z); g.rotation.y = ry;
    g.add(Object.assign(new THREE.Mesh(new THREE.BoxGeometry(len + 1, 3.4, depth + 1), mat(0xa9a7a0, 0.9)), { name: 'stand-footing' })); g.children[g.children.length - 1].position.y = -1.5 + (hi - lo) * 0; group.add(g);
    solids.push({ x, z, hw: len / 2, hd: depth / 2, rot: ry }); add('stands'); return true;
  };
  for (const [i, sd] of [[3, 1], [-9, 1], [-21, 1], [14, 1]]) if (!seat(i, sd, 60, 12, i + 40)) seat(i, -sd, 60, 12, i + 40);
  [...turns].sort((a, b) => b.arrive - a.arrive).slice(0, 5).forEach((t, j) => { if (!seat(t.a, -t.way, 48, 10, j + 7)) seat(t.a - 5, -t.way, 40, 8, j + 7); });
  return { group, decks, solids, counts };
}
