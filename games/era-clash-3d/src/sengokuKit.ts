// Sengoku building parts, 1590s (docs/era-clash-3d-castle-architecture.md has the evidence): battered dry-stone bases
// with sangi-zumi corners, boarded and plastered walls with real openings, curved kawara roofs (skirt, hip-and-gable,
// gabled), gablets, turrets, gates and the plastered wall on a castle's rim. The castle, the town's gatehouses, the
// samurai halls and the temples are all put together from these.
//
// Each part is geometry in the building's own frame (metres, y up, its front toward +z), handed to a Sink with the
// name of its surface. UVs run in metres on every surface; roofs run u along the eave and v up the slope, in
// half-metres (the kawara sheet: a tile is 2 m, six rolls across).
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export type Surf = 'stone' | 'quoin' | 'plaster' | 'board' | 'timber' | 'tile' | 'ridge' | 'dark' | 'wood' | 'metal';
/** Where the parts go. `near`: small relief only worth drawing close by (tile rolls, rafters, studs). */
export type Sink = (g: THREE.BufferGeometry, surf: Surf, o?: { solid?: boolean; near?: boolean }) => void;
type V3 = THREE.Vector3;
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
export const KEN = 1.82;

/** The same sink, with everything moved by m first. */
export const moved = (S: Sink, m: THREE.Matrix4): Sink => (g, s, o) => S(g.applyMatrix4(m), s, o);
export const at = (x: number, y: number, z: number, yaw = 0) => new THREE.Matrix4().makeRotationY(yaw).setPosition(x, y, z);

// ── Primitives ───────────────────────────────────────────────────────────────────────────────────────────────────
/** A grid surface; its faces turn toward `out`. Smooth inside, hard at its edges. */
export function sheet(ni: number, nj: number, P: (i: number, j: number) => V3, UV: (i: number, j: number) => [number, number], out: V3) {
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  for (let j = 0; j <= nj; j++) for (let i = 0; i <= ni; i++) { const p = P(i, j); pos.push(p.x, p.y, p.z); uv.push(...UV(i, j)); }
  for (let j = 0; j < nj; j++) for (let i = 0; i < ni; i++) { const a = j * (ni + 1) + i, b = a + ni + 1; idx.push(a, b, a + 1, a + 1, b, b + 1); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
  g.computeVertexNormals();
  const n = g.attributes.normal, s = V(0, 0, 0);
  for (let i = 0; i < n.count; i++) s.add(V(n.getX(i), n.getY(i), n.getZ(i)));
  if (s.dot(out) < 0) { for (let i = 0; i < idx.length; i += 3) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t; } g.setIndex(idx); g.computeVertexNormals(); }
  return g.toNonIndexed();
}
/** A flat polygon fan (convex), UVs in metres on its own plane. */
export function face(pts: V3[], out: V3) {
  const o = pts[0], n = V(0, 0, 0);
  for (let i = 1; i + 1 < pts.length; i++) n.add(pts[i].clone().sub(o).cross(pts[i + 1].clone().sub(o)));
  n.normalize(); if (n.dot(out) < 0) { pts = [...pts].reverse(); n.negate(); }
  const u = Math.abs(n.y) > 0.9 ? V(1, 0, 0) : V(n.z, 0, -n.x).normalize(), v = n.clone().cross(u);
  const pos: number[] = [], uv: number[] = [], nor: number[] = [];
  for (let i = 1; i + 1 < pts.length; i++) for (const p of [pts[0], pts[i], pts[i + 1]]) { pos.push(p.x, p.y, p.z); uv.push(p.dot(u), p.dot(v)); nor.push(n.x, n.y, n.z); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return g;
}
/** A box, UVs in metres; `grain`: the long side takes v (boards and posts whose scan runs its grain along v). */
export function bx(w: number, h: number, d: number, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  const g = new THREE.BoxGeometry(w, h, d), uv = g.attributes.uv as THREE.BufferAttribute;
  const dims: [number, number][] = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) { const [a, b] = dims[f], lie = a > b && b < 0.45; for (let k = 0; k < 4; k++) { const i = f * 4 + k, p = uv.getX(i) * a, q = uv.getY(i) * b; uv.setXY(i, (lie ? q : p) + x * 0.37, (lie ? p : q) + z * 0.29); } }
  if (rx || ry || rz) g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')));
  return g.translate(x, y, z).toNonIndexed();
}
/** Turn a swept bar's uv so the wood's grain (v) runs its length. */
export function grain(g: THREE.BufferGeometry) { const a = g.attributes.uv as THREE.BufferAttribute; for (let i = 0; i < a.count; i++) a.setXY(i, a.getY(i), a.getX(i)); return g; }
/** A bar of w × h swept along a line of points (ridges, bargeboards): flat top and sides, capped ends. */
export function sweep(pts: V3[], w: number, h: number, side: V3, up = V(0, 1, 0)) {
  const a = side.clone().normalize().multiplyScalar(w / 2), gs: THREE.BufferGeometry[] = [], L = [0];
  for (let i = 1; i < pts.length; i++) L.push(L[i - 1] + pts[i].distanceTo(pts[i - 1]));
  const n = pts.length - 1, hv = up.clone().multiplyScalar(h);
  const strip = (o1: V3, o2: V3, ws: number, out: V3) => gs.push(sheet(n, 1, (i, j) => pts[i].clone().add(j ? o2 : o1), (i, j) => [L[i], j * ws], out));
  strip(a.clone(), a.clone().add(hv), h, a); strip(a.clone().negate(), a.clone().negate().add(hv), h, a.clone().negate());
  strip(a.clone().add(hv), a.clone().negate().add(hv), w, hv); strip(a.clone(), a.clone().negate(), w, hv.clone().negate());
  for (const [p, o] of [[pts[0], pts[0].clone().sub(pts[1])], [pts[n], pts[n].clone().sub(pts[n - 1])]] as const)
    gs.push(face([p.clone().add(a), p.clone().add(a).add(hv), p.clone().sub(a).add(hv), p.clone().sub(a)], o));
  return mergeGeometries(gs)!;
}
/** Turn a part built on the front (+z) to side s (0 front, 1 right (+x), 2 back, 3 left). */
const sideM = (s: number) => new THREE.Matrix4().makeRotationY(s * Math.PI / 2);

