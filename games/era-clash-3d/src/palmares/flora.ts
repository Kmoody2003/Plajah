// What grows in Palmares: the palms it is named for, tree-high and underfoot, and the plants of the Atlantic forest and the
// fields: ferns, heliconias, taioba, bananas, manioc, maize and the tall grass the deer stand in. Every leaf is real geometry
// near the camera (no cut-out cards), bends in the one wind, and lets the low sun through.
import * as THREE from 'three/webgpu';
import { attribute, positionLocal, positionWorld, cameraPosition, vec2, vec3, float, sin, time, mix, max, abs, select, texture, bumpMap, positionGeometry, normalGeometry, smoothstep, dot, pow, normalize, fract, floor, faceDirection, normalView, normalLocal, transformNormalToView } from 'three/tsl';
import { camDist, cutAlpha, fadeIn, fadeOut, keep } from '../core/lodFade';
import { localWindDir, windAt } from '../core/wind';
import { sunU } from './light';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0);
export const rng = (seed: number) => { let s = (seed * 7919 + 13) % 2147483647; return () => (s = (s * 16807) % 2147483647) / 2147483647; };

/** Triangles with a colour and a wind weight per vertex. */
export class Leafy {
  p: number[] = []; c: number[] = []; f: number[] = []; i: number[] = []; l: number[] = [];
  /** What is being drawn: 0 a leaf, 1 a leaf-spray card (with its uv), 2 bark. */
  k = 0; uv: [number, number] = [0, 0];
  get n() { return this.p.length / 3; }
  v(p: THREE.Vector3, c: THREE.Color, flex: number, phase = 0) { this.p.push(p.x, p.y, p.z); this.c.push(c.r, c.g, c.b); this.f.push(flex, phase); this.l.push(this.uv[0], this.uv[1], this.k); return this.n - 1; }
  t(a: number, b: number, c: number) { this.i.push(a, b, c); }
  /** A round limb through `pts` with a radius at each. */
  tube(pts: THREE.Vector3[], r: (t: number) => number, sides: number, col: (t: number, s: number) => THREE.Color, flex: (t: number) => number, phase = 0) {
    const b0 = this.n, S = pts.length;
    for (let j = 0; j < S; j++) {
      const d = pts[Math.min(S - 1, j + 1)].clone().sub(pts[Math.max(0, j - 1)]).normalize(), u = (Math.abs(d.y) > 0.95 ? V(1, 0, 0) : UP.clone()).cross(d).normalize(), w = d.clone().cross(u), t = j / (S - 1);
      for (let s = 0; s < sides; s++) { const a = (s / sides) * Math.PI * 2; this.v(pts[j].clone().addScaledVector(u, Math.cos(a) * r(t)).addScaledVector(w, Math.sin(a) * r(t)), col(t, s), flex(t), phase); }
    }
    for (let j = 0; j < S - 1; j++) for (let s = 0; s < sides; s++) { const a = b0 + j * sides + s, b = b0 + j * sides + ((s + 1) % sides); this.t(a, b, a + sides); this.t(b, b + sides, a + sides); }
  }
  /** A blade: a leaf along `pts`, `w(t)` wide, folded up from its midrib by `fold`, `side` the way it lies flat. */
  blade(pts: THREE.Vector3[], side: THREE.Vector3, w: (t: number) => number, fold: number, col: (t: number, e: number) => THREE.Color, flex: (t: number) => number, phase = 0) {
    const b0 = this.n, S = pts.length;
    for (let j = 0; j < S; j++) {
      const t = j / (S - 1), d = pts[Math.min(S - 1, j + 1)].clone().sub(pts[Math.max(0, j - 1)]).normalize(), sd = side.clone().addScaledVector(d, -side.dot(d)).normalize(), up = sd.clone().cross(d).normalize(); if (up.y < 0) up.negate();
      const hw = w(t);
      this.v(pts[j].clone().addScaledVector(sd, -hw).addScaledVector(up, hw * fold), col(t, 1), flex(t), phase);
      this.v(pts[j], col(t, 0), flex(t), phase);
      this.v(pts[j].clone().addScaledVector(sd, hw).addScaledVector(up, hw * fold), col(t, 1), flex(t), phase);
    }
    for (let j = 0; j < S - 1; j++) { const a = b0 + j * 3; for (const k of [0, 1]) { this.t(a + k, a + k + 1, a + k + 3); this.t(a + k + 1, a + k + 4, a + k + 3); } }
  }
  geo() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('col', new THREE.Float32BufferAttribute(this.c, 3)); g.setAttribute('flex', new THREE.Float32BufferAttribute(this.f, 2)); g.setAttribute('lc', new THREE.Float32BufferAttribute(this.l, 3));
    g.setIndex(this.i); g.computeVertexNormals(); g.computeBoundingSphere(); return g;
  }
}
const C = (h: number) => new THREE.Color(h);
const mixC = (a: THREE.Color, b: THREE.Color, t: number) => a.clone().lerp(b, Math.min(1, Math.max(0, t)));

