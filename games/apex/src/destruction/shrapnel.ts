// Shrapnel and loose parts: small rigid pieces that fly off hard hits, bounce off the floor, the barriers, the cars and each other, then settle.
// Pure (structure-of-arrays, a seeded random) so it steps the same way every run for replays; the renderer reads the arrays.
//
// Each piece is a sphere for collisions (radius from its size) with a spin for the look. Floor: restitution and Coulomb friction from the bounce
// impulse, so a flake skids and stops while a bolt bounces. Barriers: the bowl's wall function, up to the barrier top (pieces above it fly out).
// Cars: the car's oriented box, in its moving frame, so a piece hit by a car takes the car's speed at that point; heavy pieces (detached panels)
// push back on the car. Pieces against pieces: a uniform hash grid, pairs in index order. Pieces at rest sleep until something hits them.

import type { Body, WallFn } from './rigid';
import { applyImpulse, fwd, left, pointVel } from './rigid';
import { emitShrapnelBurstToParticles } from '../../../../playkit/physics/core/crush';
import type { PlajahParticleSystem } from '../../../../playkit/physics/core/particles';

export const Kind = { Flake: 0, Glass: 1, Bolt: 2, Trim: 3, Part: 4 } as const;
export type Kind = (typeof Kind)[keyof typeof Kind];

const GRAV = 9.81;

export interface SpawnOpts { kind: Kind; x: number; y: number; z: number; vx: number; vy: number; vz: number; size: number; mass: number; color: number }

export class Shrapnel {
  readonly max: number;
  n = 0;
  readonly px: Float32Array; readonly py: Float32Array; readonly pz: Float32Array;
  readonly vx: Float32Array; readonly vy: Float32Array; readonly vz: Float32Array;
  readonly rx: Float32Array; readonly ry: Float32Array; readonly rz: Float32Array;           // Euler spin angles
  readonly wx: Float32Array; readonly wy: Float32Array; readonly wz: Float32Array;
  readonly r: Float32Array; readonly m: Float32Array; readonly size: Float32Array;
  readonly kind: Uint8Array; readonly live: Uint8Array; readonly sleep: Uint8Array; readonly rest: Float32Array;
  readonly color: Uint32Array; readonly born: Uint32Array;
  /** parts carry an outside id (the mesh to draw); -1 for shards */
  readonly tag: Int32Array;
  private seed: number;
  private tick = 0;
  /** collisions this step strong enough to make a sound, for the audio */
  clinks = 0;
  /** optional shared GPU/CPU particle system receiving visual flakes/glass/bolts/trim while heavy `Part` panels stay on CPU */
  gpuParticles: PlajahParticleSystem | null = null;
  gpuParticlesSpawned = 0;

  attachGpuParticles(system: PlajahParticleSystem | null): void {
    this.gpuParticles = system;
  }
  constructor(max = 256, seed = 7) {
    this.max = max; this.seed = seed;
    const f = (): Float32Array => new Float32Array(max);
    this.px = f(); this.py = f(); this.pz = f(); this.vx = f(); this.vy = f(); this.vz = f();
    this.rx = f(); this.ry = f(); this.rz = f(); this.wx = f(); this.wy = f(); this.wz = f();
    this.r = f(); this.m = f(); this.size = f(); this.rest = f();
    this.kind = new Uint8Array(max); this.live = new Uint8Array(max); this.sleep = new Uint8Array(max);
    this.color = new Uint32Array(max); this.born = new Uint32Array(max); this.tag = new Int32Array(max).fill(-1);
  }
  rnd(): number { this.seed = (this.seed * 16807) % 2147483647; return this.seed / 2147483647; }

