import { type P2, cumLen, sampleAt } from './geom';
import { GA_SPOTS, HELIPADS, RUNWAYS, TAXI, type GaSpot } from './halcyon';

/**
 * General aviation at Halcyon: the light aircraft tied down on the GA ramp and the Heron helicopters on their pads. A few of them fly at a time:
 * the planes taxi out, hold short of 09L/27R until the tower clears the crossing, take off on the crosswind 06/24, fly a left-hand circuit at
 * 300 m and land back on it, then taxi home; the helicopters lift off, hop round the field (or to the landside pad) and set down again.
 * Deterministic and three.js-free; `requestCrossing` asks the airliner sim for 09L/27R.
 */
export type GaState = 'parked' | 'taxi_out' | 'hold_cross' | 'cross' | 'lineup' | 'takeoff' | 'circuit' | 'final' | 'rollout' | 'taxi_in' | 'heli_up' | 'heli_cruise' | 'heli_down';
export interface GaCraft {
  spot: GaSpot; state: GaState;
  x: number; z: number; alt: number; yaw: number; pitch: number; roll: number; v: number;
  /** throttle / rotor 0..1, for the props and rotors */
  power: number;
  timer: number;
  path: P2[]; cum: number[]; ps: number;
}

const R3 = RUNWAYS[2];
const R3L = Math.hypot(R3.b[0] - R3.a[0], R3.b[1] - R3.a[1]), R3U: P2 = [(R3.b[0] - R3.a[0]) / R3L, (R3.b[1] - R3.a[1]) / R3L];
const at = (u: number, v = 0): P2 => [R3.a[0] + R3U[0] * u - R3U[1] * v, R3.a[1] + R3U[1] * u + R3U[0] * v];
const CIRCUIT_ALT = 300;
/** the crossing point: where the GA taxiway meets 09L/27R (hold short south of it) */
const HOLD_I = 1;

export class GaTraffic {
  craft: GaCraft[];
  private seed: number;
  private t = 0;
  /** how many may be flying at once */
  maxFlying = 2;
  constructor(seed = 5, private requestCrossing: (dur: number) => boolean = () => true) {
    this.seed = seed;
    this.craft = GA_SPOTS.map((s, i) => ({ spot: s, state: 'parked' as GaState, x: s.x, z: s.z, alt: 0, yaw: s.yaw, pitch: 0, roll: 0, v: 0, power: 0, timer: 20 + i * 47, path: [], cum: [], ps: 0 }));
  }
  private rnd(): number { this.seed = (this.seed * 16807) % 2147483647; return (this.seed - 1) / 2147483646; }
  private setPath(c: GaCraft, pts: P2[]): void { c.path = pts; c.cum = cumLen(pts); c.ps = 0; }
  private follow(c: GaCraft, speed: number, dt: number): boolean {
    const total = c.cum[c.cum.length - 1] ?? 0;
    c.ps = Math.min(total, c.ps + speed * dt); c.v = speed;
    const s = sampleAt(c.path, c.cum, c.ps); c.x = s.x; c.z = s.z; if (Math.abs(s.dx) + Math.abs(s.dz) > 0) c.yaw = Math.atan2(s.dx, s.dz);
    return c.ps >= total - 0.3;
  }
  /** the left-hand circuit over the crosswind: upwind, crosswind, downwind, base (all at circuit height), ending on a 1.3 km final */
  private circuit(): P2[] {
    const side = -620;
    return [at(R3L + 300), at(R3L + 900), at(R3L + 900, side), at(-900, side), at(-1300, side), at(-1300, 0)];
  }
  /** aircraft out of their spots; `helis` false counts only the fixed-wing (the helicopters keep off the runways, so they have their own limit of one) */
  flying(helis = true): number { return this.craft.filter((c) => c.state !== 'parked' && (helis || c.spot.kind !== 'heron')).length; }

