// Town traffic for free roam: cars that live on the real street network around the player. They keep right, slow for bends, for the car ahead and at every
// junction, turn off or carry on where streets meet, and turn round only at a true dead end. A car left far behind joins the streets again out of sight ahead.
// The cars are ordinary TrafficVehicles (src/openWorldEvents.ts): region.ts draws them, collides with them and hears them the same way.
import * as THREE from 'three/webgpu';
import type { TrafficVehicle } from './openWorldEvents';

export interface TrafficStreet { xz: number[][]; /** half the carriageway, m */ half: number; /** the usual speed, m/s */ speed: number;
  /** traffic only runs from its first point to its last; joined half way along another street, it is left by a right turn (a slip road beside a median) */ oneway?: boolean;
  /** the surface height at each point, for a street off the ground (a bridge deck) */ y?: number[] }
interface Lane { street: number; dir: 1 | -1 }
interface Car { v: TrafficVehicle; lane: Lane; s: number; next: { lane: Lane; s: number } | null; cap: number; still: number }

const PAINT = ['#d8dde6', '#2c3440', '#7e8896', '#1f4e79', '#8c2d2d', '#3e5c4a', '#c99738', '#191c22', '#5a6675', '#b6462b'];
const CELL = 60, FAR = 560, NEAR = 230;

export class StreetTraffic {
  readonly vehicles: TrafficVehicle[] = [];
  private readonly cars: Car[] = [];
  private readonly cum: Float64Array[] = [];
  /** street points by 60 m cell: [street, point] pairs */
  private readonly cells = new Map<number, number[]>();
  private readonly junctions: { s: number; street: number; at: number }[][] = [];      // per street, sorted by s: which street crosses or starts there, and where along it
  private readonly p = { x: 0, z: 0, tx: 0, tz: 1 };
  private readonly q = { x: 0, z: 0, tx: 0, tz: 1 };