  /** add a piece; when full, the oldest sleeping shard (or else the oldest shard) makes room; parts are never recycled */
  spawn(o: SpawnOpts, tag = -1): number {
    let i = -1;
    if (this.n < this.max) i = this.n++;
    else {
      let best = -1, bestAge = -1;
      for (let k = 0; k < this.max; k++) {
        if (this.kind[k] === Kind.Part) continue;
        const age = (this.tick - this.born[k]) + (this.sleep[k] ? 1e6 : 0);
        if (age > bestAge) { bestAge = age; best = k; }
      }
      if (best < 0) return -1;
      i = best;
    }
    this.px[i] = o.x; this.py[i] = o.y; this.pz[i] = o.z; this.vx[i] = o.vx; this.vy[i] = o.vy; this.vz[i] = o.vz;
    this.rx[i] = this.rnd() * 6.28; this.ry[i] = this.rnd() * 6.28; this.rz[i] = this.rnd() * 6.28;
    const spin = o.kind === Kind.Part ? 4 : 22;
    this.wx[i] = (this.rnd() - 0.5) * spin; this.wy[i] = (this.rnd() - 0.5) * spin; this.wz[i] = (this.rnd() - 0.5) * spin;
    this.size[i] = o.size; this.r[i] = o.kind === Kind.Part ? o.size * 0.42 : Math.max(0.025, o.size * 0.45); this.m[i] = o.mass;
    this.kind[i] = o.kind; this.live[i] = 1; this.sleep[i] = 0; this.rest[i] = 0; this.color[i] = o.color; this.born[i] = this.tick; this.tag[i] = tag;
    return i;
  }

  /**
   * a burst of shards from a hit at (x, y, z) along normal (nx, nz) between two cars moving at (cvx, cvz): flakes of both paints, glass,
   * bolts and trim; how many and how fast from the hit's closing speed
   */
  burst(x: number, y: number, z: number, nx: number, nz: number, cvx: number, cvz: number, closing: number, paints: [number, number], budget = 1): number {
    const n = Math.min(40, Math.round(Math.max(0, closing - 4) * 2.2 * budget));
    for (let k = 0; k < n; k++) {
      const u = this.rnd(), kind: Kind = u < 0.5 ? Kind.Flake : u < 0.72 ? Kind.Glass : u < 0.86 ? Kind.Bolt : Kind.Trim;
      const side = this.rnd() < 0.5 ? 1 : -1;                                            // out of both cars, sideways along the crease
      const tx = -nz * side, tz = nx * side, sp = closing * (0.25 + this.rnd() * 0.55);
      const up = 1.5 + this.rnd() * (2 + closing * 0.3);
      const spread = (this.rnd() - 0.5) * 0.9;
      const size = kind === Kind.Flake ? 0.06 + this.rnd() * 0.14 : kind === Kind.Glass ? 0.03 + this.rnd() * 0.05 : kind === Kind.Bolt ? 0.03 + this.rnd() * 0.03 : 0.15 + this.rnd() * 0.3;
      const mass = kind === Kind.Flake ? 0.05 + size * 2 : kind === Kind.Glass ? 0.01 : kind === Kind.Bolt ? 0.08 : 0.4 + size * 3;
      const color = kind === Kind.Flake ? paints[k & 1] : kind === Kind.Glass ? 0x9fb4c0 : kind === Kind.Bolt ? 0x6b6e72 : 0x1a1b1d;
      this.spawn({ kind, x: x + tx * 0.2, y: y + this.rnd() * 0.4, z: z + tz * 0.2, vx: cvx + (tx + nx * spread) * sp, vy: up, vz: cvz + (tz + nz * spread) * sp, size, mass, color });
    }
    if (this.gpuParticles && n > 0) {
      const out = emitShrapnelBurstToParticles(this.gpuParticles, {
        worldPoint: [x, y, z],
        worldNormal: [nx, 0.35, nz],
        impactSpeed: closing,
        energyJ: closing * closing * 350 * budget,
        paintRgb: paints[0],
        glassHit: closing > 8,
        trimHit: closing > 6,
      });
      this.gpuParticlesSpawned += out.gpuParticlesSpawned;
    }
    return n;
  }

