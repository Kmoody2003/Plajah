// Era Clash 3D's water, in Plajah Motorsport Apex: the lake, the river, the marsh pools and Millbrook Creek.
//
// · Waves: playkit/water's Gerstner field (Era Clash's sea maths), drawn on the lake and the river by water.ts (the mesh
//   becomes a camera-following grid displaced by them, WebGPU) and felt by everything below. The swell's strength is a
//   field: it builds with depth and with how open the water is (the Great Lake heaves; the river, the harbour and the
//   shallows lie nearly still) and with the wind. The CPU and the GPU use the same formula (`swellAmp`).
// · Cars: water deeper than a puddle drags at the car (more the deeper and the faster), the tyres throw spray and a bow
//   wave peels off a car ploughing through; past ~0.8 m the car lifts off the bed and floats on a Floater (Era Clash's
//   hull spring: heave, pitch, roll on the waves), drifts on the waves' orbit, paddles a little on the throttle, takes
//   on water nose-first and goes down; then it is put back at the start, as before.
// · On foot: the walker wades (slowed, as before) and now swims past chest depth, floating with the waves, head and
//   shoulders out (Era Clash's swimming); a splash going in, a wake swimming.
// · Splash and wake: playkit/water's Wake (foam patches riding the swell, spray cards), WebGPU only.
import * as THREE from 'three';
import { uniform, smoothstep, float, min, vec2 } from 'three/tsl';
import { WaveField, lakeChop } from '../../../playkit/water/waves';
import { Floater } from '../../../playkit/water/buoyancy';
import { Wake } from '../../../playkit/water/wake';
import type { ApexWaterSwell } from './tsl/worldTsl';
import { isRegionWebGpuActive } from './tsl/webgpuRuntime';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

/** the lake and river's drawn level (water.ts puts its mesh here) */
export const APEX_WATER_LEVEL = -0.3;
/** how far the openness probes reach (m): water wider than this around a point is open water */
const OPEN_R = 160;
/** the car's depth where it lifts off the bed, and how long it floats before it is under */
const CAR_FLOAT = 0.8, CAR_SINK_SEC = 9;

/** carved depth under the lake level from the terrain height (water.ts's carve texture: the same numbers) */
function carvedDepth(h: number): number { return h < APEX_WATER_LEVEL - 0.05 ? Math.min(12, APEX_WATER_LEVEL - h) : 0; }
const ss = (a: number, b: number, x: number): number => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** the swell's strength from the depth at a point and around it (CPU); `swellAmpNode` is the same on the GPU */
function swellAmp(depthAt: (x: number, z: number) => number, x: number, z: number): number {
  const d = depthAt(x, z);
  if (d <= 0.5) return 0;
  const open = Math.min(ss(0.5, 4, depthAt(x + OPEN_R, z)), ss(0.5, 4, depthAt(x - OPEN_R, z)), ss(0.5, 4, depthAt(x, z + OPEN_R)), ss(0.5, 4, depthAt(x, z - OPEN_R)));
  return ss(0.5, 6, d) * (0.22 + 0.78 * open);
}
function swellAmpNode(depthAt: (xz: N) => N, xz: N): N {
  const s4 = (d: N): N => smoothstep(float(0.5), float(4), d);
  const open = min(min(s4(depthAt(xz.add(vec2(OPEN_R, 0)))), s4(depthAt(xz.add(vec2(-OPEN_R, 0))))), min(s4(depthAt(xz.add(vec2(0, OPEN_R)))), s4(depthAt(xz.add(vec2(0, -OPEN_R))))));
  return smoothstep(float(0.5), float(6), depthAt(xz)).mul(open.mul(0.78).add(0.22));
}

export interface ApexWaterEnv {
  /** the terrain heightfield (the lake and river beds) */
  terrain: (x: number, z: number) => number;
  /** the ground anything stands or drives on (decks, bridges, the terrain mesh) */
  ground: (x: number, z: number) => number;
  /** Millbrook Creek's surface, or null */
  creek?: (x: number, z: number) => number | null;
  /** a marsh pool's surface, or null */
  marsh?: (x: number, z: number, ground: number) => number | null;
  /** draw the waves, the foam and the spray (default: the WebGPU renderer is running) */
  webgpu?: boolean;
  tier?: 'low' | 'medium' | 'high' | 'ultra';
}

/** what the water is doing to the player's car this frame */
export interface CarWater {
  /** water over the car's ground (m), 0 dry */
  depth: number;
  /** 0 on its wheels … 1 afloat (the pose eases between) */
  float: number;
  /** the floating pose: origin height and pitch/roll (radians) */
  y: number; pitch: number; roll: number;
  /** under: put it back at the start */
  sunk: boolean;
}