// ── Ishigaki: battered dry stone, concave (ōgi-no-kōbai: easy at the foot, near vertical at the lip), corners bonded
//    long-and-short (sangi-zumi) ───────────────────────────────────────────────────────────────────────────────────
type P2 = [number, number];
/** How far the face stands out from the lip, t = 0 (lip) … 1 (foot), as a share of the spread. */
export const batter = (t: number) => 0.3 * t + 0.7 * t * t;
/** Polygon corners pushed out by d (mitred). Points run so the outside lies to the left of travel's reverse. */
function outset(poly: P2[], d: number, area: number): P2[] {
  const n = poly.length, k = Math.sign(area);
  return poly.map((p, i) => {
    const a = poly[(i + n - 1) % n], b = poly[(i + 1) % n];
    const l1 = Math.hypot(p[0] - a[0], p[1] - a[1]), l2 = Math.hypot(b[0] - p[0], b[1] - p[1]);
    const n1: P2 = [k * (p[1] - a[1]) / l1, -k * (p[0] - a[0]) / l1], n2: P2 = [k * (b[1] - p[1]) / l2, -k * (b[0] - p[0]) / l2];
    const c = 1 + n1[0] * n2[0] + n1[1] * n2[1];
    return [p[0] + d * (n1[0] + n2[0]) / c, p[1] + d * (n1[1] + n2[1]) / c];
  });
}
const areaOf = (poly: P2[]) => poly.reduce((s, p, i) => { const q = poly[(i + 1) % poly.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0) / 2;
export function ishigaki(S: Sink, poly: P2[], top: number, bottom: number, spread: number, o: { cap?: number; quoins?: boolean; skip?: (edge: number) => boolean } = {}) {
  const A = areaOf(poly), H = top - bottom, R = Math.max(3, Math.ceil(H / 1.5)), n = poly.length;
  const rings = Array.from({ length: R + 1 }, (_, r) => outset(poly, spread * batter(r / R), A));
  const v = [0]; for (let r = 1; r <= R; r++) v.push(v[r - 1] + Math.hypot(H / R, spread * (batter(r / R) - batter((r - 1) / R))));
  for (let e = 0; e < n; e++) {
    if (o.skip?.(e)) continue;
    const f = (e + 1) % n, L = Math.hypot(poly[f][0] - poly[e][0], poly[f][1] - poly[e][1]), m = Math.max(1, Math.round(L / 2.5));
    const k = Math.sign(A), out = V(k * (poly[f][1] - poly[e][1]), 0.2, -k * (poly[f][0] - poly[e][0]));
    const ex = (poly[f][0] - poly[e][0]) / L, ez = (poly[f][1] - poly[e][1]) / L;
    S(sheet(m, R, (i, r) => { const a = rings[r][e], b = rings[r][f], t = i / m; return V(a[0] + (b[0] - a[0]) * t, top - H * r / R, a[1] + (b[1] - a[1]) * t); },
      (i, r) => { const a = rings[r][e], b = rings[r][f], t = i / m, x = a[0] + (b[0] - a[0]) * t - poly[e][0], z = a[1] + (b[1] - a[1]) * t - poly[e][1]; return [(x * ex + z * ez + e * 3.7) * 0.72, -v[r] * 0.72]; }, out), 'stone', { solid: true });
  }
  if (o.cap) {   // the lip: a paved strip back from the edge
    const inn = outset(poly, -o.cap, A);
    for (let e = 0; e < n; e++) { if (o.skip?.(e)) continue; const f = (e + 1) % n, y = top + 0.03; S(face([V(poly[e][0], y, poly[e][1]), V(poly[f][0], y, poly[f][1]), V(inn[f][0], y, inn[f][1]), V(inn[e][0], y, inn[e][1])], V(0, 1, 0)), 'stone', { solid: true }); }
  }
  if (o.quoins === false) return;
  for (let c = 0; c < n; c++) {   // the corner stones, course by course, their long side turning each time
    const a = poly[(c + n - 1) % n], p = poly[c], b = poly[(c + 1) % n];
    const cross = (p[0] - a[0]) * (b[1] - p[1]) - (p[1] - a[1]) * (b[0] - p[0]);
    if (cross * A <= 0 || o.skip?.(c) || o.skip?.((c + n - 1) % n)) continue;                    // re-entrant corners have none
    const dA = V(a[0] - p[0], 0, a[1] - p[1]).normalize(), dB = V(b[0] - p[0], 0, b[1] - p[1]).normalize();
    const k = Math.sign(A), nA = V(k * (p[1] - a[1]), 0, -k * (p[0] - a[0])).normalize(), nB = V(k * (b[1] - p[1]), 0, -k * (b[0] - p[0])).normalize();
    let y = top + 0.02, i = c;
    while (y > bottom + 0.2) {
      const h = Math.min(0.62 + 0.14 * Math.sin(i * 2.3 + c), y - bottom), long = i % 2 === 0;
      const la = (long ? 1.75 : 0.85) + 0.12 * Math.sin(i * 1.7), lb = (long ? 0.85 : 1.75) + 0.12 * Math.cos(i * 2.9), pr = 0.05 + 0.025 * Math.sin(i * 5.1);
      const cor = (yy: number) => { const q = outset(poly, spread * batter(Math.max(0, (top - yy) / H)) + pr, A)[c]; return V(q[0], yy, q[1]); };
      const C1 = cor(y - 0.006), C0 = cor(y - h + 0.006);
      const gs: THREE.BufferGeometry[] = [], IN = 0.3;
      // a pier too narrow for rubble between its corners is cut stone right across: the two corners' blocks meet in the middle
      const reach = (len: number, l: number, yy: number) => len < 4.2 ? len / 2 + spread * batter(Math.max(0, (top - yy) / H)) + pr : l, LA = Math.hypot(a[0] - p[0], a[1] - p[1]), LB = Math.hypot(b[0] - p[0], b[1] - p[1]);
      const pa1 = C1.clone().addScaledVector(dA, reach(LA, la, y - 0.006)), pa0 = C0.clone().addScaledVector(dA, reach(LA, la, y - h + 0.006)), pb1 = C1.clone().addScaledVector(dB, reach(LB, lb, y - 0.006)), pb0 = C0.clone().addScaledVector(dB, reach(LB, lb, y - h + 0.006));
      const back = (q: V3, m: V3) => q.clone().addScaledVector(m, -IN);
      gs.push(face([pa1, C1, C0, pa0], nA), face([C1, pb1, pb0, C0], nB), face([pa1, back(pa1, nA), back(pa0, nA), pa0], dA), face([pb1, back(pb1, nB), back(pb0, nB), pb0], dB),
        face([pa1, C1, back(C1, nA), back(pa1, nA)], V(0, 1, 0)), face([C1, pb1, back(pb1, nB), back(C1, nB)], V(0, 1, 0)),
        face([pa0, C0, back(C0, nA), back(pa0, nA)], V(0, -1, 0)), face([C0, pb0, back(pb0, nB), back(C0, nB)], V(0, -1, 0)));
      S(mergeGeometries(gs)!, 'quoin');
      y -= h; i++;
    }
  }
}
export const rect = (w: number, d: number, x = 0, z = 0): P2[] => [[x - w / 2, z - d / 2], [x + w / 2, z - d / 2], [x + w / 2, z + d / 2], [x - w / 2, z + d / 2]];

// ── Walls: black boarding below, white plaster above, real openings ────────────────────────────────────────────────
export interface WallOpts {
  /** Share of the height boarded (0 none … 1 all). */ board?: number;
  /** Windows a side (front, right, back, left); default from the bays. */ windows?: (number | null)[];
  /** Window width and height. */ win?: [number, number];
  /** Loopholes between the windows. */ sama?: boolean;
  /** Board shutters propped open over the windows. */ shutters?: boolean;
  /** Exposed posts on the plaster (houses and halls; a castle's are plastered over). */ frame?: boolean;
  solid?: boolean;
}
export function walls(S: Sink, w: number, d: number, y0: number, y1: number, o: WallOpts = {}) {
  S(bx(w - 0.62, y1 - y0, d - 0.62, 0, (y0 + y1) / 2, 0), 'dark');   // the dark inside: no daylight through a joint
  const board = o.board ?? 0.55, yb = y0 + (y1 - y0) * board, solid = o.solid;
  for (let s = 0; s < 4; s++) {
    const T = moved(S, sideM(s)), L = s % 2 ? d : w, z = (s % 2 ? w : d) / 2;
    const bays = Math.max(1, Math.round(L / KEN)), nW = o.windows?.[s] ?? Math.max(0, Math.floor((bays - 1) / 2.4));
    const [ww, wh] = o.win ?? [1.05, 0.95];
    const wy0 = Math.max(yb + 0.16, y1 - 0.42 - wh), wy1 = Math.min(y1 - 0.3, wy0 + wh);
    const xs = Array.from({ length: nW }, (_, i) => (i - (nW - 1) / 2) * (L / (nW + 0.35)));
    // plaster: columns between the window edges, each split at the sill and the head; the openings left out
    const cuts = [-L / 2, ...xs.flatMap((x) => [x - ww / 2, x + ww / 2]), L / 2];
    const quad = (xa: number, xb: number, ya: number, yc: number) => {
      const m = Math.max(1, Math.round((xb - xa) / 2)), r = Math.max(1, Math.round((yc - ya) / 0.8));
      T(sheet(m, r, (i, j) => V(xa + (xb - xa) * i / m, ya + (yc - ya) * j / r, z), (i, j) => [xa + (xb - xa) * i / m + s * 5, ya + (yc - ya) * j / r], V(0, 0, 1)), 'plaster', { solid });
    };
    if (board < 0.99) for (let i = 0; i + 1 < cuts.length; i++) {
      if (i % 2 === 0) quad(cuts[i], cuts[i + 1], yb, y1);
      else { quad(cuts[i], cuts[i + 1], yb, wy0); quad(cuts[i], cuts[i + 1], wy1, y1); }
    }
    if (board < 0.99) for (const x of xs) {   // the wall's thickness (29 cm) round the opening, the dark room, the thick plastered bars
      const D = 0.27, xa = x - ww / 2, xb = x + ww / 2;
      T(face([V(xa, wy0, z), V(xa, wy1, z), V(xa, wy1, z - D), V(xa, wy0, z - D)], V(1, 0, 0)), 'plaster');
      T(face([V(xb, wy0, z), V(xb, wy1, z), V(xb, wy1, z - D), V(xb, wy0, z - D)], V(-1, 0, 0)), 'plaster');
      T(face([V(xa, wy0, z), V(xb, wy0, z), V(xb, wy0, z - D), V(xa, wy0, z - D)], V(0, 1, 0)), 'plaster');
      T(face([V(xa, wy1, z), V(xb, wy1, z), V(xb, wy1, z - D), V(xa, wy1, z - D)], V(0, -1, 0)), 'plaster');
      T(face([V(xa, wy0, z - D), V(xb, wy0, z - D), V(xb, wy1, z - D), V(xa, wy1, z - D)], V(0, 0, 1)), 'dark');
      const nb = Math.max(2, Math.round(ww / 0.26) - 1);
      for (let b = 1; b <= nb; b++) T(bx(0.1, wy1 - wy0, 0.12, xa + b * ww / (nb + 1), (wy0 + wy1) / 2, z - 0.1), o.frame ? 'timber' : 'plaster');
      T(bx(ww + 0.18, 0.07, 0.12, x, wy0 - 0.03, z + 0.05), 'timber');
      if (o.shutters) {   // tsukiage-do: hinged at the head, held out on a pole
        const a = 0.95, hh = wh + 0.06;
        T(bx(ww + 0.1, hh, 0.05, x, wy1 - Math.cos(a) * hh / 2 + 0.02, z + 0.07 + Math.sin(a) * hh / 2, -a), 'board');
        T(bx(0.04, 0.86, 0.04, x + ww * 0.32, wy0 + 0.36, z + 0.36, 0.82), 'timber', { near: true });
      }
    }
    if (board > 0.01) {   // shitami boarding, a hand proud of the plaster, battens each half ken, a weathering rail on top
      const zb = z + 0.05, m = Math.max(1, Math.round(L / 2)), r = Math.max(1, Math.round((yb - y0) / 0.8)), Lb = L + 0.1;
      T(sheet(m, r, (i, j) => V(-Lb / 2 + Lb * i / m, y0 + (yb - y0) * j / r, zb), (i, j) => [Lb * i / m + s * 3, (yb - y0) * j / r], V(0, 0, 1)), 'board', { solid });
      for (let x = -L / 2; x <= L / 2 + 0.01; x += L / (bays * 2)) T(bx(0.05, yb - y0, 0.05, x, (y0 + yb) / 2, zb + 0.02), 'timber', { near: true });
      T(bx(L + 0.24, 0.1, 0.16, 0, yb, z + 0.05), 'timber');
      T(bx(L + 0.2, 0.14, 0.14, 0, y0 + 0.07, z + 0.06), 'timber');
    }
    if (o.sama) for (let i = 0; i < bays; i++) {   // loopholes: tall for the bow, square for the gun
      const x = (i + 0.5 - bays / 2) * (L / bays); if (xs.some((q) => Math.abs(q - x) < 0.1)) continue;
      const tall = i % 2 === 0, hh = tall ? 0.52 : 0.26, yy = y0 + (yb - y0) * 0.55;
      T(bx(0.26, hh + 0.12, 0.05, x, yy, z + 0.08), 'timber', { near: true }); T(bx(0.15, hh, 0.02, x, yy, z + 0.105), 'dark', { near: true });
    }
    if (o.frame) {
      for (let i = 0; i <= bays; i++) T(bx(0.15, y1 - y0, 0.12, -L / 2 + i * L / bays, (y0 + y1) / 2, z + 0.025), 'timber');
      T(bx(L + 0.12, 0.18, 0.13, 0, y1 - 0.09, z + 0.03), 'timber');
    }
  }
}
/** Ishi-otoshi: a splayed bay out over the lip of the base, open beneath. Built on the front face at x. */
export function ishiOtoshi(S: Sink, x: number, y0: number, z: number, w: number, h: number) {
  const out = 0.72, a = x - w / 2, b = x + w / 2, z0 = z + 0.05;
  S(sheet(1, 2, (i, j) => V(i ? b : a, y0 + h * j / 2, z0 + out * (1 - j / 2) ** 1.25 + 0.06), (i, j) => [i * w, h * j / 2], V(0, 0.2, 1)), 'board');
  for (const [px, n] of [[a, -1], [b, 1]] as const) S(face([V(px, y0, z0), V(px, y0, z0 + out + 0.06), V(px, y0 + h / 2, z0 + out * 0.42 + 0.06), V(px, y0 + h, z0 + 0.06)], V(n, 0, 0)), 'board');
  S(face([V(a, y0, z0), V(b, y0, z0), V(b, y0, z0 + out), V(a, y0, z0 + out)], V(0, -1, 0)), 'dark');
  S(bx(w + 0.12, 0.12, 0.1, x, y0 + 0.02, z0 + out + 0.05), 'timber'); S(bx(w + 0.14, 0.08, 0.14, x, y0 + h, z0 + 0.08), 'timber');
}

// ── Roofs ────────────────────────────────────────────────────────────────────────────────────────────────────────
const PITCH = 2 / 6, ROLL0 = 0;   // the drawn tiles: six rolls to 2 m, the first at 0
interface Slope {
  /** Half the eave's length, half the side reach, on a side. */ half: (q: number) => number;
  /** Outward distance from the building's centre line at q metres in from the eave. */ reach: (q: number) => number;
  h: (q: number) => number; q1: number; lift: number;
  /** Hip-and-gable front: the hips stop at q = k and the roof widens to its verge there. */ brk?: { k: number; hip: (q: number) => number; verge: number };
}
/** One slope of a roof on the front: tiles, the eave's thickness, soffit, and close by the tile rolls and rafters. */
function slope(S: Sink, f: Slope, wallZ: number, soffitTo: number, o: { soffit: Surf; rolls: boolean; rafters: boolean; th?: number }) {
  const NI = f.lift ? Math.max(8, Math.min(20, Math.round(f.half(0)))) : 3, NJ = 5, TH = o.th ?? 0.2;
  const y = (x: number, q: number) => f.h(q) + f.lift * Math.pow(Math.min(1, Math.abs(x) / Math.max(0.01, f.half(q))), 5) * Math.max(0, 1 - q / Math.max(0.01, Math.min(f.q1, 3.4))) ** 2;
  const P = (x: number, q: number, dy = 0) => V(x, y(x, q) + dy, f.reach(q));
  const len = (q: number) => { let l = 0; for (let j = 1; j <= 8; j++) l += Math.hypot(q / 8, f.h(q * j / 8) - f.h(q * (j - 1) / 8)); return l; };
  const part = (qa: number, qb: number, half: (q: number) => number, nj: number) => S(sheet(NI, nj, (i, j) => { const q = qa + (qb - qa) * j / nj; return P((i / NI * 2 - 1) * half(q), q); },
    (i, j) => { const q = qa + (qb - qa) * j / nj; return [((i / NI * 2 - 1) * half(q) + 200) * 0.5, len(q) * 0.5]; }, V(0, 1, 0.5)), 'tile');
  if (f.brk) { const K = f.brk; part(0, K.k, K.hip, 3); part(K.k, f.q1, () => K.verge, 4); } else part(0, f.q1, f.half, NJ);
  // the eave: tile edge over a fascia, then the soffit back to the wall's head
  const E = f.half(0);
  S(sheet(NI, 1, (i, j) => P((i / NI * 2 - 1) * E, 0, j ? 0 : -TH), (i, j) => [i / NI * 2 * E, j * TH], V(0, 0, 1)), o.th ? 'tile' : o.soffit === 'plaster' ? 'plaster' : 'timber');
  const run = f.reach(0) - wallZ;
  S(sheet(NI, 1, (i, j) => { const q = j ? run : 0, x = (i / NI * 2 - 1) * f.half(q); return j ? V(x, soffitTo, wallZ) : P(x, 0, -TH); }, (i, j) => [(i / NI * 2 - 1) * E, j * run], V(0, -1, 0)), o.soffit);
  if (o.rafters) for (let x = -Math.floor(E / 0.455) * 0.455; x < E; x += 0.455) {
    const qa = Math.max(0, Math.abs(x) - f.half(run)), a = P(x, 0.12, -TH - 0.03), b = V(x, soffitTo - 0.05, wallZ); if (qa > run * 0.8) continue;
    const e = qa > 0 ? a.clone().lerp(b, 1 - qa / run) : b, m = a.clone().add(e).multiplyScalar(0.5), l = a.distanceTo(e);
    S(bx(0.09, 0.11, l, x, m.y, m.z, Math.atan2(e.y - a.y, a.z - e.z)), o.soffit === 'plaster' ? 'plaster' : 'timber', { near: true });
  }
  if (!o.rolls) return;
  const gs: THREE.BufferGeometry[] = [], R = 0.078;
  for (let x = Math.ceil((-E - ROLL0) / PITCH) * PITCH + ROLL0; x < E - 0.05; x += PITCH) {
    // from the eave up to the hip (or the top)
    const seg: [number, number][] = [];
    if (f.brk) { const K = f.brk, a = Math.abs(x), top = K.hip(K.k); if (a <= top) seg.push([0, f.q1]); else { seg.push([0, K.hip(0) - a]); if (a < K.verge - 0.06) seg.push([K.k, f.q1]); } }
    let qe = f.q1; if (f.brk) qe = -1; else if (Math.abs(x) > f.half(f.q1)) { let lo = 0, hi = f.q1; for (let k = 0; k < 12; k++) { const m = (lo + hi) / 2; if (f.half(m) > Math.abs(x)) lo = m; else hi = m; } qe = lo; }
    if (qe > 0) seg.push([0, qe]);
    for (const [qa, qb] of seg) if (qb - qa > 0.25) { const n = qb - qa > 2.5 ? 4 : 2;
    gs.push(sheet(3, n, (i, j) => { const a = i / 3 * Math.PI, q = qa + (qb - qa) * j / n - (j || qa ? 0 : 0.05); const p = P(x, Math.max(0, q)); return V(x - Math.cos(a) * R, p.y + Math.sin(a) * R * 0.95, p.z + (q < 0 ? 0.05 : 0)); },
      (i, j) => [(x + 200 + (i / 3 - 0.5) * 0.14) * 0.5, (qa + (qb - qa) * j / n) * 0.5], V(0, 1, 0.4))); }
    if (!seg.length || seg[0][1] < 0.25) continue;
    const c = P(x, 0); gs.push(new THREE.CircleGeometry(R + 0.012, 8).translate(x, c.y + 0.005, c.z + 0.056).toNonIndexed());
  }
  if (gs.length) S(mergeGeometries(gs)!, 'ridge', { near: true });
}
/** The hip ridges (sumi-mune) of a roof whose corners run at 45°, with their demon tiles. */
function hips(S: Sink, w: number, d: number, e: number, q1: number, h: (q: number) => number, lift: number) {
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const pts = Array.from({ length: 7 }, (_, i) => { const q = q1 * (1 - i / 6) + 0.12 * (i / 6); return V(sx * (w / 2 + e - q), h(q) + lift * Math.max(0, 1 - q / Math.min(q1, 3.4)) ** 2 - 0.03, sz * (d / 2 + e - q)); });
    S(sweep(pts, 0.26, 0.3, V(sx, 0, -sz)), 'ridge');
    const p = pts[6]; S(bx(0.36, 0.5, 0.12, p.x, p.y + 0.25, p.z, 0, Math.atan2(sx, sz)), 'ridge');
  }
}
export interface RoofOpts { soffit?: Surf; lift?: number; rolls?: boolean; rafters?: boolean }
export const noise = (n: number) => { const s = Math.sin(n * 12.9898) * 43758.5453; return s - Math.floor(s); };
/** A pent roof (hisashi) on a front wall at z: w wide, its head at yh, out and down over e. */
export function pent(S: Sink, w: number, z: number, yh: number, e: number, o: { drop?: number; rolls?: boolean; stones?: number; brackets?: number } = {}) {
  const drop = o.drop ?? 0.36, h = (q: number) => yh - drop * (e - q);
  slope(S, { half: () => w / 2, reach: (q) => z + e - q, h, q1: e, lift: 0 }, z, yh - 0.2, { soffit: 'timber', rolls: !!o.rolls, rafters: true, th: undefined });
  for (const s of [-1, 1]) S(grain(sweep([V(s * (w / 2 + 0.02), yh - 0.24, z), V(s * (w / 2 + 0.02), h(0) - 0.24, z + e)], 0.07, 0.26, V(1, 0, 0))), 'timber');
  S(bx(w, 0.12, 0.12, 0, yh + 0.03, z + 0.06), 'timber');
  for (let i = 0; i <= (o.brackets ?? 0); i++) { const x = (i / o.brackets! - 0.5) * (w - 0.7), L = e * 0.72, y = h(e * 0.35) - 0.36; S(bx(0.1, 0.12, L, x, y, z + L / 2), 'timber'); S(bx(0.08, 0.08, 0.75, x, y - 0.27, z + 0.27, -0.8), 'timber', { near: true }); }
  if (o.stones) weights(S, w, (q) => V(0, h(q), z + e - q), e, o.stones, 1);
}
/** Split-bamboo or pole battens across a board roof and the river stones that hold them down. */
function weights(S: Sink, w: number, P: (q: number) => V3, q1: number, seed: number, rows: number) {
  for (let r = 0; r < rows; r++) {
    const q = q1 * (r + 0.42) / rows, p = P(q), n = Math.max(2, Math.round(w / 1.25));
    S(bx(w - 0.1, 0.07, 0.08, 0, p.y + 0.05, p.z), 'timber');
    for (let i = 0; i < n; i++) {
      const k = seed * 7.3 + r * 31 + i * 3.1, R = 0.09 + noise(k) * 0.055, g = new THREE.IcosahedronGeometry(R, 0);
      g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(g.attributes.position.array).map((v) => v / R), 3));   // river-worn: smooth
      g.scale(1.25, 0.7, 1).rotateY(noise(k + 1) * 6).translate((i + 0.5 + (noise(k + 2) - 0.5) * 0.6) / n * w - w / 2, p.y + 0.1 + R * 0.35, p.z + 0.03 + (noise(k + 3) - 0.5) * 0.12);
      S(g, 'quoin');
    }
  }
}
/** The tiled cap of an earthen wall, L long on x, over a wall th thick whose head is at y. */
export function wallCap(S: Sink, L: number, th: number, y: number, o: { e?: number; rolls?: boolean } = {}) {
  const e = o.e ?? 0.34, D = th / 2 + e, h = (q: number) => y + 0.02 + 0.52 * q;
  S(bx(L, 0.1, th + 0.16, 0, y - 0.03, 0), 'plaster');
  for (const s of [0, 2]) slope(moved(S, sideM(s)), { half: () => L / 2, reach: (q) => D - q, h, q1: D, lift: 0 }, th / 2, y + 0.02, { soffit: 'plaster', rolls: o.rolls ?? true, rafters: false });
  S(bx(L, 0.2, 0.24, 0, h(D) + 0.06, 0), 'ridge');
  for (const s of [-1, 1]) S(face([V(s * L / 2, y - 0.1, -D), V(s * L / 2, h(0), -D), V(s * L / 2, h(D), 0), V(s * L / 2, h(0), D), V(s * L / 2, y - 0.1, D)], V(s, 0, 0)), 'plaster');
}
/** A skirt roof round a storey of w × d whose walls end at y: out e over the wall, in `sb` to the next storey, which
 *  stands behind it. Returns the height its tiles meet that storey's wall. */
