// playkit/world/pjworld/cull.ts
//
// The visibility rule of the Plajah world renderer, in plain TypeScript. shaders.ts runs the same rule on the GPU; the tests and the lab's
// self-check compare the two. No three.js here.
import { CLUSTER_CASTS_SHADOW, CLUSTER_STRATA, NO_GROUP, type PJWorld } from './format';

export interface PJView {
  /** column-major clip-from-world, WebGPU depth 0..1 */
  viewProj: ArrayLike<number>;
  camera: [number, number, number];
  /** set for a directional (orthographic) view: the direction it looks in */
  direction?: [number, number, number];
  /** shadow views draw back faces, so they skip the normal-cone test, and draw casters only */
  shadow: boolean;
  /** pixels per metre at 1 m; for an orthographic view, pixels per metre */
  pixelScale: number;
  /** a level is good enough when its error is under this many pixels */
  maxErrorPx: number;
  /** distance limits, measured from the player's eye in every view (shadow views too): how far the world is drawn and how far shadows are cast.
   *  0 or left out = any distance. A cluster's own limit (PJWorldPart.maxDist) applies as well. */
  range?: { eye: [number, number, number]; view: number; shadow: number };
}

/** six inward planes (xyz normal, w distance) of a WebGPU clip volume; normalised, written into `out` at `offset` */
export function frustumPlanesInto(m: ArrayLike<number>, out: Float32Array, offset = 0): Float32Array {
  const m0 = m[0], m1 = m[1], m2 = m[2], m3 = m[3];
  const m4 = m[4], m5 = m[5], m6 = m[6], m7 = m[7];
  const m8 = m[8], m9 = m[9], m10 = m[10], m11 = m[11];
  const m12 = m[12], m13 = m[13], m14 = m[14], m15 = m[15];
  const put = (k: number, a: number, b: number, c: number, d: number): void => {
    const l = Math.hypot(a, b, c) || 1, o = offset + k * 4;
    out[o] = a / l; out[o + 1] = b / l; out[o + 2] = c / l; out[o + 3] = d / l;
  };
  put(0, m3 + m0, m7 + m4, m11 + m8, m15 + m12);
  put(1, m3 - m0, m7 - m4, m11 - m8, m15 - m12);
  put(2, m3 + m1, m7 + m5, m11 + m9, m15 + m13);
  put(3, m3 - m1, m7 - m5, m11 - m9, m15 - m13);
  put(4, m2, m6, m10, m14);
  put(5, m3 - m2, m7 - m6, m11 - m10, m15 - m14);
  return out;
}

/** six inward planes (xyz normal, w distance) of a WebGPU clip volume; normalised */
export function frustumPlanes(m: ArrayLike<number>): Float32Array {
  return frustumPlanesInto(m, new Float32Array(24), 0);
}

/** the coarsest level whose error stays under the limit; the same answer for every cluster of the object, so levels never mix */
export function objectLevel(sphere: ArrayLike<number>, errors: ArrayLike<number>, levels: number, v: PJView): number {
  const d = v.direction ? 1 : Math.max(Math.hypot(sphere[0] - v.camera[0], sphere[1] - v.camera[1], sphere[2] - v.camera[2]) - sphere[3], 1);
  for (let l = levels - 1; l > 0; l--) if (errors[l] * v.pixelScale / d <= v.maxErrorPx) return l;
  return 0;
}

/** a Strata group (strata.ts) is good enough for this view */
export function fineEnough(sphere: ArrayLike<number>, error: number, v: PJView): boolean {
  const d = v.direction ? 1 : Math.max(Math.hypot(sphere[0] - v.camera[0], sphere[1] - v.camera[1], sphere[2] - v.camera[2]) - sphere[3], 1);
  return error * v.pixelScale / d <= v.maxErrorPx;
}

/** cluster numbers visible in a view, in draw order */
export function visibleClusters(w: PJWorld, v: PJView): number[] {
  const fine = w.objects.map((o) => fineEnough(o.sphere, o.errors[0], v));
  const f = new Float32Array(w.clusters), u = new Uint32Array(w.clusters), planes = frustumPlanes(v.viewProj);
  const level = w.objects.map((o) => objectLevel(o.sphere, o.errors, o.errors.length, v)), out: number[] = [];
  for (let c = 0; c < w.clusterCount; c++) {
    const o = c * 16, x = f[o], y = f[o + 1], z = f[o + 2], r = f[o + 3];
    if (!u[o + 10]) continue;                                           // an empty slot
    if (u[o + 14] & CLUSTER_STRATA) { if (fine[u[o + 12]] || (u[o + 13] !== NO_GROUP && !fine[u[o + 13]])) continue; }
    else if (u[o + 13] !== level[u[o + 12]]) continue;
    if (v.shadow && !(u[o + 14] & CLUSTER_CASTS_SHADOW)) continue;
    let reach = v.range && v.range.view > 0 ? v.range.view : Infinity;
    if (f[o + 15] > 0) reach = Math.min(reach, f[o + 15]); else if (f[o + 15] < 0) reach = Infinity;
    if (v.shadow && v.range && v.range.shadow > 0) reach = Math.min(reach, v.range.shadow);
    if (reach < Infinity) {
      const s = w.objects[u[o + 12]].sphere, e = v.range?.eye ?? v.camera;
      if (Math.hypot(s[0] - e[0], s[1] - e[1], s[2] - e[2]) >= reach + s[3]) continue;
    }
    let inside = true;
    for (let p = 0; p < 24 && inside; p += 4) inside = planes[p] * x + planes[p + 1] * y + planes[p + 2] * z + planes[p + 3] >= -r;
    if (!inside) continue;
    if (!v.shadow && !v.direction) {
      const dx = x - v.camera[0], dy = y - v.camera[1], dz = z - v.camera[2];
      if (dx * f[o + 4] + dy * f[o + 5] + dz * f[o + 6] >= f[o + 7] * Math.hypot(dx, dy, dz) + r) continue;
    }
    out.push(c);
  }
  return out;
}