  constructor(private readonly streets: TrafficStreet[], private readonly ground: (x: number, z: number) => number, count: number, private readonly rnd: () => number = Math.random) {
    this.streets = streets.filter((r) => r.xz.length > 1);
    this.streets.forEach((r, k) => {
      const c = new Float64Array(r.xz.length);
      for (let i = 1; i < r.xz.length; i++) c[i] = c[i - 1] + Math.hypot(r.xz[i][0] - r.xz[i - 1][0], r.xz[i][1] - r.xz[i - 1][1]);
      this.cum.push(c);
      r.xz.forEach((p, i) => { const key = this.key(p[0], p[1]); let l = this.cells.get(key); if (!l) this.cells.set(key, l = []); l.push(k, i); });
    });
    // junctions: a street's end lying on another street, seen from both
    this.streets.forEach(() => this.junctions.push([]));
    this.streets.forEach((r, k) => {
      for (const e of [0, r.xz.length - 1]) {
        const [x, z] = r.xz[e], hit = this.nearest(x, z, k, r.half + 12); if (!hit) continue;
        this.junctions[k].push({ s: this.cum[k][e], street: hit.street, at: hit.s }); this.junctions[hit.street].push({ s: hit.s, street: k, at: this.cum[k][e] });
      }
    });
    for (const l of this.junctions) l.sort((a, b) => a.s - b.s);
    for (let i = 0; i < count; i++) {
      const v: TrafficVehicle = { id: `street_${i}`, pos: new THREE.Vector3(0, -500, 0), vel: new THREE.Vector3(), yaw: 0, speedMps: 0, brakeLights: false, paintHex: PAINT[(i * 3) % PAINT.length], roadIndex: -1, t: 0, direction: 1, laneOffset: 0, baseSpeedMps: 0 };
      this.vehicles.push(v); this.cars.push({ v, lane: { street: -1, dir: 1 }, s: 0, next: null, cap: 0.86 + (i % 5) * 0.05, still: 0 });
    }
  }
  private key(x: number, z: number): number { return Math.floor(x / CELL) * 100003 + Math.floor(z / CELL); }
  private nearest(x: number, z: number, not: number, reach: number): { street: number; s: number } | null {
    let best: { street: number; s: number } | null = null, bd = reach;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const l = this.cells.get(this.key(x + i * CELL, z + j * CELL)); if (!l) continue;
      for (let k = 0; k < l.length; k += 2) {
        if (l[k] === not) continue;
        const P = this.streets[l[k]].xz, c = this.cum[l[k]];
        for (const a of [l[k + 1] - 1, l[k + 1]]) {
          if (a < 0 || a + 1 >= P.length) continue;
          const ex = P[a + 1][0] - P[a][0], ez = P[a + 1][1] - P[a][1], t = Math.max(0, Math.min(1, ((x - P[a][0]) * ex + (z - P[a][1]) * ez) / (ex * ex + ez * ez || 1)));
          const d = Math.hypot(P[a][0] + ex * t - x, P[a][1] + ez * t - z); if (d < bd) { bd = d; best = { street: l[k], s: c[a] + (c[a + 1] - c[a]) * t }; }
        }
      }
    }
    return best;
  }
  /** the driving lane's point and heading at `s` metres along a street */
  private at(lane: Lane, s: number, o: { x: number; z: number; tx: number; tz: number }): void {
    const r = this.streets[lane.street], c = this.cum[lane.street], n = c.length;
    let lo = 0, hi = n - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (c[m] <= s) lo = m; else hi = m; }
    const a = r.xz[lo], b = r.xz[hi], L = c[hi] - c[lo] || 1, t = Math.max(0, Math.min(1, (s - c[lo]) / L)), tx = (b[0] - a[0]) / L * lane.dir, tz = (b[1] - a[1]) / L * lane.dir;
    // keep right: with +y up and the car's nose along (tx, tz), its right-hand side is (-tz, tx)
    const off = Math.min(3.4, r.half * 0.48); o.x = a[0] + (b[0] - a[0]) * t - tz * off; o.z = a[1] + (b[1] - a[1]) * t + tx * off; o.tx = tx; o.tz = tz;
  }
  /** may a car going `dir` along `from` at `s` turn on to `to` there? (a one-way street only from its start, and beside a median only to the right) */
  private mayTurn(from: number, dir: 1 | -1, s: number, to: number, at: number): boolean {
    const o = this.streets[to]; if (!o.oneway) return true; if (at > 14) return false;
    const c = this.cum[from], L = c[c.length - 1]; if (s < 14 || L - s < 14) return true;
    this.at({ street: from, dir }, s, this.q); const b = o.xz[Math.min(3, o.xz.length - 1)], a = o.xz[0]; return this.q.tx * (b[1] - a[1]) - this.q.tz * (b[0] - a[0]) > 0;
  }
  private height(lane: Lane, s: number, x: number, z: number): number { const r = this.streets[lane.street], c = this.cum[lane.street]; if (!r.y) return this.ground(x, z); let i = 0; while (i < c.length - 2 && c[i + 1] < s) i++; return r.y[i] + (r.y[i + 1] - r.y[i]) * Math.max(0, Math.min(1, (s - c[i]) / (c[i + 1] - c[i] || 1))); }
  /** put a car on a street NEAR..FAR metres from the player, away from other cars; false when there is no street round here */
  private place(car: Car, px: number, pz: number): boolean {
    for (let tries = 0; tries < 24; tries++) {
      const a = this.rnd() * Math.PI * 2, d = NEAR + this.rnd() * (FAR - NEAR - 90), l = this.cells.get(this.key(px + Math.cos(a) * d, pz + Math.sin(a) * d)); if (!l) continue;
      const k = Math.floor(this.rnd() * (l.length / 2)) * 2, lane: Lane = { street: l[k], dir: this.streets[l[k]].oneway || this.rnd() < 0.5 ? 1 : -1 }, s = this.cum[l[k]][l[k + 1]]; this.at(lane, s, this.p);
      const dp = Math.hypot(this.p.x - px, this.p.z - pz); if (dp < NEAR * 0.8 || dp > FAR || this.cars.some((o) => o !== car && o.lane.street >= 0 && Math.hypot(o.v.pos.x - this.p.x, o.v.pos.z - this.p.z) < 22)) continue;
      car.lane = lane; car.s = s; car.next = null; car.still = 0; car.v.speedMps = this.streets[lane.street].speed * 0.7; car.v.yaw = Math.atan2(this.p.tx, this.p.tz); car.v.pos.set(this.p.x, this.height(lane, s, this.p.x, this.p.z), this.p.z); return true;
    }
    return false;
  }
  update(dt: number, player: { pos: THREE.Vector3; speedMps: number }): void {
    if (dt <= 0 || !this.streets.length) return;
    dt = Math.min(dt, 0.1); const px = player.pos.x, pz = player.pos.z; let placed = 0;
    for (const car of this.cars) {
      const v = car.v;
      if (car.lane.street < 0 || Math.hypot(v.pos.x - px, v.pos.z - pz) > FAR + 40 || car.still > 25) {
        if (placed++ > 1 || !this.place(car, px, pz)) { if (car.lane.street >= 0 && car.still <= 25) { car.lane.street = -1; } v.pos.y = -500; v.vel.set(0, 0, 0); v.speedMps = 0; continue; }
      }
      const r = this.streets[car.lane.street], c = this.cum[car.lane.street], len = c[c.length - 1], dir = car.lane.dir;
      let want = r.speed * car.cap;
      // the bend ahead
      this.at(car.lane, car.s, this.p); this.at(car.lane, Math.max(0, Math.min(len, car.s + dir * Math.max(12, v.speedMps * 1.6))), this.q);
      const bend = Math.acos(Math.max(-1, Math.min(1, this.p.tx * this.q.tx + this.p.tz * this.q.tz))); want *= Math.max(0.34, 1 - bend * 0.75);
      // the next junction: decide once whether to turn off there; an end with nothing on it is a dead end
      const J = this.junctions[car.lane.street];
      if (!car.next) {
        for (let k = dir > 0 ? 0 : J.length - 1; k >= 0 && k < J.length; k += dir) {
          const ahead = (J[k].s - car.s) * dir; if (ahead < 6) continue; if (ahead > 45) break; if (!this.mayTurn(car.lane.street, dir, J[k].s, J[k].street, J[k].at)) continue;
          const atEnd = dir > 0 ? len - J[k].s < 14 : J[k].s < 14;
          if (atEnd || this.rnd() < 0.3) { const o = this.cum[J[k].street], L = o[o.length - 1], d2: 1 | -1 = J[k].at < 14 ? 1 : J[k].at > L - 14 ? -1 : this.rnd() < 0.5 ? 1 : -1; car.next = { lane: { street: J[k].street, dir: d2 }, s: J[k].s }; }
          else car.next = { lane: car.lane, s: J[k].s };
          break;
        }
      }
      if (car.next) {
        const ahead = (car.next.s - car.s) * dir;
        if (car.next.lane !== car.lane) want = Math.min(want, 4.5 + Math.max(0, ahead - 8) * 0.35);
        if (ahead < (car.next.lane !== car.lane ? 5 : 0)) {
          if (car.next.lane !== car.lane) { const hit = J.find((j) => j.street === car.next!.lane.street && Math.abs(j.s - car.next!.s) < 1); car.lane = car.next.lane; car.s = Math.max(0, Math.min(this.cum[car.lane.street][this.cum[car.lane.street].length - 1], (hit?.at ?? 0) + car.lane.dir * 6)); }
          car.next = null;
        }
      } else if ((dir > 0 ? len - car.s : car.s) < 3) { car.lane = { street: car.lane.street, dir: dir > 0 && !r.oneway ? -1 : 1 }; want = 3; }
      // the player, and any car ahead in its path
      const fx = Math.sin(v.yaw), fz = Math.cos(v.yaw), gap = (x: number, z: number, sp: number): void => { const dx = x - v.pos.x, dz = z - v.pos.z, f = dx * fx + dz * fz; if (f > 1 && f < 34 && Math.abs(dx * fz - dz * fx) < 2.4) want = Math.min(want, f < 8 ? 0 : sp * 0.9 + (f - 8) * 0.32); };
      gap(px, pz, player.speedMps); for (const o of this.cars) if (o !== car && o.lane.street >= 0) gap(o.v.pos.x, o.v.pos.z, o.v.speedMps);
      v.brakeLights = want < v.speedMps - 0.6; v.speedMps = Math.max(0, v.speedMps + Math.max(-7 * dt, Math.min(2.6 * dt, want - v.speedMps))); car.still = v.speedMps < 0.3 ? car.still + dt : 0;
      const lc = this.cum[car.lane.street]; car.s = Math.max(0, Math.min(lc[lc.length - 1], car.s + car.lane.dir * v.speedMps * dt));
      // the body follows its lane like a towed point, so a turn from one street into another is a curve, never a jump
      this.at(car.lane, car.s, this.q); const dx = this.q.x - v.pos.x, dz = this.q.z - v.pos.z, d = Math.hypot(dx, dz), step = Math.min(d, v.speedMps * dt * (d > 2.5 ? 1.35 : 1) + (d > 0.05 ? 0.02 : 0));
      const to = d > 1.2 ? Math.atan2(dx, dz) : Math.atan2(this.q.tx, this.q.tz), dy = Math.atan2(Math.sin(to - v.yaw), Math.cos(to - v.yaw)); v.yaw += Math.max(-1, Math.min(1, dy)) * Math.min(1, dt * (1.2 + v.speedMps * 0.35));
      if (d > 0.001) { v.pos.x += dx / d * step; v.pos.z += dz / d * step; } if (d > 9) car.s -= car.lane.dir * v.speedMps * dt * 0.6;
      v.pos.y = this.height(car.lane, car.s, v.pos.x, v.pos.z); v.vel.set(Math.sin(v.yaw) * v.speedMps, 0, Math.cos(v.yaw) * v.speedMps);
    }
  }
}