export function skirtRoof(S: Sink, w: number, d: number, y: number, e: number, sb: number, o: RoofOpts = {}) {
  const lift = o.lift ?? 0.42, q1 = e + sb, y0 = y - 0.12 - e * 0.16, h = (q: number) => y0 + 0.4 * q + 0.034 * q * q;
  for (let s = 0; s < 4; s++) {
    const L = (s % 2 ? d : w) / 2, D = (s % 2 ? w : d) / 2;
    slope(moved(S, sideM(s)), { half: (q) => L + e - q, reach: (q) => D + e - q, h, q1, lift }, D - 0.02, y + 0.02, { soffit: o.soffit ?? 'plaster', rolls: o.rolls ?? true, rafters: o.rafters ?? true });
  }
  hips(S, w, d, e, q1, h, lift);
  const top = h(q1);   // the flashing course where tiles meet the wall above
  for (let s = 0; s < 4; s++) { const L = (s % 2 ? d : w) - 2 * sb, D = (s % 2 ? w : d) / 2 - sb; moved(S, sideM(s))(bx(L + 0.3, 0.2, 0.2, 0, top + 0.06, D + 0.08), 'ridge'); }
  return top;
}
/** A turnip pendant (kabura-gegyo) under a gable's peak. */
const gegyo = (S: Sink, p: V3, k = 1) => { for (const [w, h, y] of [[0.5, 0.26, -0.13], [0.72, 0.3, -0.38], [0.34, 0.24, -0.62]] as const) S(bx(w * k, h * k, 0.08, p.x, p.y + y * k, p.z), 'timber'); };
/** A ridge: courses of flat tile under a round cap, demon tiles at the ends. Along x at height y. */
function mainRidge(S: Sink, L: number, y: number, z = 0, k = 1) {
  const pts = Array.from({ length: 9 }, (_, i) => { const u = i / 4 - 1; return V(u * L / 2, y + 0.16 * k * u ** 4, z); });
  S(sweep(pts, 0.42 * k, 0.5 * k, V(0, 0, 1)), 'ridge'); S(sweep(pts.map((p) => p.clone().add(V(0, 0.5 * k, 0))), 0.24 * k, 0.12 * k, V(0, 0, 1)), 'ridge');
  for (const s of [-1, 1]) { S(bx(0.16 * k, 0.95 * k, 0.72 * k, s * (L / 2 + 0.06), y + 0.4 * k, z), 'ridge'); S(bx(0.12 * k, 0.3 * k, 0.3 * k, s * (L / 2 + 0.12), y + 1.0 * k, z), 'ridge'); }
}
/** Hip-and-gable roof (irimoya), its ridge along x: the crown of turrets, keeps and halls. */
export function irimoya(S: Sink, w: number, d: number, y: number, e: number, rise: number, o: RoofOpts & { inset?: number; shachi?: number; gable?: Surf } = {}) {
  const lift = o.lift ?? 0.45, D = d / 2 + e, W = w / 2 + e, k = e + (o.inset ?? d * 0.16), y0 = y - 0.12 - e * 0.16;
  const h = (q: number) => y0 + rise * (0.7 * q / D + 0.3 * (q / D) ** 2), xg = W - k, KB = 0.55;
  const op = { soffit: o.soffit ?? 'plaster' as Surf, rolls: o.rolls ?? true, rafters: o.rafters ?? true };
  for (const s of [0, 2]) slope(moved(S, sideM(s)), { half: (q) => (q < k ? W - q : xg + KB), brk: { k, hip: (q) => W - q, verge: xg + KB }, reach: (q) => D - q, h, q1: D, lift }, d / 2 - 0.02, y + 0.02, op);
  for (const s of [1, 3]) slope(moved(S, sideM(s)), { half: (q) => D - q, reach: (q) => W - q, h, q1: k, lift }, w / 2 - 0.02, y + 0.02, op);
  hips(S, w, d, e, k, h, lift);
  const zb = D - k, NT = 6, tri = Array.from({ length: NT * 2 + 1 }, (_, i) => { const z = zb * (i / NT - 1); return V(0, h(D - Math.abs(z)) - 0.06, z); });
  for (const s of [-1, 1]) {
    const G = moved(S, at(s * xg, 0, 0)), n = V(s, 0, 0);
    G(face([...tri.map((p) => p.clone()), V(0, h(k) - 0.4, zb), V(0, h(k) - 0.4, -zb)], n), o.gable ?? 'plaster');
    // the gable's grille over its lower half, the bargeboards on the overhang and the ridges running down behind them
    const gh = h(D) - h(k); for (let z = -zb * 0.62; z <= zb * 0.62; z += 0.3) { const ht = Math.min(gh * 0.5, h(D - Math.abs(z)) - h(k) - 0.35); if (ht > 0.2) G(bx(0.07, ht, 0.09, s * 0.05, h(k) + 0.1 + ht / 2, z), 'timber'); }
    G(bx(0.12, 0.14, zb * 1.3, s * 0.07, h(k) + 0.1 + gh * 0.5, 0), 'timber');
    for (const sz of [-1, 1]) {
      const line = Array.from({ length: 7 }, (_, i) => { const z = zb * 1.04 * (i / 6); return V(s * KB, h(D - z) - 0.34, sz * z); });
      G(sweep(line, 0.1, 0.32, V(1, 0, 0)), 'timber');
      G(sweep(line.map((p) => p.clone().add(V(-s * 0.3, 0.33, 0))), 0.26, 0.26, V(1, 0, 0)), 'ridge');
      const f = line[6]; G(bx(0.3, 0.44, 0.12, f.x - s * 0.3, f.y + 0.52, f.z + sz * 0.05), 'ridge');
      G(sheet(1, 4, (i, j) => { const z = zb * (j / 4); return V(i ? s * KB : 0, h(D - z) - 0.12, sz * z); }, (i, j) => [i * KB, j], V(0, -1, 0)), 'timber');   // under the verge
    }
    gegyo(moved(S, at(s * (xg + KB + 0.08), h(D) - 0.3, 0, Math.PI / 2)), V(0, 0, 0), Math.min(1.3, 0.5 + gh * 0.2));
  }
  mainRidge(S, 2 * (xg + KB), h(D) - 0.06, 0, Math.min(1.2, 0.6 + w * 0.045));
  if (o.shachi) for (const s of [-1, 1]) shachi(moved(S, at(s * (xg + KB - 0.35), h(D) + 0.55, 0, s > 0 ? 0 : Math.PI)), o.shachi);
  return h(D);
}
/** A gabled roof (kirizuma), ridge along x, real verges and gable walls: gates, houses, storehouses. */
export function kirizuma(S: Sink, w: number, d: number, y: number, e: number, rise: number, o: RoofOpts & { verge?: number; gable?: Surf | null; /** Weight stones on a board roof (a seed). */ stones?: number; /** Thatch: how thick. */ thatch?: number } = {}) {
  const D = d / 2 + e, ve = o.verge ?? 0.6, W = w / 2 + ve, y0 = y - 0.08 - e * 0.16, h = (q: number) => y0 + rise * (0.8 * q / D + 0.2 * (q / D) ** 2);
  const th = o.thatch, plain = !!(th || o.stones);
  for (const s of [0, 2]) {
    const T = moved(S, sideM(s));
    slope(T, { half: () => W, reach: (q) => D - q, h, q1: D, lift: 0 }, d / 2 - 0.02, y + 0.02, { soffit: o.soffit ?? 'timber', rolls: (o.rolls ?? true) && !plain, rafters: o.rafters ?? true, th });
    if (o.stones) weights(T, 2 * W, (q) => V(0, h(q), D - q), D, o.stones + s, 3);
  }
  for (const s of [-1, 1]) {
    if (o.gable !== null) S(face([V(s * w / 2, y - 0.05, -d / 2), V(s * w / 2, h(e) - 0.05, -d / 2), V(s * w / 2, h(D) - 0.06, 0), V(s * w / 2, h(e) - 0.05, d / 2), V(s * w / 2, y - 0.05, d / 2)], V(s, 0, 0)), o.gable ?? 'plaster');
    for (const sz of [-1, 1]) {
      const line = Array.from({ length: 5 }, (_, i) => { const z = D * (i / 4); return V(s * (W + 0.02), h(D - z) - (th ?? 0.24), sz * z); });
      S(sweep(line, 0.09, (th ?? 0.24) + 0.02, V(1, 0, 0)), th ? 'tile' : 'timber');
      S(sheet(1, 3, (i, j) => { const z = D * (j / 3); return V(s * (i ? W : w / 2 - 0.02), h(D - z) - 0.1, sz * z); }, (i, j) => [i * ve, j], V(0, -1, 0)), 'timber');
    }
    for (const z of [-d / 2 + 0.1, 0, d / 2 - 0.1]) S(bx(ve + 0.1, 0.2, 0.18, s * (w / 2 + ve / 2), h(D - Math.abs(z)) - 0.27, z), 'timber');   // purlin ends carry the verge
  }
  if (!plain) mainRidge(S, 2 * W, h(D) - 0.05, 0, Math.min(1, 0.45 + d * 0.06));
  else if (th) { S(bx(2 * W + 0.1, 0.3, 0.75, 0, h(D) + 0.02, 0), 'tile'); for (let x = -W + 0.4; x < W; x += 1.1) for (const r of [-0.72, 0.72]) S(bx(0.08, 0.08, 1.3, x + r * 0.07, h(D) - 0.13, r * 0.58, r), 'timber'); }
  else { for (const s of [-1, 1]) S(bx(2 * W + 0.06, 0.05, 0.42, 0, h(D) + 0.02, s * 0.19, s * 0.5), 'timber'); S(bx(2 * W + 0.1, 0.09, 0.1, 0, h(D) + 0.13, 0), 'timber'); }
  return h(D);
}
/** A gable set in a roof slope on the front: its ridge runs back `depth` into the wall or roof behind.
 *  'chidori' a straight-sided triangle, 'kara' the bowed cusped one. */
