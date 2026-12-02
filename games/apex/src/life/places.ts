// The outdoor places the residents use that are not buildings: neighbourhood parks with a basketball court, and fishing spots on the water.
// Worked out from the data files alone (no height map, no runtime state) so the server and every client get the same list:
//   parks:   one per neighbourhood (a 700 m cell with 20+ homes), at the most open point among the houses, off the streets
//   fishing: the named waterfront landings, points along the riverfront shore and along the lake shore highway

import { classify, isHome } from './buildings';
import type { BuildingIn, ExtraIn, StreetIn } from './register';

export interface PlacesData {
  buildings: BuildingIn[]; streets: StreetIn[];
  waterfront?: { name: string; center: [number, number] }[];
  riverShore?: number[][]; lakeShore?: number[][];
}

const CELL = 700, LAT = 22;

export function lifeExtras(d: PlacesData): ExtraIn[] {
  const out: ExtraIn[] = [];
  // spatial hashes of building discs and street points
  const bg = new Map<number, [number, number, number][]>(), sg = new Map<number, [number, number][]>();
  const key = (x: number, z: number, c: number): number => (Math.floor(x / c) + 4096) * 8192 + Math.floor(z / c) + 4096;
  for (const b of d.buildings) { const x = b.bx ?? b.x, z = b.bz ?? b.z, k = key(x, z, 60); const a = bg.get(k) ?? []; a.push([x, z, Math.hypot(b.w, b.d) / 2]); bg.set(k, a); }
  const named: { n: string; x: number; z: number }[] = [];
  for (const s of d.streets) for (let i = 1; i < s.p.length; i++) {
    const [ax, az] = s.p[i - 1], [bx, bz] = s.p[i], L = Math.hypot(bx - ax, bz - az);
    for (let t = 0; t <= L; t += 10) { const x = ax + (bx - ax) * t / L, z = az + (bz - az) * t / L, k = key(x, z, 60); const a = sg.get(k) ?? []; a.push([x, z]); sg.set(k, a); if (s.n) named.push({ n: s.n, x, z }); }
  }
  const clearance = (x: number, z: number): number => {
    let m = 80;
    for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) {
      const k = key(x + a * 60, z + b * 60, 60);
      for (const [bx, bz, r] of bg.get(k) ?? []) m = Math.min(m, Math.hypot(bx - x, bz - z) - r);
      for (const [sx, sz] of sg.get(k) ?? []) m = Math.min(m, Math.hypot(sx - x, sz - z) - 9);
    }
    return m;
  };
  const streetName = (x: number, z: number): string => { let best = '', bd = Infinity; for (const s of named) { const dd = (s.x - x) ** 2 + (s.z - z) ** 2; if (dd < bd) { bd = dd; best = s.n; } } return best.replace(/ (St|Ave|Rd|Blvd|Dr|Ln|Way|Ct|Pl)$/, ''); };
  // neighbourhoods: homes per cell
  const cells = new Map<number, { n: number; x0: number; x1: number; z0: number; z1: number }>();
  for (const b of d.buildings) {
    if (!isHome(classify(b.slug).use)) continue;
    const x = b.bx ?? b.x, z = b.bz ?? b.z, k = key(x, z, CELL), c = cells.get(k) ?? { n: 0, x0: x, x1: x, z0: z, z1: z };
    c.n++; c.x0 = Math.min(c.x0, x); c.x1 = Math.max(c.x1, x); c.z0 = Math.min(c.z0, z); c.z1 = Math.max(c.z1, z); cells.set(k, c);
  }
  const usedNames = new Map<string, number>();
  for (const [k, c] of [...cells.entries()].sort((a, b) => a[0] - b[0])) {
    if (c.n < 20) continue;
    let bx = 0, bz = 0, bc = -1;
    for (let x = c.x0; x <= c.x1; x += LAT) for (let z = c.z0; z <= c.z1; z += LAT) { const cl = clearance(x, z); if (cl > bc) { bc = cl; bx = x; bz = z; } }
    if (bc < 16) continue;                                                             // no room for a park here
    let name = streetName(bx, bz) || 'Neighbourhood';
    const n = (usedNames.get(name) ?? 0) + 1; usedNames.set(name, n); if (n > 1) name += ` ${['North', 'South', 'East', 'West'][n % 4]}`;
    out.push({ kind: 'park', x: Math.round(bx), z: Math.round(bz), name: `${name} Park` });
    out.push({ kind: 'court', x: Math.round(bx + Math.min(10, bc * 0.4)), z: Math.round(bz), name: `${name} Park court` });
    void k;
  }
  // fishing: landings, the river shore, the lake shore
  for (const w of d.waterfront ?? []) out.push({ kind: 'fishing', x: Math.round(w.center[0]), z: Math.round(w.center[1]), name: w.name.replace(/ \d+$/, '') });
  (d.riverShore ?? []).forEach((p, i) => { if (i % 4 === 0) out.push({ kind: 'fishing', x: Math.round(p[0]), z: Math.round(p[1]), name: 'Riverfront' }); });
  (d.lakeShore ?? []).forEach((p, i) => { if (i % 18 === 0) out.push({ kind: 'fishing', x: Math.round(p[0]), z: Math.round(p[1]), name: 'Lakeshore' }); });
  return out;
}
