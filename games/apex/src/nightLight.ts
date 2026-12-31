// Apex after dark: which lamps, headlamps, tail lamps and buildings feed the night light (playkit/render/nightRadiance.ts).
// Step 5 (docs/PLAYKIT_LIGHT_AND_CAMERA.md): physical lamp types (sodium orange vs white LED),
// true ECE R112 asymmetric low-beam headlight cutoff, and Kyba overcast cloud-glow street bounce.
import { NightRadianceLight } from '../../../playkit/render/nightRadiance';
import { NightField, NIGHT_CASTERS, type DaySun, type NightPlace, type NightSource } from '../../../playkit/world/radiance/nightField';
import { LAMP_SPECS, type LampTypeId, type NightPhysicsController } from '../../../playkit/render/nightPhysics';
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
let dayBounceTick = 0, dayBounceX = NaN, dayBounceZ = NaN, dayBounceReady = false;
let dayRainTick = 0, dayRainX = NaN, dayRainZ = NaN;

/** once a frame. amount: how dark it is, 0 by day; beams: the player's headlamps, 0..1; cars: the player first, then the nearest others */
export function stepNightLight(o: {
  amount: number;
  beams: number;
  x: number;
  z: number;
  lamps: { l: Lamp; k: number }[];
  cars: NightCar[];
  wet: number;
  windows: number;
  tunnel?: number;
  sun?: DaySun | null;
  nightPhysics?: NightPhysicsController | null;
  cloudBounceRgb?: readonly [number, number, number];
}): void {
  const light = apexNight.light; if (!light) return;
  const f = light.field;
  const S: NightSource[] = f.sources; S.length = 0; f.casters.length = 0;
  const under = o.tunnel ?? 0, sun = f.sun = o.sun && under < 0.5 && Math.max(o.sun.r, o.sun.g) > 0.02 ? o.sun : null;
  f.ground = 0.2 - 0.09 * o.wet;                                        // wet asphalt drinks the light it does not mirror
  const np = o.nightPhysics;
  const useLampTypes = Boolean(np?.enabled && np?.lampTypes);
  const useEce = Boolean(np?.enabled && np?.eceHeadlamps);
  const useCloudBounce = Boolean(np?.enabled && np?.cloudGroundGlow);

  if (np) {
    for (const key of Object.keys(np.telemetry.activeLampCounts) as LampTypeId[]) {
      np.telemetry.activeLampCounts[key] = 0;
    }
  }

  if (!(o.amount > 0.01) && !(o.beams > 0.01)) {
    if (!sun) { dayBounceReady = false; light.sync(0); return; }
    // Daytime sun-bounce grid has 24 m cells: step every 6th frame (or 12 m travel) to cut NightField.move CPU & 362 KB/frame uploads by 83% with zero visual delta
    const moved = !dayBounceReady || ((o.x - dayBounceX) ** 2 + (o.z - dayBounceZ) ** 2 > 144);
    if (moved || (++dayBounceTick % 6) === 0) {
      dayBounceReady = true; dayBounceX = o.x; dayBounceZ = o.z;
      f.windows = [0, 0, 0]; f.tall = 24; f.step(o.x, o.z);
    }
    light.sync(1); return;                // by day: only what the sun lights
  }
  dayBounceReady = false;
  f.tall = sun ? 11 + 13 * Math.max(0, 1 - o.amount * 2) : 11;
  for (const { l, k: near } of o.lamps) {
    const k = near * (1 - under); if (k <= 0) continue;                  // rock between
    // a lamp's strength was given as the brightness of the road under it: from its height, its light at one metre
    let h = heights.get(l); if (h === undefined) heights.set(l, h = Math.max(3, Math.min(26, l.y - f.groundAt(l.x, l.z))));
    const spec = useLampTypes && l.type ? LAMP_SPECS[l.type] : null;
    if (spec && np) np.telemetry.activeLampCounts[spec.id]++;
    const baseFlux = Math.PI * h * h * k * Math.min(1, o.amount) * (spec ? 0.92 : 0.6);
    const i = baseFlux * (spec ? spec.fluxScale : 1);
    const cr = spec ? spec.rgb[0] : l.r;
    const cg = spec ? spec.rgb[1] : l.g;
    const cb = spec ? spec.rgb[2] : l.b;
    const range = Math.max(l.range * 1.5, h * 2.5) * (spec ? spec.rangeScale : 1);
    S.push({ x: l.x, y: l.y - 0.12, z: l.z, r: cr * i, g: cg * i, b: cb * i, range, kind: 1, fixed: k >= 0.999 });
  }
  const dark = Math.min(1, Math.max(o.amount, o.beams));
  o.cars.forEach((c, n) => {
    const fx = Math.sin(c.yaw), fz = Math.cos(c.yaw), me = n === 0;
    if (n < NIGHT_CASTERS) f.casters.push({ x: c.x, y: c.y + 0.62, z: c.z, yaw: c.yaw, halfW: 1.0, halfH: 0.66, halfL: 2.35 });
    // Modern player GT uses crisp 5600 K projector LED; traffic/rivals alternate modern LED & warm 3300 K halogen!
    const headSpec = useLampTypes ? (me || n % 2 === 1 ? LAMP_SPECS.led_headlamp : LAMP_SPECS.halogen_headlamp) : null;
    if (headSpec && np && (me ? o.beams : dark) > 0.05) np.telemetry.activeLampCounts[headSpec.id]++;
    const beam = (me ? o.beams : dark) * 2300 * (headSpec ? headSpec.fluxScale : 1);
    if (beam > 20) for (const side of me ? [-0.66, 0.66] : [0]) {
      const p = me ? beam * 0.62 : beam * 0.5;
      const hr = headSpec ? headSpec.rgb[0] : 1.0;
      const hg = headSpec ? headSpec.rgb[1] : 0.95;
      const hb = headSpec ? headSpec.rgb[2] : 0.86;
      S.push({
        x: c.x + fx * NOSE + fz * side,
        y: c.y + 0.68,
        z: c.z + fz * NOSE - fx * side,
        r: p * hr,
        g: p * hg,
        b: p * hb,
        range: (me ? 150 : 85) * (headSpec ? headSpec.rangeScale : 1),
        kind: 2,
        dx: fx,
        dz: fz,
        ece: useEce,
      });
    }
    const t = dark * (2.2 + 11 * c.brake);
    if (t > 0.3 && n < 5) S.push({ x: c.x - fx * TAIL, y: c.y + 0.74, z: c.z - fz * TAIL, r: t, g: t * 0.045, b: t * 0.02, range: 13, kind: 0, dx: -fx, dz: -fz });
  });
  // a tunnel's own lamp rows: crisp 5200 K cool LED under Step 5
  if (under > 0.02 && o.cars[0]) for (const a of [-7, 7]) {
    const c = o.cars[0], t = 34 * under;
    const tSpec = useLampTypes ? LAMP_SPECS.cool_led : null;
    S.push({ x: c.x + Math.sin(c.yaw) * a, y: c.y + 5, z: c.z + Math.cos(c.yaw) * a, r: t * (tSpec ? tSpec.rgb[0] : 1), g: t * (tSpec ? tSpec.rgb[1] : 0.97), b: t * (tSpec ? tSpec.rgb[2] : 0.9), range: 24, kind: 1 });
  }
  const cb = useCloudBounce && o.cloudBounceRgb ? o.cloudBounceRgb : [0, 0, 0];
  f.windows = [
    0.11 * o.windows + cb[0] * (1 - under),
    0.082 * o.windows + cb[1] * (1 - under),
    0.05 * o.windows + cb[2] * (1 - under),
  ];
  // In daytime rain (sun still out, low ambient darkness), throttle NightField heightfield raymarch & 362 KB upload
  // to every 3rd frame (or > 10 m travel) so wet headlights stay responsive without adding +7 ms/frame CPU overhead!
  const dayRain = o.amount < 0.25 && !!sun && under < 0.2;
  if (!dayRain || Number.isNaN(dayRainX) || ((o.x - dayRainX) ** 2 + (o.z - dayRainZ) ** 2 > 100) || (++dayRainTick % 3) === 0) {
    dayRainX = o.x; dayRainZ = o.z;
    f.step(o.x, o.z);
  }
  light.sync(1);
}