export function gablet(S: Sink, x: number, y: number, z: number, r: number, p: number, depth: number, kind: 'chidori' | 'kara' = 'chidori') {
  const T = moved(S, at(x, y, z)), N = 10;
  const prof = (u: number) => { const a = Math.abs(u); return kind === 'kara' ? p * (0.5 + 0.5 * Math.cos(Math.PI * Math.min(1, a * 1.02))) + 0.1 * a ** 6 : p * (0.72 * (1 - a) + 0.28 * (1 - a) ** 2) + 0.12 * a ** 6; };
  const X = (i: number) => (i / N * 2 - 1);
  T(sheet(N, 2, (i, j) => V(X(i) * r, prof(X(i)), 0.42 - (depth + 0.42) * j / 2), (i, j) => [(200 - (depth + 0.42) * j / 2) * 0.5, (X(i) * r) * 0.55], V(0, 1, 0)), 'tile');
  T(face([...Array.from({ length: N + 1 }, (_, i) => V(X(i) * r * 0.97, prof(X(i)) - 0.05, 0)), V(r * 0.97, -0.5, 0), V(-r * 0.97, -0.5, 0)], V(0, 0, 1)), 'plaster');
  for (const s of [-1, 1]) {
    const line = Array.from({ length: 7 }, (_, i) => V(s * r * i / 6, prof(i / 6) - 0.27, 0.4));
    T(sweep(line, 0.1, 0.26, V(0, 0, 1)), 'timber');
    T(sweep(line.map((q) => q.clone().add(V(0, 0.26, -0.22))), 0.22, 0.2, V(0, 0, 1)), 'ridge');
    T(sheet(6, 1, (i, j) => V(s * r * i / 6, prof(i / 6) - 0.05, j ? 0 : 0.42), (i, j) => [i, j * 0.4], V(0, -1, 0)), 'plaster');
  }
  T(sweep([V(0, p - 0.05, 0.46), V(0, p - 0.05, -depth)], 0.3, 0.34, V(1, 0, 0)), 'ridge'); T(bx(0.5, 0.6, 0.12, 0, p + 0.2, 0.5), 'ridge');
  gegyo(T, V(0, p - 0.24, 0.48), Math.min(1.1, 0.35 + p * 0.25));
  if (kind === 'chidori' && p > 1.6) { T(bx(0.7, 0.55, 0.1, 0, p * 0.3, 0.02), 'timber'); for (const dx of [-0.2, 0, 0.2]) T(bx(0.06, 0.5, 0.06, dx, p * 0.3, 0.09), 'plaster'); }
}
/** A shachi (tiger-headed fish) on a ridge end, tail up, facing in toward −x. */
function shachi(S: Sink, k: number) {
  const N = 8, M = 7, c = (t: number) => V(-0.32 * k + 0.62 * k * Math.sin(t * 1.9), 0.1 * k + 1.5 * k * t, 0), rr = (t: number) => k * (0.3 * (1 - t) ** 0.75 + 0.05) * (t < 0.12 ? 0.8 + t * 1.6 : 1);
  S(sheet(N, M, (i, j) => { const t = j / M, a = i / N * Math.PI * 2, r = rr(t), q = c(t); return V(q.x + Math.cos(a) * r, q.y, q.z + Math.sin(a) * r * 0.75); }, (i, j) => [i / N, j / M], V(0, 1, 0)), 'metal');
  const t = c(1); for (const s of [-1, 1]) S(bx(0.5 * k, 0.07 * k, 0.24 * k, t.x + s * 0.18 * k, t.y + 0.16 * k, 0, 0, 0, s * 0.9), 'metal');
  for (const s of [-1, 1]) S(bx(0.34 * k, 0.05 * k, 0.3 * k, -0.05 * k, 0.55 * k, s * 0.3 * k, s * 0.5, 0, 0.5), 'metal');
}

