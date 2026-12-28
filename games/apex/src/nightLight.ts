// Apex after dark: which lamps, headlamps, tail lamps and buildings feed the night light (playkit/render/nightRadiance.ts).
import { NightRadianceLight } from '../../../playkit/render/nightRadiance';
import { NightField, NIGHT_CASTERS, type DaySun, type NightPlace, type NightSource } from '../../../playkit/world/radiance/nightField';
import type { Lamp } from './nightLamps';

/** on: decided at boot, before any material is built. Materials leave their own painted-on lamp and headlight terms out when it is. */
export const apexNight: { on: boolean; light: NightRadianceLight | null } = { on: false, light: null };

export function createNightLight(place: NightPlace): NightRadianceLight {
  apexNight.light = new NightRadianceLight(new NightField(place));
  (globalThis as { apexNightLight?: NightRadianceLight }).apexNightLight = apexNight.light;                 // capture tools: .enabled turns it off and on
  return apexNight.light;
}

export interface NightCar { x: number; y: number; z: number; yaw: number; brake: number }
/** a car's lamps are this far from its middle, just outside the ellipsoid that shades for it */
const NOSE = 2.55, TAIL = 2.6;

const heights = new WeakMap<Lamp, number>();

/** once a frame. amount: how dark it is, 0 by day; beams: the player's headlamps, 0..1; cars: the player first, then the nearest others */
export function stepNightLight(o: { amount: number; beams: number; x: number; z: number; lamps: { l: Lamp; k: number }[]; cars: NightCar[]; wet: number; windows: number; tunnel?: number; sun?: DaySun | null }): void {
  const light = apexNight.light; if (!light) return;
  const f = light.field;
  const S: NightSource[] = f.sources; S.length = 0; f.casters.length = 0;
  const under = o.tunnel ?? 0, sun = f.sun = o.sun && under < 0.5 && Math.max(o.sun.r, o.sun.g) > 0.02 ? o.sun : null;
  f.ground = 0.2 - 0.09 * o.wet;                                        // wet asphalt drinks the light it does not mirror
  if (!(o.amount > 0.01) && !(o.beams > 0.01)) {
    if (!sun) { light.sync(0); return; }
    f.windows = [0, 0, 0]; f.tall = 24; f.step(o.x, o.z); light.sync(1); return;                // by day: only what the sun lights
  }
  f.tall = sun ? 11 + 13 * Math.max(0, 1 - o.amount * 2) : 11;
  for (const { l, k: near } of o.lamps) {
    const k = near * (1 - under); if (k <= 0) continue;                  // rock between
    // a lamp's strength was given as the brightness of the road under it: from its height, its light at one metre
    let h = heights.get(l); if (h === undefined) heights.set(l, h = Math.max(3, Math.min(26, l.y - f.groundAt(l.x, l.z))));
    const i = Math.PI * h * h * k * Math.min(1, o.amount) * 0.6;
    S.push({ x: l.x, y: l.y - 0.12, z: l.z, r: l.r * i, g: l.g * i, b: l.b * i, range: Math.max(l.range * 1.5, h * 2.5), kind: 1, fixed: k >= 0.999 });
  }
  const dark = Math.min(1, Math.max(o.amount, o.beams));
  o.cars.forEach((c, n) => {
    const fx = Math.sin(c.yaw), fz = Math.cos(c.yaw), me = n === 0;
    if (n < NIGHT_CASTERS) f.casters.push({ x: c.x, y: c.y + 0.62, z: c.z, yaw: c.yaw, halfW: 1.0, halfH: 0.66, halfL: 2.35 });
    const beam = (me ? o.beams : dark) * 2300;
    if (beam > 20) for (const side of me ? [-0.66, 0.66] : [0]) {
      const p = me ? beam * 0.62 : beam * 0.5;
      S.push({ x: c.x + fx * NOSE + fz * side, y: c.y + 0.68, z: c.z + fz * NOSE - fx * side, r: p, g: p * 0.95, b: p * 0.86, range: me ? 150 : 85, kind: 2, dx: fx, dz: fz });
    }
    const t = dark * (2.2 + 11 * c.brake);
    if (t > 0.3 && n < 5) S.push({ x: c.x - fx * TAIL, y: c.y + 0.74, z: c.z - fz * TAIL, r: t, g: t * 0.045, b: t * 0.02, range: 13, kind: 0, dx: -fx, dz: -fz });
  });
  // a tunnel's own lamp rows, as the car under them sees them: an even light from the crown ahead and behind
  if (under > 0.02 && o.cars[0]) for (const a of [-7, 7]) { const c = o.cars[0], t = 34 * under; S.push({ x: c.x + Math.sin(c.yaw) * a, y: c.y + 5, z: c.z + Math.cos(c.yaw) * a, r: t, g: t * 0.97, b: t * 0.9, range: 24, kind: 1 }); }
  f.windows = [0.11 * o.windows, 0.082 * o.windows, 0.05 * o.windows];
  f.step(o.x, o.z);
  light.sync(1);
}
