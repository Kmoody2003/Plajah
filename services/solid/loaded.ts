// One part of an assembly under everything that pushes on it at once. It is held where one joint grips it; the forces
// at its other joints, the loads on it and its weight are all applied together.
import { mises } from './fem';
import { boxUp, spots, spread, type Stuff, type Surface } from './part';

/** Says whether a point on the surface (mm), facing n, belongs to the patch. The first of several that finds any wins. */
export type Patch = Array<(p: number[], n: number[]) => boolean>;
export interface LoadedJob { surface: Surface; stuff: Stuff; boxes: number; hold: Patch; loads: Array<{ on: Patch; /** N */ F: number[]; /** N·m */ M: number[]; /** mm */ at: number[] }>; /** m/s² */ pull?: number[] }
export interface LoadedAnswer { /** Pa */ stress: number; /** m */ bend: number; /** mm, where the stress is highest */ worst: number[]; boxes: number; ok: boolean }
export function solveLoaded(j: LoadedJob, tell?: (share: number) => void): LoadedAnswer {
  const { positions: p, indices: t } = j.surface, n = t.length / 3, nor = Array.from({ length: n }, (_, i) => { const [a, b, c] = [0, 1, 2].map(k => t[i * 3 + k] * 3), u = [0, 1, 2].map(d => p[b + d] - p[a + d]), v = [0, 1, 2].map(d => p[c + d] - p[a + d]), m = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...m) || 1; return m.map(x => x / l); });
  const find = (patch: Patch, step: number) => { for (const f of patch) { const l: number[][] = []; for (let i = 0; i < n; i++) spots(j.surface, i, step * 0.45, (x, y, z, A) => { if (f([x * 1000, y * 1000, z * 1000], nor[i])) l.push([x, y, z, A]); }); if (l.length > 2) return l; } return []; };
  const { solver: s } = boxUp(j, (mark, step) => { const l = find(j.hold, step); if (!l.length) throw new Error('No place to hold this part was found.'); for (const q of l) mark(q[0], q[1], q[2]); }); tell?.(0.3);
  const F = new Float64Array(s.nodes * 3), step = Math.cbrt(s.mass.reduce((a, b) => a + b, 0) / j.stuff.rho / s.boxes); for (const l of j.loads) if (!spread(s, find(l.on, step), l.F, l.M, l.at.map(v => v / 1000), F)) throw new Error('A place where a force acts was not found.');
  if (j.pull) for (let g = 0; g < s.nodes; g++) for (let d = 0; d < 3; d++) F[g * 3 + d] += s.mass[g] * j.pull[d];
  const r = s.solve(F), q = s.stress(r.u); let top = 0, worst = 0, bend = 0; for (let g = 0; g < s.nodes; g++) { const m = mises(q, g * 6); if (m > top) { top = m; worst = g; } bend = Math.max(bend, Math.hypot(r.u[g * 3], r.u[g * 3 + 1], r.u[g * 3 + 2])); } tell?.(1);
  return { stress: top * j.stuff.E, bend, worst: [0, 1, 2].map(d => s.at[worst * 3 + d] * 1000), boxes: s.boxes, ok: r.ok };
}