// ── Whole buildings ──────────────────────────────────────────────────────────────────────────────────────────────
/** A turret (sumi-yagura) of two or three storeys, its foot at y = 0: it stands on a wall's corner or its own base. */
export function yagura(S: Sink, w: number, d: number, storeys: 1 | 2 | 3, o: { rolls?: boolean; board?: number; drops?: boolean } = {}) {
  let y = -0.25, W = w, D = d;
  for (let i = 0; i < storeys; i++) {
    const last = i === storeys - 1, y1 = (i ? y + 2.3 : 3.1);
    walls(S, W, D, y, y1, { board: o.board ?? 0.52, sama: true, shutters: i === 0, solid: i === 0, win: [0.95, 0.8] });
    if (i === 0 && o.drops !== false) ishiOtoshi(S, W / 2 - 1.1, 0, D / 2, 1.9, 1.5);
    if (last) irimoya(S, W, D, y1, 1.25, 1.5 + D * 0.22, { rolls: o.rolls, inset: D * 0.14 });
    else { y = skirtRoof(S, W, D, y1, 1.15, KEN * 0.5, { rolls: o.rolls }) - 0.3; W -= KEN; D -= KEN; }
  }
}
/** The plastered wall on a rim or round a court (dobei), from a to b (outside to the left of travel... set by `out`):
 *  boards at its foot, loopholes, a tiled cap, and braces on the inside. y is the ground it stands on. */
