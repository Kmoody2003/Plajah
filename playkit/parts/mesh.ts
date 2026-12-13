// Closed-shell primitives for code-built parts: loft (rings → solid), sweep (section along a path), lathe,
// bevelled box, extruded profile, and placement helpers. Every primitive returns a watertight, outward-facing
// shell; `piece()` wraps one with a material. The builder (build.ts) checks that promise on every build.
import { add, area2, circle, cross, dot, len, norm, rotAxis, roundRect, scale, sub } from './math';
import type { Piece, UvMap, V2, V3 } from './types';

export interface Shell { positions: number[]; indices: number[] }

/** Ear-clip a simple polygon given as 2D points; returns index triples in the polygon's own winding. */
export function earClip(pts: V2[]): [number, number, number][] {
  const n = pts.length;
  if (n < 3) return [];
  const ccw = area2(pts) >= 0;
  const idx = Array.from({ length: n }, (_, i) => i);
  if (!ccw) idx.reverse();
  const out: [number, number, number][] = [];
  const isConvex = (a: V2, b: V2, c: V2) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) > 1e-14;
  const inside = (p: V2, a: V2, b: V2, c: V2) => {
    const d1 = (p[0] - b[0]) * (a[1] - b[1]) - (a[0] - b[0]) * (p[1] - b[1]);
    const d2 = (p[0] - c[0]) * (b[1] - c[1]) - (b[0] - c[0]) * (p[1] - c[1]);
    const d3 = (p[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (p[1] - a[1]);
    return !((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0));
  };
  let guard = 0;
  while (idx.length > 3 && guard++ < n * n) {
    let clipped = false;
    for (let i = 0; i < idx.length; i++) {
      const ia = idx[(i + idx.length - 1) % idx.length], ib = idx[i], ic = idx[(i + 1) % idx.length];
      const a = pts[ia], b = pts[ib], c = pts[ic];
      if (!isConvex(a, b, c)) continue;
      let ear = true;
      for (const j of idx) if (j !== ia && j !== ib && j !== ic && inside(pts[j], a, b, c)) { ear = false; break; }
      if (!ear) continue;
      out.push([ia, ib, ic]);
      idx.splice(i, 1);
      clipped = true;
      break;
    }
    if (!clipped) { // collinear leftovers: cut the first vertex so the loop always ends
      out.push([idx[idx.length - 1], idx[0], idx[1]]);
      idx.splice(0, 1);
    }
  }
  if (idx.length === 3) out.push([idx[0], idx[1], idx[2]]);
  return ccw ? out : out.map(([a, b, c]) => [a, c, b] as [number, number, number]);
}

/** Newell normal of a 3D ring. */
function ringNormal(r: V3[]): V3 {
  let x = 0, y = 0, z = 0;
  for (let i = 0; i < r.length; i++) {
    const p = r[i], q = r[(i + 1) % r.length];
    x += (p[1] - q[1]) * (p[2] + q[2]); y += (p[2] - q[2]) * (p[0] + q[0]); z += (p[0] - q[0]) * (p[1] + q[1]);
  }
  return norm([x, y, z]);
}

function capTris(ring: V3[]): [number, number, number][] {
  const n = ringNormal(ring);
  const u = norm(Math.abs(n[0]) < 0.9 ? cross(n, [1, 0, 0]) : cross(n, [0, 1, 0]));
  const v = cross(n, u);
  return earClip(ring.map(p => [dot(p, u), dot(p, v)] as V2));
}

/**
 * Join rings into one closed solid. Rings are all the same length N, or length 1 (a pole: the shape closes to a
 * point there). Open ends get ear-clipped caps; `closed` joins the last ring back to the first (a torus).
 * The result is turned outward-facing by its signed volume.
 */
export function loft(rings: V3[][], opts: { closed?: boolean; caps?: boolean } = {}): Shell {
  const positions: number[] = [], indices: number[] = [];
  const base: number[] = [];
  for (const r of rings) { base.push(positions.length / 3); for (const p of r) positions.push(p[0], p[1], p[2]); }
  const N = Math.max(...rings.map(r => r.length));
  const at = (ri: number, j: number) => rings[ri].length === 1 ? base[ri] : base[ri] + (j % N);
  const pairs = rings.length - 1 + (opts.closed ? 1 : 0);
  for (let k = 0; k < pairs; k++) {
    const A = k, B = (k + 1) % rings.length;
    for (let j = 0; j < N; j++) {
      const a0 = at(A, j), a1 = at(A, j + 1), b1 = at(B, j + 1), b0 = at(B, j);
      if (a0 !== a1) indices.push(a0, a1, b1);
      if (b0 !== b1) indices.push(a0, b1, b0);
    }
  }
  if (!opts.closed && opts.caps !== false) {
    const first = rings[0], last = rings[rings.length - 1];
    if (first.length > 2) for (const [a, b, c] of capTris(first)) indices.push(base[0] + c, base[0] + b, base[0] + a);
    if (last.length > 2) { const o = base[rings.length - 1]; for (const [a, b, c] of capTris(last)) indices.push(o + a, o + b, o + c); }
  }
  return orientOutward({ positions, indices });
}

export function signedVolume(s: Shell): number {
  const p = s.positions; let v = 0;
  for (let i = 0; i < s.indices.length; i += 3) {
    const a = s.indices[i] * 3, b = s.indices[i + 1] * 3, c = s.indices[i + 2] * 3;
    v += p[a] * (p[b + 1] * p[c + 2] - p[b + 2] * p[c + 1]) - p[a + 1] * (p[b] * p[c + 2] - p[b + 2] * p[c]) + p[a + 2] * (p[b] * p[c + 1] - p[b + 1] * p[c]);
  }
  return v / 6;
}

function orientOutward(s: Shell): Shell {
  if (signedVolume(s) < 0) for (let i = 0; i < s.indices.length; i += 3) { const t = s.indices[i + 1]; s.indices[i + 1] = s.indices[i + 2]; s.indices[i + 2] = t; }
  return s;
}

/**
 * Sweep a 2D section along a path. `section(i, t)` gives the cross-section at path point i (t = 0..1 along the
 * path); return a single point [[0, 0]] to close to a tip there. Section x runs along the frame's side vector
 * (initially perpendicular to `up` and the path), y along its up vector. Frames are parallel-transported.
 */
export function sweep(path: V3[], section: (i: number, t: number) => V2[], opts: { up?: V3; closed?: boolean; caps?: boolean } = {}): Shell {
  const n = path.length;
  const T: V3[] = path.map((_, i) => {
    const a = path[opts.closed ? (i - 1 + n) % n : Math.max(0, i - 1)], b = path[opts.closed ? (i + 1) % n : Math.min(n - 1, i + 1)];
    return norm(sub(b, a));
  });
  let up = opts.up ?? [0, 0, 1];
  if (Math.abs(dot(up, T[0])) > 0.99) up = Math.abs(T[0][1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  let X = norm(cross(up, T[0]));
  // cumulative length for t
  const cum = [0];
  for (let i = 1; i < n; i++) cum.push(cum[i - 1] + len(sub(path[i], path[i - 1])));
  const total = cum[n - 1] || 1;
  const rings: V3[][] = [];
  for (let i = 0; i < n; i++) {
    if (i > 0) {
      const ax = cross(T[i - 1], T[i]);
      const s = len(ax);
      if (s > 1e-9) X = norm(rotAxis(X, scale(ax, 1 / s), Math.atan2(s, dot(T[i - 1], T[i]))));
      X = norm(sub(X, scale(T[i], dot(X, T[i]))));
    }
    const Y = cross(T[i], X);
    const sec = section(i, cum[i] / total);
    rings.push(sec.map(([x, y]) => add(path[i], add(scale(X, x), scale(Y, y)))));
  }
  return loft(rings, { closed: opts.closed, caps: opts.caps });
}

/** Lathe a profile of [radius, y] points round the Y axis. Radius 0 at an end closes it to a point. */
export function lathe(profile: V2[], segs: number): Shell {
  const rings = profile.map(([r, y]) => r <= 1e-7 ? [[0, y, 0] as V3] : circle(segs, r).map(([x, z]) => [x, y, -z] as V3));
  return loft(rings);
}

/** Box with bevelled edges, centred at the origin. */
export function bevelBox(hx: number, hy: number, hz: number, bevel: number, k = 1): Shell {
  const b = Math.min(bevel, hx * 0.45, hy * 0.45, hz * 0.45);
  const ring = (y: number, inset: number) => roundRect(hx - inset, hz - inset, Math.max(b - inset, b * 0.35), k).map(([x, z]) => [x, y, z] as V3);
  return loft([ring(-hy, b * 0.6), ring(-hy + b, 0), ring(hy - b, 0), ring(hy, b * 0.6)]);
}

/**
 * Extrude a 2D outline (x, y) along z by `depth`, with a bevel that shrinks the faces toward the outline's centre.
 * `pinch` > 0 tapers the outline edge to a sharpened rim (axe bits); 0 keeps it square.
 */
export function extrude(outline: V2[], depth: number, bevel: number): Shell {
  const cx = outline.reduce((s, p) => s + p[0], 0) / outline.length, cy = outline.reduce((s, p) => s + p[1], 0) / outline.length;
  const ext = Math.max(...outline.map(p => Math.hypot(p[0] - cx, p[1] - cy))) || 1;
  const shrink = (k: number) => outline.map(([x, y]) => [cx + (x - cx) * (1 - k / ext), cy + (y - cy) * (1 - k / ext)] as V2);
  const h = depth / 2, b = Math.min(bevel, h * 0.9);
  const at = (o: V2[], z: number) => o.map(([x, y]) => [x, y, z] as V3);
  return loft(b > 0 ? [at(shrink(b), -h), at(outline, -h + b), at(outline, h - b), at(shrink(b), h)] : [at(outline, -h), at(outline, h)]);
}

/** A ring round the Y axis (torus): radius R, tube radius r. */
export function torus(R: number, r: number, segs: number, tube: number): Shell {
  const path = circle(segs, R).map(([x, z]) => [x, 0, z] as V3);
  return sweep(path, () => circle(tube, r), { closed: true, up: [0, 1, 0] });
}

// ── placement ──────────────────────────────────────────────────────────────────────────────

export interface Place { t?: V3; r?: V3; s?: V3 | number }

/** Rotate (XYZ Euler, radians), scale, then translate. A negative scale count flips the winding back outward. */
export function place(sh: Shell, p: Place): Shell {
  const s: V3 = typeof p.s === 'number' ? [p.s, p.s, p.s] : p.s ?? [1, 1, 1];
  const [rx, ry, rz] = p.r ?? [0, 0, 0];
  const t = p.t ?? [0, 0, 0];
  const out: number[] = [];
  for (let i = 0; i < sh.positions.length; i += 3) {
    let v: V3 = [sh.positions[i] * s[0], sh.positions[i + 1] * s[1], sh.positions[i + 2] * s[2]];
    if (rx) v = rotAxis(v, [1, 0, 0], rx);
    if (ry) v = rotAxis(v, [0, 1, 0], ry);
    if (rz) v = rotAxis(v, [0, 0, 1], rz);
    out.push(v[0] + t[0], v[1] + t[1], v[2] + t[2]);
  }
  const flip = (s[0] < 0 ? 1 : 0) + (s[1] < 0 ? 1 : 0) + (s[2] < 0 ? 1 : 0);
  const idx = [...sh.indices];
  if (flip % 2) for (let i = 0; i < idx.length; i += 3) { const k = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = k; }
  return { positions: out, indices: idx };
}

/** Mirror across x = 0 (winding fixed). */
export const mirrorX = (sh: Shell): Shell => place(sh, { s: [-1, 1, 1] });

export function piece(name: string, mat: string, sh: Shell, flags: { minor?: boolean; asym?: boolean; group?: string; uvMap?: UvMap } = {}): Piece {
  return { name, mat, positions: sh.positions, indices: sh.indices, ...flags };
}
