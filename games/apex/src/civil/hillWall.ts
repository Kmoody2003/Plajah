// The race circuit's embankment downtown stands over the end of the sunken freeway: a retaining wall along its foot, so the service drives and Griswold Street stay
// level in front of it, and grass on the banks the city could not build on.
import * as THREE from 'three';

/** the foot of the embankment south of Griswold Street, west to east (clear of the street's walk, and ending short of Larned Street) */
export const HILL_TOE: [number, number][] = [[5466, 915], [5484, 905], [5510, 901.5], [5540, 907], [5570, 918.5], [5597, 929.5]];
/** the wall stands no higher than this; the bank carries on above it, from a terrace this deep */
const MAX_H = 7.2, BACK = 24, STEP = 3;
/** the streets that ran straight up the bank at 30 %: closed at Griswold Street (their first and last points in city_streets.json) */
export const CLOSED_AT_HILL: [number, number][][] = [[[5513, 871], [5476, 948]], [[5535, 880], [5514, 949]], [[5544, 884], [5514, 949]], [[5618, 914], [5590, 980]]];

/** Griswold Street from the overpass up to Larned Street */
const RAMP = [[5546, 884.6], [5618.3, 913.9]];
/** Woodward Avenue along the top of the hill: the cut stays off it */
const WOODWARD = [[5589.6, 979.9], [5541.5, 960.5], [5514.2, 949.4], [5490.7, 939.9], [5475.8, 948.5]];
const T = (x: number, z: number, a: number[], b: number[]): number => { const ex = b[0] - a[0], ez = b[1] - a[1]; return Math.max(0, Math.min(1, ((x - a[0]) * ex + (z - a[1]) * ez) / (ex * ex + ez * ez))); };
/** signed distance to the wall's line (+ on the open side), how far along it, and its length */
export function toHillWall(x: number, z: number, toe: [number, number][] = HILL_TOE): { sd: number; u: number; len: number } {
  let d = 1e9, sd = 0, u = 0, len = 0;
  for (let q = 0; q + 1 < toe.length; q++) { const [ax, az] = toe[q], ex = toe[q + 1][0] - ax, ez = toe[q + 1][1] - az, l = Math.hypot(ex, ez), f = T(x, z, toe[q], toe[q + 1]), D = Math.hypot(x - ax - ex * f, z - az - ez * f); if (D < d) { d = D; sd = Math.sign((x - ax) * ez - (z - az) * ex) * D; u = len + l * f; } len += l; }
  return { sd, u, len };
}
/** on the park's own ground, or the planted terrace behind its wall: nothing else is planted there */
export const inHillPark = (x: number, z: number): boolean => { if (x < 5440 || x > 5625 || z < 860 || z > 960) return false; const q = toHillWall(x, z); return q.sd > -30 && q.sd < 30 && (q.u > 0.5 && q.u < q.len - 0.5); };
export interface Mural { /** metres along the wall */ s0: number; s1: number; y0: number; y1: number }
/** the ground at the foot of the hill: Griswold Street climbs at one even grade, the park south of it lies level with the street, and the cut for the wall is dug behind it */
export function gradeHillPark(h: Float32Array | number[], W: number, H: number, mpp: number, ox: number, oz: number, toe: [number, number][] = HILL_TOE): void {
  const X = (i: number): number => (i - W / 2) * mpp + ox, Z = (j: number): number => (j - H / 2) * mpp + oz, I = (x: number): number => Math.round((x - ox) / mpp + W / 2), J = (z: number): number => Math.round((z - oz) / mpp + H / 2);
  const ss = (a: number, b: number, v: number): number => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); }, at = (p: number[]): number => h[J(p[1]) * W + I(p[0])];
  const [A, B] = RAMP, dx = B[0] - A[0], dz = B[1] - A[1], L = Math.hypot(dx, dz), y0 = at([A[0] - 12, A[1] - 2]), y1 = Math.min(at(B), y0 + 0.1 * L), street = (t: number): number => y0 + (y1 - y0) * (0.12 * ss(0, 1, t) + 0.88 * t);
  for (let j = J(850); j <= J(975); j++) for (let i = I(5440); i <= I(5665); i++) {
    const x = X(i), z = Z(j), t = Math.max(0, Math.min(1, ((x - A[0]) * dx + (z - A[1]) * dz) / (L * L))), r = Math.hypot(x - A[0] - dx * t, z - A[1] - dz * t), k = j * W + i, y = street(t);
    const { sd, u, len } = toHillWall(x, z, toe), d = Math.abs(sd), up = Math.min(...WOODWARD.map((b, q) => q ? Math.hypot(x - WOODWARD[q - 1][0] - (b[0] - WOODWARD[q - 1][0]) * T(x, z, WOODWARD[q - 1], b), z - WOODWARD[q - 1][1] - (b[1] - WOODWARD[q - 1][1]) * T(x, z, WOODWARD[q - 1], b)) : 1e9));
    const south = (x - A[0]) * -dz + (z - A[1]) * dx > 0 ? 1 : 0;
    const park = south * ss(8, 14, up) * ss(-25, -18, sd) * ss(0, 14, u) * ss(0, 14, len - u) * (1 - ss(30, 40, d)), w = Math.max(1 - ss(12, 32, r), park);
    h[k] += (y - h[k]) * w;
  }
}