// ── palms ────────────────────────────────────────────────────────────────────────────────────────────
interface PalmSpec { seed: number; trunk: number; r0: number; r1: number; lean: number; fronds: number; len: number; leaflets: number; leaflet: number; droop: number; skirt: number; fruit: number; plume: number; stub: boolean; upright?: number }
const GREEN = [C(0x1f3d12), C(0x35591a), C(0x4d7524)], DRY = [C(0x6b4a26), C(0x9a7440)];
/** `lod` 0: each leaflet its own folded blade; 1: far, each frond two saw-edged wings. */
function palmGeo(o: PalmSpec, lod: 0 | 1) {
  const R = rng(o.seed), L = new Leafy(), bend = V(Math.cos(o.seed), 0, Math.sin(o.seed)).multiplyScalar(o.lean);
  const at = (t: number) => V(bend.x * t * t, o.trunk * t, bend.z * t * t);
  if (o.trunk > 0.2) {
    const seg = lod ? 5 : Math.min(26, Math.round(o.trunk * 2.4)), pts = Array.from({ length: seg + 1 }, (_, i) => at(i / seg));
    const bark = C(0x7d7365), ring = C(0x4a4238), base = C(0x5c5040);
    L.k = 2; L.tube(pts, (t) => (o.r0 + (o.r1 - o.r0) * Math.min(1, t * 1.6)) * (1 + 0.55 * Math.exp(-t * 16)) * (!lod && Math.round(t * seg) % 2 ? 1.07 : 1), lod ? 5 : 9, (t, s) => mixC(mixC(bark, ring, Math.round(t * seg) % 2 ? 0.75 : 0.1 + 0.25 * ((s * 7919) % 3) / 3), base, 1 - t * 4), (t) => t * t * 0.1); L.k = 0;
    if (o.stub && !lod) for (let i = 0; i < 54; i++) {   // the old leaf bases, set in their spiral up the trunk (the ouricuri palm)
      const t = 0.3 + (i / 54) * 0.7, a = i * 2.39996, p = at(t), d = V(Math.cos(a), 0.9, Math.sin(a)).normalize();
      L.blade([p.clone().addScaledVector(V(d.x, 0, d.z), o.r1 * 0.8), p.clone().addScaledVector(d, 0.3), p.clone().addScaledVector(d, 0.52)], V(-Math.sin(a), 0, Math.cos(a)), (u) => 0.1 * (1 - u * 0.75), 0.5, (u) => mixC(C(0x5a4630), C(0x8c7a52), u), () => t * t * 0.1);
    }
  }
  const crown = at(1), n = lod ? Math.round(o.fronds * 0.72) : o.fronds, tot = n + (lod ? 0 : o.skirt);
  for (let f = 0; f < tot; f++) {
    const dead = f >= n, k = dead ? 1 : f / (n - 1), a = f * 2.39996 + R() * 0.3, len = o.len * (0.82 + 0.3 * R()) * (dead ? 0.8 : 0.72 + 0.28 * Math.sin(Math.min(1, k * 1.5 + 0.25) * Math.PI * 0.5));
    const el = dead ? -1.25 : THREE.MathUtils.lerp(o.upright ?? 1.32, -0.42 - o.droop * 0.3, k ** 0.9) + (R() - 0.5) * 0.16;
    const out = V(Math.cos(a), 0, Math.sin(a)), side = V(-Math.sin(a), 0, Math.cos(a)), seg = lod ? 5 : 9, phase = R() * 6.28, pts: THREE.Vector3[] = [];
    // the rachis: leaves the crown at its angle and arches over under its own weight
    let e = el; const p = crown.clone().addScaledVector(out, o.r1 * 0.6);
    for (let i = 0; i <= seg; i++) { pts.push(p.clone()); e -= ((dead ? 0.35 : o.droop) * (0.35 + 1.1 * (i / seg)) * Math.max(0.15, Math.cos(e))) * (9 / seg) * 0.2; p.addScaledVector(out, Math.cos(e) * len / seg).addScaledVector(UP, Math.sin(e) * len / seg); }
    const flex = (t: number) => 0.1 + t * t * (dead ? 0.5 : 1), hue = R();
    const leafC = (u: number, tip: number) => (dead ? mixC(DRY[0], DRY[1], R()) : mixC(mixC(GREEN[0], GREEN[1], 0.35 + hue * 0.5), GREEN[2], u * 0.4 + tip * 0.45 + (1 - k) * 0.25));
    const point = (t: number) => { const q = Math.min(seg - 1e-4, t * seg), i = Math.floor(q); return pts[i].clone().lerp(pts[i + 1], q - i); };
    const dirAt = (t: number) => { const i = Math.min(seg - 1, Math.floor(t * seg)); return pts[i + 1].clone().sub(pts[i]).normalize(); };
    if (!lod) L.blade(pts, side, (t) => 0.034 * (1 - t * 0.85), -0.5, (t) => (dead ? DRY[0] : mixC(C(0x7f8a3c), GREEN[2], t)), flex, phase);
    if (lod) {
      // two wings whose edges are cut into broad teeth
      const T = 9;
      for (const sd of [-1, 1]) for (let i = 0; i < T; i++) {
        const t0 = 0.14 + (i / T) * 0.84, t1 = 0.14 + ((i + 0.86) / T) * 0.84, d = dirAt(t0), up = d.clone().cross(side).normalize(); if (up.y < 0) up.negate();
        const w = o.leaflet * Math.sin(Math.min(1, t0 * 0.92 + 0.2) * Math.PI) ** 0.6, tip = point(Math.min(1, t1 + 0.03)).addScaledVector(side, sd * w * 0.82).addScaledVector(d, w * 0.42).addScaledVector(up, w * (0.22 - o.droop * 0.4));
        const x = L.v(point(t0), leafC(t0, 0), flex(t0), phase), y = L.v(point(t1), leafC(t1, 0), flex(t1), phase), z = L.v(tip, leafC(t1, 1), flex(t1) * 1.15, phase); L.t(x, y, z);
      }
      continue;
    }
    const m = o.leaflets;
    for (let i = 0; i < m; i++) for (const sd of [-1, 1]) {
      const t = 0.13 + (i / (m - 1)) * 0.86, d = dirAt(t), up = d.clone().cross(side).normalize(); if (up.y < 0) up.negate();
      const w = o.leaflet * Math.sin(Math.min(1, t * 0.9 + 0.2) * Math.PI) ** 0.55 * (0.88 + R() * 0.24) * (dead ? 0.7 : 1), fwd = 0.5 + t * 0.75 + (R() - 0.5) * 0.14, lift = o.plume * (((i * 3 + (sd > 0 ? 1 : 0)) % 4) - 1.5) * 0.36 + 0.22;
      const dir = side.clone().multiplyScalar(sd).addScaledVector(d, fwd).addScaledVector(up, dead ? -0.7 : lift).normalize(), a0 = point(t), sag = dead ? 0.5 : 0.24 + o.droop * 0.42;
      const mid = a0.clone().addScaledVector(dir, w * 0.52).addScaledVector(UP, -w * sag * 0.24), tip = a0.clone().addScaledVector(dir, w * 0.96).addScaledVector(UP, -w * sag), cr = d.clone().addScaledVector(dir, -d.dot(dir)).normalize(), hw = o.leaflet * 0.034 + 0.006, c0 = leafC(t, 0), c1 = leafC(t, 1), fx = flex(t);
      const A = L.v(a0.clone().addScaledVector(cr, -hw * 0.5), c0, fx, phase), B = L.v(a0.clone().addScaledVector(cr, hw * 0.5), c0, fx, phase), D = L.v(mid.clone().addScaledVector(cr, -hw), c0, fx * 1.06 + 0.02, phase), E = L.v(mid.clone().addScaledVector(cr, hw), c1, fx * 1.06 + 0.02, phase), F = L.v(tip, c1, fx * 1.16 + 0.05, phase);
      L.t(A, B, D); L.t(B, E, D); L.t(D, E, F);
    }
  }
  if (o.fruit && !lod) for (let b = 0; b < o.fruit; b++) {   // fruit hanging in bunches under the crown
    const a = b * 2.1 + 0.4, c = crown.clone().add(V(Math.cos(a) * 0.3, -0.34, Math.sin(a) * 0.3));
    for (let i = 0; i < 16; i++) { const q = c.clone().add(V((R() - 0.5) * 0.3, -R() * 0.62, (R() - 0.5) * 0.3)), r = 0.045 + R() * 0.018; L.tube([q.clone().add(V(0, -r, 0)), q, q.clone().add(V(0, r, 0))], (t) => (t === 0.5 ? r : r * 0.35), 5, () => mixC(C(0xa8641c), C(0xd89a34), R()), () => 0.12); }
  }
  return L.geo();
}
const PALMS: PalmSpec[] = [
  { seed: 3, trunk: 12.5, r0: 0.19, r1: 0.12, lean: 1.3, fronds: 19, len: 3.7, leaflets: 34, leaflet: 0.82, droop: 0.72, skirt: 3, fruit: 2, plume: 0.75, stub: false },
  { seed: 8, trunk: 9.5, r0: 0.2, r1: 0.13, lean: 2.1, fronds: 21, len: 3.9, leaflets: 36, leaflet: 0.86, droop: 0.95, skirt: 4, fruit: 3, plume: 0.4, stub: false },
  { seed: 5, trunk: 5.4, r0: 0.17, r1: 0.16, lean: 0.35, fronds: 20, len: 3.0, leaflets: 34, leaflet: 0.56, droop: 0.5, skirt: 5, fruit: 3, plume: 0.6, stub: true },
  { seed: 13, trunk: 16, r0: 0.17, r1: 0.1, lean: 0.8, fronds: 16, len: 3.2, leaflets: 32, leaflet: 0.78, droop: 0.85, skirt: 1, fruit: 2, plume: 0.15, stub: false },
];
const SMALL: PalmSpec = { seed: 21, trunk: 0, r0: 0.05, r1: 0.05, lean: 0, fronds: 10, len: 2.3, leaflets: 24, leaflet: 0.5, droop: 0.72, skirt: 0, fruit: 0, plume: 0.1, stub: false, upright: 1.25 };

