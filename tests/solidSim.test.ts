import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeSolver, pullAndSqueeze, mises } from '../services/solid/fem';
import { breaksAt, faces, fillBoxes, finer, press, solvePart, STUFF, type Surface } from '../services/solid/part';
import { prism } from '../services/cad/bim3d';


const near = (a: number, b: number, pct: number, what: string) => assert.ok(Math.abs(a - b) <= Math.abs(b) * pct / 100, `${what}: ${a} should be within ${pct}% of ${b}`);
const steel = STUFF.find(s => s.id === 'steel')!;
/** A closed bar along x with any outline in y and z (mm). */
const bar = (outline: Array<[number, number]>, L: number): Surface => { const g = prism(outline, 0, L), p = new Float32Array(g.positions.length); for (let i = 0; i < p.length; i += 3) { p[i] = g.positions[i + 2]; p[i + 1] = g.positions[i]; p[i + 2] = g.positions[i + 1]; } return { positions: p, indices: g.indices }; };
const at = (s: Surface, f: ReturnType<typeof faces>, d: number, sign: number) => { let b = -1; for (let i = 0; i < f.count; i++) if (f.normal[i * 3 + d] * sign > 0.99 && (b < 0 || f.centre[i * 3 + d] * sign > f.centre[b * 3 + d] * sign)) b = i; assert.ok(b >= 0); return b; };
const run = (s: Surface, boxes: number, F: number[]) => { const f = faces(s), a = solvePart({ surface: s, of: f.of, held: [at(s, f, 0, -1)], pushed: at(s, f, 0, 1), stuff: steel, boxes }, finer(s, 4).positions), n = a.move.length / 12, move = new Float32Array(n * 3), use = new Float32Array(n), r = press(a, F, steel.limit, move, use); return { a, r, move, use }; };

