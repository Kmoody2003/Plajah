// Shared loader for the rail tools: the hi-res heightmap (height2.u16, the map grown north) and the map editor's features.
import fs from 'node:fs';
import path from 'node:path';
import { featuresToSim, type GeneratedRoads, type UserMapData } from '../src/sim/data';

export const REG = path.resolve(import.meta.dirname, '../../../public/games/apex/region');
export function loadHeights(): (x: number, z: number) => number {
  const m = JSON.parse(fs.readFileSync(path.join(REG, 'height2.json'), 'utf8')) as { w: number; h: number; mpp: number; min: number; max: number; ox?: number; oz?: number };
  const buf = fs.readFileSync(path.join(REG, 'height2.u16')), u = new Uint16Array(buf.buffer, buf.byteOffset, buf.byteLength / 2);
  const W = m.w, H = m.h, MPP = m.mpp, ox = m.ox ?? 0, oz = m.oz ?? 0, k = (m.max - m.min) / 65535;
  const at = (i: number): number => m.min + u[i] * k;
  return (x: number, z: number): number => {
    const fx = Math.max(0, Math.min(W - 1.001, (x - ox) / MPP + W / 2)), fz = Math.max(0, Math.min(H - 1.001, (z - oz) / MPP + H / 2)), ix = Math.floor(fx), iz = Math.floor(fz), tx = fx - ix, tz = fz - iz;
    return (at(iz * W + ix) * (1 - tx) + at(iz * W + ix + 1) * tx) * (1 - tz) + (at((iz + 1) * W + ix) * (1 - tx) + at((iz + 1) * W + ix + 1) * tx) * tz;
  };
}
export const loadMap = (): UserMapData => JSON.parse(fs.readFileSync(path.join(REG, 'user_map.json'), 'utf8'));
export const loadSimData = () => featuresToSim(loadMap());

/** the generated roads the game hands planSim (region.ts boot): country roads with the town, port and utility streets, the coastal highway and freeway, the downtown streets, the shoreline */
export function loadGenRoads(): GeneratedRoads {
  const j = (f: string): any => { try { return JSON.parse(fs.readFileSync(path.join(REG, f), 'utf8')); } catch { return null; } };
  const country = j('country_roads.json') ?? { roads: [] };
  for (const f of ['farbank_streets.json', 'user_streets.json', 'utility_streets.json', 'port_streets.json']) { const r = j(f); if (r?.roads) country.roads.push(...r.roads); }
  const meta = j('region.json');
  if (meta?.coastal_highway?.xz) country.roads.push({ kind: 'paved', xz: meta.coastal_highway.xz, half: 6.4 });
  if (meta?.freeway?.xz) country.roads.push({ kind: 'paved', xz: meta.freeway.xz, half: 10 });
  return { country: [country], city: j('city_streets.json') ?? [], shoreline: j('shoreline_highway.json') };
}
