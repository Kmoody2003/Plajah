/**
 * finalNetwork.ts — one list of the roads the car drives on, built from the same arrays region.ts lays its road meshes from (the country network after the
 * airfield reroute, the sanitizer and the access roads; the city street runs; the scenic and hidden roads). The audit (networkAudit.ts), the minimap and the
 * tests all read this list, so what the HUD draws and what the commission checks is the network as built. Pure data.
 */
import type { NetClass, NetDestination, NetRoad } from './networkAudit';

export interface CountryRoadLike {
  kind: string; xz: number[][]; half?: number; town?: boolean; trail?: boolean; driveway?: boolean;
  /** the graded profile (x, z, y per sample) roadGrade.ts wrote back */
  prof?: Float32Array;
  /** what the planner says the ends serve (ruralTownPlan.ts) */
  ends?: [string | null, string | null];
  /** networkRepair.ts: the freeway's at-grade piece through the city (a surface boulevard), and the ramps it built */
  boulevard?: boolean;
  ramp?: boolean;
}
export interface CityRunLike { c: string; p: number[][]; n?: string }
export interface ScenicLike { xz: number[][]; y?: number[]; surface?: string; name?: string; half?: number }

export interface FinalNetworkInput {
  country: CountryRoadLike[];
  city: CityRunLike[];
  scenic?: ScenicLike[];
  hidden?: ScenicLike[];
  /** the region's coastal highway and freeway lines (identity, as region.ts pushes them into the country network) */
  coastalXZ?: number[][];
  freewayXZ?: number[][];
  /** spans carried by a structure drawn on its own (the freeway on the Halcyon Gateway and the river bridges, down in the downtown trench): each a
   * straight link from the end of one drawn piece to the start of the next, so the network runs on through them */
  structures?: number[][][];
}

export function countryClass(r: CountryRoadLike, coastalXZ?: number[][], freewayXZ?: number[][]): NetClass {
  if (r.kind === 'drive' || r.driveway) return 'drive';                         // a farm drive (dirt, driveways.json) is a driveway too
  if ((r as { structure?: boolean }).structure) return 'freeway';
  if (r.ramp) return 'ramp';
  if (r.boulevard) return 'arterial';
  if (r.kind === 'dirt' || r.trail) return 'lane';
  const h = r.half ?? 3.6;
  if (r.xz === freewayXZ || h >= 9) return 'freeway';
  if (r.xz === coastalXZ || h >= 6) return 'highway';
  if (r.town) return 'street';
  return 'rural';
}
export function cityClass(c: string): NetClass {
  return c === 'freeway' ? 'freeway' : c === 'ramp' ? 'ramp' : c === 'arterial' ? 'arterial' : 'street';
}

/** profile heights resampled onto a polyline's own points (nearest profile sample), or undefined */
function ysFromProfile(xz: number[][], prof?: Float32Array): number[] | undefined {
  if (!prof || prof.length < 6) return undefined;
  const n = prof.length / 3, out: number[] = [];
  let j = 0;
  for (const p of xz) {
    // the profile runs along the same line, so a forward search from the last match is enough
    let best = Infinity, bk = j;
    for (let k = Math.max(0, j - 4); k < n; k++) {
      const d = (prof[k * 3] - p[0]) ** 2 + (prof[k * 3 + 1] - p[1]) ** 2;
      if (d < best) { best = d; bk = k; } else if (d > best + 400 && k > bk + 8) break;
    }
    j = bk; out.push(prof[bk * 3 + 2]);
  }
  return out;
}

/** the line with a point at least every `step` metres. The section roads are two points kilometres apart: with a height at each end only, everything that
 *  reads the list (the rails' gaps at crossings first) took the road for a straight slope through hill and valley. */
function densify(xz: number[][], step = 12): number[][] {
  const out: number[][] = [xz[0]];
  for (let i = 0; i + 1 < xz.length; i++) {
    const a = xz[i], b = xz[i + 1], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step));
    for (let k = 1; k <= n; k++) out.push(k === n ? b : [a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]);
  }
  return out;
}

