// Street furniture along a sidewalk (docs/plajah-3d-asset-pipeline.md §3.8): turns a kerb line into block lots of the
// street_furniture family, spaced the way a city's streetscape standards space them. Two zones, as on a real sidewalk:
// the furniture zone just behind the kerb (meters, hydrants, bins, news boxes, bollards) and the frontage side of the
// clear walkway (benches facing the street, bike racks, bus shelters). The result goes into buildCityBlock with the
// buildings, so furniture merges into the block's existing per-material draws.
import type { Lot } from './block';
import type { PartRecipe } from './types';

export interface SidewalkLine {
  /** The kerb's line, in order (x, z). The walk lies to the `side` of travel along it (1 = left, -1 = right). */
  pts: [number, number][];
  side: 1 | -1;
  /** Clear walk width behind the kerb (m). */
  walk: number;
}

export interface FurnitureOpts {
  /** Ground height at (x, z). */
  y: (x: number, z: number) => number;
  /** false where nothing may stand (a tree pit, a driveway, the course); r is the item's radius. */
  clear?: (x: number, z: number, r: number) => boolean;
  seed?: number;
  /** Bus shelters: one per this many metres of sidewalk (0 = none). */
  busEvery?: number;
}

const R = (kind: string, extra: Record<string, unknown> = {}): PartRecipe => ({ family: 'street_furniture', seed: 1, params: { kind, length: 1.8, paint: 'green', backrest: true, ...extra } as PartRecipe['params'] });

/** Spacing rules: [kind, every (m), first at (m), zone, radius, recipe]. */
const RULES: { kind: string; every: number; at: number; zone: 'kerb' | 'frontage'; r: number; recipe: () => PartRecipe }[] = [
  { kind: 'parking_meter', every: 7.5, at: 3, zone: 'kerb', r: 0.3, recipe: () => R('parking_meter') },
  { kind: 'hydrant', every: 90, at: 18, zone: 'kerb', r: 0.4, recipe: () => R('hydrant', { paint: 'red' }) },
  { kind: 'bin', every: 36, at: 9, zone: 'kerb', r: 0.4, recipe: () => R('bin') },
  { kind: 'news_box', every: 70, at: 30, zone: 'kerb', r: 0.5, recipe: () => R('news_box', { paint: 'red' }) },
  { kind: 'bench', every: 44, at: 22, zone: 'frontage', r: 1.1, recipe: () => R('bench') },
  { kind: 'bike_rack', every: 60, at: 40, zone: 'frontage', r: 1.0, recipe: () => R('bike_rack', { length: 2.4 }) },
];

/** Lay furniture along each sidewalk line; returns block lots (centre-anchored, no impostor). */
export function layStreetFurniture(lines: SidewalkLine[], o: FurnitureOpts): Lot[] {
  const lots: Lot[] = [];
  const taken: { x: number; z: number; r: number }[] = [];
  const free = (x: number, z: number, r: number) => (o.clear?.(x, z, r) ?? true) && taken.every((t) => Math.hypot(t.x - x, t.z - z) > t.r + r);
  const put = (recipe: PartRecipe, x: number, z: number, yaw: number, r: number) => {
    taken.push({ x, z, r });
    lots.push({ recipe, x, y: o.y(x, z), z, yaw, anchor: 'centre', impostor: false });
  };
  lines.forEach((line, li) => {
    // arc length along the line
    const cum = [0];
    for (let i = 1; i < line.pts.length; i++) cum.push(cum[i - 1] + Math.hypot(line.pts[i][0] - line.pts[i - 1][0], line.pts[i][1] - line.pts[i - 1][1]));
    const total = cum[cum.length - 1];
    if (total < 4) return;
    const at = (s: number) => {
      let i = 1;
      while (i < cum.length - 1 && cum[i] < s) i++;
      const a = line.pts[i - 1], b = line.pts[i], f = (s - cum[i - 1]) / Math.max(1e-6, cum[i] - cum[i - 1]);
      const dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1;
      // n: across the walk, away from the street
      return { x: a[0] + dx * f, z: a[1] + dz * f, tx: dx / l, tz: dz / l, nx: (-dz / l) * line.side, nz: (dx / l) * line.side };
    };
    // items face the street: their +Z front points back along -n
    const yawTo = (nx: number, nz: number) => Math.atan2(-nx, -nz);
    const phase = ((o.seed ?? 0) * 7 + li * 13) % 11;
    // a bus shelter first (it needs the most room; four seed variants, so neighbouring shelters carry different posters), then the spaced rules
    if (o.busEvery && total > 40) for (let s = Math.min(total - 8, o.busEvery / 2 + phase); s < total - 6; s += o.busEvery) {
      const q = at(s), d = Math.min(line.walk - 0.9, 2.4);
      const x = q.x + q.nx * d, z = q.z + q.nz * d;
      if (line.walk >= 3 && free(x, z, 2.2)) put({ ...R('bus_shelter', { length: 3.6 }), seed: 1 + (lots.length % 4) }, x, z, yawTo(q.nx, q.nz), 2.2);
    }
    for (const rule of RULES) {
      for (let s = rule.at + phase * 0.5; s < total - 1; s += rule.every) {
        const q = at(s);
        const d = rule.zone === 'kerb' ? 0.55 : Math.min(line.walk - 0.7, 2.6);
        if (d < 0.4) continue;
        // a blocked spot slides along the kerb a little before it gives up
        for (const slide of [0, 1.2, -1.2, 2.4]) {
          const x = q.x + q.nx * d + q.tx * slide, z = q.z + q.nz * d + q.tz * slide;
          if (!free(x, z, rule.r)) continue;
          put(rule.recipe(), x, z, rule.zone === 'kerb' && rule.kind !== 'news_box' ? yawTo(q.tx, q.tz) : yawTo(q.nx, q.nz), rule.r);
          break;
        }
      }
    }
    // bollards guard the corners at both ends of the line
    for (const s of [0.8, total - 0.8]) for (const k of [0, 1, 2]) {
      const q = at(s), x = q.x + q.nx * (0.4 + k * 1.2), z = q.z + q.nz * (0.4 + k * 1.2);
      if (free(x, z, 0.2)) put(R('bollard'), x, z, 0, 0.2);
    }
  });
  return lots;
}
