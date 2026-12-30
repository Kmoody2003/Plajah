import { breaksAt, faces, finer, solvePart, type PartJob, type Surface } from './part';
import { picture, pressure, ready, Sway, type BuildingAsk, type Ready } from './building';
import { shake } from '../build/sims/structures';
import type { CadModel } from '../cad/model';

const post = (m: unknown, move: Transferable[] = []) => (self as unknown as Worker).postMessage(m, move);
let r: Ready | null = null, sway: Sway | null = null, since = 99, t = 0, count = 0, high = 0, shakeHigh = 0;
export interface BuildingSet { /** m/s */ wind: number; /** g */ quake: number; hz: number; dir: 0 | 1 }
self.onmessage = (e: MessageEvent) => {
  const d = e.data;
  try {
    if (d.look) { const s = d.look as Surface, f = faces(s), g = finer(s, d.step, 40_000); post({ faces: f, points: g.positions, from: g.from }); }
    else if (d.part) { const j = d.part as PartJob, a = solvePart(j, d.points, x => post({ share: x })), k = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map(v => breaksAt(a, v, j.stuff.limit)); post({ part: a, fast: d.fast, limits: k }, [a.move.buffer, a.stress.buffer]); }
    else if (d.building) {
      const m = d.building as CadModel, ask = d.ask as BuildingAsk; r = ready(m, ask, x => post({ share: x })); sway = new Sway(r); since = 99; t = high = shakeHigh = 0;
      const n = r.b.solver.nodes, mv = new Float32Array(n * 3), u = new Float32Array(n), a = picture(r, sway, [0, 1000], mv, u), rest = picture(r, sway, [0, 0], mv, u), at1 = Math.max(1e-9, a.sway / Math.max(0.02, a.use - rest.use)), big = Math.max(1, Math.min(5000, r.b.height * 0.06 / at1)), nice = 10 ** Math.floor(Math.log10(big));
      post({ shape: { nodes: Float32Array.from(r.b.solver.at), tris: r.b.tris, part: r.b.part, openings: r.b.openings, height: r.b.height, size: r.b.size, look: r.b.stuff.look, big: Math.max(1, Math.round(big / nice) * nice), hz: r.s.omega[0] / 2 / Math.PI, rest: rest.use, slanted: r.b.slanted, boxes: r.b.solver.boxes, cover: Math.min(...r.s.cover), fast: !!ask.quick } });
    } else if (d.act) { since = 0; shakeHigh = 0; }
    else if (r && sway) {
      const s = d.set as BuildingSet, dt = d.dt / 4; for (let i = 0; i < 4; i++) { const g = shake(since, s.quake, s.hz); sway.step(dt, s.dir ? [0, g] : [g, 0]); since += dt; } t += d.dt;
      const gust = 1 + 0.18 * Math.sin(0.9 * t) + 0.12 * Math.sin(2.3 * t + 1) + 0.08 * Math.sin(5.1 * t + 2), q = pressure(s.wind) * gust, move = new Float32Array(r.b.solver.nodes * 3), paint = count++ % 3 === 0, use = paint ? new Float32Array(r.b.solver.nodes) : null, p = picture(r, sway, s.dir ? [0, q] : [q, 0], move, use);
      if (paint) { high = p.use; if (since < 25) shakeHigh = Math.max(shakeHigh, p.use); } post({ tick: { move, use, sway: p.sway, strain: high, peak: shakeHigh, shaking: since < 24 } }, use ? [move.buffer, use.buffer] : [move.buffer]);
    }
  } catch (err) { post({ error: err instanceof Error ? err.message : 'This could not be tested.' }); }
};