// ── low plants ───────────────────────────────────────────────────────────────────────────────────────
const arc = (from: THREE.Vector3, a: number, el: number, len: number, droop: number, seg: number) => { const pts: THREE.Vector3[] = [], p = from.clone(), o = V(Math.cos(a), 0, Math.sin(a)); let e = el; for (let i = 0; i <= seg; i++) { pts.push(p.clone()); e -= droop / seg; p.addScaledVector(o, (Math.cos(e) * len) / seg).addScaledVector(UP, (Math.sin(e) * len) / seg); } return { pts, side: V(-Math.sin(a), 0, Math.cos(a)) }; };
function fernGeo() {
  const L = new Leafy(), R = rng(4);
  for (let f = 0; f < 11; f++) {
    const a = f * 2.39996, len = 0.72 + R() * 0.4, seg = 7, { pts, side } = arc(V(), a, 1.05 - R() * 0.35, len, 1.35 + R() * 0.4, seg), ph = R() * 6;
    for (let i = 0; i < 17; i++) for (const sd of [-1, 1]) {
      const t = 0.12 + (i / 17) * 0.88, q = Math.min(seg - 1e-4, t * seg), k = Math.floor(q), p = pts[k].clone().lerp(pts[k + 1], q - k), d = pts[k + 1].clone().sub(pts[k]).normalize(), w = 0.23 * Math.sin(Math.min(1, t * 0.85 + 0.17) * Math.PI) ** 0.8 + 0.012;
      const tip = p.clone().addScaledVector(side, sd * w).addScaledVector(d, w * 0.36).addScaledVector(UP, -w * 0.16), c0 = mixC(C(0x24491a), C(0x3a6a22), R()), c1 = mixC(c0, C(0x77a03a), 0.45);
      const x = L.v(p.clone().addScaledVector(d, -0.026), c0, t * t * 0.4, ph), y = L.v(p.clone().addScaledVector(d, 0.026), c0, t * t * 0.4, ph), z = L.v(tip, c1, t * t * 0.45, ph); L.t(x, y, z);
    }
  }
  return L.geo();
}
/** A broad leaf on its stalk: heliconia, banana. */
function paddle(L: Leafy, from: THREE.Vector3, a: number, el: number, stalk: number, len: number, width: number, droop: number, c0: THREE.Color, c1: THREE.Color, ph: number, flex: number, torn = 0, R = rng(1)) {
  const s = arc(from, a, el, stalk, 0.12, 2), tip = s.pts[2], b = arc(tip, a, el - 0.12, len, droop, torn ? 11 : 8);
  L.blade(s.pts, s.side, () => width * 0.05 + 0.006, -0.6, () => mixC(c1, C(0x9aa050), 0.5), (t) => t * 0.2 * flex, ph);
  const w = (t: number) => width * Math.sin(Math.min(1, t * 0.93 + 0.07) * Math.PI) ** 0.55 * (torn && t > 0.15 && t < 0.96 ? 1 - torn * R() : 1);
  L.blade(b.pts, b.side, w, 0.24, (t, e) => mixC(mixC(c0, c1, e * 0.65), C(0xa3a34a), e ? 0.05 : 0.38), (t) => (0.2 + t * t * 0.9) * flex, ph);
}
function heliconiaGeo() {
  const L = new Leafy(), R = rng(9);
  for (let i = 0; i < 9; i++) paddle(L, V((R() - 0.5) * 0.5, 0, (R() - 0.5) * 0.5), i * 2.4, 1.36 - R() * 0.3, 0.55 + R() * 0.6, 0.85 + R() * 0.4, 0.15, 0.85 + R() * 0.6, C(0x1f4a18), C(0x44782a), R() * 6, 0.5);
  for (let b = 0; b < 3; b++) {   // the red lobster-claw bracts, stepping down on either side of their stem
    const a = b * 2.3 + 0.6, o = V(Math.cos(a), 0, Math.sin(a)), s = arc(V(o.x * 0.12, 0, o.z * 0.12), a, 1.42, 1.15 + b * 0.16, 0.5, 5); L.tube(s.pts, () => 0.012, 4, () => C(0x5a7a2a), (t) => t * 0.2);
    for (let i = 0; i < 6; i++) { const p = s.pts[5].clone().add(V(o.x * i * 0.018, -i * 0.068 + 0.12, o.z * i * 0.018)), sd = i % 2 ? 1 : -1, q = s.side.clone().multiplyScalar(sd * (0.17 - i * 0.012)).add(V(0, 0.075, 0)); L.blade([p, p.clone().addScaledVector(q, 0.5).add(V(0, -0.012, 0)), p.clone().add(q)], UP.clone(), (t) => 0.034 * (1 - t), 0.4, (t) => mixC(C(0xd4261a), C(0xf2a51e), t ** 2), () => 0.22); }
  }
  return L.geo();
}
function bananaGeo() {
  const L = new Leafy(), R = rng(17), H = 2.4;
  L.tube([V(), V(0.03, H * 0.5, 0), V(0.05, H, 0.02)], (t) => 0.13 - t * 0.05, 8, (t, s) => mixC(C(0x6a6a34), C(0x4c3a22), ((s * 5) % 4) / 5 + (1 - t) * 0.25), (t) => t * 0.06);
  for (let i = 0; i < 10; i++) paddle(L, V(0.05, H - 0.1 + R() * 0.12, 0.02), i * 2.4, 1.35 - (i / 10) * 0.95, 0.4, 1.9 + R() * 0.5, 0.31, 1.1 + (i / 10) * 0.9, C(0x2f6320), C(0x5f9434), R() * 6, 0.8, 0.45, R);
  for (let i = 0; i < 3; i++) paddle(L, V(0.05, H - 0.15, 0.02), i * 2.2 + 1, -1.0, 0.25, 1.4, 0.15, 0.4, C(0x7a5a30), C(0xa07c44), 1, 0.3, 0.6, R);
  return L.geo();
}
function taiobaGeo() {   // elephant ear: big hearts on long stalks, by the water
  const L = new Leafy(), R = rng(31);
  for (let i = 0; i < 7; i++) {
    const a = i * 2.4 + R(), h = 0.5 + R() * 0.65, s = arc(V(), a, 1.3 - R() * 0.35, h, 0.4, 3), ph = R() * 6; L.tube(s.pts, () => 0.011, 4, () => C(0x5c7a34), (t) => t * 0.2, ph);
    const tip = s.pts[3], b = arc(tip.clone().addScaledVector(V(Math.cos(a), 0, Math.sin(a)), -0.14), a, 0.12, 0.62 + R() * 0.2, 1.0, 7);
    L.blade(b.pts, b.side, (t) => 0.27 * Math.sin(Math.min(1, t * 0.7 + 0.27) * Math.PI) ** 0.8 * (t < 0.1 ? 0.75 : 1), 0.12, (t, e) => mixC(C(0x255a22), C(0x5a9038), e ? 0.35 : 0.75), (t) => 0.2 + t * 0.25, ph);
  }
  return L.geo();
}
function maniocGeo() {
  const L = new Leafy(), R = rng(23);
  for (let s = 0; s < 3; s++) {
    const a = s * 2.1, st = arc(V(Math.cos(a) * 0.05, 0, Math.sin(a) * 0.05), a, 1.35, 1.25 + R() * 0.35, 0.15, 4); L.tube(st.pts, (t) => 0.017 - t * 0.007, 5, () => C(0x8a6a50), (t) => t * 0.14);
    for (let i = 0; i < 10; i++) {
      const b = i * 2.4, p = st.pts[4].clone().lerp(st.pts[2], i / 13), pet = arc(p, b, 0.65 - i * 0.09, 0.24 + R() * 0.12, 0.3, 2), ph = R() * 6; L.blade(pet.pts, pet.side, () => 0.005, 0, () => C(0xb0483a), () => 0.2, ph);
      for (let k = -3; k <= 3; k++) { const l = arc(pet.pts[2], b + k * 0.5, 0.1, 0.24 - Math.abs(k) * 0.028, 0.95, 3); L.blade(l.pts, l.side, (t) => 0.027 * Math.sin((t * 0.88 + 0.08) * Math.PI) + 0.001, 0.25, (t, e) => mixC(C(0x2c5a26), C(0x6a9a40), e * 0.5 + R() * 0.25), (t) => 0.22 + t * 0.1, ph); }
    }
  }
  return L.geo();
}
function maizeGeo() {
  const L = new Leafy(), R = rng(29), H = 2.0; L.tube([V(), V(0.02, H * 0.5, 0), V(0, H, 0.03)], (t) => 0.018 - t * 0.011, 5, (t) => mixC(C(0x7c8a40), C(0xa8a058), t), (t) => t * t * 0.3);
  for (let i = 0; i < 10; i++) { const a = i * Math.PI + (R() - 0.5) * 0.9, y = 0.25 + (i / 10) * 1.5, b = arc(V(0, y, 0), a, 1.05, 0.85 + R() * 0.2, 2.1, 7); L.blade(b.pts, b.side, (t) => 0.043 * Math.sin((t * 0.9 + 0.1) * Math.PI) ** 0.6, 0.35, (t, e) => mixC(mixC(C(0x3c6a24), C(0x7a9c3c), e * 0.5), C(0xb4a055), i < 3 ? 0.65 : t * 0.25), (t) => 0.1 + (y / H) * 0.2 + t * 0.35, i); }
  for (let i = 0; i < 9; i++) { const b = arc(V(0, H - 0.05, 0.03), i * 2.4, 1.3 - (i / 9) * 0.6, 0.34, 0.5, 3); L.blade(b.pts, b.side, () => 0.009, 0, () => C(0xc9ab62), (t) => 0.32 + t * 0.12, i); }
  L.tube([V(0.03, 0.95, 0.02), V(0.08, 1.08, 0.04), V(0.1, 1.22, 0.05)], (t) => (t === 0.5 ? 0.036 : 0.014), 6, () => C(0x9aa24c), () => 0.14);
  return L.geo();
}
/** Tall pasture grass gone to seed: what the deer stand in. */
function capimGeo(seed: number) {
  const L = new Leafy(), R = rng(seed);
  for (let i = 0; i < 44; i++) { const a = R() * 6.28, r = Math.sqrt(R()) * 0.3, b = arc(V(Math.cos(a) * r, -0.05, Math.sin(a) * r), a + (R() - 0.5), 1.5 - R() * 0.35, 0.75 + R() * 0.62, 0.55 + R() * 1.1, 4), dry = R(); L.blade(b.pts, b.side, (t) => 0.0085 * (1 - t ** 2), 0.3, (t) => mixC(mixC(C(0x33501c), C(0x86943e), t), C(0xc7ac62), dry * t), (t) => t * t * 0.8, R() * 0.9); }
  for (let i = 0; i < 11; i++) { const a = R() * 6.28, b = arc(V(Math.cos(a) * 0.12, 0, Math.sin(a) * 0.12), a, 1.45, 1.25 + R() * 0.45, 0.45, 5), ph = R(); L.blade(b.pts, b.side, () => 0.0035, 0, () => C(0xa99a58), (t) => t * t * 0.85, ph); for (let k = 0; k < 12; k++) { const t = 0.74 + (k / 12) * 0.26, q = Math.min(4.999, t * 5), j = Math.floor(q), p = b.pts[j].clone().lerp(b.pts[j + 1], q - j), aa = k * 2.4; const x = L.v(p, C(0xc79a6a), t * t * 0.85, ph), y = L.v(p.clone().add(V(Math.cos(aa) * 0.05, 0.035, Math.sin(aa) * 0.05)), C(0xe6c492), t * t * 0.87, ph), z = L.v(p.clone().add(V(0, 0.026, 0)), C(0xc79a6a), t * t * 0.85, ph); L.t(x, y, z); } }
  return L.geo();
}

