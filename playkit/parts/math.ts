// Small vector maths, seeded random and a stable hash for code-built parts. No dependencies.
import type { Quat, V2, V3 } from './types';

export const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const scale = (a: V3, s: number): V3 => [a[0] * s, a[1] * s, a[2] * s];
export const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const len = (a: V3) => Math.hypot(a[0], a[1], a[2]);
export const norm = (a: V3): V3 => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
export const lerp3 = (a: V3, b: V3, t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
export const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));
export const smooth = (t: number) => t * t * (3 - 2 * t);

/** Rotate v about a unit axis by angle (Rodrigues). */
export function rotAxis(v: V3, axis: V3, a: number): V3 {
  const c = Math.cos(a), s = Math.sin(a), k = axis;
  const kv = cross(k, v), kd = dot(k, v) * (1 - c);
  return [v[0] * c + kv[0] * s + k[0] * kd, v[1] * c + kv[1] * s + k[1] * kd, v[2] * c + kv[2] * s + k[2] * kd];
}

/** Quaternion for the frame whose +Y is `up` and +Z is `fwd` (fwd is orthogonalised against up). */
export function frameQuat(up: V3, fwd: V3): Quat {
  const y = norm(up);
  let z = sub(fwd, scale(y, dot(fwd, y)));
  if (len(z) < 1e-6) z = Math.abs(y[0]) < 0.9 ? cross([1, 0, 0], y) : cross([0, 0, 1], y);
  z = norm(z);
  const x = cross(y, z);
  // rotation matrix columns x, y, z → quaternion
  const m00 = x[0], m01 = y[0], m02 = z[0], m10 = x[1], m11 = y[1], m12 = z[1], m20 = x[2], m21 = y[2], m22 = z[2];
  const tr = m00 + m11 + m22;
  let q: Quat;
  if (tr > 0) { const s = Math.sqrt(tr + 1) * 2; q = [(m21 - m12) / s, (m02 - m20) / s, (m10 - m01) / s, 0.25 * s]; }
  else if (m00 > m11 && m00 > m22) { const s = Math.sqrt(1 + m00 - m11 - m22) * 2; q = [0.25 * s, (m01 + m10) / s, (m02 + m20) / s, (m21 - m12) / s]; }
  else if (m11 > m22) { const s = Math.sqrt(1 + m11 - m00 - m22) * 2; q = [(m01 + m10) / s, 0.25 * s, (m12 + m21) / s, (m02 - m20) / s]; }
  else { const s = Math.sqrt(1 + m22 - m00 - m11) * 2; q = [(m02 + m20) / s, (m12 + m21) / s, 0.25 * s, (m10 - m01) / s]; }
  const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
  return [q[0] / l, q[1] / l, q[2] / l, q[3] / l];
}

/** mulberry32: small, fast, same sequence on every JS engine. */
export function seeded(seed: number): () => number {
  let a = (seed >>> 0) || 0x9e3779b9;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Streaming 64-bit FNV-1a (two 32-bit lanes), hex out. Fed with quantised numbers so float noise can't change it. */
export class Hasher {
  private h1 = 0x811c9dc5; private h2 = 0xcbf29ce4;
  byte(b: number) {
    this.h1 = Math.imul(this.h1 ^ (b & 0xff), 0x01000193) >>> 0;
    this.h2 = Math.imul(this.h2 ^ (b & 0xff), 0x01000193 ^ 0x5bd1e995) >>> 0;
  }
  int(n: number) { for (let i = 0; i < 4; i++) this.byte((n >>> (i * 8)) & 0xff); }
  /** Quantise to 1/100 mm. */
  num(x: number) { this.int(Math.round(x * 1e5) | 0); }
  str(s: string) { for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); this.byte(c); this.byte(c >> 8); } this.byte(0); }
  hex() {
    const mix = (h: number) => { h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16; return h >>> 0; };
    return mix(this.h1 ^ Math.imul(this.h2, 0x9e3779b1)).toString(16).padStart(8, '0') + mix(this.h2 ^ this.h1).toString(16).padStart(8, '0');
  }
}

/** Points of a closed polygon in 2D: is it counter-clockwise? */
export function area2(poly: V2[]): number {
  let a = 0;
  for (let i = 0; i < poly.length; i++) { const p = poly[i], q = poly[(i + 1) % poly.length]; a += p[0] * q[1] - q[0] * p[1]; }
  return a / 2;
}

/** Circle of n points, radius r (x, y), starting at +x, counter-clockwise. */
export const circle = (n: number, rx: number, ry = rx): V2[] => Array.from({ length: n }, (_, i) => { const a = (i / n) * Math.PI * 2; return [Math.cos(a) * rx, Math.sin(a) * ry] as V2; });

/** Rounded rectangle section (half sizes hx, hy, corner radius r) with `k` points per corner. */
export function roundRect(hx: number, hy: number, r: number, k = 2): V2[] {
  if (k <= 0) return [[hx, hy], [-hx, hy], [-hx, -hy], [hx, -hy]];
  r = Math.min(r, hx * 0.95, hy * 0.95);
  const out: V2[] = [];
  const corners: [number, number, number][] = [[hx - r, hy - r, 0], [-hx + r, hy - r, 90], [-hx + r, -hy + r, 180], [hx - r, -hy + r, 270]];
  for (const [cx, cy, a0] of corners) for (let i = 0; i <= k; i++) {
    const a = ((a0 + (90 * i) / k) * Math.PI) / 180;
    out.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
  }
  return out;
}
