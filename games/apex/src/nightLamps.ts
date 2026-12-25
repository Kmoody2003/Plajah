// The lamps that light the ground: street lamps, the raceways' light towers, rally floodlights. The world has thousands; a frame's shaders get the
// few nearest the car (apexMaterialsTsl.ts trackLampsTsl), so the cost does not grow with the map. A lamp fades in as it comes into the set and out as
// it leaves, so no pool of light switches on in view.
export interface Lamp { x: number; y: number; z: number; r: number; g: number; b: number; range: number }
export const LAMP_SLOTS = 14;
const CELL = 96;

export class LampField {
  private cells = new Map<string, Lamp[]>();
  private sets = new Map<string, Lamp[]>();
  private best: { l: Lamp; d: number }[] = [];
  count = 0;

  /** the lamps of one builder (a rebuilt city replaces its own) */
  set(id: string, lamps: Lamp[]): void {
    this.sets.set(id, lamps); this.cells.clear(); this.count = 0;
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