  /** one step: gravity, the floor, the barrier, the cars, each other */
  step(h: number, ground: (x: number, z: number) => number, wall: WallFn | null, wallTop: number, cars: Body[], carHeight = 1.45): void {
    this.tick++; this.clinks = 0;
    const N = this.n;
    for (let i = 0; i < N; i++) {
      if (!this.live[i] || this.sleep[i]) continue;
      this.vy[i] -= GRAV * h;
      const drag = Math.exp(-h * (this.kind[i] === Kind.Flake ? 0.9 : 0.05));                 // paint flakes flutter
      this.vx[i] *= drag; this.vz[i] *= drag;
      this.px[i] += this.vx[i] * h; this.py[i] += this.vy[i] * h; this.pz[i] += this.vz[i] * h;
      this.rx[i] += this.wx[i] * h; this.ry[i] += this.wy[i] * h; this.rz[i] += this.wz[i] * h;
      // the floor
      const g = ground(this.px[i], this.pz[i]) + this.r[i] * (this.kind[i] === Kind.Part ? 0.35 : 0.5);
      if (this.py[i] < g) {
        this.py[i] = g;
        const vn = -this.vy[i];
        if (vn > 0) {
          const e = this.kind[i] === Kind.Bolt ? 0.45 : this.kind[i] === Kind.Glass ? 0.25 : this.kind[i] === Kind.Part ? 0.18 : 0.12;
          this.vy[i] = vn > 0.6 ? vn * e : 0;
          if (vn > 2.5) this.clinks++;
          // Coulomb friction from the bounce impulse, plus a rolling drag while it lies there
          const vh = Math.hypot(this.vx[i], this.vz[i]);
          if (vh > 1e-6) { const k = Math.max(0, 1 - (0.55 * vn * (1 + e)) / vh); this.vx[i] *= k; this.vz[i] *= k; }
          this.wx[i] *= 0.5; this.wy[i] *= 0.7; this.wz[i] *= 0.5;
        }
        const roll = Math.exp(-h * 3.5); this.vx[i] *= roll; this.vz[i] *= roll;
        const sp = Math.hypot(this.vx[i], this.vy[i], this.vz[i]);
        if (sp < 0.25) { this.rest[i] += h; if (this.rest[i] > 0.4) this.settle(i); } else this.rest[i] = 0;
      } else this.rest[i] = 0;
      // the barrier, up to its top
      if (wall && this.py[i] - ground(this.px[i], this.pz[i]) < wallTop) {
        const w = wall(this.px[i], this.pz[i]);
        const pen = w.d + this.r[i];
        if (pen > 0) {
          this.px[i] += w.nx * pen; this.pz[i] += w.nz * pen;
          const vn = this.vx[i] * w.nx + this.vz[i] * w.nz;
          if (vn < 0) { this.vx[i] -= (1 + 0.35) * vn * w.nx; this.vz[i] -= (1 + 0.35) * vn * w.nz; if (vn < -3) this.clinks++; }
        }
      }
    }
    // the cars
    for (const c of cars) this.carPass(c, carHeight, ground);
    // each other
    this.pairs();
  }

  private settle(i: number): void {
    this.sleep[i] = 1; this.vx[i] = 0; this.vy[i] = 0; this.vz[i] = 0; this.wx[i] = 0; this.wy[i] = 0; this.wz[i] = 0;
    // a flat piece comes to rest flat, face up or face down
    const flat = (a: number): number => Math.round(a / Math.PI) * Math.PI;
    this.rx[i] = flat(this.rx[i]); this.rz[i] = flat(this.rz[i]);
  }
  private wake(i: number): void { this.sleep[i] = 0; this.rest[i] = 0; }

