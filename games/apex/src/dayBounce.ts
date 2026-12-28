// What the bounced light (playkit/world/radiance/nightField.ts) asks Apex by day: how high the roofs stand between a street and the sun, and what colour
// the ground and the walls send back.
export interface Block { x: number; z: number; rotY: number; w: number; d: number; h: number; bx?: number; bz?: number }

const TILE = 64, STEP = 4, SIDE = TILE / STEP;
/** the tops of the buildings on a 4 m grid, made a 64 m tile at a time as they are asked for. World height; -1e9 where nothing stands */
export class RoofMap<T extends Block> {
  private tiles = new Map<number, Float32Array>(); private base = new WeakMap<T, number>();
  constructor(private readonly near: (x: number, z: number) => readonly T[], private readonly ground: (x: number, z: number) => number) {}
  /** buildings came or went */
  clear(): void { this.tiles.clear(); }
  at(x: number, z: number): number {
    const tx = Math.floor(x / TILE), tz = Math.floor(z / TILE), key = (tx + 32768) * 65536 + tz + 32768; let t = this.tiles.get(key);
    if (!t) { if (this.tiles.size > 600) this.tiles.clear(); this.tiles.set(key, t = this.make(tx, tz)); }
    return t[Math.floor((z - tz * TILE) / STEP) * SIDE + Math.floor((x - tx * TILE) / STEP)];
  }
  private make(tx: number, tz: number): Float32Array {
    const t = new Float32Array(SIDE * SIDE).fill(-1e9);
    for (let j = 0; j < SIDE; j++) for (let i = 0; i < SIDE; i++) { const b = blockAt(this.near, tx * TILE + (i + 0.5) * STEP, tz * TILE + (j + 0.5) * STEP); if (b) { let y = this.base.get(b); if (y === undefined) this.base.set(b, y = this.ground(b.bx ?? b.x, b.bz ?? b.z)); t[j * SIDE + i] = y + b.h; } }
    return t;
  }
}
/** the tallest building standing at a place */
export function blockAt<T extends Block>(near: (x: number, z: number) => readonly T[], x: number, z: number): T | null {
  let best: T | null = null;
  for (const it of near(x, z)) {
    const c = Math.cos(it.rotY), s = Math.sin(it.rotY), dx = x - (it.bx ?? it.x), dz = z - (it.bz ?? it.z);
    if (Math.abs(dx * c - dz * s) < it.w / 2 && Math.abs(dx * s + dz * c) < it.d / 2 && (!best || it.h > best.h)) best = it;
  }
  return best;
}

type RGB = readonly [number, number, number];
/** share of the light each wall sends back, by the name of its material (measured pigments, not the photos: those carry their own shade) */
const WALLS: readonly (readonly [RegExp, RGB])[] = [
  [/orange-brick/, [0.38, 0.17, 0.08]], [/weathered-brick/, [0.27, 0.14, 0.09]], [/brick/, [0.31, 0.11, 0.07]], [/terracotta/, [0.42, 0.2, 0.12]], [/limestone|sandstone/, [0.5, 0.42, 0.31]],
  [/marble/, [0.62, 0.6, 0.56]], [/stucco|plaster|render/, [0.6, 0.54, 0.45]], [/granite/, [0.3, 0.29, 0.28]], [/rubble|stone/, [0.33, 0.29, 0.23]], [/concrete/, [0.36, 0.34, 0.31]],
  [/copper/, [0.2, 0.33, 0.28]], [/bronze/, [0.2, 0.14, 0.08]], [/steel|corrugated|metal/, [0.34, 0.35, 0.36]], [/glass|curtain/, [0.12, 0.14, 0.16]],
];
const PLAIN: RGB = [0.4, 0.35, 0.28], WINDOWS = 0.72;                             // about a quarter of a front is glass, which sends little back to the street
export function wallPaint(name: string): RGB { const c = WALLS.find(([re]) => re.test(name))?.[1] ?? PLAIN; return [c[0] * WINDOWS, c[1] * WINDOWS, c[2] * WINDOWS]; }
export const GROUND_PAINT = { road: [0.065, 0.065, 0.068], paving: [0.3, 0.28, 0.25], grass: [0.075, 0.105, 0.035], water: [0.02, 0.03, 0.035] } as const;
