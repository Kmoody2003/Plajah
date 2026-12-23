// How much of the night sky the towns wash out. A lit city hides all but the brightest stars; the glow falls off over the country, where it is
// left as a dome of light on the horizon toward each city. Plain numbers, no three.js scene: region.ts asks once a frame.

export interface CityLight { x: number; z: number; power: number; near: number; far: number }
/** full strength inside `near`, gone by `far` (metres) */
export const CITY_LIGHTS: CityLight[] = [
  { x: 5700, z: 1200, power: 1, near: 2600, far: 7200 },        // Ironport
  { x: -4070, z: 6290, power: 1, near: 1500, far: 4500 },       // Lumina
  { x: -6216, z: 3072, power: 0.5, near: 700, far: 2800 },      // Port Halcyon
];
const ease = (k: number): number => { const t = Math.min(1, Math.max(0, k)); return t * t * (3 - 2 * t); };

/** 0 = true dark country, 1 = under a big city's lights */
export function cityLightAt(x: number, z: number): number {
  let dark = 1;
  for (const c of CITY_LIGHTS) dark *= 1 - c.power * (1 - ease((Math.hypot(x - c.x, z - c.z) - c.near) / (c.far - c.near)));
  return 1 - dark;
}

/** the light dome city `i` puts on the horizon: unit direction (x, z) and strength. Strongest near the city's edge; nothing once you are inside it */
export function cityGlowFrom(i: number, x: number, z: number, out: { x: number; y: number; z: number }): void {
  const c = CITY_LIGHTS[i], dx = c.x - x, dz = c.z - z, d = Math.hypot(dx, dz) || 1;
  out.x = dx / d; out.y = dz / d;
  out.z = c.power * ease((d - c.near * 0.5) / c.near) / (1 + (d / (c.far * 1.3)) ** 2);
}
