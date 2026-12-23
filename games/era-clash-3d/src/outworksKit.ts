// The town's smaller structures, from the same parts and surfaces as its buildings (sengokuKit.ts): timber bridges on
// trestles, the fireproof storehouse (kura), stone lanterns and the shrine gate.
//
// Each stands in its own frame (metres, y up, front or run along z).
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { collide } from './core/collision';
import type { TownKit } from './townKit';
import { at, bx, face, grain, ishigaki, kirizuma, moved, noise, pent, rect, sweep, walls, type Sink } from './sengokuKit';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
/** A round or many-sided turning, its foot at y; UVs in metres. */
export function turn(r1: number, r0: number, h: number, x: number, y: number, z: number, n = 10, rx = 0, rz = 0) {
  const g = new THREE.CylinderGeometry(r1, r0, h, n), uv = g.attributes.uv, c = Math.PI * (r0 + r1);
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * c, uv.getY(i) * h);
  if (rx || rz) g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, 0, rz)));
  return g.translate(x, y + h / 2, z).toNonIndexed();
}
/** A water-worn stone about r across its half. */
export function pebble(r: number, seed: number, flat = 0.6) {
  const g = new THREE.IcosahedronGeometry(r, 1), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const v = V(p.getX(i), p.getY(i), p.getZ(i)).divideScalar(r), k = 1 + 0.16 * Math.sin(v.x * 3.1 + seed) + 0.13 * Math.sin(v.y * 4.3 + seed * 2.7) + 0.12 * Math.sin(v.z * 3.7 + seed * 5.1);
    p.setXYZ(i, v.x * r * k, v.y * r * k * flat, v.z * r * k);
    g.attributes.normal.setXYZ(i, ...(V(v.x, v.y / flat, v.z).normalize().toArray()));
    g.attributes.uv.setXY(i, v.x * r + seed, (v.z + v.y) * r);
  }
  return g.rotateY(seed * 9);
}

// ── Bridges ──────────────────────────────────────────────────────────────────────────────────────────────────────
/** Where a trestle's posts stand across a bridge w wide. */
export const trestleXs = (w: number) => { const n = Math.max(1, Math.round((w - 0.8) / 2.1)); return Array.from({ length: n + 1 }, (_, i) => (i / n - 0.5) * (w - 0.8)); };
/** A timber bridge (keta-bashi) along z: curved girders on trestles, planks laid across them one by one, a kerb,
 *  posts and rails. `y(u)` is the top of the deck. `bed`: how deep the trestles stand; `foot`: how deep the abutments go. */