  step(dt: number): void {
    this.t += dt;
    for (const c of this.craft) {
      const heli = c.spot.kind === 'heron';
      switch (c.state) {
        case 'parked':
          c.power = Math.max(0, c.power - dt * 0.3);
          c.timer -= dt;
          if (c.timer <= 0) {
            const busy = heli ? this.craft.some((q) => q !== c && q.spot.kind === 'heron' && q.state !== 'parked') : this.flying(false) >= this.maxFlying;
            if (busy) { c.timer = 30 + this.rnd() * 60; break; }
            if (heli) { c.state = 'heli_up'; c.timer = 0; }
            else { c.state = 'taxi_out'; this.setPath(c, [[c.spot.x, c.spot.z], [c.spot.x, 3990], [TAXI.ga[0][0], 3990], TAXI.ga[0], [TAXI.ga[HOLD_I][0], TAXI.ga[HOLD_I][1] + 18]]); }
          }
          break;
        case 'taxi_out':
          c.power = 0.3;
          if (this.follow(c, 7, dt)) { c.state = 'hold_cross'; c.v = 0; }
          break;
        case 'hold_cross':
          if (this.requestCrossing(40)) { c.state = 'cross'; this.setPath(c, [[c.x, c.z], ...TAXI.ga.slice(HOLD_I), at(30)]); }
          break;
        case 'cross':
          if (this.follow(c, 8, dt)) { c.state = 'lineup'; c.timer = 4; }
          break;
        case 'lineup':
          c.yaw = Math.atan2(R3U[0], R3U[1]); c.timer -= dt; c.power = 0.5;
          if (c.timer <= 0) { c.state = 'takeoff'; c.v = 0; c.ps = 30; }
          break;
        case 'takeoff': {
          c.power = 1; c.v += 3.2 * dt; c.ps += c.v * dt;
          const p = at(c.ps); c.x = p[0]; c.z = p[1];
          if (c.v > 30) { c.alt += (c.v * 0.12) * dt; c.pitch = 0.12; }
          if (c.ps > R3L + 250) { c.state = 'circuit'; this.setPath(c, [[c.x, c.z], ...this.circuit()]); }
          break;
        }
        case 'circuit': {
          c.power = 0.75;
          const done = this.follow(c, 48, dt);
          c.alt = Math.min(CIRCUIT_ALT, c.alt + 6 * dt); c.pitch = c.alt < CIRCUIT_ALT ? 0.1 : 0;
          if (done) { c.state = 'final'; c.ps = -1300; }
          break;
        }
        case 'final': {
          c.power = 0.35; c.v = Math.max(34, c.v - 0.6 * dt); c.ps += c.v * dt;
          const p = at(c.ps); c.x = p[0]; c.z = p[1]; c.yaw = Math.atan2(R3U[0], R3U[1]);
          const tgo = Math.max(0.5, (60 - c.ps) / c.v); c.alt = Math.max(0, c.alt - (c.alt / tgo) * dt); c.pitch = c.alt > 3 ? -0.04 : 0.06;   // a steady descent to the threshold
          if (c.ps >= 60) { c.alt = 0; c.state = 'rollout'; }
          break;
        }
        case 'rollout': {
          c.power = 0.15; c.v = Math.max(8, c.v - 4 * dt); c.ps += c.v * dt;
          const p = at(c.ps); c.x = p[0]; c.z = p[1]; c.pitch = 0;
          if (c.ps >= R3L * 0.6) {
            c.state = 'taxi_in';
            this.setPath(c, [[c.x, c.z], at(R3L * 0.6, 40), at(30, 40), ...[...TAXI.ga].reverse().slice(0, -1), [TAXI.ga[0][0], 3990], [c.spot.x, 3990], [c.spot.x, c.spot.z]]);
          }
          break;
        }
        case 'taxi_in':
          c.power = 0.3;
          if (this.follow(c, 7, dt)) { c.state = 'parked'; c.x = c.spot.x; c.z = c.spot.z; c.yaw = c.spot.yaw; c.v = 0; c.timer = 140 + this.rnd() * 200; }
          break;
        // ---- the helicopters: spool up, lift, cruise a loop, set down on a pad ----
        case 'heli_up':
          c.power = Math.min(1, c.power + dt * 0.25);
          if (c.power >= 1) {
            c.alt = Math.min(150, c.alt + 5 * dt);
            if (c.alt >= 150) {
              c.state = 'heli_cruise';
              const pad = HELIPADS[Math.floor(this.rnd() * HELIPADS.length)];
              this.setPath(c, [[c.x, c.z], [-3000, 3300], [-4700, 3600], [-5300, 4300], [-3600, 4500], [pad.x, pad.z]]);
              (c as GaCraft & { pad?: P2 }).pad = [pad.x, pad.z];
            }
          }
          break;
        case 'heli_cruise': {
          const done = this.follow(c, 42, dt);
          c.pitch = 0.08; c.roll = 0;
          if (done) { c.state = 'heli_down'; c.pitch = 0; }
          break;
        }
        case 'heli_down':
          c.alt = Math.max(0, c.alt - 3.5 * dt);
          if (c.alt <= 0) { c.state = 'parked'; c.v = 0; c.timer = 120 + this.rnd() * 160; const pad = (c as GaCraft & { pad?: P2 }).pad; if (pad) { c.spot = { ...c.spot, x: pad[0], z: pad[1] }; } }
          break;
      }
      // bank into the turns in the air
      if (c.alt > 20 && c.state !== 'heli_up' && c.state !== 'heli_down') {
        const tgt = c.path.length > 1 ? sampleAt(c.path, c.cum, Math.min(c.ps + 120, c.cum[c.cum.length - 1])) : null;
        if (tgt) { let d = Math.atan2(tgt.x - c.x, tgt.z - c.z) - c.yaw; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; c.roll += (Math.max(-0.5, Math.min(0.5, -d)) - c.roll) * Math.min(1, dt * 2); }
      } else c.roll *= Math.max(0, 1 - dt * 3);
    }
  }
}