export interface HillWall { /** the painted panels, no piers across them */ murals: Mural[]; /** x, z, normal to the open side x, z */ line: number[]; /** the wall's top at each of them */ top: number[] }

export function planHillWall(ground: (x: number, z: number) => number, toe: [number, number][] = HILL_TOE): HillWall {
  const curve = new THREE.CatmullRomCurve3(toe.map((p) => new THREE.Vector3(p[0], 0, p[1])), false, 'centripetal'), n = Math.round(curve.getLength() / STEP);
  const P = curve.getSpacedPoints(n), line: number[] = [], raw: number[] = [];
  for (let i = 0; i <= n; i++) {
    const a = P[Math.max(0, i - 1)], b = P[Math.min(n, i + 1)], dx = b.x - a.x, dz = b.z - a.z, L = Math.hypot(dx, dz) || 1, nx = dz / L, nz = -dx / L;   // west to east: the open side is north
    line.push(P[i].x, P[i].z, nx, nz);
    const y0 = ground(P[i].x + nx * 1.2, P[i].z + nz * 1.2); let up = y0; for (let d = 2; d <= BACK; d += 2) up = Math.max(up, ground(P[i].x - nx * d, P[i].z - nz * d));
    raw.push(Math.min(MAX_H, up - y0) * Math.min(1, Math.min(i, n - i) * STEP / 15) + y0);                                                    // it runs out to nothing at both ends
  }
  const top = raw.map((_, i) => { let s = 0, w = 0; for (let k = -4; k <= 4; k++) { const v = raw[Math.max(0, Math.min(n, i + k))], q = 5 - Math.abs(k); s += v * q; w += q; } return s / w + 0.2; });
  // four murals, side by side where the wall is tall enough
  const at: number[] = [0]; for (let i = 1; i <= n; i++) at.push(at[i - 1] + Math.hypot(line[i * 4] - line[i * 4 - 4], line[i * 4 + 1] - line[i * 4 - 3]));
  const foot = (i: number): number => ground(line[i * 4] + line[i * 4 + 2] * 1.2, line[i * 4 + 1] + line[i * 4 + 3] * 1.2), tall = top.map((t, i) => t - foot(i) > 4.9), a = tall.indexOf(true), b = tall.lastIndexOf(true), murals: Mural[] = [];
  if (a >= 0) {
    const GAP = 3.6, ASPECT = 2048 / 590, room = at[b] - at[a], w = Math.min(18.4, (room - GAP * 3) / 4), s0 = at[a] + (room - w * 4 - GAP * 3) / 2;
    for (let k = 0; k < 4 && w > 8; k++) {
      const m0 = s0 + k * (w + GAP), m1 = m0 + w, I = at.map((_, i) => i).filter((i) => at[i] > m0 - STEP && at[i] < m1 + STEP), lo = Math.max(...I.map(foot)) + 1.05, hi = Math.min(...I.map((i) => top[i])) - 0.75, h = Math.min(hi - lo, w / ASPECT), c = (m0 + m1) / 2;
      if (h > 2.4) murals.push({ s0: c - h * ASPECT / 2, s1: c + h * ASPECT / 2, y0: lo, y1: lo + h });
    }
  }
  return { line, top, murals };
}

/** grass over the embankment's banks: every 4 m cell steeper than a street could be, near the circuit and clear of roads and buildings; laid on the ground */
export function planBanks(course: [number, number][], ground: (x: number, z: number) => number, free: (x: number, z: number) => boolean): number[][] {
  const C = 4, R = 100, cells = new Set<string>(), out: number[][] = [];
  for (const [x, z] of course) for (let a = -R; a <= R; a += C) for (let b = -R; b <= R; b += C) if (a * a + b * b <= R * R) cells.add(Math.floor((x + a) / C) + ',' + Math.floor((z + b) / C));
  for (const k of cells) {
    const [i, j] = k.split(',').map(Number), x = i * C, z = j * C, h = [ground(x, z), ground(x, z + C), ground(x + C, z + C), ground(x + C, z)];
    if (Math.max(...h) - Math.min(...h) < 0.2 * C || Math.min(...h) < 3) continue;
    if (![[0, 0], [0, C], [C, C], [C, 0], [C / 2, C / 2]].every(([a, b]) => free(x + a, z + b))) continue;
    out.push([x, z, C, ...h]);
  }
  return out;
}
