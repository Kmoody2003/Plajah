// playkit/tabletop/particles.ts
//
// A small fixed pool of 2D particles for table effects: sparks, dust, rings, shards, coins and confetti. Pure
// simulation (no canvas), so it can be tested and driven by any clock. The pool never grows: when it is full the
// oldest particle gives up its place, so a busy moment can't cost more than a known amount per frame.

export type ParticleKind = 'spark' | 'dust' | 'ring' | 'shard' | 'coin' | 'confetti' | 'glow';
export interface Particle {
  kind: ParticleKind; x: number; y: number; vx: number; vy: number; g: number; drag: number;
  size: number; grow: number; rot: number; spin: number; life: number; age: number; color: string;
  /** Homing: slides to this point over its life instead of flying free. */ to: { x: number; y: number; x0: number; y0: number; bend: number } | null;
}
export interface Burst {
  kind: ParticleKind; n: number; colors: string[]; /** px/s, random between. */ speed: [number, number]; size: [number, number]; life: [number, number];
  /** Centre and half-width of the spray, radians (0 = right, -PI/2 = up). Default: all round. */ dir?: number; spread?: number;
  g?: number; drag?: number; grow?: number; /** Start this far from the centre. */ r?: number;
}

export const MAX_PARTICLES = 320;

export class ParticleField {
  readonly live: Particle[] = [];
  constructor(private rnd: () => number = Math.random, readonly max = MAX_PARTICLES) {}
  private between([a, b]: [number, number]) { return a + (b - a) * this.rnd(); }

  emit(x: number, y: number, b: Burst, amount = 1, to?: { x: number; y: number }) {
    const n = Math.max(b.n > 0 ? 1 : 0, Math.round(b.n * amount));
    for (let i = 0; i < n; i++) {
      const a = (b.dir ?? 0) + (this.rnd() * 2 - 1) * (b.spread ?? Math.PI), v = this.between(b.speed), r = b.r ?? 0;
      const px = x + Math.cos(a) * r, py = y + Math.sin(a) * r;
      if (this.live.length >= this.max) this.live.shift();
      this.live.push({
        kind: b.kind, x: px, y: py, vx: Math.cos(a) * v, vy: Math.sin(a) * v, g: b.g ?? 0, drag: b.drag ?? 0, size: this.between(b.size), grow: b.grow ?? 0,
        rot: this.rnd() * 6.28, spin: (this.rnd() * 2 - 1) * 9, life: this.between(b.life), age: 0, color: b.colors[Math.floor(this.rnd() * b.colors.length)],
        to: to ? { ...to, x0: px + Math.cos(a) * v * 0.12, y0: py + Math.sin(a) * v * 0.12, bend: (this.rnd() * 2 - 1) * 90 } : null,
      });
    }
  }

  /** Advance by dt seconds. */
  step(dt: number) {
    let k = 0;
    for (const p of this.live) {
      p.age += dt;
      if (p.age >= p.life) continue;
      if (p.to) {
        const u = p.age / p.life, e = u * u * (3 - 2 * u), arc = Math.sin(u * Math.PI) * p.to.bend;
        const dx = p.to.x - p.to.x0, dy = p.to.y - p.to.y0, len = Math.hypot(dx, dy) || 1;
        const nx = p.to.x0 + dx * e - (dy / len) * arc, ny = p.to.y0 + dy * e + (dx / len) * arc;
        p.vx = (nx - p.x) / Math.max(dt, 1e-3); p.vy = (ny - p.y) / Math.max(dt, 1e-3); p.x = nx; p.y = ny;
      } else {
        const f = Math.exp(-p.drag * dt);
        p.vx *= f; p.vy = p.vy * f + p.g * dt; p.x += p.vx * dt; p.y += p.vy * dt;
      }
      p.size += p.grow * dt; p.rot += p.spin * dt;
      this.live[k++] = p;
    }
    this.live.length = k;
  }
}