export function dobei(S: Sink, a: P2, b: P2, y: number, out: 1 | -1, o: { h?: number; braces?: boolean; sama?: boolean; rolls?: boolean } = {}) {
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]), h = o.h ?? 2.05, TH = 0.32, T = moved(S, at((a[0] + b[0]) / 2, y, (a[1] + b[1]) / 2, Math.atan2(-(b[1] - a[1]), b[0] - a[0])));
  const n = Math.max(1, Math.round(L / 2.4));
  T(bx(L, 0.35, TH + 0.22, 0, 0.12, 0), 'stone', { solid: true });
  for (const s of [-1, 1]) T(sheet(n, 2, (i, j) => V(-L / 2 + L * i / n, 0.25 + (h - 0.25) * j / 2, s * TH / 2), (i, j) => [L * i / n + a[0], (h - 0.25) * j / 2], V(0, 0, s)), 'plaster', { solid: true });
  for (const s of [-1, 1]) T(face([V(s * L / 2, 0.25, -TH / 2), V(s * L / 2, h, -TH / 2), V(s * L / 2, h, TH / 2), V(s * L / 2, 0.25, TH / 2)], V(s, 0, 0)), 'plaster', { solid: true });
  T(bx(L, 0.85, 0.05, 0, 0.72, out * (TH / 2 + 0.02)), 'board'); T(bx(L, 0.07, 0.1, 0, 1.17, out * (TH / 2 + 0.03)), 'timber');
  // the cap: two short tiled slopes on a plastered corbel
  T(bx(L, 0.12, TH + 0.26, 0, h - 0.02, 0), 'plaster');
  const e = 0.5, hq = (q: number) => h - 0.02 + 0.62 * q;
  for (const s of [0, 2]) slope(moved(T, sideM(s)), { half: () => L / 2, reach: (q) => e - q, h: hq, q1: e, lift: 0 }, TH / 2, h + 0.05, { soffit: 'plaster', rolls: o.rolls ?? true, rafters: false });
  T(bx(L, 0.2, 0.24, 0, h + 0.36, 0), 'ridge');
  for (let i = 0; i < n; i++) {
    const x = -L / 2 + (i + 0.5) * L / n;
    if (o.sama !== false) {   // arrow slits, square, round and three-cornered gun ports, by turns
      const z = out * (TH / 2 + 0.045), k = i % 4;
      const hole = k === 0 ? bx(0.15, 0.55, 0.02, x, 1.42, out * (TH / 2 + 0.012)) : k === 1 ? bx(0.28, 0.28, 0.02, x, 0.92, z + out * 0.006) : new THREE.CircleGeometry(0.17, k === 2 ? 12 : 3).rotateZ(k === 2 ? 0 : Math.PI / 2).rotateY(out > 0 ? 0 : Math.PI).translate(x, 0.92, z + out * 0.02).toNonIndexed();
      T(hole, 'dark', { near: true });
      T(bx(0.2, 0.3, 0.02, x, k ? 0.98 : 1.42, -out * (TH / 2 + 0.012)), 'dark', { near: true });
    }
    if (o.braces !== false) {   // hikae-bashira: a post in the ground behind, tied to the wall by two rails
      T(bx(0.15, 1.75, 0.15, x + 0.6, 0.85, -out * (TH / 2 + 0.95)), 'timber', { solid: true });
      for (const yy of [0.75, 1.5]) T(bx(0.08, 0.12, 1.1, x + 0.6, yy, -out * (TH / 2 + 0.5)), 'timber');
    }
  }
}
/** A pair of gate leaves, iron-strapped and studded, open by `ang` toward −z. */
function leaves(S: Sink, w: number, h: number, z: number, ang: number) {
  for (const s of [-1, 1] as const) gateLeaf(moved(S, at(s * w / 2, 0, z, s > 0 ? -ang : ang)), w, h, s);
}
/** One leaf of a gate w wide: heavy planks, iron straps and studs, its hinge at x = 0. s: which side it hangs on. */
export function gateLeaf(T: Sink, w: number, h: number, s: 1 | -1) {
  {
    const lw = w / 2 - 0.04, c = -s * lw / 2;
    T(bx(lw, h - 0.12, 0.12, c, h / 2 + 0.03, 0), 'timber', { solid: true });
    for (let i = 0; i < 5; i++) T(bx(lw, 0.13, 0.15, c, 0.35 + i * (h - 0.7) / 4, 0), 'metal');
    for (let i = 0; i < 5; i++) for (let j = 0; j < 5; j++) T(new THREE.SphereGeometry(0.045, 5, 3).translate(c + (j / 4 - 0.5) * (lw - 0.2), 0.35 + i * (h - 0.7) / 4, 0.08).toNonIndexed(), 'metal', { near: true });
    for (let j = 1; j < 5; j++) T(bx(0.05, h - 0.2, 0.15, c + (j / 5 - 0.5) * lw, h / 2, 0), 'metal', { near: true });
  }
}
/** The outer gate of a masugata (kōraimon): two great posts under a gabled roof, and behind each a brace post with
 *  its own small roof over the opened leaf. */