export class ApexWater {
  readonly field: WaveField;
  readonly wake: Wake | null;
  readonly swell: Omit<ApexWaterSwell, 'clip'>;
  private ampCache = new Map<number, number>();
  private car = { floater: new Floater(4.6, 1.9, 7.5, 3.4), floatT: 0, depth: 0, afloat: false, out: { depth: 0, float: 0, y: 0, pitch: 0, roll: 0, sunk: false } as CarWater };
  private foot = { wade: 0, swimming: false };
  private fv = new THREE.Vector3();
  private sp = new THREE.Vector3();
  private wind = 0.3;

  constructor(private env: ApexWaterEnv) {
    const webgpu = env.webgpu ?? isRegionWebGpuActive();
    // the waves run with the lake's prevailing wind (the water shader's wind drift, (0.8, 0.25))
    this.field = new WaveField(lakeChop(Math.atan2(0.8, 0.25)), { level: APEX_WATER_LEVEL, tier: env.tier ?? 'high', amp: (x, z) => this.ampAt(x, z) });
    this.field.enabled = webgpu;                                    // the WebGL plane is flat: so is the water felt there
    this.swell = { field: this.field, origin: uniform(new THREE.Vector3()), amp: swellAmpNode };
    if (webgpu) {
      this.wake = new Wake(this.field, 260, 220, { foam: 0.38, spray: 0.42 });
      // over the water (render order 2), not under it
      this.wake.group.traverse((o) => { o.renderOrder += 2; });
    } else this.wake = null;
  }

  /** the swell's strength at (x, z), cached on a 4 m grid (five height reads a sample) */
  private ampAt(x: number, z: number): number {
    const ix = Math.round(x / 4), iz = Math.round(z / 4), k = (ix + 40000) * 80000 + (iz + 40000);
    let a = this.ampCache.get(k);
    if (a === undefined) {
      if (this.ampCache.size > 60000) this.ampCache.clear();
      a = swellAmp((px, pz) => carvedDepth(this.env.terrain(px, pz)), ix * 4, iz * 4);
      this.ampCache.set(k, a);
    }
    return a;
  }

  /** the water's surface at (x, z) — the lake and river with their waves, a marsh pool, the creek — or null */
  surfaceAt(x: number, z: number, ground = this.env.ground(x, z)): number | null {
    const m = this.env.marsh?.(x, z, ground);
    if (m !== null && m !== undefined) return m;
    const c = this.env.creek?.(x, z);
    if (c !== null && c !== undefined) return c;
    return this.env.terrain(x, z) < APEX_WATER_LEVEL ? this.field.heightAt(x, z) : null;
  }

  /** each frame: the waves' clock, the swell with the wind (0…1) and storm (0…1), the foam and spray */
  update(dt: number, camera: THREE.Camera, wind: number, storm: number): void {
    this.wind = wind;
    this.field.swellTarget = 0.55 + 0.75 * wind + 0.55 * storm;
    this.field.update(dt);
    this.wake?.update(dt, camera as never);
  }

