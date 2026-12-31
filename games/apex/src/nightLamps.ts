// The lamps that light the ground: street lamps, the raceways' light towers, rally floodlights. The world has thousands; a frame's shaders get the
// few nearest the car (apexMaterialsTsl.ts trackLampsTsl), so the cost does not grow with the map. A lamp fades in as it comes into the set and out as
// it leaves, so no pool of light switches on in view.
import type { LampTypeId } from '../../../playkit/render/nightPhysics';

export interface Lamp {
  x: number;
  y: number;
  z: number;
  r: number;
  g: number;
  b: number;
  range: number;
  /** Step 5: physical lamp spectral category (HPS sodium orange vs warm/neutral/cool LED vs metal halide). */
  type?: LampTypeId;
}

export const LAMP_SLOTS = 14;
const CELL = 96;

/**
 * Deterministic spatial zoning of lamp fixture types across Ironport & Lumina:
 *   - Bridges, expressway approaches, and raceways: crisp 5200 K Cool LED
 *   - Riverfront & park promenades: 2400 K Warm Heritage globes
 *   - Industrial / harbor / rail yards: 2050 K High-Pressure Sodium orange + 5800 K Metal Halide yard floods
 *   - Downtown Ironport avenues: realistic mix of retrofitted 4200 K Neutral LED, 3000 K Warm LED, and legacy 2050 K Sodium side streets
 *   - Outer residential / rural avenues: iconic 2050 K High-Pressure Sodium orange with 3000 K Warm LED intersections
 */
export function classifyIronportLampType(x: number, z: number, setId: string): LampTypeId {
  if (setId === 'lumina-approach' || setId === 'cliff' || setId === 'rally') return 'cool_led';
  if (setId === 'riverfront' || setId === 'riverwalk') return 'tungsten_heritage';

  // Deterministic block hash so entire street blocks share one coherent fixture retrofit era!
  const bx = Math.floor(x / 110);
  const bz = Math.floor(z / 110);
  const h = Math.abs((bx * 73856093) ^ (bz * 19349663)) % 100;

  // Industrial docks & harbor yards (south/west Ironport)
  if (z > 1600 || (x > 4200 && x < 5300 && z > 1100)) {
    return h < 28 ? 'metal_halide' : 'hps_sodium';
  }
  // Downtown Ironport core (round 6280, 920): modern white/neutral LED boulevards bordering warm amber sodium side streets
  const dCore = Math.hypot(x - 6280, z - 920);
  if (dCore < 780) {
    if (h < 38) return 'neutral_led';
    if (h < 68) return 'warm_led';
    return 'hps_sodium';
  }
  // Lumina Port & modern waterfront
  if (x < -2500) {
    return h < 55 ? 'cool_led' : 'warm_led';
  }
  // Older civic & residential avenues: primarily iconic orange HPS sodium with warm LED intersections
  return h < 66 ? 'hps_sodium' : 'warm_led';
}

export class LampField {
  private cells = new Map<string, Lamp[]>();
  private sets = new Map<string, Lamp[]>();
  private best: { l: Lamp; d: number }[] = [];
  count = 0;

  /** the lamps of one builder (a rebuilt city replaces its own) */
  set(id: string, lamps: Lamp[]): void {
    const typed = lamps.map((l) => (l.type ? l : { ...l, type: classifyIronportLampType(l.x, l.z, id) }));
    this.sets.set(id, typed); this.cells.clear(); this.count = 0;
    for (const set of this.sets.values()) for (const l of set) {
      const k = `${Math.floor(l.x / CELL)},${Math.floor(l.z / CELL)}`, c = this.cells.get(k);
      if (c) c.push(l); else this.cells.set(k, [l]);
      this.count++;
    }
  }

  /** the lamps nearest x,z, nearest first, each with its fade 0..1 */
  near(x: number, z: number, slots = LAMP_SLOTS): { l: Lamp; k: number }[] {
    const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL), best = this.best; best.length = 0;
    for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) {
      const c = this.cells.get(`${cx + i},${cz + j}`); if (!c) continue;
      for (const l of c) best.push({ l, d: Math.hypot(l.x - x, l.z - z) });
    }
    best.sort((a, b) => a.d - b.d);
    // the first lamp left out sets where the light has faded to nothing (never past the cells searched)
    const edge = Math.min(best[slots]?.d ?? Infinity, CELL * 2);
    return best.slice(0, slots).map(({ l, d }) => ({ l, k: Math.max(0, Math.min(1, (edge - d) / (edge * 0.25))) })).filter((q) => q.k > 0);
  }
}
