// The population sim (the hidden life layer, docs/apex-elohim/life-sim-design.md §3). Pure TypeScript, no three.js and no DOM: the same module runs
// in the game, in Node (tools/life_census.ts) and on the server.
//
// Input is the region's data files as they sit in public/games/apex/region: city.json, city_streets.json, zones.json, civic_riverfront.json,
// shoreline_highway.json. Same files + same seed = the same city, the same people and the same day for everyone.

import { LifeSim } from './lifeSim';
import { lifeExtras } from './places';
import type { BuildingIn, Register, StreetIn } from './register';
import { LANES as LANE_NAMES } from './names';
import { regionJson } from '../regionJson';
import { lifeBuildings } from '../sim/halcyon';

export { LifeSim } from './lifeSim';
export type { Whereabouts } from './lifeSim';
export { dayIndex, dow, DOW_NAME } from './schedule';
export type { Register, Person, Place, Household } from './register';

export const LIFE_FILES = ['city.json', 'city_streets.json', 'zones.json', 'civic_riverfront.json', 'shoreline_highway.json', 'user_streets.json'] as const;
export interface LifeFiles {
  city: { items: BuildingIn[] }; streets: StreetIn[];
  zones?: { zones: { kind: string; name: string; center: [number, number] }[] } | null;
  riverfront?: { shore: number[][] } | null; shoreline?: { xz: number[][] } | null;
  /** the unnamed roads drawn in the editor (the outskirts): they get generated names */
  userStreets?: { roads: { xz: number[][] }[] } | null;
}

export function lifeFromFiles(f: LifeFiles, seed = 'apex-1'): LifeSim {
  const SUF = ['St', 'Ave', 'Dr', 'Ln', 'Ct', 'Way'];
  const lanes = (f.userStreets?.roads ?? []).map((r, i) => ({ n: `${LANE_NAMES[(i * 7 + 3) % LANE_NAMES.length]} ${SUF[i % SUF.length]}`, p: r.xz }));
  const buildings = [...f.city.items, ...lifeBuildings()], streets = [...f.streets, ...lanes];
  const extras = lifeExtras({
    buildings, streets,
    waterfront: (f.zones?.zones ?? []).filter((z) => z.kind === 'waterfront').map((z) => ({ name: z.name, center: z.center })),
    riverShore: f.riverfront?.shore ?? [], lakeShore: f.shoreline?.xz ?? [],
  });
  return new LifeSim({ buildings, streets, extras, seed });
}

/** fetch the files from the region folder and build (the game's path): the register is built in a worker when one can be started */
export async function loadLife(base: string, seed?: string): Promise<LifeSim> {
  const get = (n: string): Promise<unknown> => regionJson(base + n);   // shared with region.ts: city.json downloads once
  const [city, streets, zones, riverfront, shoreline, userStreets] = await Promise.all(LIFE_FILES.map(get));
  const files: LifeFiles = { city: (city as LifeFiles['city']) ?? { items: [] }, streets: (streets as StreetIn[]) ?? [], zones: zones as LifeFiles['zones'], riverfront: riverfront as LifeFiles['riverfront'], shoreline: shoreline as LifeFiles['shoreline'], userStreets: userStreets as LifeFiles['userStreets'] };
  if (typeof Worker !== 'undefined') {
    try {
      const reg = await new Promise<Register>((res, rej) => {
        const w = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
        w.onmessage = (e: MessageEvent<{ ok: boolean; reg?: Register; error?: string }>) => { w.terminate(); if (e.data.ok && e.data.reg) res(e.data.reg); else rej(new Error(e.data.error)); };
        w.onerror = (e) => { w.terminate(); rej(e); };
        w.postMessage({ files, seed });
      });
      return new LifeSim(reg);
    } catch (e) { console.warn('life worker failed, building on the main thread', e); }
  }
  return lifeFromFiles(files, seed);
}
