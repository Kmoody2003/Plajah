// Loads the world the rural towns sit in, the way region.ts assembles the country network before planning them (country_roads.json without the
// pieces by the cliff raceway, the far-bank and user streets, the lakeshore highway and freeway, and the user map's roads, rails and stations).
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { worldLinesFrom, type WorldLine } from '../src/ruralTownPlan';

const ROOT = fileURLToPath(new URL('../../../public/games/apex/region/', import.meta.url));
const read = <T>(f: string): T => JSON.parse(readFileSync(ROOT + f, 'utf8')) as T;
const ROAD_HALF: Record<string, number> = { highway: 8.0, avenue: 5.2, collector: 4.3, street: 3.4, service: 3.0, ramp: 4.2, dirt: 2.6 };

export interface Region { circuits: Record<string, { xz: number[][] }>; coastal_highway: { xz: number[][] }; freeway: { xz: number[][] } }
export function loadWorld(): { world: WorldLine[]; region: Region; countryRoads: { kind: string; xz: number[][]; half?: number }[] } {
  const region = read<Region>('region.json');
  const country = read<{ roads: { kind: string; xz: number[][]; half?: number }[] }>('country_roads.json');
  const tr = region.circuits.great_lakes_cliff_raceway?.xz ?? [];
  const nearCliff = (r: { xz: number[][] }): boolean => {
    for (let i = 0; i < r.xz.length - 1; i++) {
      const a = r.xz[i], b = r.xz[i + 1], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 50));
      for (let k = 0; k <= n; k++) { const x = a[0] + (b[0] - a[0]) * k / n, z = a[1] + (b[1] - a[1]) * k / n; for (let j = 0; j < tr.length; j += 3) if (Math.hypot(tr[j][0] - x, tr[j][1] - z) < 700) return true; }
    }
    return false;
  };
  const roads = country.roads.filter((r) => !nearCliff(r));
  for (const f of ['farbank_streets.json', 'user_streets.json']) { const fb = read<{ roads?: { kind: string; xz: number[][]; half?: number }[] }>(f); roads.push(...(fb.roads ?? [])); }
  roads.push({ kind: 'paved', xz: region.coastal_highway.xz, half: 6.4 }, { kind: 'paved', xz: region.freeway.xz, half: 10 });
  const userMap = read<{ features: { type: string; kind?: string; pts?: number[][] }[] }>('user_map.json');
  for (const f of userMap.features) if (f.type === 'road' && f.kind !== 'creek' && (f.pts?.length ?? 0) >= 2) roads.push({ kind: f.kind === 'dirt' ? 'dirt' : 'paved', xz: f.pts!, half: ROAD_HALF[f.kind ?? 'street'] ?? 3.4 });
  return { world: worldLinesFrom(roads, userMap), region, countryRoads: roads };
}

/** the height map's water test, as region.ts makes it (hAt(x, z) < 2.5 on the 6 m grid) */
export function loadWater(): (x: number, z: number) => boolean {
  const h2 = read<{ w: number; h: number; mpp: number; min: number; max: number; ox?: number; oz?: number }>('height2.json');
  const buf = readFileSync(ROOT + 'height2.u16');
  const u = new Uint16Array(buf.buffer, buf.byteOffset, buf.byteLength / 2), k = (h2.max - h2.min) / 65535;
  const W = h2.w, H = h2.h, ox = h2.ox ?? 0, oz = h2.oz ?? 0;
  const at = (i: number): number => h2.min + u[i] * k;
  return (xw, zw) => {
    const px = (xw - ox) / h2.mpp + W / 2, py = (zw - oz) / h2.mpp + H / 2;
    const x0 = Math.max(0, Math.min(W - 2, Math.floor(px))), y0 = Math.max(0, Math.min(H - 2, Math.floor(py)));
    const fx = px - x0, fy = py - y0;
    const h = (at(y0 * W + x0) * (1 - fx) + at(y0 * W + x0 + 1) * fx) * (1 - fy) + (at((y0 + 1) * W + x0) * (1 - fx) + at((y0 + 1) * W + x0 + 1) * fx) * fy;
    return h < 2.5;
  };
}