export function finalNetwork(inp: FinalNetworkInput): NetRoad[] {
  const out: NetRoad[] = [];
  const P = (xz: number[][]): [number, number][] => xz.map((q) => [q[0], q[1]]);
  inp.country.forEach((r, i) => {
    if (r.xz.length < 2) return;
    const xz = r.prof ? densify(r.xz) : r.xz;
    out.push({ id: 'k' + i, cls: countryClass(r, inp.coastalXZ, inp.freewayXZ), pts: P(xz), half: r.half, ys: ysFromProfile(xz, r.prof), endPurpose: r.ends, bridges: (r as { over?: { x: number; z: number }[] }).over });
  });
  inp.city.forEach((r, i) => { if (r.p.length >= 2) out.push({ id: 'c' + i, cls: cityClass(r.c), pts: P(r.p), city: true }); });
  (inp.scenic ?? []).forEach((r, i) => { if (r.xz.length >= 2) out.push({ id: 's' + i, cls: r.surface === 'paved' || !r.surface ? 'rural' : 'lane', pts: P(r.xz), half: r.half, ys: r.y && r.y.length === r.xz.length ? r.y : undefined }); });
  (inp.structures ?? []).forEach((xz, i) => {
    if (xz.length < 2) return;
    const a = xz[0], b = xz[xz.length - 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.ceil(L / 30));
    const over = Array.from({ length: n + 1 }, (_, k) => ({ x: a[0] + (b[0] - a[0]) * k / n, z: a[1] + (b[1] - a[1]) * k / n, r: 40 }));
    out.push({ id: 'x' + i, cls: 'freeway', pts: P(xz), bridges: over });
  });
  (inp.hidden ?? []).forEach((r, i) => { if (r.xz.length >= 2) out.push({ id: 'h' + i, cls: r.surface === 'paved' ? 'rural' : 'lane', pts: P(r.xz), half: r.half }); });
  return out;
}

/** the minimap's kind for each class (racingHud.ts MapRoadLayer) */
export function mapKind(c: NetClass): 'highway' | 'paved' | 'dirt' {
  return c === 'freeway' || c === 'ramp' || c === 'highway' ? 'highway' : c === 'lane' ? 'dirt' : 'paved';
}

export interface DestinationSources {
  parking?: number[][];                                       // [x, z, w, d, rot]
  buildings?: { x: number; z: number; w: number; d: number; bx?: number; bz?: number }[];
  lots?: { x: number; z: number; hw: number; hd: number }[];
  trailheads?: number[][];
  sites?: { x: number; z: number; r: number }[];
  docks?: { x: number; z: number; len: number }[];
  stations?: number[][];
}
/** the places a dead end may serve: a lot, a big building's yard, a trailhead, a venue or festival site, a dock, a station */
export function destinationsFrom(s: DestinationSources): NetDestination[] {
  const d: NetDestination[] = [];
  for (const l of s.parking ?? []) d.push({ x: l[0], z: l[1], r: Math.hypot(l[2], l[3]) / 2 + 25, kind: 'parking' });
  for (const b of s.buildings ?? []) if (Math.max(b.w, b.d) >= 24) d.push({ x: b.bx ?? b.x, z: b.bz ?? b.z, r: Math.hypot(b.w, b.d) / 2 + 25, kind: 'lot' });
  for (const l of s.lots ?? []) d.push({ x: l.x, z: l.z, r: Math.hypot(l.hw, l.hd) + 20, kind: 'lot' });
  for (const t of s.trailheads ?? []) d.push({ x: t[0], z: t[1], r: 80, kind: 'trailhead' });
  for (const t of s.sites ?? []) d.push({ x: t.x, z: t.z, r: t.r, kind: 'site' });
  for (const p of s.docks ?? []) d.push({ x: p.x, z: p.z, r: p.len / 2 + 60, kind: 'dock' });
  for (const p of s.stations ?? []) d.push({ x: p[0], z: p[1], r: 90, kind: 'station' });
  return d;
}