export function bridge(S: Sink, w: number, L: number, y: (u: number) => number, o: { piers: number[]; bed: number; foot: number; finials?: boolean }) {
  const N = Math.max(8, Math.round(L / 1.6)), us = Array.from({ length: N + 1 }, (_, i) => (i / N - 0.5) * L);
  const run = (x: number, dy: number, a: number, h: number) => grain(sweep(us.map((u) => V(x, y(u) + dy, u)), a, h, V(1, 0, 0)));
  const slope = (u: number) => -Math.atan2(y(u + 0.1) - y(u - 0.1), 0.2);
  for (const x of trestleXs(w)) S(run(x, -0.46, 0.28, 0.37), 'timber');
  const n = Math.round(L / 0.27);
  for (let i = 0; i < n; i++) {
    const u = ((i + 0.5) / n - 0.5) * L, k = noise(i * 3.7 + w);
    S(bx(w + 0.16 + k * 0.1, 0.1, L / n - 0.014, (k - 0.5) * 0.05, y(u) - 0.052 - noise(i * 9.1) * 0.012, u, slope(u)), 'wood');
  }
  const bays = Math.max(4, Math.round(L / 1.9 / 2) * 2);
  for (const s of [-1, 1]) {
    const x = s * (w / 2 - 0.12);
    S(run(x, -0.005, 0.2, 0.15), 'timber'); S(run(x, 0.42, 0.08, 0.1), 'timber'); S(run(x, 0.86, 0.15, 0.13), 'timber');
    for (let i = 0; i <= bays; i++) {
      const u = (i / bays - 0.5) * (L - 0.3), big = i === 0 || i === bays || i === bays / 2, a = big ? 0.24 : 0.14, h = big ? 1.28 : 0.98;
      S(bx(a, h + 0.42, a, x, y(u) - 0.42 + (h + 0.42) / 2, u), 'timber');
      if (!big) continue;
      if (o.finials) {   // giboshi: the bronze onion caps of a great public bridge
        const p = [[0.13, 0], [0.135, 0.16], [0.105, 0.18], [0.09, 0.22], [0.14, 0.3], [0.13, 0.38], [0.06, 0.46], [0, 0.54]].map(([r, h2]) => new THREE.Vector2(r, h2));
        S(new THREE.LatheGeometry(p, 12).translate(x, y(u) + h - 0.06, u).toNonIndexed(), 'metal');
      } else S(bx(a + 0.08, 0.05, a + 0.08, x, y(u) + h + 0.02, u), 'metal');
    }
  }
  for (const u of o.piers) {
    const top = y(u) - 0.79, xs = trestleXs(w), H = top - o.bed;
    S(bx(w + 0.7, 0.35, 0.34, 0, y(u) - 0.625, u), 'timber');
    for (const x of xs) { const lean = -Math.sign(Math.round(x * 100)) * 0.045; S(turn(0.16, 0.19, H + 0.06, x - lean * H / 2, o.bed, u, 9, 0, -lean), 'timber'); }
    for (const t of [0.3, 0.82]) S(bx(w + 0.35, 0.2, 0.1, 0, o.bed + H * t, u), 'timber');
    for (const s of [-1, 1]) S(bx(Math.hypot(w - 0.6, H * 0.5), 0.13, 0.07, 0, o.bed + H * 0.56, u + s * 0.13, 0, 0, s * Math.atan2(H * 0.5, w - 0.6)), 'timber');
  }
  for (const s of [-1, 1]) {   // abutments: coursed stone, a cut sill the girders bear on
    const u = s * (L / 2 - 0.35), t = y(s * L / 2) - 0.47;
    ishigaki(moved(S, at(0, 0, u)), rect(w + 0.9, 1.5), t - 0.02, o.foot, 0.3);
    S(bx(w + 1.0, 0.24, 0.6, 0, t - 0.09, u - s * 0.3), 'quoin');
  }
}
/** What a bridge is to a body: a smooth deck and shoulder-high guards along the rails, unseen. */
export function bridgeWalk(F: THREE.Matrix4, w: number, L: number, y: (u: number) => number) {
  const gs: THREE.BufferGeometry[] = [], N = Math.max(12, Math.round(L / 1.2));
  for (let k = 0; k < N; k++) {
    const a = (k / N - 0.5) * L, b = ((k + 1) / N - 0.5) * L, ya = y(a), yb = y(b), l = Math.hypot(b - a, yb - ya) + 0.02, r = -Math.atan2(yb - ya, b - a);
    gs.push(bx(w, 0.14, l, 0, (ya + yb) / 2 - 0.07, (a + b) / 2, r));
    for (const s of [-1, 1]) gs.push(bx(0.16, 1.0, l, s * (w / 2 - 0.12), (ya + yb) / 2 + 0.5, (a + b) / 2, r));
  }
  const m = new THREE.Mesh(mergeGeometries(gs)!.applyMatrix4(F), new THREE.MeshBasicNodeMaterial()); m.visible = false; m.name = 'bridge:walk';
  return collide(m);
}

/** One stretch of a canal's bank, a to b (x, z), its water side toward `out`: battered coursed stone in one unbroken run
 *  of the scan, under a coping of cut blocks. */
export function bankFace(kit: TownKit, a: [number, number], b: [number, number], out: [number, number], bed: number, top: number) {
  const lean = 0.16, P = (p: [number, number], y: number, q: number) => V(p[0] + out[0] * q, y, p[1] + out[1] * q);
  const S = kit.at(new THREE.Matrix4().makeTranslation(a[0], bed, a[1])), back = (g: THREE.BufferGeometry) => g.translate(-a[0], -bed, -a[1]);
  S(back(face([P(a, bed, lean + 0.02), P(b, bed, lean + 0.02), P(b, top, 0.02), P(a, top, 0.02)], V(out[0], 0.1, out[1]))), 'stone');
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]), along = Math.abs(b[0] - a[0]) > 0.1;
  for (let i = 0; i < 3; i++) {
    const k = noise(a[0] * 1.7 + a[1] * 2.3 + i * 5.1), t = (i + 0.5) / 3, x = a[0] + (b[0] - a[0]) * t - out[0] * 0.33, z = a[1] + (b[1] - a[1]) * t - out[1] * 0.33;
    const l = L / 3 - 0.012, dp = 0.86 + k * 0.05, h = 0.2 + k * 0.03;
    S(back(bx(along ? l : dp, h, along ? dp : l, x, top + 0.02 + k * 0.012, z)), 'quoin');
    // flags behind the coping, down to the street's level: they hold the earth that would slump into the cut
    const w = 1.05 + k * 0.12, bx0 = a[0] + (b[0] - a[0]) * t - out[0] * (0.76 + w / 2), bz0 = a[1] + (b[1] - a[1]) * t - out[1] * (0.76 + w / 2);
    S(back(bx(along ? l : w, 0.5, along ? w : l, bx0, top - 0.33 + k * 0.012, bz0)), 'quoin', { solid: true });
  }
}