// ── the canopy: broad-crowned trees of the Atlantic forest, buttressed at the foot ──────────────────────────────────────
interface TreeSpec { seed: number; H: number; r: number; crown: [number, number][]; spread: number; flower?: number }
/** Unit-free metres. Crowns are a dark inner mass wrapped in leaf sprays, so they are full from every side for few triangles. */
function treeGeo(o: TreeSpec, lod: 0 | 1) {
  const L = new Leafy(), R = rng(o.seed), bark = C(0x7a7060), moss = C(0x4c5434), dark = C(0x3c342a), nrm: number[] = [];
  const fork = o.H * 0.52, trunk = Array.from({ length: lod ? 4 : 8 }, (_, i) => { const t = i / (lod ? 3 : 7); return V(Math.sin(t * 3 + o.seed) * 0.22 * t, fork * t - 0.2, Math.cos(t * 2.4 + o.seed) * 0.22 * t); });
  L.k = 2;
  const sides = lod ? 5 : 12, b0 = L.n; L.tube(trunk, (t) => o.r * (1 - t * 0.42), sides, (t, s) => mixC(mixC(bark, dark, ((s * 7) % 5) / 6), moss, Math.max(0, 0.5 - t) * (s % 3 ? 0.4 : 1)), (t) => t * 0.02);
  if (!lod) for (let j = 0; j < 3; j++) for (let s = 0; s < sides; s++) { const k = (b0 + j * sides + s) * 3, f = 1 + (s % 3 === 0 ? 1.7 : 0.1) * [1, 0.32, 0.07][j]; L.p[k] = trunk[j].x + (L.p[k] - trunk[j].x) * f; L.p[k + 2] = trunk[j].z + (L.p[k + 2] - trunk[j].z) * f; }   // buttress roots
  const top = trunk[trunk.length - 1], blobs = o.crown.map(([u, h], i) => { const a = i * 2.39996 + o.seed, d = u * o.spread; return { c: V(Math.cos(a) * d, o.H * h, Math.sin(a) * d), r: o.spread * (0.44 + R() * 0.16) * (1 - u * 0.2) }; });
  for (const b of blobs) { const m = top.clone().lerp(b.c, 0.55).add(V(0, -0.5, 0)); L.tube([top.clone().add(V(0, -0.35, 0)), m, b.c], (t) => o.r * (0.44 - t * 0.33), lod ? 3 : 6, () => mixC(bark, dark, 0.35), (t) => 0.02 + t * 0.06); }
  L.k = 0; const wood = L.n, soft: THREE.Vector3[] = [], centre = V(0, o.H * 0.72, 0);
  const lo = C(0x14270d), a1 = C(0x26441a), a2 = C(0x4b7228), a3 = C(0x7d9a3c);
  for (const [bi, b] of blobs.entries()) {
    L.k = -1; const core = new THREE.IcosahedronGeometry(1, lod ? 1 : 2), cp = core.attributes.position, k0 = L.n; void bi;
    for (let i = 0; i < cp.count; i++) { const v = V().fromBufferAttribute(cp, i), n = 0.58 + 0.18 * Math.sin(v.x * 5 + o.seed) * Math.sin(v.y * 4 + 1) * Math.sin(v.z * 5 + 2), q = b.c.clone().add(V(v.x * b.r * n * 0.86, v.y * b.r * n * 0.5, v.z * b.r * n * 0.86)); L.v(q, mixC(lo, a1, v.y * 0.5 + 0.3), 0.08, bi); soft.push(v.clone().multiplyScalar(0.5).add(q.clone().sub(centre).normalize()).normalize()); }
    for (let i = 0; i < cp.count; i += 3) L.t(k0 + i, k0 + i + 1, k0 + i + 2); L.k = 0;
    // sprays: cards of real leaves over the crown's skin, tilted every way so no edge lines up, lit as one round mass
    const n = Math.round((lod ? 15 : 46) * (b.r / 2.2));
    for (let i = 0; i < n; i++) {
      const y = 1 - (i + 0.5) / n * 1.62, rr = Math.sqrt(Math.max(0, 1 - y * y)), a = i * 2.39996 + bi, out = V(Math.cos(a) * rr, y, Math.sin(a) * rr), q = b.c.clone().add(V(out.x * b.r * 0.86, out.y * b.r * 0.54, out.z * b.r * 0.86)), sn = out.clone().multiplyScalar(0.7).add(q.clone().sub(centre).normalize()).normalize();
      const face = out.clone().add(V((R() - 0.5) * 1.5, (R() - 0.2) * 0.9, (R() - 0.5) * 1.5)).normalize(), t1 = V(-face.z, 0.0001, face.x).normalize(), t2 = face.clone().cross(t1).normalize(), g = R() * 6.283, ux = t1.clone().multiplyScalar(Math.cos(g)).addScaledVector(t2, Math.sin(g)), uy = face.clone().cross(ux), size = (lod ? 1.5 : 0.98) * (0.8 + R() * 0.45) * (b.r / 2.2) ** 0.5, hue = R(), ph = R() * 6, lit = Math.max(0, out.y);
      const base = o.flower && hue > 0.35 ? C(o.flower) : mixC(mixC(a1, a2, 0.25 + lit * 0.6 + hue * 0.25), a3, lit * 0.35 * R() + (hue > 0.9 ? 0.4 : 0)); L.k = 1; const id: number[] = [];
      for (const [cx, cy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { L.uv = [cx * 0.5 + 0.5, cy * 0.5 + 0.5]; id.push(L.v(q.clone().addScaledVector(ux, cx * size).addScaledVector(uy, cy * size).addScaledVector(out, -0.22 * size * (cx * cx + cy * cy) * 0.5), mixC(base, lo, out.y < -0.1 ? 0.45 : 0), 0.14 + 0.1 * (cy + 1), ph)); soft.push(sn.clone().addScaledVector(ux, cx * 0.28).addScaledVector(uy, cy * 0.28).normalize()); }
      L.k = 0; L.uv = [0, 0]; L.t(id[0], id[1], id[2]); L.t(id[0], id[2], id[3]);
    }
  }
  const g = L.geo(), na = g.attributes.normal; soft.forEach((v, i) => na.setXYZ(wood + i, v.x, v.y, v.z)); void nrm; return g;
}
const TREES: TreeSpec[] = [
  { seed: 2, H: 14, r: 0.36, spread: 4.4, crown: [[0, 0.93], [0.62, 0.8], [0.66, 0.78], [0.6, 0.84], [0.7, 0.72]] },
  { seed: 7, H: 17, r: 0.4, spread: 4.0, crown: [[0, 0.95], [0.5, 0.86], [0.6, 0.76], [0.55, 0.68], [0.62, 0.8]] },
  { seed: 11, H: 12, r: 0.3, spread: 4.0, crown: [[0.1, 0.9], [0.62, 0.78], [0.6, 0.74], [0.66, 0.82]] },
  { seed: 19, H: 13, r: 0.32, spread: 3.7, crown: [[0, 0.92], [0.6, 0.8], [0.62, 0.77], [0.58, 0.83]], flower: 0xf0b81e },   // an ipê in yellow flower
  { seed: 23, H: 15, r: 0.52, spread: 7.6, crown: [[0, 0.93], [0.62, 0.8], [0.66, 0.76], [0.6, 0.82], [0.7, 0.72], [0.42, 0.9], [0.68, 0.78], [0.86, 0.7], [0.84, 0.74]] },   // the great fig of the yard
];

/** Two small pictures made here once: a tiling bark, and a spray of leaves (green: light and dark; alpha: the cut). */
let maps: { bark: THREE.Texture; spray: THREE.Texture } | null = null;
function plantMaps() {
  if (maps) return maps; const S = 256, d = new Uint8Array(S * S * 4), h = (x: number, y: number, px: number, py: number, o: number) => { const a = Math.imul(((x % px) + px) % px, 374761393) ^ Math.imul(((y % py) + py) % py, 668265263) ^ Math.imul(o + 3, 1442695041), b = Math.imul(a ^ (a >>> 13), 1274126177); return ((b ^ (b >>> 16)) >>> 0) / 4294967296; };
  const ns = (u: number, v: number, px: number, py: number, o: number) => { const x = u * px, y = v * py, a = Math.floor(x), b = Math.floor(y), s = (x - a) ** 2 * (3 - 2 * (x - a)), t = (y - b) ** 2 * (3 - 2 * (y - b)); return (h(a, b, px, py, o) * (1 - s) + h(a + 1, b, px, py, o) * s) * (1 - t) + (h(a, b + 1, px, py, o) * (1 - s) + h(a + 1, b + 1, px, py, o) * s) * t; };
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) { const u = i / S, v = j / S, w = u + (ns(u, v, 4, 6, 1) - 0.5) * 0.09, ridge = Math.min(1, Math.abs(ns(w, v, 14, 5, 2) - 0.5) * 3.4 + 0.05), fine = ns(u, v, 64, 26, 3), crack = Math.min(1, Math.abs(ns(u, v + (ns(u, v, 9, 9, 4) - 0.5) * 0.06, 9, 17, 5) - 0.5) * 7 + 0.35), l = (0.28 + ridge * 0.6) * (0.72 + fine * 0.4) * (0.75 + crack * 0.25), m = ns(u, v, 5, 5, 6) * 0.6 + ns(u, v, 17, 17, 7) * 0.4; d.set([Math.min(255, l * 255), m * 255, 0, 255], (j * S + i) * 4); }
  const bark = new THREE.DataTexture(d, S, S, THREE.RGBAFormat); bark.wrapS = bark.wrapT = THREE.RepeatWrapping; bark.magFilter = THREE.LinearFilter; bark.minFilter = THREE.LinearMipmapLinearFilter; bark.generateMipmaps = true; bark.anisotropy = 4; bark.needsUpdate = true;
  const c = document.createElement('canvas'), W = (c.width = c.height = 512), g = c.getContext('2d')!, R = rng(91);
  // four twigs fan from the middle; leaves in pairs down each, back ones dark, front ones bright
  const leaf = (x: number, y: number, a: number, l: number, v: number) => { g.save(); g.translate(x, y); g.rotate(a); const w = l * 0.27; for (const s of [-1, 1]) { const k = Math.round(255 * Math.min(1, v * (s > 0 ? 1.12 : 0.84))); g.fillStyle = `rgb(${k},${k},${k})`; g.beginPath(); g.moveTo(0, 0); g.bezierCurveTo(l * 0.25, w * 1.25 * s, l * 0.7, w * 1.1 * s, l, 0); g.closePath(); g.fill(); } g.strokeStyle = `rgba(255,255,255,.28)`; g.lineWidth = 1.2; g.beginPath(); g.moveTo(0, 0); g.lineTo(l * 0.95, 0); g.stroke(); g.restore(); };
  for (let layer = 0; layer < 3; layer++) for (let t = 0; t < 7; t++) { const a = (t / 7) * 6.283 + layer * 0.45 + R() * 0.4, len = W * (0.24 + R() * 0.13), x0 = W / 2, y0 = W / 2, v = 0.3 + layer * 0.2; g.strokeStyle = 'rgb(70,70,70)'; g.lineWidth = 3; g.beginPath(); g.moveTo(x0, y0); g.lineTo(x0 + Math.cos(a) * len, y0 + Math.sin(a) * len); g.stroke(); for (let k = 0; k <= 6; k++) { const u = 0.12 + (k / 6) * 0.88, x = x0 + Math.cos(a) * len * u, y = y0 + Math.sin(a) * len * u, l = W * (0.085 + R() * 0.035); if (k === 6) leaf(x, y, a, l * 1.1, v + R() * 0.25); else for (const s of [-1, 1]) leaf(x, y, a + s * (0.75 + R() * 0.35), l, v + R() * 0.25); } }
  const spray = new THREE.CanvasTexture(c); spray.anisotropy = 4; spray.generateMipmaps = true; spray.minFilter = THREE.LinearMipmapLinearFilter; return (maps = { bark, spray });
}

// ── the material every plant shares ──────────────────────────────────────────────────────────────────────
/** `bend` metres the tip travels in a full gust; the LOD band [a, b, c, d] fades in a→b and out c→d. */
function leafMaterial(bend: number, band: [number, number, number, number], glow = 1, rough = 0.62, soft = false, cards = soft) {
  const m = new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide, alphaToCoverage: true, metalness: 0 });
  const inst: N = attribute('inst', 'vec4'), fx: N = attribute('flex', 'vec2'), col: N = attribute('col', 'vec3'), seed: N = fract(inst.w), shade: N = floor(inst.w).div(9);
  const ld: N = localWindDir(inst.z), push: N = windAt(vec2(inst.x, inst.y)), ph: N = fx.y.add(seed.mul(6.28));
  const rock: N = sin(time.mul(1.5).add(ph)).mul(0.5).add(sin(time.mul(3.7).add(ph.mul(1.7))).mul(0.22)), k: N = fx.x.mul(bend);
  m.positionNode = positionLocal.add(vec3(ld.x.mul(push).add(rock.mul(0.22).mul(push.add(0.25))), rock.mul(0.34).mul(push.add(0.2)).sub(push.mul(0.3)), ld.y.mul(push).add(rock.mul(0.18).mul(push.add(0.25)))).mul(k));
  const base: N = col.mul(seed.mul(0.36).add(0.84)).mul(mix(vec3(1, 1, 1), vec3(1.12, 1.0, 0.72), fract(seed.mul(7.3)).mul(0.6)));
  // bark: scanned-looking fissures from two flat projections, pale lichen in patches; cards: the leaf spray's own light and dark
  const lc: N = attribute('lc', 'vec3'), isBark: N = smoothstep(1.4, 1.6, lc.z), isCard: N = smoothstep(0.4, 0.6, lc.z).sub(isBark), pg: N = positionGeometry, wx: N = smoothstep(0.35, 0.65, abs((normalGeometry as N).x));
  const { bark: bt, spray: st } = plantMaps(), bUv: N = mix(vec2(pg.x, pg.y), vec2(pg.z, pg.y), wx).mul(vec2(1.15, 0.42)).add(seed), bk: N = texture(bt, bUv), sp: N = cards ? texture(st, lc.xy) : null;
  const leaf: N = cards ? base.mul(mix(float(1), (sp.g as N).mul(1.55).add(0.18), isCard)) : base;
  const lichen: N = smoothstep(0.56, 0.7, texture(bt, bUv.mul(vec2(0.27, 0.6)).add(0.37)).g), barkC: N = mix(base.mul((bk.r as N).mul(1.5).add(0.12)), vec3(0.42, 0.44, 0.36).mul((bk.r as N).mul(0.8).add(0.45)), lichen.mul(0.55));
  const albedo: N = mix(leaf, barkC, isBark);
  m.colorNode = albedo.mul(float(1).sub(shade.mul(0.22)));
  // low sun through the leaf: bright yellow-green when you look toward it, dimmed under the canopy
  const v: N = normalize(positionWorld.sub(cameraPosition)), through: N = pow(max(dot(v, sunU.dir), 0), 2.6);
  m.emissiveNode = leaf.mul(float(1).sub(isBark)).mul(smoothstep(-0.95, -0.05, lc.z).mul(0.85).add(0.15)).mul(vec3(1.5, 1.45, 0.5)).mul(sunU.col).mul(sunU.amt).mul(through.mul(1.5).add(0.12)).mul(float(1).sub(shade.mul(0.78))).mul(glow);
  m.roughnessNode = mix(float(rough), float(0.95), isBark);
  // both faces lit as if they faced the light's side; near the ground plants borrow the sky's normal so a mass reads soft
  m.normalNode = normalize((normalView as N).mul(faceDirection as N).mul(0.55).add((transformNormalToView as N)(normalize((normalLocal as N).abs().mul(vec3(0.25, 0.4, 0.25)).add(vec3(0, 0.7, 0)))).mul(0.45)));
  if (soft) m.normalNode = (transformNormalToView as N)(normalLocal);
  void bumpMap; void select;
  const d: N = camDist(vec2(inst.x, inst.y));
  let o: N = float(1);
  if (band[1] > 0) o = o.mul(fadeIn(d, band[0], band[1]));
  if (band[3] < 1e5) o = o.mul(fadeOut(d, band[2], band[3]));
  if (cards) o = o.mul(mix(float(1), cutAlpha(sp.a, 0.38, float(1)), isCard));
  m.opacityNode = o; m.maskNode = keep(o);
  return m;
}

