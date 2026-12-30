import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pitchedRoof } from '../services/cad/skeleton';
import { roofSolid, solidMesh } from '../services/cad/roofStairs';
import { earcut } from '../services/cad/bim3d';
import { modelStats } from '../services/cad/mesh';
import { emptyModel, type CadRoof } from '../services/cad/model';
type P = [number, number];
const near = (a: number, b: number, t: number, s = '') => assert.ok(Math.abs(a - b) <= t, `${s} ${a} is not ${b}`), area = (o: P[]) => o.reduce((s, p, i) => { const q = o[(i + 1) % o.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0) / 2;
const turn = (o: P[], a: number): P[] => o.map(([x, y]) => [x * Math.cos(a) - y * Math.sin(a) + 7, x * Math.sin(a) + y * Math.cos(a) - 3]);
const SHAPES: Record<string, P[]> = {
  L: [[0, 0], [8, 0], [8, 3], [3, 3], [3, 8], [0, 8]], T: [[0, 0], [12, 0], [12, 4], [8, 4], [8, 9], [4, 9], [4, 4], [0, 4]], U: [[0, 0], [12, 0], [12, 9], [9, 9], [9, 3], [3, 3], [3, 9], [0, 9]], H: [[0, 0], [4, 0], [4, 4], [8, 4], [8, 0], [12, 0], [12, 12], [8, 12], [8, 8], [4, 8], [4, 12], [0, 12]],
  plus: [[4, 0], [8, 0], [8, 4], [12, 4], [12, 8], [8, 8], [8, 12], [4, 12], [4, 8], [0, 8], [0, 4], [4, 4]], unequal: [[0, 0], [15, 0], [15, 5], [9, 5], [9, 13], [2, 13], [2, 6], [0, 6]], octagon: Array.from({ length: 8 }, (_, i): P => [5 * Math.cos(i * Math.PI / 4), 5 * Math.sin(i * Math.PI / 4)]), bay: [[0, 0], [10, 0], [10, 6], [7, 6], [6, 7.5], [4, 7.5], [3, 6], [0, 6]], slanted: [[0, 0], [9, 1], [11, 6], [5, 5], [4, 9], [-1, 7]], inline: [[0, 0], [5, 0], [10, 0], [10, 4], [4, 4], [4, 9], [0, 9], [0, 3]], comb: [[0, 0], [20, 0], [20, 8], [17, 8], [17, 4], [14, 4], [14, 9], [11, 9], [11, 4], [7, 4], [7, 7], [4, 7], [4, 4], [0, 4]],
};
const closed = (o: P[], roof: CadRoof) => { const r = roofSolid(o, roof, 3, 0.25), g = solidMesh(r.solid, earcut), m = emptyModel('x', 'stl', 'x'); m.meshes.push({ id: 'a', name: 'a', ...g } as never); return { r, s: modelStats(m) }; };
for (const [name, base] of Object.entries(SHAPES)) test(`a roof over ${name}: closed, one pitch everywhere, covers the whole plan`, () => {
  for (const angle of [0, 0.37, 2.1]) for (const kind of ['hip', 'gable'] as const) {
    const o = turn(base, angle), { r, s } = closed(o, { kind, pitch: 0.7, overhang: 0 }), tag = `${name} ${kind} ${angle}`; assert.notEqual(r.made, 'flat', tag); assert.ok(s.watertight, `${tag}: ${s.openEdges} open, ${s.nonManifoldEdges} shared`); near(r.area / Math.sqrt(1 + 0.49), area(o), 1e-4 * area(o), `${tag} plan area`); assert.ok(s.volume > 0);
    const roof = pitchedRoof(o, 0.7, 0, kind)!; for (const f of roof.faces) { let nx = 0, ny = 0, nz = 0; f.forEach((p, i) => { const q = f[(i + 1) % f.length]; nx += (p[1] - q[1]) * (p[2] + q[2]); ny += (p[2] - q[2]) * (p[0] + q[0]); nz += (p[0] - q[0]) * (p[1] + q[1]); }); const l = Math.hypot(nx, ny, nz); if (l < 1e-6) continue; const up = nz / l; assert.ok(Math.abs(up - 1 / Math.sqrt(1.49)) < 1e-3 || (kind === 'gable' && Math.abs(up) < 1e-3), `${tag} slope ${up}`); }
  }
});
test('roofs worked by hand: an L has its ridges at half the wing width, and wings end in gables', () => {
  near(pitchedRoof(SHAPES.L, 1, 0, 'hip')!.height, 1.5, 1e-9); assert.equal(pitchedRoof(SHAPES.L, 1, 0, 'gable')!.gables.length, 2); assert.equal(pitchedRoof(SHAPES.T, 1, 0, 'gable')!.gables.length, 3); assert.equal(pitchedRoof(SHAPES.plus, 1, 0, 'gable')!.gables.length, 4); near(pitchedRoof(SHAPES.octagon, 1, 0, 'hip')!.height, 5 * Math.cos(Math.PI / 8), 1e-6);
  // A rectangle by shrinking gives the same volume as the hand-made one.
  const o: P[] = [[0, 0], [10, 0], [10, 6], [0, 6]], v = (f: number[][][]) => f.reduce((s, q) => { for (let i = 1; i + 1 < q.length; i++) { const [a, b, c] = [q[0], q[i], q[i + 1]]; s += (a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6; } return s; }, 0); for (const kind of ['hip', 'gable'] as const) near(v(pitchedRoof(o, 0.5, 0, kind)!.faces), v(roofSolid(o, { kind, pitch: 0.5, overhang: 0 }, 0, 0.2).solid), 1e-9, kind);
});
test('floors are filled when corners line up almost exactly', () => { for (const o of Object.values(SHAPES)) for (let k = 0; k < 40; k++) { const q = turn(o, k * 0.157), t = earcut(q); assert.equal(t.length, q.length - 2); near(t.reduce((s, [a, b, c]) => s + area([q[a], q[b], q[c]]), 0), area(o), 1e-6 * area(o)); } });
test('two hundred random outlines all get a closed roof', () => {
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647; let flat = 0;
  for (let k = 0; k < 200; k++) { const n = 5 + Math.floor(rnd() * 14), o = Array.from({ length: n }, (_, i): P => { const a = (i + rnd() * 0.7) / n * 2 * Math.PI, r = 4 + rnd() * 9; return [r * Math.cos(a), r * Math.sin(a)]; }), { r, s } = closed(o, { kind: k % 2 ? 'hip' : 'gable', pitch: 0.6, overhang: 0 }); if (r.made === 'flat') { flat++; continue; } assert.ok(s.watertight, `${k}: ${s.openEdges} open ${s.nonManifoldEdges} ${JSON.stringify(o)}`); near(r.area / Math.sqrt(1.36), area(o), 1e-3 * area(o), `${k}`); } assert.equal(flat, 0);
});
