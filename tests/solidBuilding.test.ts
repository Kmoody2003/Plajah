import { test } from 'node:test';
import assert from 'node:assert/strict';
import { emptyModel, type CadModel } from '../services/cad/model';
import type { Wall } from '../services/cad/walls';
import { makeBuilding, MASONRY, picture, pressure, ready, shapes, Sway, windOn } from '../services/solid/building';

const near = (a: number, b: number, pct: number, what: string) => assert.ok(Math.abs(a - b) <= Math.abs(b) * pct / 100, `${what}: ${a} should be within ${pct}% of ${b}`), ask = { wall: 'brick', floor: 'timber' as const, roof: false }, brick = MASONRY[0];
const wall = (a: [number, number], b: [number, number], thickness = 300, height = 3000, openings: Wall['openings'] = [], level?: string): Wall => ({ type: 'wall', layer: 'A-WALL', a: [...a, 0], b: [...b, 0], thickness, height, openings, unitsPerMm: 1, ...(level ? { level } : {}) } as Wall);
const model = (walls: Wall[]): CadModel => { const m = emptyModel('test', 'dxf', 'plajah-dxf'); m.units = 'mm'; m.is2D = true; m.entities = walls; return m; };
const house = (turn = 0) => { const c = Math.cos(turn), s = Math.sin(turn), p = (x: number, y: number): [number, number] => [x * c - y * s, x * s + y * c]; return [wall(p(0, 0), p(8000, 0), 300, 3000, [{ id: 'd', kind: 'door', at: 3000, width: 1000 }, { id: 'w', kind: 'window', at: 5500, width: 1200 }]), wall(p(8000, 0), p(8000, 6000)), wall(p(8000, 6000), p(0, 6000)), wall(p(0, 6000), p(0, 0))]; };