// ── The storehouse ───────────────────────────────────────────────────────────────────────────────────────────────
/** A kura: thick clay walls under white plaster, boarded below against the rain, the plaster stepped out under the
 *  eaves so no rafter is bare to a fire, small high windows and a double door as thick as the wall. Front at +z. */
export function kura(S: Sink, w: number, d: number, h: number, o: { porch?: boolean } = {}) {
  ishigaki(S, rect(w + 0.3, d + 0.3), 0.55, -0.7, 0.2);
  walls(S, w, d, 0.5, h, { board: 0.42, windows: [1, 0, 1, 0], win: [0.72, 0.62], solid: true });
  S(bx(w + 0.22, 0.2, d + 0.22, 0, h - 0.27, 0), 'plaster'); S(bx(w + 0.46, 0.2, d + 0.46, 0, h - 0.08, 0), 'plaster');
  kirizuma(S, w + 0.3, d + 0.3, h, 0.72, 0.6 + d * 0.21, { verge: 0.5, soffit: 'plaster' });
  // pegs in plaster bosses (scaffolds and wet mats hang from them)
  const yb = 0.5 + (h - 0.5) * 0.42 + 0.5;
  for (const s of [-1, 1]) for (let x = -d / 2 + 0.7; x < d / 2 - 0.5; x += 1.1) { S(turn(0.05, 0.1, 0.09, s * (w / 2 + 0.04), yb - 0.045, x, 8, 0, -s * Math.PI / 2), 'plaster', { near: true }); S(bx(0.2, 0.035, 0.035, s * (w / 2 + 0.16), yb, x), 'metal', { near: true }); }
  // the doorway: a stone sill, stepped plaster round it, the lattice inside, the two great leaves swung back
  const z = d / 2, dw = 1.5, dh = 2.15, y = 0.55;
  S(bx(dw + 0.9, 0.55, 0.7, 0, 0.27, z + 0.35), 'quoin', { solid: true }); S(bx(dw + 0.5, 0.27, 0.45, 0, 0.13, z + 0.9), 'quoin', { solid: true });
  S(bx(dw + 0.06, dh, 0.04, 0, y + dh / 2, z + 0.08), 'dark');
  for (let k = 0; k < 3; k++) {
    const a = dw / 2 + 0.06 + k * 0.11, t = 0.2 - k * 0.045;
    for (const s of [-1, 1]) S(bx(0.12, dh + 0.08 + k * 0.11, t, s * a, y + (dh + 0.08 + k * 0.11) / 2, z + 0.05 + t / 2), 'plaster');
    S(bx(2 * a + 0.12, 0.12, t, 0, y + dh + 0.06 + k * 0.11, z + 0.05 + t / 2), 'plaster');
  }
  for (let i = -5; i <= 5; i++) S(bx(0.04, dh, 0.05, i * dw / 11, y + dh / 2, z + 0.12), 'timber');
  for (const t of [0.02, 0.35, 0.68, 0.98]) S(bx(dw, 0.07, 0.06, 0, y + dh * t, z + 0.125), 'timber');
  for (const s of [-1, 1]) {
    const T = moved(S, at(s * (dw / 2 + 0.32), y, z + 0.16, s > 0 ? -1.15 : 1.15)), lw = dw / 2 + 0.05;
    for (let k = 0; k < 3; k++) T(bx(lw - k * 0.09, dh - k * 0.13, 0.08, s * lw / 2, dh / 2, k * 0.075 + 0.04), 'plaster', { solid: k === 0 });
    for (const t of [0.2, 0.8]) T(bx(0.34, 0.09, 0.03, s * 0.14, dh * t, -0.012), 'metal');
  }
  if (o.porch) pent(S, 3.5, z, 3.55, 1.25, { rolls: true, brackets: 2 });
}

// ── Stone ────────────────────────────────────────────────────────────────────────────────────────────────────────
/** An ishi-dōrō about 1.95 m tall at k = 1: stepped foot, ringed shaft, table, fire box, a hipped cap with lifted
 *  corners, the jewel. What glows in the box is the 'wood' surface (override it with lit paper). */