  /**
   * The player's car in the water (after the physics step): drags `vel` (m/s, x/z, changed in place), throws spray and a
   * bow wave, and floats it once it is deep enough. `y` is the car's physics height (on a bridge deck it is well above
   * the water, which then does nothing).
   */
  carStep(dt: number, c: { x: number; y: number; z: number; yaw: number; vel: { x: number; z: number }; throttle: number; brake: number; airborne: boolean }): CarWater {
    const C = this.car, o = C.out;
    const g = this.env.ground(c.x, c.z);
    const s = this.surfaceAt(c.x, c.z, g);
    const depth = s === null || c.y > g + 0.6 ? 0 : Math.max(0, s - g);
    const prev = C.depth; C.depth = depth;
    const spd = Math.hypot(c.vel.x, c.vel.z);
    const fx = Math.sin(c.yaw), fz = Math.cos(c.yaw);
    o.depth = depth; o.sunk = false;
    if (depth <= 0.02 && !C.afloat) { C.floatT = 0; o.float += (0 - o.float) * Math.min(1, dt * 6); return o; }
    // drag: the deeper and the faster, the harder the water holds the car (a ford at a crawl; a lake at speed is a wall)
    // (12-17) the drag is a hull's: ∝ wetted frontal area × v², and a car pushed sideways through water shows it its whole flank
    // (4.6 m against 1.9 m), so a slide into a ford is scrubbed off hard while the car keeps tracking straight ahead
    if (!c.airborne) {
      const rate = 6 * Math.min(depth, 1.1) * Math.min(spd, 40) / 10 + (depth > 0.35 ? 0.6 : 0);
      const vf = c.vel.x * fx + c.vel.z * fz, vlx = c.vel.x - fx * vf, vlz = c.vel.z - fz * vf;
      const kf = Math.exp(-rate * dt), kl = Math.exp(-rate * 2.4 * dt);
      c.vel.x = fx * vf * kf + vlx * kl; c.vel.z = fz * vf * kf + vlz * kl;
    }
    // afloat: lifts off the bed, rides the waves, drifts on their orbit, paddles a little on the throttle, fills and sinks
    const lift = ss(CAR_FLOAT - 0.25, CAR_FLOAT + 0.1, depth);
    C.afloat = lift > 0.5 || (C.afloat && depth > CAR_FLOAT - 0.3);
    if (C.afloat) {
      C.floatT += dt;
      const fl = this.field.flowAt(c.x, c.z, this.fv);
      const paddle = (c.throttle - c.brake * 0.5) * 0.9;
      const tx = fl.x * 0.6 + fx * paddle, tz = fl.z * 0.6 + fz * paddle, k = 1 - Math.exp(-dt * 1.4);
      c.vel.x += (tx - c.vel.x) * k; c.vel.z += (tz - c.vel.z) * k;
      // the engine bay fills first: it settles, nose down, and lists a little
      const fill = Math.min(1, C.floatT / CAR_SINK_SEC);
      C.floater.settle = fill * fill * 1.5;
      C.floater.list = Math.sin(C.floatT * 0.4) * 0.05 * fill;
      if (C.floatT > CAR_SINK_SEC) { o.sunk = true; C.floatT = 0; C.afloat = false; C.floater = new Floater(4.6, 1.9, 7.5, 3.4); }
      if (this.wake && Math.random() < dt * (0.6 + fill * 3)) this.wake.splash(this.sp.set(c.x + (Math.random() - 0.5) * 2, (s ?? g) + 0.05, c.z + (Math.random() - 0.5) * 3), 1, 0.5, 0.2, 0.2);   // air bubbling out
    } else C.floatT = Math.max(0, C.floatT - dt * 2);
    C.floater.update(dt, this.field, c.x, c.z, c.yaw, spd);
    const nose = Math.min(1, C.floatT / CAR_SINK_SEC) * 0.22;                   // the engine end goes first
    o.y = C.floater.y - 0.48; o.pitch = C.floater.pitch - nose; o.roll = C.floater.roll;
    o.float += ((C.afloat ? 1 : lift) - o.float) * Math.min(1, dt * 4);
    // what the water does to the eye: a sheet of spray going in at speed, spray off the tyres, a bow wave and a wake
    if (this.wake && s !== null) {
      if (prev < 0.12 && depth >= 0.12 && spd > 5) {
        this.wake.splash(this.sp.set(c.x + fx * 2.4, s, c.z + fz * 2.4), Math.min(26, 8 + spd * 0.6), Math.min(8, 2 + spd * 0.2), 1 + spd * 0.1, 0.55);
      }
      if (spd > 1.5 && !c.airborne) {
        const n = dt * spd * Math.min(depth, 0.8) * 3;
        for (const [ox, oz] of [[0.85, 1.45], [-0.85, 1.45], [0.85, -1.5], [-0.85, -1.5]]) {
          if (Math.random() > n) continue;
          const wx = c.x + fz * ox + fx * oz, wz = c.z - fx * ox + fz * oz;
          this.wake.splash(this.sp.set(wx, s + 0.05, wz), 2, Math.min(4, 0.6 + spd * 0.12), 0.6 + spd * 0.05, 0.35 + Math.min(0.4, depth * 0.5));
        }
        if (depth > 0.08) this.wake.trail('car', c.x, c.z, c.yaw, spd, 4.6, 1.9, dt);   // a wading car (from ~a tyre's sidewall deep) leaves a V
      }
    }
    return o;
  }

  /** the walker in the water (after its step): a splash going in, a wake swimming or wading */
  footStep(dt: number, w: { pos: THREE.Vector3; yaw: number; speed: number; wade: number; swimming: boolean }): void {
    const F = this.foot;
    if (!this.wake) { F.wade = w.wade; F.swimming = w.swimming; return; }
    const s = this.surfaceAt(w.pos.x, w.pos.z);
    if (s === null) { F.wade = 0; F.swimming = false; return; }
    const spd = Math.abs(w.speed);
    if ((w.swimming && !F.swimming) || (F.wade < 0.3 && w.wade >= 0.3 && spd > 2.5)) this.wake.splash(this.sp.set(w.pos.x, s, w.pos.z), w.swimming ? 8 : 4, w.swimming ? 1.8 : 1.2, 0.8, 0.3);
    if (w.swimming && spd > 0.3) {
      this.wake.trail('foot', w.pos.x, w.pos.z, w.yaw, spd, 1.2, 0.5, dt);
      if (w.swimming && Math.random() < dt * 2.2 * Math.min(1, spd)) this.wake.splash(this.sp.set(w.pos.x + Math.sin(w.yaw) * 0.6, s, w.pos.z + Math.cos(w.yaw) * 0.6), 3, 1.1, 0.5, 0.22);   // a stroke
    }
    F.wade = w.wade; F.swimming = w.swimming;
  }

  /** a car reset (back to the start, a new race): nothing left afloat */
  reset(): void { this.car.floatT = 0; this.car.afloat = false; this.car.depth = 0; this.car.out.float = 0; this.car.floater = new Floater(4.6, 1.9, 7.5, 3.4); }
  /** the current wind, 0…1 (for debugging) */
  get windNow(): number { return this.wind; }
}