// ── drawing thousands: one instanced mesh per plant, repacked to what the camera can see ──────────────────────────────
export interface Spot { x: number; y: number; z: number; yaw: number; s: number; sy?: number; shade: number }
const _f = new THREE.Frustum(), _m = new THREE.Matrix4(), _s = new THREE.Sphere();
export class Herd {
  readonly mesh: THREE.InstancedMesh;
  private src: Float32Array; private inst: Float32Array; private bound: Float32Array; private slot: Int32Array; private n: number; private ia: THREE.InstancedBufferAttribute;
  constructor(geo: THREE.BufferGeometry, mat: THREE.Material, spots: Spot[], private minD: number, private maxD: number, private keepNear = 0, shadow = true) {
    this.n = spots.length; const cap = Math.max(1025, this.n);
    this.mesh = new THREE.InstancedMesh(geo, mat, cap); this.mesh.frustumCulled = false; this.mesh.castShadow = shadow; this.mesh.receiveShadow = true;
    this.ia = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4); this.ia.setUsage(THREE.DynamicDrawUsage); this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); geo.setAttribute('inst', this.ia);
    this.src = new Float32Array(this.n * 16); this.inst = new Float32Array(this.n * 4); this.bound = new Float32Array(this.n * 4); this.slot = new Int32Array(cap).fill(-1);
    const o = new THREE.Object3D(), bs = geo.boundingSphere!;
    spots.forEach((p, i) => {
      o.position.set(p.x, p.y, p.z); o.rotation.y = p.yaw; o.scale.set(p.s, p.sy ?? p.s, p.s); o.updateMatrix(); this.src.set(o.matrix.elements, i * 16);
      this.inst.set([p.x, p.z, p.yaw, Math.round(Math.min(1, Math.max(0, p.shade)) * 9) + ((i * 0.61803) % 1) * 0.98], i * 4);
      _s.copy(bs).applyMatrix4(o.matrix); this.bound.set([_s.center.x, _s.center.y, _s.center.z, _s.radius + 0.5], i * 4);
    });
  }
  get drawn() { return this.mesh.count; }
  cull(cam: THREE.Vector3, f: THREE.Frustum) {
    let n = 0, lo = 1e9, hi = -1; const M = this.mesh.instanceMatrix.array as Float32Array, I = this.ia.array as Float32Array, a2 = this.minD ** 2, b2 = this.maxD ** 2, k2 = this.keepNear ** 2, P = f.planes;
    for (let i = 0; i < this.n; i++) {
      const dx = this.inst[i * 4] - cam.x, dz = this.inst[i * 4 + 1] - cam.z, d = dx * dx + dz * dz; if (d < a2 || d > b2) continue;
      if (d > k2) { const x = this.bound[i * 4], y = this.bound[i * 4 + 1], z = this.bound[i * 4 + 2], r = this.bound[i * 4 + 3]; let out = false; for (let p = 0; p < 4; p++) { const q = P[p].normal; if (q.x * x + q.y * y + q.z * z + P[p].constant < -r) { out = true; break; } } if (out) continue; }
      if (this.slot[n] !== i) { this.slot[n] = i; M.set(this.src.subarray(i * 16, i * 16 + 16), n * 16); I.set(this.inst.subarray(i * 4, i * 4 + 4), n * 4); if (n < lo) lo = n; hi = n; }
      n++;
    }
    if (hi >= 0) { const A = this.mesh.instanceMatrix; A.clearUpdateRanges(); A.addUpdateRange(lo * 16, (hi - lo + 1) * 16); A.needsUpdate = true; this.ia.clearUpdateRanges(); this.ia.addUpdateRange(lo * 4, (hi - lo + 1) * 4); this.ia.needsUpdate = true; }
    this.mesh.count = n; this.mesh.visible = n > 0;
  }
}

