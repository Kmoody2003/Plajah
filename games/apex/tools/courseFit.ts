// Is every street course wholly on pavement? Measures the line as it is driven (rounded corners, full width between the barriers), not the raw plan:
// each point across the road every 2 m must lie on a street, on a junction's rounded corner (district_edges.json fills) or on a corner apron.
//   npx tsx tools/courseFit.ts            report
//   npx tsx tools/courseFit.ts --write    also writes region/course_aprons.json: the missing pavement, as short paved corners (loaded with the streets, region.ts)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { luminaCourseLines, type RawCourse } from '../src/lumina/courses';
import type { ScenicRoad } from '../src/scenicRoads';

const R = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../../public/games/apex/region');
const J = <T,>(f: string): T => JSON.parse(fs.readFileSync(path.join(R, f), 'utf8')) as T;
const lum = J<{ roads: ScenicRoad[] }>('lumina_roads.json').roads, dis = J<{ roads: ScenicRoad[]; courses: RawCourse[] }>('district_roads.json');
const fills = J<{ fills: number[][] }>('district_edges.json').fills;
const old: { x: number; z: number; h: number }[] = [];
for (const s of J<{ c: string; p: number[][] }[]>('city_streets.json')) for (let i = 1; i < s.p.length; i++) { const a = s.p[i - 1], b = s.p[i], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 2)); for (let k = 0; k <= n; k++) old.push({ x: a[0] + (b[0] - a[0]) * k / n, z: a[1] + (b[1] - a[1]) * k / n, h: s.c === 'arterial' ? 7 : 4.25 }); }
const CELL = 24, segs = new Map<number, number[][]>(), key = (i: number, j: number): number => (i + 4096) * 8192 + j + 4096;
const put = (x0: number, z0: number, x1: number, z1: number, h: number, first = false, last = false): void => { const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 12)), seen = new Set<number>(); for (let k = 0; k <= n; k++) { const x = x0 + (x1 - x0) * k / n, z = z0 + (z1 - z0) * k / n; for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) { const q = key(Math.floor(x / CELL) + a, Math.floor(z / CELL) + b); if (seen.has(q)) continue; seen.add(q); const l = segs.get(q); if (l) l.push([x0, z0, x1, z1, h, +first, +last]); else segs.set(q, [[x0, z0, x1, z1, h, +first, +last]]); } } };
const laid = process.argv.includes('--write') || !fs.existsSync(path.join(R, 'course_aprons.json')) ? [] : J<{ roads: ScenicRoad[] }>('course_aprons.json').roads;
for (const r of [...lum, ...dis.roads, ...laid]) for (let i = 1; i < r.xz.length; i++) put(r.xz[i - 1][0], r.xz[i - 1][1], r.xz[i][0], r.xz[i][1], r.half, i === 1, i === r.xz.length - 1);
for (const o of old) put(o.x, o.z, o.x, o.z, o.h);
const inPoly = (p: number[], x: number, z: number): boolean => { let q = false; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) if ((p[i + 1] > z) !== (p[j + 1] > z) && x < (p[j] - p[i]) * (z - p[i + 1]) / (p[j + 1] - p[i + 1]) + p[i]) q = !q; return q; };
const boxes = fills.map((p) => { let a = 1e9, b = -1e9, c = 1e9, d = -1e9; for (let i = 0; i < p.length; i += 2) { a = Math.min(a, p[i]); b = Math.max(b, p[i]); c = Math.min(c, p[i + 1]); d = Math.max(d, p[i + 1]); } return [a, b, c, d]; });
/** how far outside the pavement (<= 0: on it) */
export const off = (x: number, z: number): number => {
  let best = 12; for (const s of segs.get(key(Math.floor(x / CELL), Math.floor(z / CELL))) ?? []) { const ex = s[2] - s[0], ez = s[3] - s[1], L = ex * ex + ez * ez || 1, u = ((x - s[0]) * ex + (z - s[1]) * ez) / L, t = Math.max(0, Math.min(1, u)); let d = Math.hypot(s[0] + ex * t - x, s[1] + ez * t - z) - s[4];
    // a road is laid square at its ends: past one there is no pavement, however near its middle is (two streets that end at an elbow leave a wedge outside it)
    if ((s[5] && u < 0) || (s[6] && u > 1)) d = Math.max(Math.abs((-ez * (x - s[0]) + ex * (z - s[1])) / Math.sqrt(L)) - s[4], (u < 0 ? -u : u - 1) * Math.sqrt(L));
    else if (u < 0 || u > 1) d = Math.max(d, (u < 0 ? -u : u - 1) * Math.sqrt(L) - 1.2);                      // inside a road the next length carries on: only the sliver at the joint
    best = Math.min(best, d); }
  if (best > 0) for (let i = 0; i < boxes.length; i++) { const b = boxes[i]; if (x >= b[0] && x <= b[1] && z >= b[2] && z <= b[3] && inPoly(fills[i], x, z)) return 0; }
  return best;
};
const lines = luminaCourseLines(lum, dis.courses), aprons: { name: string; course: string; surface: 'paved'; half: number; speed: number; civic: 'park' | 'street'; patch: true; xz: number[][]; y: number[]; bank: number[] }[] = [];
const ELBOWS: [string, number, number][] = [['harbor_district_circuit', 6948, -2660], ['lumina_bay_bridge_loop', -6352, 7444]];
let worstAll = 0;
for (const c of lines) {
  const P = c.xz, n = P.length, F: { x: number; z: number; nx: number; nz: number; i: number; t: number; e: number[] }[] = [];
  for (let i = 0; i < n; i++) { const a = P[i], b = P[(i + 1) % n], L = Math.hypot(b[0] - a[0], b[1] - a[1]), m = Math.max(1, Math.round(L / 2)), p = P[(i - 1 + n) % n], q = P[(i + 2) % n]; for (let k = 0; k < m; k++) { const t = k / m, tx = (b[0] - p[0]) * (1 - t) + (q[0] - a[0]) * t, tz = (b[1] - p[1]) * (1 - t) + (q[1] - a[1]) * t, l = Math.hypot(tx, tz) || 1; F.push({ x: a[0] + (b[0] - a[0]) * t, z: a[1] + (b[1] - a[1]) * t, nx: -tz / l, nz: tx / l, i, t, e: [] }); } }
  const W = 6.3, bad: [number, number, number][] = [];
  F.forEach((f, k) => { let w = 0; if (!c.deck[f.i]) for (let o = -W; o <= W; o += 0.9) w = Math.max(w, off(f.x + f.nx * o, f.z + f.nz * o)); if (w > 0.25) { const l = bad[bad.length - 1]; if (l && k - l[1] < 6) { l[1] = k; l[2] = Math.max(l[2], w); } else bad.push([k, k, w]); } });
  // two streets that end on each other at an elbow, and a street that turns onto the bridge deck: the check above sees both as covered, the laid roads leave the outside open
  for (const [id, x, z] of ELBOWS) if (id === c.id) { let k = 0, d = 1e9; F.forEach((f, i) => { const e = Math.hypot(f.x - x, f.z - z); if (e < d) { d = e; k = i; } }); if (!bad.some((b) => k >= b[0] - 3 && k <= b[1] + 3)) bad.push([k - 2, k + 2, 0.3]); }
  worstAll = Math.max(worstAll, ...bad.map((b) => b[2]), 0);
  console.log(`${c.id}: ${Math.round(c.length)} m, ${bad.length} places with the full width off the pavement` + (bad.length ? ': ' + bad.map((b) => `(${Math.round(F[b[0]].x)},${Math.round(F[b[0]].z)}) ${(b[1] - b[0] + 1) * 2} m, ${b[2].toFixed(1)} m out`).join('; ') : ''));
  // the missing pavement: a paved corner as wide as the course, 4 m longer at each end so it laps the streets it joins; the same corner of two courses once
  for (const [a, b] of bad) {
    const xz: number[][] = [], y: number[] = []; for (let k = a - 3; k <= b + 3; k++) { const f = F[(k + F.length) % F.length]; xz.push([+f.x.toFixed(2), +f.z.toFixed(2)]); y.push(+(c.ys[f.i] + (c.ys[(f.i + 1) % n] - c.ys[f.i]) * f.t - 0.012).toFixed(3)); }
    const m = xz[xz.length >> 1]; if (aprons.some((q) => q.xz.length >= xz.length && q.xz.some((v) => Math.hypot(v[0] - m[0], v[1] - m[1]) < 2.5))) continue;
    aprons.push({ name: `Corner ${aprons.length + 1}`, course: c.id, surface: 'paved', half: 6.9, speed: 40, civic: m[1] > 9300 ? 'park' : 'street', patch: true, xz, y, bank: xz.map(() => 0) });
  }
}
if (process.argv.includes('--write')) { const to = path.join(R, 'course_aprons.json'); fs.writeFileSync(to + '.new', JSON.stringify({ roads: aprons })); fs.renameSync(to + '.new', to); console.log(aprons.length, 'aprons written'); }
