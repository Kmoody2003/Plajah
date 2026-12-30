// Small vector and turning helpers for assemblies. A pose is where a part is (mm) and how it is turned (a unit quaternion, x y z w).

export type V3 = [number, number, number];
export type Quat = [number, number, number, number];
export interface Pose { t: V3; q: Quat }
export interface Frame { o: V3; x: V3; y: V3; z: V3 }

export const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const add = (a: V3, b: V3, k = 1): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
export const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const scale = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
export const len = (a: V3) => Math.hypot(a[0], a[1], a[2]);
export const unit = (a: V3): V3 => { const l = len(a); return l > 1e-15 ? scale(a, 1 / l) : [0, 0, 1]; };
/** Any direction across z, always the same one for the same z. */
export const across = (z: V3): V3 => { const w: V3 = Math.abs(z[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0]; return unit(sub(w, scale(z, dot(w, z)))); };

export const STILL: Pose = { t: [0, 0, 0], q: [0, 0, 0, 1] };
export const qmul = (a: Quat, b: Quat): Quat => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
export const qunit = (q: Quat): Quat => { const l = Math.hypot(...q); return l > 1e-12 ? [q[0] / l, q[1] / l, q[2] / l, q[3] / l] : [0, 0, 0, 1]; };
export const spin = (axis: V3, angle: number): Quat => { const a = unit(axis), s = Math.sin(angle / 2); return [a[0] * s, a[1] * s, a[2] * s, Math.cos(angle / 2)]; };
export const turnBy = (w: V3): Quat => { const a = len(w); return a < 1e-15 ? [0, 0, 0, 1] : spin(w, a); };
export const rotate = (q: Quat, v: V3): V3 => { const u: V3 = [q[0], q[1], q[2]], t = scale(cross(u, v), 2); return add(add(v, t, q[3]), cross(u, t)); };
/** The turn as an axis times an angle, the short way round. */
export const logQ = (q: Quat): V3 => { const s = q[3] < 0 ? -1 : 1, v: V3 = [q[0] * s, q[1] * s, q[2] * s], l = len(v); return l < 1e-15 ? scale(v, 2) : scale(v, 2 * Math.atan2(l, q[3] * s) / l); };
export const compose = (a: Pose, b: Pose): Pose => ({ t: add(a.t, rotate(a.q, b.t)), q: qunit(qmul(a.q, b.q)) });
export const invert = (a: Pose): Pose => { const q: Quat = [-a.q[0], -a.q[1], -a.q[2], a.q[3]]; return { t: rotate(q, scale(a.t, -1)), q }; };
export const place = (a: Pose, p: V3): V3 => add(a.t, rotate(a.q, p));
/** The turn that takes the axes to x, y and z. */
export function fromAxes(x: V3, y: V3, z: V3): Quat {
  const t = x[0] + y[1] + z[2];
  if (t > 0) { const s = Math.sqrt(t + 1) * 2; return qunit([(y[2] - z[1]) / s, (z[0] - x[2]) / s, (x[1] - y[0]) / s, s / 4]); }
  if (x[0] > y[1] && x[0] > z[2]) { const s = Math.sqrt(1 + x[0] - y[1] - z[2]) * 2; return qunit([s / 4, (y[0] + x[1]) / s, (z[0] + x[2]) / s, (y[2] - z[1]) / s]); }
  if (y[1] > z[2]) { const s = Math.sqrt(1 + y[1] - x[0] - z[2]) * 2; return qunit([(y[0] + x[1]) / s, s / 4, (z[1] + y[2]) / s, (z[0] - x[2]) / s]); }
  const s = Math.sqrt(1 + z[2] - x[0] - y[1]) * 2; return qunit([(z[0] + x[2]) / s, (z[1] + y[2]) / s, s / 4, (x[1] - y[0]) / s]);
}
export const wrap = (a: number) => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));
/** Column-major 4x4, as three.js wants it. */
export function matrix(p: Pose): number[] { const x = rotate(p.q, [1, 0, 0]), y = rotate(p.q, [0, 1, 0]), z = rotate(p.q, [0, 0, 1]); return [...x, 0, ...y, 0, ...z, 0, ...p.t, 1]; }