export type Plant = 'tree0' | 'tree1' | 'tree2' | 'tree3' | 'tree4' | 'palm0' | 'palm1' | 'palm2' | 'palm3' | 'small' | 'fern' | 'heliconia' | 'banana' | 'taioba' | 'manioc' | 'maize' | 'capim';
export function buildFlora(spots: Record<Plant, Spot[]>, density = 1) {
  const group = new THREE.Group(); group.name = 'palmares-flora';
  const herds: Record<string, Herd> = {};
  const add = (name: string, h: Herd) => { h.mesh.name = 'flora-' + name; herds[name] = h; group.add(h.mesh); };
  const near = 46 * (0.6 + 0.4 * density), thin = (s: Spot[]) => (density >= 1 ? s : s.filter((_, i) => ((i * 0.61803) % 1) < density));
  PALMS.forEach((o, i) => {
    const s = spots[`palm${i}` as Plant]; if (!s.length) return;
    add(`palm${i}`, new Herd(palmGeo(o, 0), leafMaterial(0.62, [0, 0, near - 7, near + 3], 0.62, 0.46), s, 0, near + 3, 30));
    add(`palm${i}-far`, new Herd(palmGeo(o, 1), leafMaterial(0.62, [near - 7, near + 3, 1e6, 1e6], 0.62, 0.6), s, near - 7, 1e4, 0));
  });
  TREES.forEach((o, i) => {
    const s = spots[`tree${i}` as Plant]; if (!s.length) return; const e = i === 4 ? 70 : near;
    add(`tree${i}`, new Herd(treeGeo(o, 0), leafMaterial(0.5, [0, 0, e - 7, e + 3], 0.55, 0.7, true), s, 0, e + 3, 30));
    add(`tree${i}-far`, new Herd(treeGeo(o, 1), leafMaterial(0.5, [e - 7, e + 3, 1e6, 1e6], 0.5, 0.8, true), s, e - 7, 1e4, 0));
  });
  const low = (name: Plant, geo: THREE.BufferGeometry, bend: number, far: number, glow: number, rough = 0.6) => { if (spots[name].length) add(name, new Herd(geo, leafMaterial(bend, [0, 0, far * 0.76, far], glow, rough), thin(spots[name]), 0, far, 9, name === 'small' || name === 'banana' || name === 'maize')); };
  low('small', palmGeo(SMALL, 0), 0.4, 74, 0.55); low('fern', fernGeo(), 0.16, 46, 0.62, 0.75); low('heliconia', heliconiaGeo(), 0.22, 82, 0.6, 0.45); low('banana', bananaGeo(), 0.34, 190, 0.7, 0.45); low('taioba', taiobaGeo(), 0.16, 62, 0.65, 0.45);
  low('manioc', maniocGeo(), 0.2, 105, 0.6, 0.65); low('maize', maizeGeo(), 0.32, 150, 0.68, 0.6); low('capim', capimGeo(41), 0.42, 88, 0.72, 0.75);
  return {
    group, herds,
    update(cam: THREE.PerspectiveCamera) { cam.updateMatrixWorld(); _m.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); _f.setFromProjectionMatrix(_m, cam.coordinateSystem, cam.reversedDepth); for (const h of Object.values(herds)) h.cull(cam.position, _f); },
  };
}