export function koraimon(S: Sink, w: number, o: { h?: number; open?: number; rolls?: boolean } = {}) {
  const h = o.h ?? 3.7, P = 0.5;
  for (const s of [-1, 1]) {
    S(bx(P, h + 0.5, 0.42, s * (w / 2 + P / 2), (h + 0.5) / 2 - 0.05, 0), 'timber', { solid: true }); S(bx(P + 0.16, 0.22, 0.6, s * (w / 2 + P / 2), 0.08, 0), 'stone');
    S(bx(0.34, 3.0, 0.34, s * (w / 2 + P / 2), 1.45, -2.0), 'timber', { solid: true }); S(bx(0.5, 0.2, 0.5, s * (w / 2 + P / 2), 0.08, -2.0), 'stone');
    for (const y of [0.9, 2.5]) S(bx(0.14, 0.24, 2.0, s * (w / 2 + P / 2), y, -1.0), 'timber');
    kirizuma(moved(S, at(s * (w / 2 + P / 2), 0, -1.35, Math.PI / 2)), 1.9, 0.5, 3.0, 0.5, 0.42, { verge: 0.15, gable: null, rolls: o.rolls, rafters: false });
  }
  S(bx(w + 2 * P + 0.9, 0.5, 0.46, 0, h + 0.05, 0), 'timber'); S(bx(w + 2 * P + 0.4, 0.26, 0.36, 0, h + 0.62, 0), 'timber');
  for (let i = -2; i <= 2; i++) S(bx(0.22, 0.3, 1.7, i * (w + 1) / 4.4, h + 0.42, 0), 'timber');   // brackets carry the eave purlins
  for (const s of [-1, 1]) S(bx(w + 2 * P + 0.9, 0.18, 0.18, 0, h + 0.66, s * 0.78), 'timber');
  kirizuma(S, w + 2 * P + 0.5, 1.5, h + 0.78, 0.65, 1.05, { verge: 0.5, gable: 'timber', rolls: o.rolls });
  leaves(S, w, h - 0.25, -0.1, o.open ?? 1.5);
}
/** The great gate (yaguramon): a gallery whose ends bear on the stone either side, over a post-and-beam gateway.
 *  `w` the opening; the stone shoulders are `sw` wide, `sd` deep, their tops at `H` (their feet at −foot). */
