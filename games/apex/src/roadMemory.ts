// What the cars leave on the road and it keeps (playkit/render/groundMemory.ts): the racing line goes dark and smooth with rubber, corners and braking
// zones first; in the wet the tyres sweep a line that dries before the rest; and mud from the verge is carried onto the tarmac.
import { uniform } from 'three/tsl';
import { GroundMemory } from '../../../playkit/render/groundMemory';

const STEP = 1.5, JUMP = 12;                                                     // metres: how often a tyre is drawn; further than this between two frames is a reset, not a drive

export class RoadMemory {
  readonly ground = new GroundMemory(2048);
  /** 0 hides it all (the measuring tools), 1 shows it */
  readonly shown = uniform(1);
  private last = new Map<string, [number, number]>();

  /** one tyre now at (x, z). `scrub` 0..1.5 how hard it slides, `wet` 0..1 the road, `dirt` 0..1 what its tread carries */
  tyre(id: string, x: number, z: number, scrub: number, wet: number, dirt: number, width = 0.28): void {
    const l = this.last.get(id); if (!l) { this.last.set(id, [x, z]); return; }
    const d = Math.hypot(x - l[0], z - l[1]); if (d < STEP) return;
    if (d < JUMP && wet > 0.04) this.ground.stroke(l[0], l[1], x, z, 0.1, { swept: 0.13 }, 1.35, true);                      // water is thrown aside, well past the tread, and creeps back from the edges
    if (d < JUMP) this.ground.stroke(l[0], l[1], x, z, width, {
      polish: (0.012 + Math.min(1.5, Math.max(0, scrub - 0.15)) * 0.2) * (1 - wet * 0.8),                                          // a wet tyre lays next to nothing
      carried: dirt > 0.05 ? Math.min(0.5, dirt * 0.4) : 0,
    });
    l[0] = x; l[1] = z;
  }
  /** a tyre left the paved road, or the car was moved: the next contact starts a new track */
  lift(id: string): void { this.last.delete(id); }

  /** the rubber of practice and qualifying: `line` as the drivers take it, `load` 0..1 how hard the tyres work at each point. Laid a little each frame
   *  (a 5 km lap is 0.4 s of work), from the start of the line on; `lay()` does it all at once */
  season(line: { x: number; z: number; load: number }[], closed: boolean): void { this.job = { line, closed, i: 0 }; }
  private job: { line: { x: number; z: number; load: number }[]; closed: boolean; i: number } | null = null;
  lay(ms = Infinity): void {
    const j = this.job; if (!j) return;
    const { line, closed } = j, n = line.length, end = performance.now() + ms;
    for (; j.i < (closed ? n : n - 1); j.i++) {
      if (performance.now() >= end) return;
      const i = j.i, a = line[i], b = line[(i + 1) % n], dx = b.x - a.x, dz = b.z - a.z, L = Math.hypot(dx, dz); if (L < 0.01 || L > 60) continue;
      const nx = -dz / L, nz = dx / L, k = 0.26 + 0.42 * Math.min(1, (a.load + b.load) / 2);
      // cars do not all take one line: a wide faint band, and the two tracks most of them agree on
      for (const [off, w, s, soft] of [[0, 2.2, 0.22, 1.3], [-0.8, 0.5, 0.8, 0.45], [0.8, 0.5, 0.8, 0.45]] as const) this.ground.stroke(a.x + nx * off, a.z + nz * off, b.x + nx * off, b.z + nz * off, w, { polish: k * s }, soft);
    }
    this.job = null;
  }

  frame(dt: number, rain: number, wet: number, renderer: unknown, maxSend = 4): void {
    this.lay(0.8);
    this.ground.update(dt, { swept: rain > 0.03 ? 0.02 + rain * 0.12 : wet < 0.03 ? 0.05 : 0, carried: 0.002 + rain * 0.03 });     // rain fills the dry line again; between showers it lasts
    this.ground.send(renderer, maxSend);
  }
  clear(): void { this.ground.clear(); this.last.clear(); this.job = null; }
}