  private carPass(c: Body, H: number, ground: (x: number, z: number) => number): void {
    const [fx, fz] = fwd(c), [lx, lz] = left(c);
    const F = c.ext.front - c.crush.front, Rr = c.ext.rear - c.crush.rear, L = c.ext.left - c.crush.left, Rt = c.ext.right - c.crush.right;
    const reach = Math.max(F, Rr) + 0.6;
    for (let i = 0; i < this.n; i++) {
      if (!this.live[i]) continue;
      const dx = this.px[i] - c.x, dz = this.pz[i] - c.z;
      if (Math.abs(dx) > reach || Math.abs(dz) > reach) continue;
      const r = this.r[i], y = this.py[i] - ground(c.x, c.z) - c.heave;
      if (y > H + r || y < -r) continue;
      const pl = dx * lx + dz * lz, pf = dx * fx + dz * fz;
      const dF = F + r - pf, dR = pf + Rr + r, dL = L + r - pl, dRt = pl + Rt + r, dT = H + r - y;
      if (dF <= 0 || dR <= 0 || dL <= 0 || dRt <= 0 || dT <= 0) continue;
      const d = Math.min(dF, dR, dL, dRt, dT);
      if (this.sleep[i]) this.wake(i);
      let nx = 0, ny = 0, nz = 0;
      if (d === dT) ny = 1; else if (d === dF) { nx = fx; nz = fz; } else if (d === dR) { nx = -fx; nz = -fz; } else if (d === dL) { nx = lx; nz = lz; } else { nx = -lx; nz = -lz; }
      this.px[i] += nx * d; this.py[i] += ny * d; this.pz[i] += nz * d;
      const rx = this.px[i] - c.x, rz = this.pz[i] - c.z;
      const [cvx, cvz] = pointVel(c, rx, rz);
      const ux = this.vx[i] - cvx, uy = this.vy[i] - (ny ? c.heaveV : 0), uz = this.vz[i] - cvz;
      const vn = ux * nx + uy * ny + uz * nz;
      if (vn >= 0) continue;
      const e = 0.3, mu = 0.4;
      // normal: bounce off the car's surface; tangent: friction drags the piece toward the car's speed there
      const jn = -(1 + e) * vn;
      let tx = ux - vn * nx, ty = uy - vn * ny, tz = uz - vn * nz;
      const vt = Math.hypot(tx, ty, tz);
      const jt = Math.min(vt, mu * jn);
      if (vt > 1e-6) { tx /= vt; ty /= vt; tz /= vt; }
      const dvx = nx * jn - tx * jt, dvy = ny * jn - ty * jt, dvz = nz * jn - tz * jt;
      this.vx[i] += dvx; this.vy[i] += dvy; this.vz[i] += dvz;
      if (-vn > 3) this.clinks++;
      // a panel or bumper shoves back on the car (a flake does not)
      if (this.kind[i] === Kind.Part && !c.external) applyImpulse(c, rx, rz, -dvx * this.m[i], -dvz * this.m[i], 0.4);
    }
  }

  private pairs(): void {
    const N = this.n, cell = 0.8, inv = 1 / cell;
    const grid = new Map<number, number[]>();
    const key = (x: number, z: number): number => ((Math.floor(x * inv) + 4096) * 8192) + (Math.floor(z * inv) + 4096);
    for (let i = 0; i < N; i++) {
      if (!this.live[i]) continue;
      const k = key(this.px[i], this.pz[i]);
      let l = grid.get(k); if (!l) grid.set(k, (l = [])); l.push(i);
    }
    for (let i = 0; i < N; i++) {
      if (!this.live[i]) continue;
      const cx = Math.floor(this.px[i] * inv), cz = Math.floor(this.pz[i] * inv);
      for (let ox = -1; ox <= 1; ox++) for (let oz = -1; oz <= 1; oz++) {
        const l = grid.get((cx + ox + 4096) * 8192 + (cz + oz + 4096)); if (!l) continue;
        for (const j of l) {
          if (j <= i) continue;
          if (this.sleep[i] && this.sleep[j]) continue;
          const dx = this.px[j] - this.px[i], dy = this.py[j] - this.py[i], dz = this.pz[j] - this.pz[i];
          const R = this.r[i] + this.r[j], d2 = dx * dx + dy * dy + dz * dz;
          if (d2 >= R * R || d2 < 1e-10) continue;
          const d = Math.sqrt(d2), nx = dx / d, ny = dy / d, nz = dz / d, pen = R - d;
          const mi = this.m[i], mj = this.m[j], wi = mj / (mi + mj), wj = mi / (mi + mj);
          this.px[i] -= nx * pen * wi; this.py[i] -= ny * pen * wi; this.pz[i] -= nz * pen * wi;
          this.px[j] += nx * pen * wj; this.py[j] += ny * pen * wj; this.pz[j] += nz * pen * wj;
          const vn = (this.vx[j] - this.vx[i]) * nx + (this.vy[j] - this.vy[i]) * ny + (this.vz[j] - this.vz[i]) * nz;
          if (vn >= 0) continue;
          const jn = -(1 + 0.25) * vn / (1 / mi + 1 / mj);
          if (-vn > 0.3) { if (this.sleep[i]) this.wake(i); if (this.sleep[j]) this.wake(j); }
          this.vx[i] -= nx * jn / mi; this.vy[i] -= ny * jn / mi; this.vz[i] -= nz * jn / mi;
          this.vx[j] += nx * jn / mj; this.vy[j] += ny * jn / mj; this.vz[j] += nz * jn / mj;
        }
      }
    }
  }

  /** pieces still moving */
  awake(): number { let k = 0; for (let i = 0; i < this.n; i++) if (this.live[i] && !this.sleep[i]) k++; return k; }
}
