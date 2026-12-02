import type { Habitat } from './species';

// What kind of water a point is, read off the world itself (the sim is the truth): rays out from the point measure how far the water runs each way.
// Narrow water is a creek, a long ribbon is a river, open water that runs past the horizon is the Great Lake, enclosed open water is an inland lake.
// Named places (the harbour, the dune surf, the marshes) are passed in by region.ts and win over the shape test.

export interface WaterQuery {
  /** the water surface height over a point, or null on dry land */
  water: (x: number, z: number) => number | null;
  ground: (x: number, z: number) => number;
  /** a named place at this point, if any */
  place?: (x: number, z: number) => Habitat | null;
}
export interface FishSpot { habitat: Habitat; depth: number; level: number; widths: { min: number; max: number } }

const RAYS = 16, STEP = 4, REACH = 800;

export function classifyWater(x: number, z: number, q: WaterQuery): FishSpot | null {
  const level = q.water(x, z);
  if (level === null) return null;
  const depth = Math.max(0.2, level - q.ground(x, z));
  const d: number[] = [];
  for (let i = 0; i < RAYS; i++) {
    const a = (i / RAYS) * Math.PI * 2, dx = Math.sin(a), dz = Math.cos(a);
    let r = STEP;
    while (r < REACH && q.water(x + dx * r, z + dz * r) !== null) r += r < 60 ? STEP : STEP * 4;
    d.push(Math.min(r, REACH));
  }
  const widths: number[] = [];
  for (let i = 0; i < RAYS / 2; i++) widths.push(d[i] + d[i + RAYS / 2]);
  const min = Math.min(...widths), max = Math.max(...widths);
  const named = q.place?.(x, z) ?? null;
  let habitat: Habitat;
  if (named) habitat = named;
  else if (min < 30) habitat = 'creek';
  else if (d.some((r) => r >= REACH)) habitat = min < 260 ? 'river' : 'greatlake';             // a ribbon that runs off past the reach is a river; open water is the lake
  else if (min < 260 && max >= 3 * min) habitat = 'river';
  else habitat = 'lake';
  return { habitat, depth, level, widths: { min, max } };
}

export const HABITAT_LABEL: Record<Habitat, string> = {
  greatlake: 'Great Lake', harbor: 'Harbour & piers', surf: 'Dune surf', river: 'River', creek: 'Creek', lake: 'Inland lake', marsh: 'Marsh',
};