export function toro(S: Sink, k = 1) {
  const T = moved(S, new THREE.Matrix4().makeScale(k, k, k)), q = 'quoin' as const;
  T(turn(0.4, 0.44, 0.16, 0, -0.04, 0, 6), q); T(turn(0.2, 0.31, 0.12, 0, 0.12, 0, 12), q);
  T(turn(0.115, 0.135, 0.8, 0, 0.22, 0, 12), q); T(turn(0.155, 0.155, 0.07, 0, 0.58, 0, 12), q);
  T(turn(0.33, 0.17, 0.16, 0, 1.02, 0, 6), q); T(turn(0.33, 0.33, 0.06, 0, 1.18, 0, 6), q);
  T(turn(0.165, 0.165, 0.31, 0, 1.24, 0, 6), 'wood');
  for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3; T(bx(0.07, 0.31, 0.07, Math.sin(a) * 0.2, 1.395, Math.cos(a) * 0.2, 0, a), q); }
  for (const y of [1.255, 1.53]) T(turn(0.225, 0.225, 0.045, 0, y - 0.02, 0, 6), q);
  const cap = new THREE.CylinderGeometry(0.09, 0.47, 0.25, 6, 4), p = cap.attributes.position;
  for (let i = 0; i < p.count; i++) { const r = Math.hypot(p.getX(i), p.getZ(i)), c = r / 0.47; p.setY(i, p.getY(i) - 0.07 * Math.sin(Math.PI * Math.min(1, c)) + 0.05 * c ** 6); }
  cap.computeVertexNormals(); T(cap.translate(0, 1.69, 0).toNonIndexed(), q); T(turn(0.45, 0.36, 0.05, 0, 1.55, 0, 6), q);
  T(new THREE.LatheGeometry([[0.1, 0], [0.12, 0.05], [0.07, 0.08], [0.1, 0.13], [0.075, 0.2], [0, 0.29]].map(([r, h]) => new THREE.Vector2(r, h)), 10).translate(0, 1.79, 0).toNonIndexed(), q);
}
/** A myōjin torii w between its pillars: leaning round pillars on stone, a tie beam wedged through them, a double
 *  lintel that sweeps up at its ends. 'timber' is the lacquered frame, 'board' its black cap and feet. */
export function torii(S: Sink, w = 5.2) {
  const H = w * 1.02, X = w / 2, lean = 0.035, xAt = (y: number) => X - Math.tan(lean) * y;
  for (const s of [-1, 1]) {
    S(turn(0.27, 0.33, H + 0.2, s * xAt(H / 2), -0.1, 0, 16, 0, s * lean), 'timber', { solid: true });
    S(turn(0.36, 0.37, 0.75, s * xAt(0.4), 0.02, 0, 16, 0, s * lean), 'board');
    S(new THREE.LatheGeometry([[0.78, -0.3], [0.76, 0.02], [0.62, 0.15], [0.36, 0.2]].map(([r, h]) => new THREE.Vector2(r, h)), 18).translate(s * X, 0, 0).toNonIndexed(), 'quoin');
    S(turn(0.4, 0.33, 0.18, s * xAt(H), H - 0.12, 0, 16), 'timber');
    for (const t of [-1, 1]) S(bx(0.1, 0.16, 0.42, s * xAt(H * 0.8) + t * 0.33, H * 0.8 + 0.27, 0, 0, 0, -t * 0.12), 'timber');
  }
  S(bx(w + 1.5, 0.42, 0.2, 0, H * 0.8, 0), 'timber'); S(bx(0.34, H * 0.2 - 0.1, 0.26, 0, H * 0.9 + 0.08, 0), 'timber');
  const line = (l: number, y: number) => Array.from({ length: 17 }, (_, i) => { const t = i / 8 - 1; return V(t * l, y + 0.3 * Math.abs(t) ** 3, 0); });
  S(grain(sweep(line(X + 1.2, H + 0.04), 0.52, 0.36, V(0, 0, 1))), 'timber'); S(grain(sweep(line(X + 1.38, H + 0.4), 0.68, 0.13, V(0, 0, 1))), 'timber');
  for (const s of [-1, 1]) S(sweep(line(X + 1.42, H + 0.53).map((p) => p.setZ(s * 0.19)), 0.4, 0.1, V(0, s * -0.35, 1)), 'board');
  S(bx(0.62, 0.8, 0.09, 0, H * 0.9 + 0.1, 0.2, 0.08), 'board'); S(bx(0.46, 0.62, 0.03, 0, H * 0.9 + 0.1, 0.255, 0.08), 'wood');
}