export function yaguramon(S: Sink, w: number, o: { H?: number; sw?: number; sd?: number; foot?: number; /** null: no leaves (they are hung elsewhere) */ open?: number | null; rolls?: boolean; storey?: number } = {}) {
  const H = o.H ?? 4.4, sw = o.sw ?? 3.6, sd = o.sd ?? 4.6, ft = o.foot ?? 1.2, up = o.storey ?? 2.8;
  for (const s of [-1, 1]) ishigaki(S, rect(sw, sd, s * (w / 2 + sw / 2 + 0.5)), H, -ft, 0.42, { cap: sw / 2 - 0.05 });
  // the gateway: mirror posts and brace posts, a lintel a man's height deep, floor beams through to the stone
  for (const s of [-1, 1]) {
    S(bx(0.6, H, 0.5, s * (w / 2 + 0.24), H / 2, sd / 2 - 0.75), 'timber', { solid: true }); S(bx(0.76, 0.2, 0.66, s * (w / 2 + 0.24), 0.08, sd / 2 - 0.75), 'stone');
    for (const z of [0, -sd / 2 + 0.5]) S(bx(0.42, H, 0.42, s * (w / 2 + 0.2), H / 2, z), 'timber', { solid: true });
  }
  S(bx(w + 1.1, 0.72, 0.5, 0, H - 0.95, sd / 2 - 0.75), 'timber');
  for (const z of [sd / 2 - 0.4, 0, -sd / 2 + 0.4]) S(bx(w + 1.4, 0.42, 0.36, 0, H - 0.2, z), 'timber');
  for (let x = -w / 2; x <= w / 2 + 0.01; x += w / 5) S(bx(0.24, 0.26, sd + 0.2, x, H - 0.1, 0), 'timber');
  S(bx(w + 1.0, 0.08, sd, 0, H + 0.06, 0), 'wood');
  if (o.open !== null) leaves(S, w - 0.1, H - 1.35, sd / 2 - 0.85, o.open ?? 1.52);
  // the gallery, wall to wall on the shoulders
  const GW = w + 2 * sw - 0.3, GD = sd - 0.5, T = moved(S, at(0, H, 0));
  walls(T, GW, GD, -0.12, up, { board: 0.5, sama: true, shutters: true, win: [1.1, 0.85], solid: true });
  irimoya(T, GW, GD, up, 1.3, 2.3, { rolls: o.rolls, inset: GD * 0.16 });
}