test('a wall standing alone sways and strains like an upright plank', () => {
  const b = makeBuilding(model([wall([0, 0], [6000, 0])]), { ...ask }), I = 0.3 ** 3 / 12, sh = shapes(b, 4), hz = 1.8751 ** 2 / 2 / Math.PI * Math.sqrt(brick.E * I / (brick.rho * 0.3 * 3 ** 4)); near(sh.omega[0] / 2 / Math.PI, hz, 5, 'rhythm'); assert.ok(sh.cover[1] > 0.85, `covers ${sh.cover}`);
  const F = windOn(b, 1); near(F.reduce((a, v) => a + v, 0), 1.3 * 6 * 3, 0.1, 'wind force'); const u = b.solver.solve(F).u; let top = 0; for (let i = 1; i < u.length; i += 3) top = Math.max(top, u[i]); near(top, 1.3 * 3 ** 4 / (8 * brick.E * I), 6, 'lean in the wind');
  const r = ready(model([wall([0, 0], [6000, 0])]), ask), n = r.b.solver.nodes, got = picture(r, new Sway(r), [0, 800], new Float32Array(n * 3), new Float32Array(n)); near(got.use * brick.pull, 1.3 * 800 * 9 / 2 * 6 / 0.09 - 1900 * 9.81 * 3, 15, 'pull at the foot, less the weight pressing down');
});
test('weight, doors, windows and a turned plan', () => {
  const t = Date.now(), r = ready(model(house()), ask), kg = 1900 * 0.3 * (28 * 3 - 1 * 2.1 - 1.2 * 1.2); near(r.b.solver.mass.reduce((a, v) => a + v, 0), kg, 1, 'mass'); assert.equal(r.b.openings.length, 2); console.log(`  ${r.b.solver.boxes} boxes, ${Date.now() - t} ms, ${(r.s.omega[0] / 2 / Math.PI).toFixed(1)} Hz`);
  const q = makeBuilding(model(house(0.4)), ask); near(q.solver.mass.reduce((a, v) => a + v, 0), kg, 1, 'mass when turned'); assert.equal(q.slanted, 0); assert.equal(makeBuilding(model([...house(), wall([0, 0], [4000, 3000])]), ask).slanted, 1);
  const n = r.b.solver.nodes, sway = new Sway(r), move = new Float32Array(n * 3), use = new Float32Array(n), rest = picture(r, sway, [0, 0], move, use); assert.ok(rest.use > 0 && rest.use < 0.6, `at rest ${rest.use}`); const blown = picture(r, sway, [0, pressure(60)], move, use); assert.ok(blown.use > rest.use); console.log(`  at rest ${(rest.use * 100).toFixed(0)}%, 60 m/s wind ${(blown.use * 100).toFixed(0)}%`);
  // Held at a steady push, the swaying patterns must settle at the exact still answer.
  for (let i = 0; i < 4000; i++) sway.step(0.01, [0, 1]); const F = new Float64Array(n * 3); for (let g = 0; g < n; g++) F[g * 3 + 1] = -r.b.solver.mass[g]; const exact = r.b.solver.solve(F).u; picture(r, sway, [0, 0], move, null); let a = 0, b = 0; for (let i = 0; i < n * 3; i++) { a = Math.max(a, Math.abs(move[i])); b = Math.max(b, Math.abs(exact[i])); } near(a, b, 3, 'steady push');
});
test('a floor or roof ties the walls together', () => {
  const top = (roof: boolean) => { const r = ready(model(house()), { ...ask, roof }), s = new Sway(r), m = new Float32Array(r.b.solver.nodes * 3); return picture(r, s, [0, 1000], m, null).sway; }; const [open, tied] = [top(false), top(true)]; assert.ok(tied < open * 0.8, `${tied} < ${open}`);
  const two = model([...house().map(w => ({ ...w, level: 'L1' })), ...house().map(w => ({ ...w, openings: [], level: 'L2' }))]); two.levels = [{ id: 'L1', name: 'Level 1', elevation: 0 }, { id: 'L2', name: 'Level 2', elevation: 3000 }]; const b = makeBuilding(two, ask); near(b.height, 6, 0.1, 'height'); assert.ok(b.part.includes(1), 'has a floor'); assert.equal(b.solver.loose, 0);
});
test('walls at an angle and round a curve weigh and sway as they should', () => {
  // One upright plank drawn along the grid, then at 45 and 25 degrees to it. A long low wall far away sets the grid's direction.
  const guide = wall([0, -9000], [14000, -9000], 300, 600), at = (deg: number) => { const a = deg * Math.PI / 180; return makeBuilding(model([guide, wall([0, 0], [5000 * Math.cos(a), 5000 * Math.sin(a)])]), ask); }, hz = (b: ReturnType<typeof at>) => shapes(b, 5).omega[0] / 2 / Math.PI, flat = at(0), base = hz(flat);
  for (const deg of [45, 25]) { const b = at(deg), f = hz(b); console.log(`  ${deg} degrees: ${f.toFixed(2)} Hz, straight ${base.toFixed(2)} Hz, ${b.solver.boxes} boxes`); assert.equal(b.slanted, 1); assert.equal(b.solver.loose, 0); near(b.solver.mass.reduce((a, v) => a + v, 0), flat.solver.mass.reduce((a, v) => a + v, 0), 3, 'mass'); near(f, base, 6, `rhythm at ${deg}`); }
  // A round tower: 24 flat pieces, one with a window.
  const R = 3000, N = 24, p = (i: number): [number, number] => [R * Math.cos(i / N * 2 * Math.PI), R * Math.sin(i / N * 2 * Math.PI)], ring = Array.from({ length: N }, (_, i) => wall(p(i), p(i + 1), 400, 6000, i === 3 ? [{ id: 'w', kind: 'window', at: 100, width: 580 }] : [])), t = Date.now(), r = ready(model(ring), { ...ask, quick: true });
  near(r.b.solver.mass.reduce((a, v) => a + v, 0), 1900 * 2 * Math.PI * 3 * 0.4 * 6, 5, 'tower mass'); assert.equal(r.b.solver.loose, 0); assert.equal(r.b.openings.length, 1); near(r.s.omega[1], r.s.omega[0], 20, 'a round tower sways alike both ways'); console.log(`  tower ${r.b.solver.boxes} boxes, ${Date.now() - t} ms, ${(r.s.omega[0] / 2 / Math.PI).toFixed(1)} Hz`);
});