test('a shelf arm bends and strains as the textbook says', () => {
  // 200 x 20 x 10 mm steel, held at one end, 100 N down at the other.
  const s = bar([[0, 0], [20, 0], [20, 10], [0, 10]], 200), t = Date.now(), { a, r } = run(s, 1500, [0, 0, -100]), I = 0.02 * 0.01 ** 3 / 12, own = 7850 * 9.81 * 0.02 * 0.01;
  assert.ok(a.ok); near(r.bend, 100 * 0.2 ** 3 / (3 * steel.E * I) + own * 0.2 ** 4 / (8 * steel.E * I), 1.5, 'bend'); near(r.stress, (100 * 0.2 + own * 0.2 ** 2 / 2) * 0.005 / I, 12, 'stress'); near(a.mass, 7850 * 0.2 * 0.02 * 0.01, 0.1, 'mass'); console.log(`  ${a.boxes} boxes, ${a.steps} steps, ${Date.now() - t} ms`);
  const k = breaksAt(a, [0, 0, -1], steel.limit), n = a.move.length / 12, m = new Float32Array(n * 3), u = new Float32Array(n); near(press(a, [0, 0, -k], steel.limit, m, u).use, 1, 0.5, 'the push that reaches the limit');
});
test('one box through a thin plate still bends correctly', () => { const { a, r } = run(bar([[0, 0], [30, 0], [30, 2], [0, 2]], 150), 300, [0, 0, -5]), I = 0.03 * 0.002 ** 3 / 12, own = 7850 * 9.81 * 0.03 * 0.002; console.log(`  ${a.boxes} boxes, ${a.steps} steps`); near(r.bend, 5 * 0.15 ** 3 / (3 * steel.E * I) + own * 0.15 ** 4 / (8 * steel.E * I), 4, 'thin plate bend'); });
test('a round rod, which no box fits, still comes out right', () => {
  const ring = Array.from({ length: 48 }, (_, i) => [10 * Math.cos(i * Math.PI / 24), 10 * Math.sin(i * Math.PI / 24)] as [number, number]), { a, r } = run(bar(ring, 150), 5000, [0, 0, -500]), I = Math.PI * 0.01 ** 4 / 4;
  console.log(`  ${a.boxes} boxes, ${a.steps} steps`); near(r.bend, 500 * 0.15 ** 3 / (3 * steel.E * I), 5, 'rod bend'); near(r.stress, 500 * 0.15 * 0.01 / I, 18, 'rod stress'); near(a.mass, 7850 * 0.15 * Math.PI * 1e-4, 1, 'rod mass');
});
test('pulling a bar gives force over area, and a hole triples it', () => {
  const plain = run(bar([[0, 0], [40, 0], [40, 5], [0, 5]], 120), 1200, [2000, 0, 0]); let far = 0; for (let i = 0; i < plain.move.length; i += 3) far = Math.max(far, plain.move[i]); near(far, 2000 * 0.12 / (steel.E * 2e-4), 2, 'stretch');
  const L = 160, W = 60, T = 5, R = 6, seg = 48, pos: number[] = [], quad = (p: number[][]) => { for (const i of [0, 1, 2, 0, 2, 3]) pos.push(...p[i]); }, rim = (a: number) => [L / 2 + R * Math.cos(a), W / 2 + R * Math.sin(a)], edge = (a: number) => { const c = Math.cos(a), s = Math.sin(a), k = Math.min(c ? L / 2 / Math.abs(c) : 1e9, s ? W / 2 / Math.abs(s) : 1e9); return [L / 2 + c * k, W / 2 + s * k]; };
  const angles = [...Array.from({ length: seg }, (_, i) => i * 2 * Math.PI / seg), ...[1, 1, -1, -1].map((x, i) => (Math.atan2([1, -1, 1, -1][i] * W, x * L) + 2 * Math.PI) % (2 * Math.PI))].sort((a, b) => a - b);
  angles.forEach((a, i) => { const b = angles[(i + 1) % angles.length], [p, q, r, s] = [rim(a), rim(b), edge(b), edge(a)]; quad([[...p, T], [...s, T], [...r, T], [...q, T]]); quad([[...p, 0], [...q, 0], [...r, 0], [...s, 0]]); quad([[...p, 0], [...p, T], [...q, T], [...q, 0]]); quad([[...s, 0], [...r, 0], [...r, T], [...s, T]]); });
  const s: Surface = { positions: Float32Array.from(pos), indices: Uint32Array.from({ length: pos.length / 3 }, (_, i) => i) }, f = faces(s), t = Date.now(), P = 3000, a = solvePart({ surface: s, of: f.of, held: [at(s, f, 0, -1)], pushed: at(s, f, 0, 1), stuff: steel, boxes: 9000 }, finer(s, 1.5).positions), pts = finer(s, 1.5).positions, m = new Float32Array(pts.length), u = new Float32Array(pts.length / 3); press(a, [P, 0, 0], steel.limit, m, u);
  let top = 0; for (let i = 0; i < u.length; i++) if (Math.abs(pts[i * 3] - L / 2) < 15) top = Math.max(top, u[i] * steel.limit); const d = 2 * R / W; near(top, (3 - 3.14 * d + 3.667 * d * d - 1.527 * d ** 3) * P / ((W - 2 * R) * T * 1e-6), 12, 'stress beside the hole (Peterson)'); console.log(`  ${a.boxes} boxes, ${Date.now() - t} ms`);
  assert.equal(new Set(Array.from(f.of)).size, 7, 'two faces, four edges and one hole');
});
test('a cube left alone keeps its weight on the floor, and loose pieces are dropped', () => {
  const l = Float64Array.from([0, 0.5, 1]), E = new Float64Array(8).fill(1e9), rho = new Float64Array(8).fill(1000), s = makeSolver({ grid: { x: l, y: l, z: l }, E, rho, nu: 0 }, (_x, _y, z) => z === 0), F = new Float64Array(s.nodes * 3); for (let g = 0; g < s.nodes; g++) F[g * 3 + 2] = -9.81 * s.mass[g];
  const u = s.solve(F).u; let low = 0; for (let g = 0; g < s.nodes; g++) low = Math.min(low, u[g * 3 + 2]); near(-low, 1000 * 9.81 / 2 / 1e9, 1, 'squash'); near(s.mass.reduce((a, b) => a + b), 1000, 0.01, 'mass');
  const gap = Float64Array.from([0, 1, 2, 3]), one = Float64Array.from([0, 1]), t = makeSolver({ grid: { x: gap, y: one, z: one }, E: Float64Array.from([1, 0, 1]), rho: Float64Array.from([1, 0, 1]), nu: 0.3 }, x => x === 0); assert.deepEqual([t.boxes, t.loose], [1, 1]); assert.throws(() => makeSolver({ grid: { x: gap, y: one, z: one }, E: Float64Array.from([1, 1, 1]), rho: new Float64Array(3), nu: 0.3 }, () => false), /held/);
});
test('stress at a point is read the same from any side', () => { near(mises([100, 0, 0, 0, 0, 0]), 100, 1e-9, 'pull'); near(mises([0, 0, 0, 10, 0, 0]), 10 * Math.sqrt(3), 1e-9, 'shear'); const [a, b] = pullAndSqueeze([0, 0, 0, 10, 0, 0]); near(a, 10, 1e-6, 'pull'); near(b, -10, 1e-6, 'squeeze'); const [c, d] = pullAndSqueeze([5, 1, -3, 0, 0, 0]); near(c, 5, 1e-6, 'most'); near(d, -3, 1e-6, 'least'); });
test('boxes know how full they are', () => { const s = bar([[0, 0], [10, 0], [10, 10], [0, 10]], 10), l = Float64Array.from([0, 0.004, 0.008, 0.012]), f = fillBoxes(s, l, l, l); near(f.reduce((a, b) => a + b, 0) * 0.004 ** 3, 1e-6, 0.5, 'volume'); near(f[0], 1, 0.1, 'inside'); near(f[2], 0.5, 1, 'half'); });
